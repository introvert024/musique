import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock3,
  Disc3,
  Eye,
  EyeOff,
  Film,
  Link2,
  ListMusic,
  Loader2,
  Music,
  Music2,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type {
  RemoteQueuePreviewItem,
  RemoteSessionStatus,
  Track,
} from '../../shared/types.js';
import { parseYouTubeInput } from '../../shared/url.js';
import {
  ApiRequestError,
  enqueueRemoteTrack,
  fetchRemoteGuestStatus,
  fetchSuggestions,
  resolveUrlOrQuery,
  searchTracks,
} from '../utils/api.js';
import { MutedVideoPreview } from './MutedVideoPreview.js';
import { TrackThumbnail } from './TrackThumbnail.js';

type PhoneTab = 'music' | 'video' | 'link' | 'queue';

interface AddedReceipt {
  requestId?: string;
  videoId: string;
  title: string;
  artist: string;
  addedAt: number;
}

function formatWaitEta(seconds: number): string {
  if (seconds <= 10) return 'Next up';
  if (seconds < 60) return '< 1m';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `~${totalMinutes}m`;
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `~${hrs}h ${mins}m` : `~${hrs}h`;
}

function receiptStorageKey(sessionId: string): string {
  return `musique.phoneReceipts.v1.${sessionId || 'default'}`;
}

