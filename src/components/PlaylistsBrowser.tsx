import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Lock,
  Music2,
  Play,
  RefreshCw,
  Search,
  Tv,
  X,
} from 'lucide-react';
import type {
  GoogleUserProfile,
  Track,
  YouTubePlaylistSummary,
} from '../../shared/types.js';
import { parseYouTubeInput } from '../../shared/url.js';
import { resolveUrlOrQuery, searchPublicPlaylists } from '../utils/api.js';
import {
  fetchUserYouTubePlaylists,
  fetchYouTubePlaylistTracks,
  loadValidAccessToken,
  requestGoogleSignIn,
} from '../utils/googleAuth.js';
import {
  GoogleApiErrorAlert,
  isProjectApiDisabledError,
} from './GoogleApiErrorAlert.js';
import { TrackResultRow } from './TrackResultRow.js';

interface PlaylistsBrowserProps {
  googleUser: GoogleUserProfile | null;
  googleClientId: string;
  multiSelect: boolean;
  selectedIds: Set<string>;
  onToggleSelectTrack: (videoId: string) => void;
  onActiveTracksChange: (tracks: Track[]) => void;
  onOpenGoogleAuth: () => void;
  onGoogleSignedIn: (user: GoogleUserProfile) => void;
  onPlayNow: (track: Track) => void;
  onPlayNext: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track[]) => void;
  onCreateQueueFromTracks: (name: string, tracks: Track[]) => void;
}

type PlaylistSubMode = 'mine' | 'discover';
type PublicPlaylistPlatform = 'ytmusic' | 'youtube';

const STARTER_PLAYLIST_QUERIES = [
  'Late Night Drives',
  'Lofi Study Beats',
  'Acoustic Chill',
  'Classic Rock Essentials',
];

function formatSourceLabel(pl: YouTubePlaylistSummary): string {
  if (pl.isLikedPlaylist) return 'Likes';
  if (pl.source === 'youtube') return 'YouTube';
  if (pl.source === 'ytmusic') return 'YT Music';
  return pl.privacyStatus ? pl.privacyStatus : 'Library';
}