function loadSavedReceipts(sessionId: string): AddedReceipt[] {
  try {
    const raw = localStorage.getItem(receiptStorageKey(sessionId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is AddedReceipt =>
          Boolean(r) &&
          typeof r.videoId === 'string' &&
          typeof r.title === 'string' &&
          typeof r.addedAt === 'number'
      )
      .slice(0, 40);
  } catch {
    return [];
  }
}

export function PhoneGuestView() {
  const { sessionId, guestToken } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      sessionId: (params.get('session') || '').trim(),
      guestToken: (params.get('key') || '').trim(),
    };
  }, []);

  const [tab, setTab] = useState<PhoneTab>('music');
  const [guestName, setGuestName] = useState<string>(() => {
    try {
      return localStorage.getItem('musique.phoneGuestName.v1') || '';
    } catch {
      return '';
    }
  });
  const [status, setStatus] = useState<RemoteSessionStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [lastSearched, setLastSearched] = useState<{ q: string; mode: 'music' | 'video' } | null>(
    null
  );

  const [linkInput, setLinkInput] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkTrack, setLinkTrack] = useState<Track | null>(null);

  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [justAddedIds, setJustAddedIds] = useState<Set<string>>(new Set());
  const [addedReceipts, setAddedReceipts] = useState<AddedReceipt[]>(() =>
    loadSavedReceipts(sessionId)
  );
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [localNowMs, setLocalNowMs] = useState<number>(() => Date.now());

  const searchAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('musique.phoneGuestName.v1', guestName);
    } catch {
      // Ignore storage errors
    }
  }, [guestName]);

  useEffect(() => {
    if (!sessionId) return;
    try {
      localStorage.setItem(
        receiptStorageKey(sessionId),
        JSON.stringify(addedReceipts.slice(0, 40))
      );
    } catch {
      // Ignore storage errors
    }
  }, [sessionId, addedReceipts]);

  const refreshGuestStatus = useCallback(async () => {
    if (!sessionId || !guestToken) return;
    try {
      const s = await fetchRemoteGuestStatus(sessionId, guestToken);
      setStatus(s);
      setStatusError(s.active ? null : 'Host disconnected this phone session.');
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 403 || err.status === 404 || err.status === 410)
      ) {
        setStatusError(err.message);
      }
    } finally {
      setStatusLoading(false);
    }
  }, [sessionId, guestToken]);

  // Poll host live queue & playback status (strictly read-only)
  useEffect(() => {
    if (!sessionId || !guestToken) {
      setStatusLoading(false);
      setStatusError('Invalid phone QR code link. Scan again from Musique.');
      return;
    }

    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      await refreshGuestStatus();
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionId, guestToken, refreshGuestStatus]);

  // Advance local elapsed clock softly while host is playing for smooth wait-time estimates
  useEffect(() => {
    if (!status?.nowPlaying?.isPlaying) return;
    const timer = window.setInterval(() => setLocalNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [status?.nowPlaying?.isPlaying]);

  // Autocomplete suggestions for search box
  useEffect(() => {
    if (
      (tab !== 'music' && tab !== 'video') ||
      query.trim().length < 2 ||
      parseYouTubeInput(query).isUrl
    ) {
      setSuggestions([]);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      const s = await fetchSuggestions(query, ctrl.signal);
      setSuggestions(s);
    }, 220);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, tab]);

  const executeSearch = async (raw: string, mode: 'music' | 'video') => {
    const clean = raw.trim();
    if (!clean) return;

    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;

    setShowSuggestions(false);
    setSearching(true);
    setSearchError(null);
    setPreviewVideoId(null);

    try {
      // Also support pasting a direct YouTube / YT Music link right in the search box
      const parsed = parseYouTubeInput(clean);
      if (parsed.videoId) {
        const resolved = await resolveUrlOrQuery(clean, false);
        setResults(resolved.tracks.slice(0, 1));
        setLastSearched({ q: clean, mode });
      } else {
        const res = await searchTracks(clean, mode, ctrl.signal);
        setResults(res.results);
        setLastSearched({ q: clean, mode });
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setSearchError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const handleResolveLink = async () => {
    const clean = linkInput.trim();
    if (!clean) return;

    const parsed = parseYouTubeInput(clean);
    if (!parsed.videoId && parsed.playlistId) {
      setLinkError('Please paste a single song or video link (playlists are host-only).');
      return;
    }

    setLinkLoading(true);
    setLinkError(null);
    setLinkTrack(null);
    try {
      // Explicitly pass includePlaylist=false so phone link resolution adds only one track
      const res = await resolveUrlOrQuery(clean, false);
      if (res.tracks.length === 0) {
        setLinkError(
          res.warnings?.[0] || 'Could not find a playable YouTube / YT Music track at that link.'
        );
      } else {
        setLinkTrack(res.tracks[0]);
      }
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not resolve track link');
    } finally {
      setLinkLoading(false);
    }
  };

  const handleAddTrack = async (track: Track) => {
    if (!sessionId || !guestToken || !status?.active) {
      setStatusError('Session is inactive. Ask the host for a new QR code.');
      return;
    }

    setSubmittingId(track.videoId);
    try {
      const requestId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

      await enqueueRemoteTrack(sessionId, {
        guestToken,
        requestId,
        addedBy: guestName.trim() || undefined,
        track,
      });

      setJustAddedIds((prev) => new Set(prev).add(track.videoId));
      window.setTimeout(() => {
        setJustAddedIds((prev) => {
          const next = new Set(prev);
          next.delete(track.videoId);
          return next;
        });
      }, 2200);

      setAddedReceipts((prev) => [
        {
          requestId,
          videoId: track.videoId,
          title: track.title,
          artist: track.artist,
          addedAt: Date.now(),
        },
        ...prev,
      ]);
      showToast(`Added "${track.title}" to queue`);
      window.setTimeout(() => {
        void refreshGuestStatus();
      }, 900);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add song';
      if (err instanceof ApiRequestError && (err.status === 403 || err.status === 404 || err.status === 410)) {
        setStatusError(msg);
      } else {
        showToast(msg);
      }
    } finally {
      setSubmittingId(null);
    }
  };

  const isConnected = Boolean(status?.active && !statusError);

  const myRequestIds = useMemo(
    () =>
      new Set(
        addedReceipts
          .map((r) => r.requestId)
          .filter((id): id is string => Boolean(id))
      ),
    [addedReceipts]
  );

  const isMyQueueItem = useCallback(
    (item: RemoteQueuePreviewItem | undefined | null): boolean => {
      if (!item || !item.remoteRequestId) return false;
      return myRequestIds.has(item.remoteRequestId);
    },
    [myRequestIds]
  );

  const upNextEntries = useMemo(() => {
    const items = status?.upNext ?? [];
    const nowPlaying = status?.nowPlaying;
    let cumulativeSeconds: number | null = null;
    if (nowPlaying && nowPlaying.durationSeconds > 0) {
      const driftSeconds =
        nowPlaying.isPlaying && status?.updatedAt
          ? Math.max(0, Math.floor((localNowMs - status.updatedAt) / 1000))
          : 0;
      const elapsed = Math.min(
        nowPlaying.durationSeconds,
        (nowPlaying.elapsedSeconds ?? 0) + driftSeconds
      );
      cumulativeSeconds = Math.max(0, nowPlaying.durationSeconds - elapsed);
    } else if (!nowPlaying && items.length > 0) {
      cumulativeSeconds = 0;
    }

    return items.map((item, idx) => {
      const waitSeconds = cumulativeSeconds;
      if (cumulativeSeconds !== null) {
        cumulativeSeconds =
          item.durationSeconds > 0 ? cumulativeSeconds + item.durationSeconds : null;
      }
      return {
        item,
        position: idx + 1,
        waitSeconds,
        isMine: isMyQueueItem(item),
      };
    });
  }, [status, localNowMs, isMyQueueItem]);

  const myPlayingNow = isMyQueueItem(status?.nowPlaying);
  const myUpcomingEntries = upNextEntries.filter((e) => e.isMine);
  const firstMyUpcoming = myUpcomingEntries[0] ?? null;

  const isAutocompleteEligible = tab === 'music' || tab === 'video';

  return (
    <div className="min-h-[100dvh] bg-[#09090f] text-zinc-100 flex flex-col">
      {/* Sticky Mobile Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0d0d16]/95 backdrop-blur-md px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center shrink-0">
              <Music className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-white leading-tight">
                musique
              </div>
              <div className="text-[11px] text-zinc-400 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>Add-only phone guest</span>
              </div>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border ${
              isConnected
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                : 'bg-rose-500/15 border-rose-500/30 text-rose-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
              }`}
            />
            <span>{statusLoading ? 'Connecting...' : isConnected ? 'Connected' : 'Disconnected'}</span>
          </span>
        </div>

        {/* Read-only Now Playing + Next Up banner */}
        {isConnected && (status?.nowPlaying || status?.nowPlayingTitle || upNextEntries.length > 0) && (
          <button
            type="button"
            onClick={() => {
              setPreviewVideoId(null);
              setTab('queue');
            }}
            className="w-full text-left rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.08] px-3 py-2 space-y-1 transition cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs">
              <Disc3
                className={`w-3.5 h-3.5 text-rose-400 shrink-0 ${
                  status?.nowPlaying?.isPlaying !== false
                    ? 'animate-spin [animation-duration:6s]'
                    : ''
                }`}
              />
              <div className="min-w-0 flex-1 truncate">
                <span className="text-zinc-400">
                  {status?.nowPlaying?.isPlaying === false ? 'Paused: ' : 'Playing: '}
                </span>
                <span className="font-medium text-white">
                  {status?.nowPlaying?.title || status?.nowPlayingTitle || 'Queue ready'}
                </span>
                {(status?.nowPlaying?.artist || status?.nowPlayingArtist) && (
                  <span className="text-zinc-400">
                    {' '}
                    — {status?.nowPlaying?.artist || status?.nowPlayingArtist}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-rose-300 font-medium shrink-0">
                Queue ({upNextEntries.length}) →
              </span>
            </div>

            {myPlayingNow ? (
              <div className="text-[11px] font-medium text-emerald-300 truncate">
                ★ Your requested song is playing now!
              </div>
            ) : firstMyUpcoming ? (
              <div className="text-[11px] font-medium text-emerald-300 truncate">
                ★ Your song "{firstMyUpcoming.item.title}" is #{firstMyUpcoming.position} next
                {firstMyUpcoming.waitSeconds !== null
                  ? ` (${formatWaitEta(firstMyUpcoming.waitSeconds)})`
                  : ''}
              </div>
            ) : upNextEntries.length > 0 ? (
              <div className="text-[11px] text-zinc-400 truncate">
                Up next: <span className="text-zinc-200">{upNextEntries[0].item.title}</span>
              </div>
            ) : null}
          </button>
        )}

        {/* Mode Tabs: YT Music / YouTube / Link / Queue */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-black/50 border border-white/[0.08]">
          <button
            type="button"
            onClick={() => {
              setTab('music');
              setPreviewVideoId(null);
              if (query.trim() && lastSearched && lastSearched.mode !== 'music') {
                void executeSearch(query, 'music');
              }
            }}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
              tab === 'music' ? 'bg-rose-500 text-white shadow' : 'text-zinc-400'
            }`}
          >
            <Music2 className="w-3.5 h-3.5 shrink-0" />
            <span>Music</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('video');
              setPreviewVideoId(null);
              if (query.trim() && lastSearched && lastSearched.mode !== 'video') {
                void executeSearch(query, 'video');
              }
            }}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
              tab === 'video' ? 'bg-rose-500 text-white shadow' : 'text-zinc-400'
            }`}
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            <span>Video</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('link');
              setPreviewVideoId(null);
            }}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
              tab === 'link' ? 'bg-rose-500 text-white shadow' : 'text-zinc-400'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>Link</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('queue');
              setPreviewVideoId(null);
            }}
            className={`relative flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
              tab === 'queue' ? 'bg-rose-500 text-white shadow' : 'text-zinc-400'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5 shrink-0" />
            <span>
              Queue{upNextEntries.length > 0 ? ` (${upNextEntries.length})` : ''}
            </span>
            {(myPlayingNow || myUpcomingEntries.length > 0) && tab !== 'queue' && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            )}
          </button>
        </div>

        {/* Search bar (for YT Music & YouTube tabs) */}
        {isAutocompleteEligible && (
          <div className="relative">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (tab === 'music' || tab === 'video') {
                  void executeSearch(query, tab);
                }
              }}
              className="flex items-center gap-2 rounded-xl bg-white/[0.06] border border-white/15 focus-within:border-rose-400/60 px-3 py-2"
            >
              <Search className="w-4 h-4 text-zinc-400 shrink-0" />
              <input
                type="text"
                value={query}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 160)}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (!val.trim()) {
                    searchAbortRef.current?.abort();
                    setResults([]);
                    setLastSearched(null);
                    setSearchError(null);
                    setPreviewVideoId(null);
                    setSuggestions([]);
                  } else {
                    setShowSuggestions(true);
                  }
                }}
                placeholder={
                  tab === 'music'
                    ? 'Search YT Music or paste song link...'
                    : 'Search YouTube or paste video link...'
                }
                className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
              {(query || results.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    searchAbortRef.current?.abort();
                    setQuery('');
                    setResults([]);
                    setLastSearched(null);
                    setSearchError(null);
                    setPreviewVideoId(null);
                    setSuggestions([]);
                  }}
                  aria-label="Clear search"
                  className="text-zinc-400 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={searching || !query.trim() || !isConnected}
                className="rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white shrink-0 cursor-pointer"
              >
                {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
              </button>
            </form>

            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl border border-white/10 bg-[#151520] shadow-2xl overflow-hidden py-1">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onMouseDown={() => {
                      setQuery(s);
                      if (tab === 'music' || tab === 'video') {
                        void executeSearch(s, tab);
                      }
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="truncate">{s}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 py-4 space-y-4 max-w-xl w-full mx-auto">
        {statusError && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 p-3.5 text-xs text-rose-200">
            {statusError}
          </div>
        )}

        {/* Optional Guest Name */}
        {tab !== 'queue' && (
          <div className="flex items-center gap-2 rounded-xl bg-white/[0.03] border border-white/[0.08] px-3 py-2">
            <User className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <input
              type="text"
              maxLength={32}
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Your name (optional, shown when you add a song)"
              className="w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
            />
          </div>
        )}

        {tab === 'queue' ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center gap-2 text-xs text-zinc-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Live queue (view-only) — see what is up next and when your songs play.
              </span>
            </div>

            {status?.repeatMode && status.repeatMode !== 'off' && (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                {status.repeatMode === 'one'
                  ? 'Host has Repeat Current Song on — queue waits until repeat is turned off.'
                  : 'Host has Repeat Queue on — upcoming songs loop in order.'}
              </div>
            )}

            {/* Your song(s) highlight */}
            {(myPlayingNow || myUpcomingEntries.length > 0) && (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  Your Song Timing
                </div>
                {myPlayingNow && status?.nowPlaying && (
                  <div className="flex items-center justify-between gap-2 text-xs bg-black/35 rounded-lg px-2.5 py-2">
                    <span className="truncate font-medium text-white">
                      {status.nowPlaying.title}
                    </span>
                    <span className="shrink-0 rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                      Playing now
                    </span>
                  </div>
                )}
                {myUpcomingEntries.map((entry) => (
                  <div
                    key={entry.item.queueItemId}
                    className="flex items-center justify-between gap-2 text-xs bg-black/35 rounded-lg px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-white">
                        {entry.item.title}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {entry.item.artist}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                      {entry.position === 1 ? 'Playing next' : `#${entry.position} in line`}
                      {entry.waitSeconds !== null
                        ? ` • ${formatWaitEta(entry.waitSeconds)}`
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Now Playing */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Now Playing
              </div>
              {status?.nowPlaying ? (
                <div
                  className={`flex items-center gap-3 rounded-xl border p-2.5 ${
                    myPlayingNow
                      ? 'bg-emerald-500/10 border-emerald-400/35'
                      : 'bg-white/[0.04] border-white/10'
                  }`}
                >
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                    <TrackThumbnail
                      videoId={status.nowPlaying.videoId}
                      src={status.nowPlaying.thumbnailUrl}
                      alt={status.nowPlaying.title}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-medium text-white truncate">
                        {status.nowPlaying.title}
                      </span>
                      {myPlayingNow && (
                        <span className="shrink-0 rounded-full bg-emerald-500/20 border border-emerald-400/35 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                          Yours
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      {status.nowPlaying.artist}
                      {status.nowPlaying.durationText !== '0:00'
                        ? ` • ${status.nowPlaying.durationText}`
                        : ''}
                      {status.nowPlaying.addedBy ? ` • Added by ${status.nowPlaying.addedBy}` : ''}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-4 text-center text-xs text-zinc-500">
                  Nothing playing on Musique right now.
                </div>
              )}
            </div>

            {/* Up Next Queue */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Up Next ({upNextEntries.length})
                </span>
                {typeof status?.queueLength === 'number' && status.queueLength > 0 && (
                  <span className="text-[11px] text-zinc-500">
                    {status.queueLength} total in queue
                  </span>
                )}
              </div>

              {upNextEntries.length === 0 ? (
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-6 text-center space-y-2">
                  <ListMusic className="w-7 h-7 text-zinc-600 mx-auto" />
                  <p className="text-xs text-zinc-400">
                    No upcoming songs after this track. Add a song from Music, Video, or Link!
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {upNextEntries.map(({ item, position, waitSeconds, isMine }) => (
                    <div
                      key={`${item.queueItemId}-${position}`}
                      className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition ${
                        isMine
                          ? 'bg-emerald-500/10 border-emerald-400/35'
                          : 'bg-white/[0.04] border-white/[0.08]'
                      }`}
                    >
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 ${
                          position === 1
                            ? 'bg-rose-500/20 text-rose-200 border border-rose-400/30'
                            : isMine
                              ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                              : 'bg-black/40 text-zinc-400'
                        }`}
                      >
                        {position === 1 ? '1' : position}
                      </div>

                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                        <TrackThumbnail
                          videoId={item.videoId}
                          src={item.thumbnailUrl}
                          alt={item.title}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-medium text-white truncate">
                            {item.title}
                          </span>
                          {isMine && (
                            <span className="shrink-0 rounded-full bg-emerald-500/20 border border-emerald-400/35 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                              Your song
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {item.artist}
                          {item.durationText !== '0:00' ? ` • ${item.durationText}` : ''}
                          {item.addedBy ? ` • by ${item.addedBy}` : ''}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div
                          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                            position === 1
                              ? 'text-rose-200'
                              : isMine
                                ? 'text-emerald-200'
                                : 'text-zinc-400'
                          }`}
                        >
                          <Clock3 className="w-3 h-3 shrink-0" />
                          <span>
                            {position === 1
                              ? 'Next'
                              : waitSeconds !== null
                                ? formatWaitEta(waitSeconds)
                                : `#${position}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === 'link' ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Sparkles className="w-3.5 h-3.5 text-rose-400" />
                <span>Paste YouTube or YT Music Song Link</span>
              </div>
              <input
                type="url"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="https://music.youtube.com/watch?v=... or https://youtu.be/..."
                className="w-full rounded-xl bg-black/50 border border-white/15 focus:border-rose-400/50 px-3 py-2.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={linkLoading || !linkInput.trim() || !isConnected}
                onClick={() => void handleResolveLink()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-40 py-2.5 text-xs font-semibold text-white transition cursor-pointer"
              >
                {linkLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Finding song...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    <span>Find Song from Link</span>
                  </>
                )}
              </button>
            </div>

            {linkError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                {linkError}
              </div>
            )}

            {linkTrack && (
              <PhoneTrackCard
                track={linkTrack}
                disabled={!isConnected || submittingId === linkTrack.videoId}
                added={justAddedIds.has(linkTrack.videoId)}
                loading={submittingId === linkTrack.videoId}
                onAdd={() => void handleAddTrack(linkTrack)}
              />
            )}
          </div>
        ) : (
          <>
            {searchError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                {searchError}
              </div>
            )}

            {searching && (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-16 rounded-xl bg-white/[0.04] animate-pulse" />
                ))}
              </div>
            )}

            {!searching && results.length === 0 && !searchError && (
              <div className="py-10 text-center space-y-2">
                <Music2 className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-xs text-zinc-400">
                  Search {tab === 'music' ? 'YT Music' : 'YouTube'} above to add songs to the queue.
                </p>
              </div>
            )}

            {!searching && results.length > 0 && (
              <div className="space-y-2">
                {results.map((track) => (
                  <PhoneTrackCard
                    key={track.videoId}
                    track={track}
                    disabled={!isConnected || submittingId === track.videoId}
                    added={justAddedIds.has(track.videoId)}
                    loading={submittingId === track.videoId}
                    canPreview={tab === 'video'}
                    isPreviewing={tab === 'video' && previewVideoId === track.videoId}
                    onTogglePreview={() =>
                      setPreviewVideoId((cur) => (cur === track.videoId ? null : track.videoId))
                    }
                    onAdd={() => void handleAddTrack(track)}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {/* Read-only receipt history of songs added from this phone */}
        {addedReceipts.length > 0 && tab !== 'queue' && (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Added From This Phone ({addedReceipts.length})
              </div>
              <button
                type="button"
                onClick={() => setTab('queue')}
                className="text-[11px] font-medium text-rose-300 hover:text-rose-200 cursor-pointer"
              >
                Open Queue →
              </button>
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {addedReceipts.map((r, i) => {
                const isNow = Boolean(
                  r.requestId && status?.nowPlaying?.remoteRequestId === r.requestId
                );
                const matchEntry = r.requestId
                  ? upNextEntries.find((e) => e.item.remoteRequestId === r.requestId)
                  : undefined;
                const statusBadge = isNow
                  ? 'Playing now'
                  : matchEntry
                    ? matchEntry.position === 1
                      ? 'Next up'
                      : `#${matchEntry.position}${
                          matchEntry.waitSeconds !== null
                            ? ` • ${formatWaitEta(matchEntry.waitSeconds)}`
                            : ''
                        }`
                    : 'Queued ✓';

                return (
                  <button
                    key={`${r.videoId}-${r.addedAt}-${i}`}
                    type="button"
                    onClick={() => setTab('queue')}
                    className="w-full text-left text-xs text-zinc-300 flex items-center justify-between gap-2 bg-black/30 hover:bg-black/50 rounded-lg px-2.5 py-1.5 transition cursor-pointer"
                  >
                    <span className="truncate font-medium">{r.title}</span>
                    <span className="text-[11px] text-emerald-300 shrink-0 font-medium">
                      {statusBadge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-full bg-emerald-600 text-white px-4 py-2 text-xs font-semibold shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}

function PhoneTrackCard({
  track,
  disabled,
  added,
  loading,
  canPreview = false,
  isPreviewing = false,
  onTogglePreview,
  onAdd,
}: {
  track: Track;
  disabled: boolean;
  added: boolean;
  loading: boolean;
  canPreview?: boolean;
  isPreviewing?: boolean;
  onTogglePreview?: () => void;
  onAdd: () => void;
}) {
  return (
    <div>
      <div
        className={`flex items-center gap-3 rounded-xl border p-2.5 transition ${
          isPreviewing
            ? 'bg-amber-500/10 border-amber-400/35'
            : 'bg-white/[0.04] border-white/[0.08]'
        }`}
      >
        <div className="w-12 h-12 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
          <TrackThumbnail
            videoId={track.videoId}
            src={track.thumbnailUrl}
            alt={track.title}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white truncate">{track.title}</div>
          <div className="text-xs text-zinc-400 truncate">
            {track.artist}
            {track.durationText !== '0:00' ? ` • ${track.durationText}` : ''}
          </div>
        </div>
        {canPreview && onTogglePreview && (
          <button
            type="button"
            onClick={onTogglePreview}
            aria-label={isPreviewing ? 'Close silent preview' : 'Preview video without sound'}
            title={isPreviewing ? 'Close silent preview' : 'Preview video without sound'}
            className={`inline-flex items-center justify-center rounded-xl border p-2 transition shrink-0 cursor-pointer ${
              isPreviewing
                ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-zinc-300'
            }`}
          >
            {isPreviewing ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onAdd}
          className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold transition shrink-0 cursor-pointer disabled:opacity-50 ${
            added
              ? 'bg-emerald-500 text-white'
              : 'bg-rose-500 hover:bg-rose-400 text-white'
          }`}
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : added ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Added</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </>
          )}
        </button>
      </div>

      {canPreview && isPreviewing && onTogglePreview && (
        <MutedVideoPreview
          videoId={track.videoId}
          title={track.title}
          onClose={onTogglePreview}
        />
      )}
    </div>
  );
}