export function PlaylistsBrowser({
  googleUser,
  googleClientId,
  multiSelect,
  selectedIds,
  onToggleSelectTrack,
  onActiveTracksChange,
  onOpenGoogleAuth,
  onGoogleSignedIn,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onCreateQueueFromTracks,
}: PlaylistsBrowserProps) {
  const [subMode, setSubMode] = useState<PlaylistSubMode>('mine');

  // Personal Google (YouTube & YT Music) playlists
  const [myPlaylists, setMyPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [myLoaded, setMyLoaded] = useState(false);
  const [myLoading, setMyLoading] = useState(false);
  const [myError, setMyError] = useState<string | null>(null);
  const [myFilter, setMyFilter] = useState('');

  // Public YT / YT Music playlist search
  const [discoverPlatform, setDiscoverPlatform] =
    useState<PublicPlaylistPlatform>('ytmusic');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverResults, setDiscoverResults] = useState<YouTubePlaylistSummary[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [lastDiscover, setLastDiscover] = useState<{
    q: string;
    mode: PublicPlaylistPlatform;
  } | null>(null);

  // Opened playlist track view
  const [openPlaylist, setOpenPlaylist] = useState<YouTubePlaylistSummary | null>(null);
  const [openTracks, setOpenTracks] = useState<Track[]>([]);
  const [openLoading, setOpenLoading] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState('');

  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onActiveTracksChange(openPlaylist ? openTracks : []);
  }, [openPlaylist, openTracks, onActiveTracksChange]);

  const loadPersonalPlaylistsWithToken = useCallback(async (token: string) => {
    setMyLoading(true);
    setMyError(null);
    try {
      const list = await fetchUserYouTubePlaylists(token);
      setMyPlaylists(list);
      setMyLoaded(true);
    } catch (err) {
      setMyError(err instanceof Error ? err.message : 'Could not load YouTube playlists');
      throw err;
    } finally {
      setMyLoading(false);
    }
  }, []);

  const handleConnectAndLoadMine = useCallback(async () => {
    if (!googleClientId.trim()) {
      onOpenGoogleAuth();
      return;
    }

    setMyLoading(true);
    setMyError(null);
    try {
      const existingToken = loadValidAccessToken();
      if (existingToken) {
        try {
          await loadPersonalPlaylistsWithToken(existingToken);
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (isProjectApiDisabledError(msg)) {
            setMyLoading(false);
            return;
          }
          // Token missing youtube.readonly scope or expired — prompt with YT scope
        }
      }

      const { user, accessToken } = await requestGoogleSignIn(googleClientId, {
        includeYouTubeScope: true,
      });
      onGoogleSignedIn(user);
      await loadPersonalPlaylistsWithToken(accessToken);
    } catch (err) {
      setMyError(err instanceof Error ? err.message : 'Could not access your playlists');
      setMyLoading(false);
    }
  }, [googleClientId, loadPersonalPlaylistsWithToken, onGoogleSignedIn, onOpenGoogleAuth]);

  // Reset personal playlists when signed-in Google account changes or signs out
  useEffect(() => {
    setMyPlaylists([]);
    setMyLoaded(false);
    setMyError(null);
    if (!googleUser && openPlaylist?.source === 'google') {
      setOpenPlaylist(null);
      setOpenTracks([]);
    }
  }, [googleUser?.sub]);

  // Silently populate personal playlists when already signed in with a cached token
  useEffect(() => {
    if (subMode !== 'mine' || !googleUser || myLoaded || myLoading || myError) return;
    const token = loadValidAccessToken();
    if (!token) return;
    void loadPersonalPlaylistsWithToken(token).catch(() => {
      // Error surfaced cleanly via myError state
    });
  }, [subMode, googleUser, myLoaded, myLoading, myError, loadPersonalPlaylistsWithToken]);

  const handleOpenPlaylist = useCallback(
    async (pl: YouTubePlaylistSummary) => {
      setOpenPlaylist(pl);
      setOpenTracks([]);
      setOpenError(null);
      setTrackFilter('');
      setOpenLoading(true);

      try {
        if (pl.source === 'google') {
          let token = loadValidAccessToken();
          if (!token) {
            if (!googleClientId.trim()) {
              onOpenGoogleAuth();
              throw new Error('Sign in with Google to view private library playlists.');
            }
            const signed = await requestGoogleSignIn(googleClientId, {
              includeYouTubeScope: true,
            });
            onGoogleSignedIn(signed.user);
            token = signed.accessToken;
          }
          const tracks = await fetchYouTubePlaylistTracks(token, pl.id);
          setOpenTracks(tracks);
        } else {
          const url =
            pl.source === 'youtube'
              ? `https://www.youtube.com/playlist?list=${encodeURIComponent(pl.id)}`
              : `https://music.youtube.com/playlist?list=${encodeURIComponent(pl.id)}`;
          const resolved = await resolveUrlOrQuery(url, true);
          if (resolved.tracks.length === 0) {
            throw new Error(
              resolved.warnings?.[0] || 'No playable videos found in this playlist.'
            );
          }
          setOpenTracks(resolved.tracks);
        }
      } catch (err) {
        setOpenError(err instanceof Error ? err.message : 'Could not load playlist tracks');
      } finally {
        setOpenLoading(false);
      }
    },
    [googleClientId, onGoogleSignedIn, onOpenGoogleAuth]
  );

  const executeDiscoverSearch = useCallback(
    async (rawQuery: string, mode: PublicPlaylistPlatform) => {
      const clean = rawQuery.trim();
      if (!clean) return;

      // Support pasting any YT / YT Music playlist URL directly into this search bar
      const parsed = parseYouTubeInput(clean);
      if (parsed.playlistId) {
        const cleanId = parsed.playlistId.replace(/^VL/, '');
        await handleOpenPlaylist({
          id: cleanId,
          title: 'Loaded Playlist',
          itemCount: 0,
          source: clean.includes('music.youtube.com') ? 'ytmusic' : 'youtube',
        });
        return;
      }

      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;

      setDiscoverLoading(true);
      setDiscoverError(null);
      try {
        const res = await searchPublicPlaylists(clean, mode, ctrl.signal);
        setDiscoverResults(res.playlists);
        setLastDiscover({ q: clean, mode });
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setDiscoverError(err instanceof Error ? err.message : 'Playlist search failed');
      } finally {
        setDiscoverLoading(false);
      }
    },
    [handleOpenPlaylist]
  );

  const filteredPersonalPlaylists = useMemo(() => {
    const q = myFilter.trim().toLowerCase();
    if (!q) return myPlaylists;
    return myPlaylists.filter(
      (pl) =>
        pl.title.toLowerCase().includes(q) ||
        (pl.author || '').toLowerCase().includes(q)
    );
  }, [myPlaylists, myFilter]);

  const filteredOpenTracks = useMemo(() => {
    const q = trackFilter.trim().toLowerCase();
    if (!q) return openTracks;
    return openTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [openTracks, trackFilter]);

  // --- Opened Playlist Tracklist View ---
  if (openPlaylist) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={() => {
                setOpenPlaylist(null);
                setOpenTracks([]);
                setOpenError(null);
              }}
              className="mt-0.5 inline-flex items-center gap-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] px-2 py-1 text-xs text-zinc-200 transition shrink-0 cursor-pointer"
              title="Back to playlists"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {openPlaylist.isLikedPlaylist ? (
                <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-rose-500 to-fuchsia-600 flex items-center justify-center shrink-0">
                  <Heart className="w-4 h-4 text-white fill-white" />
                </div>
              ) : openPlaylist.thumbnailUrl ? (
                <img
                  src={openPlaylist.thumbnailUrl}
                  alt={openPlaylist.title}
                  className="w-10 h-10 rounded-lg object-cover bg-zinc-900 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0 text-zinc-400">
                  <ListMusic className="w-4 h-4" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {openPlaylist.title}
                </div>
                <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                  <span className="capitalize">{formatSourceLabel(openPlaylist)}</span>
                  <span>•</span>
                  <span>
                    {openLoading
                      ? 'Loading...'
                      : `${openTracks.length} track${openTracks.length === 1 ? '' : 's'}`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {!openLoading && openTracks.length > 0 && (
            <>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onCreateQueueFromTracks(openPlaylist.title, openTracks)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-2.5 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Play Playlist</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddToQueue(openTracks)}
                  className="rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition cursor-pointer"
                >
                  + Add All
                </button>
                <button
                  type="button"
                  onClick={() => onPlayNext(openTracks)}
                  className="rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition cursor-pointer"
                >
                  Play Next
                </button>
              </div>

              {openTracks.length > 6 && (
                <div className="flex items-center gap-1.5 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5">
                  <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    value={trackFilter}
                    onChange={(e) => setTrackFilter(e.target.value)}
                    placeholder="Filter tracks in playlist..."
                    className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                  />
                  {trackFilter && (
                    <button
                      type="button"
                      onClick={() => setTrackFilter('')}
                      aria-label="Clear filter"
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {openError && <GoogleApiErrorAlert error={openError} />}

        {openLoading && (
          <div className="space-y-2 py-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        )}

        {!openLoading && !openError && filteredOpenTracks.length === 0 && (
          <div className="py-8 text-center text-xs text-zinc-500">
            {openTracks.length === 0
              ? 'This playlist has no playable tracks.'
              : 'No tracks match your filter.'}
          </div>
        )}

        {!openLoading && filteredOpenTracks.length > 0 && (
          <div className="space-y-1.5">
            {filteredOpenTracks.map((track, idx) => (
              <TrackResultRow
                key={`${track.videoId}-${idx}`}
                track={track}
                multiSelect={multiSelect}
                isSelected={selectedIds.has(track.videoId)}
                onToggleSelect={onToggleSelectTrack}
                onPlayNow={onPlayNow}
                onPlayNext={onPlayNext}
                onAddToQueue={onAddToQueue}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- Playlist Browser Root View (My Library vs Search YT / YT Music) ---
  return (
    <div className="space-y-3">
      {/* Sub-mode switcher: Personal Library vs Search Public YT/YTM */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/[0.08]">
        <button
          type="button"
          onClick={() => setSubMode('mine')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition cursor-pointer ${
            subMode === 'mine'
              ? 'bg-white/15 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <ListMusic className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="truncate">My YT / YTM Library</span>
        </button>
        <button
          type="button"
          onClick={() => setSubMode('discover')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition cursor-pointer ${
            subMode === 'discover'
              ? 'bg-white/15 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Search className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="truncate">Find YT / YTM Playlists</span>
        </button>
      </div>

      {subMode === 'mine' ? (
        <div className="space-y-3">
          {myError && <GoogleApiErrorAlert error={myError} />}

          {!myLoaded ? (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <Disc3 className="w-4 h-4 text-rose-400" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    Your YouTube &amp; YT Music Playlists
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                    {googleUser
                      ? `Signed in as ${googleUser.name}. Load your personal YouTube, YT Music, and Liked Music playlists directly here.`
                      : 'Sign in with Google to browse your personal YouTube & YT Music playlists and Liked Music, or switch to Find YT / YTM Playlists above.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={myLoading}
                  onClick={() => void handleConnectAndLoadMine()}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 py-2 px-3 text-xs font-semibold text-white transition cursor-pointer"
                >
                  {myLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading Playlists...</span>
                    </>
                  ) : (
                    <>
                      <ListMusic className="w-3.5 h-3.5" />
                      <span>
                        {googleClientId
                          ? myError
                            ? 'Retry Loading My Playlists'
                            : 'Load My YT / YTM Playlists'
                          : 'Connect Google Account'}
                      </span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSubMode('discover')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-3 py-2 text-xs font-medium text-zinc-200 transition cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Search / URL</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-1.5 rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-1.5">
                  <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <input
                    type="text"
                    value={myFilter}
                    onChange={(e) => setMyFilter(e.target.value)}
                    placeholder="Filter your playlists..."
                    className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                  {myFilter && (
                    <button
                      type="button"
                      onClick={() => setMyFilter('')}
                      aria-label="Clear filter"
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  disabled={myLoading}
                  onClick={() => void handleConnectAndLoadMine()}
                  title="Refresh your YouTube & YT Music playlists"
                  className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${myLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {filteredPersonalPlaylists.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">
                  {myPlaylists.length === 0
                    ? 'No playlists found on this Google account.'
                    : 'No playlists match your filter.'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredPersonalPlaylists.map((pl) => (
                    <PlaylistCardRow
                      key={pl.id}
                      playlist={pl}
                      onOpen={() => void handleOpenPlaylist(pl)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Platform selector: YT Music vs YouTube */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDiscoverPlatform('ytmusic');
                if (discoverQuery.trim() && lastDiscover?.mode !== 'ytmusic') {
                  void executeDiscoverSearch(discoverQuery, 'ytmusic');
                }
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2.5 text-xs font-medium border transition cursor-pointer ${
                discoverPlatform === 'ytmusic'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                  : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span>YT Music Playlists</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDiscoverPlatform('youtube');
                if (discoverQuery.trim() && lastDiscover?.mode !== 'youtube') {
                  void executeDiscoverSearch(discoverQuery, 'youtube');
                }
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2.5 text-xs font-medium border transition cursor-pointer ${
                discoverPlatform === 'youtube'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                  : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>YouTube Playlists</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeDiscoverSearch(discoverQuery, discoverPlatform);
            }}
            className="flex items-center gap-1.5 rounded-xl bg-white/[0.05] focus-within:bg-white/[0.08] border border-white/10 focus-within:border-rose-400/50 px-3 py-2 transition"
          >
            <Search className="w-4 h-4 text-zinc-400 shrink-0" />
            <input
              type="text"
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder={`Search ${
                discoverPlatform === 'ytmusic' ? 'YT Music' : 'YouTube'
              } playlists or paste playlist link...`}
              className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            />
            {discoverQuery && (
              <button
                type="button"
                onClick={() => setDiscoverQuery('')}
                aria-label="Clear search"
                className="text-zinc-400 hover:text-white p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              disabled={discoverLoading || !discoverQuery.trim()}
              className="rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white transition shrink-0 cursor-pointer"
            >
              {discoverLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
            </button>
          </form>

          {discoverError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {discoverError}
            </div>
          )}

          {!discoverLoading && discoverResults.length === 0 && (
            <div className="py-4 px-1 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Try Searching Public Playlists
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PLAYLIST_QUERIES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setDiscoverQuery(q);
                      void executeDiscoverSearch(q, discoverPlatform);
                    }}
                    className="rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 px-2.5 py-1 text-xs text-rose-200 transition cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {discoverLoading && (
            <div className="space-y-2 py-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
              ))}
            </div>
          )}

          {!discoverLoading && discoverResults.length > 0 && (
            <div className="space-y-1.5">
              {discoverResults.map((pl) => (
                <PlaylistCardRow
                  key={`${pl.source || 'pl'}-${pl.id}`}
                  playlist={pl}
                  onOpen={() => void handleOpenPlaylist(pl)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PlaylistCardRow({
  playlist,
  onOpen,
}: {
  playlist: YouTubePlaylistSummary;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full text-left group flex items-center gap-2.5 rounded-xl p-2 bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] hover:border-rose-400/35 transition cursor-pointer"
    >
      {playlist.isLikedPlaylist ? (
        <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-rose-500 to-fuchsia-600 flex items-center justify-center shrink-0">
          <Heart className="w-4 h-4 text-white fill-white" />
        </div>
      ) : playlist.thumbnailUrl ? (
        <img
          src={playlist.thumbnailUrl}
          alt={playlist.title}
          className="w-11 h-11 rounded-lg object-cover bg-zinc-900 shrink-0"
        />
      ) : (
        <div className="w-11 h-11 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0 text-zinc-400">
          <ListMusic className="w-4 h-4" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-zinc-100 group-hover:text-white truncate">
          {playlist.title}
        </div>
        <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1.5">
          {playlist.privacyStatus === 'private' && !playlist.isLikedPlaylist && (
            <Lock className="w-3 h-3 text-zinc-500 shrink-0" />
          )}
          <span className="truncate">
            {playlist.author || formatSourceLabel(playlist)}
          </span>
          {playlist.itemCount > 0 && (
            <span className="text-zinc-500 shrink-0 tabular-nums">
              • {playlist.itemCount} {playlist.itemCount === 1 ? 'track' : 'tracks'}
            </span>
          )}
        </div>
      </div>

      <span className="rounded-lg bg-rose-500/15 group-hover:bg-rose-500 border border-rose-500/25 group-hover:border-rose-400 px-2.5 py-1 text-[11px] font-semibold text-rose-200 group-hover:text-white transition shrink-0">
        Open
      </span>
    </button>
  );
}
