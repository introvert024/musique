import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  Film,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  Music2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  GoogleUserProfile,
  RecommendationsResponse,
  Track,
} from '../../shared/types.js';
import {
  fetchSuggestions,
  resolveBatchLines,
  resolveUrlOrQuery,
  searchTracks,
} from '../utils/api.js';
import { PlaylistsBrowser } from './PlaylistsBrowser.js';
import { TrackResultRow } from './TrackResultRow.js';

interface SearchPaneProps {
  recentSearches: string[];
  googleUser: GoogleUserProfile | null;
  googleClientId: string;
  recommendations: Track[];
  recommendationReason: RecommendationsResponse['reason'] | null;
  recommendationsLoading: boolean;
  syncingYouTube?: boolean;
  onRefreshRecommendations: () => void;
  onSyncYouTubeRecommendations: () => void;
  onOpenGoogleAuth: () => void;
  onGoogleSignedIn: (user: GoogleUserProfile) => void;
  onRecordSearch: (query: string) => void;
  onPlayNow: (track: Track) => void;
  onPlayNext: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track[]) => void;
  onCreateQueueFromTracks: (name: string, tracks: Track[]) => void;
}

type SearchTab = 'music' | 'video' | 'playlists' | 'paste';

const STARTER_QUERIES = [
  'Daft Punk',
  'Nujabes',
  'Tame Impala',
  'Fred again',
  'Khruangbin',
  'Lofi Hip Hop',
];

export function SearchPane({
  recentSearches,
  googleUser,
  googleClientId,
  recommendations,
  recommendationReason,
  recommendationsLoading,
  syncingYouTube = false,
  onRefreshRecommendations,
  onSyncYouTubeRecommendations,
  onOpenGoogleAuth,
  onGoogleSignedIn,
  onRecordSearch,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onCreateQueueFromTracks,
}: SearchPaneProps) {
  const [tab, setTab] = useState<SearchTab>('music');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSearched, setLastSearched] = useState<{ q: string; mode: 'music' | 'video' } | null>(
    null
  );

  // Multi-select & silent video preview state
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);

  // Paste URL / Batch state
  const [pasteInput, setPasteInput] = useState('');
  const [pasteLoading, setPasteLoading] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pasteStatus, setPasteStatus] = useState<string | null>(null);
  const [resolvedPreview, setResolvedPreview] = useState<{
    tracks: Track[];
    label: string;
  } | null>(null);

  const searchAbortRef = useRef<AbortController | null>(null);

  // Debounced search autocomplete suggestions
  useEffect(() => {
    if ((tab !== 'music' && tab !== 'video') || query.trim().length < 2) {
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

  const executeSearch = async (searchQuery: string, searchMode: 'music' | 'video') => {
    const clean = searchQuery.trim();
    if (!clean) return;

    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;

    setShowSuggestions(false);
    setLoading(true);
    setError(null);
    setSelectedIds(new Set());
    setPreviewVideoId(null);

    try {
      const data = await searchTracks(clean, searchMode, ctrl.signal);
      setResults(data.results);
      setLastSearched({ q: clean, mode: searchMode });
      onRecordSearch(clean);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setLoading(false);
    }
  };

  // Re-run search automatically if user switches between Songs / Videos tab after searching
  const handleTabSwitch = (nextTab: SearchTab) => {
    setTab(nextTab);
    setMultiSelect(false);
    setSelectedIds(new Set());
    setPreviewVideoId(null);
    if (
      (nextTab === 'music' || nextTab === 'video') &&
      query.trim() &&
      lastSearched &&
      lastSearched.mode !== nextTab
    ) {
      void executeSearch(query, nextTab);
    }
  };

  const toggleSelectTrack = (videoId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  };

  const handlePlaylistTracksChange = useCallback((tracks: Track[]) => {
    setPlaylistTracks(tracks);
    if (tracks.length === 0) {
      setMultiSelect(false);
      setSelectedIds(new Set());
    }
  }, []);

  const activeTrackPool =
    tab === 'playlists'
      ? playlistTracks
      : results.length > 0
        ? results
        : recommendations;
  const canMultiSelect =
    (tab === 'music' || tab === 'video' || tab === 'playlists') &&
    activeTrackPool.length > 0;
  const selectedTracks = activeTrackPool.filter((r) => selectedIds.has(r.videoId));

  const handleResolvePaste = async () => {
    const lines = pasteInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    setPasteLoading(true);
    setPasteError(null);
    setPasteStatus(null);
    setResolvedPreview(null);

    try {
      if (lines.length === 1) {
        const res = await resolveUrlOrQuery(lines[0], true);
        if (res.tracks.length === 0) {
          setPasteError(res.warnings?.[0] || 'No track or playlist found for that input.');
        } else {
          setResolvedPreview({
            tracks: res.tracks,
            label: res.playlistTitle || `${res.tracks.length} resolved track`,
          });
          setPasteStatus(
            res.playlistTitle
              ? `Loaded ${res.tracks.length} tracks from "${res.playlistTitle}"`
              : `Found "${res.tracks[0].title}"`
          );
        }
      } else {
        const res = await resolveBatchLines(lines);
        if (res.tracks.length === 0) {
          setPasteError('Could not resolve any tracks from those lines.');
        } else {
          setResolvedPreview({
            tracks: res.tracks,
            label: `Batch (${res.tracks.length} tracks)`,
          });
          setPasteStatus(
            `Resolved ${res.tracks.length} of ${lines.length} lines.${
              res.warnings?.length ? ` (${res.warnings.length} skipped)` : ''
            }`
          );
        }
      }
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : 'Could not resolve input');
    } finally {
      setPasteLoading(false);
    }
  };

  return (
    <section className="flex flex-col h-full min-h-0 bg-[#0d0d14]/90 border-r border-white/[0.07]">
      {/* Header & Mode Switcher */}
      <div className="px-4 pt-3.5 pb-3 border-b border-white/[0.07] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-bold tracking-wide uppercase text-zinc-200 flex items-center gap-2">
              <Search className="w-4 h-4 text-rose-400" />
              Song Search
            </h2>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Pick exact tracks — nothing is ever auto-queued
            </p>
          </div>
          {canMultiSelect && (
            <button
              type="button"
              onClick={() => {
                setMultiSelect((m) => !m);
                setSelectedIds(new Set());
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
                multiSelect
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{multiSelect ? 'Done' : 'Select'}</span>
            </button>
          )}
        </div>

        {/* Search Tabs */}
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
          <button
            type="button"
            onClick={() => handleTabSwitch('music')}
            className={`flex-1 min-w-[74px] flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
              tab === 'music'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Music2 className="w-3.5 h-3.5 shrink-0" />
            <span>YT Music</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('video')}
            className={`flex-1 min-w-[74px] flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
              tab === 'video'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            <span>YT Videos</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('playlists')}
            className={`flex-1 min-w-[74px] flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
              tab === 'playlists'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5 shrink-0" />
            <span>Playlists</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('paste')}
            className={`flex-1 min-w-[74px] flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
              tab === 'paste'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>Link / Batch</span>
          </button>
        </div>

        {/* Search Input (for Music & Video tabs) */}
        {(tab === 'music' || tab === 'video') && (
          <div className="relative">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeSearch(query, tab);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-white/[0.05] focus-within:bg-white/[0.08] border border-white/10 focus-within:border-rose-400/50 px-3 py-2 transition"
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
                    setError(null);
                    setPreviewVideoId(null);
                    setSelectedIds(new Set());
                    setSuggestions([]);
                  } else {
                    setShowSuggestions(true);
                  }
                }}
                placeholder={
                  tab === 'music'
                    ? 'Search songs, artists, albums...'
                    : 'Search YouTube music videos...'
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
                    setError(null);
                    setPreviewVideoId(null);
                    setSelectedIds(new Set());
                    setSuggestions([]);
                  }}
                  aria-label="Clear search"
                  className="text-zinc-400 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white transition shrink-0 cursor-pointer"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
              </button>
            </form>

            {/* Autocomplete Suggestions Dropdown */}
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl border border-white/10 bg-[#15151f] shadow-2xl overflow-hidden py-1">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onMouseDown={() => {
                      setQuery(s);
                      void executeSearch(s, tab);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.07] flex items-center gap-2 cursor-pointer"
                  >
                    <Search className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span className="truncate">{s}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Content Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
        {tab === 'playlists' ? (
          <PlaylistsBrowser
            googleUser={googleUser}
            googleClientId={googleClientId}
            multiSelect={multiSelect}
            selectedIds={selectedIds}
            onToggleSelectTrack={toggleSelectTrack}
            onActiveTracksChange={handlePlaylistTracksChange}
            onOpenGoogleAuth={onOpenGoogleAuth}
            onGoogleSignedIn={onGoogleSignedIn}
            onPlayNow={onPlayNow}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
            onCreateQueueFromTracks={onCreateQueueFromTracks}
          />
        ) : tab === 'paste' ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                <Sparkles className="w-3.5 h-3.5 text-rose-400" />
                <span>Paste YouTube / YT Music Links or Song List</span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Paste a single track URL, a YouTube playlist URL (<code className="text-zinc-300">list=...</code>), or multiple lines (URLs or <code className="text-zinc-300">Artist - Title</code>) to build a custom queue in one step.
              </p>
              <textarea
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                rows={5}
                placeholder={`https://music.youtube.com/watch?v=...\nhttps://youtu.be/...\nDaft Punk - Instant Crush\nNujabes - Feather`}
                className="w-full rounded-xl bg-black/50 border border-white/10 focus:border-rose-400/50 p-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-y font-mono"
              />
              <button
                type="button"
                disabled={pasteLoading || !pasteInput.trim()}
                onClick={() => void handleResolvePaste()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-40 py-2 text-xs font-semibold text-white transition cursor-pointer"
              >
                {pasteLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Resolving tracks...</span>
                  </>
                ) : (
                  <>
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>Resolve & Preview</span>
                  </>
                )}
              </button>
            </div>

            {pasteError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {pasteError}
              </div>
            )}

            {pasteStatus && (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                {pasteStatus}
              </div>
            )}

            {resolvedPreview && resolvedPreview.tracks.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onAddToQueue(resolvedPreview.tracks)}
                    className="flex-1 rounded-lg bg-rose-500 hover:bg-rose-400 px-2.5 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                  >
                    + Add All ({resolvedPreview.tracks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayNext(resolvedPreview.tracks)}
                    className="rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition cursor-pointer"
                  >
                    Play Next
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCreateQueueFromTracks(
                        resolvedPreview.label,
                        resolvedPreview.tracks
                      )
                    }
                    className="rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition cursor-pointer"
                  >
                    New Queue
                  </button>
                </div>

                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {resolvedPreview.tracks.map((t, idx) => (
                    <div
                      key={`${t.videoId}-${idx}`}
                      className="flex items-center gap-2.5 rounded-lg bg-black/30 p-1.5 text-xs"
                    >
                      <img
                        src={t.thumbnailUrl}
                        alt=""
                        className="w-9 h-9 rounded object-cover shrink-0 bg-zinc-800"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-zinc-100">
                          {t.title}
                        </div>
                        <div className="truncate text-[11px] text-zinc-400">
                          {t.artist} {t.durationText !== '0:00' ? `• ${t.durationText}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {error && (
              <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {error}
              </div>
            )}

            {/* Empty / Starter state */}
            {!loading && results.length === 0 && (
              <div className="py-6 px-2 space-y-5">
                {recentSearches.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                      Recent Searches
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {recentSearches.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => {
                            setQuery(item);
                            void executeSearch(item, tab);
                          }}
                          className="rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 px-2.5 py-1 text-xs text-zinc-300 transition cursor-pointer"
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Personalized YouTube recommendations below Recent Searches */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Recommended For You
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {recommendationReason === 'account-likes'
                          ? googleUser
                            ? `Based on ${googleUser.name.split(' ')[0]}'s YouTube likes & library`
                            : 'Based on your YouTube likes & library'
                          : recommendationReason === 'account-activity'
                            ? 'Based on your mixes, plays & recent searches'
                            : 'Suggested from YouTube Music'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!googleUser ? (
                        <button
                          type="button"
                          onClick={onOpenGoogleAuth}
                          className="rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 px-2 py-1 text-[11px] text-zinc-300 transition cursor-pointer"
                        >
                          Connect YouTube
                        </button>
                      ) : recommendationReason !== 'account-likes' ? (
                        <button
                          type="button"
                          disabled={syncingYouTube}
                          onClick={onSyncYouTubeRecommendations}
                          className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 px-2 py-1 text-[11px] text-rose-200 disabled:opacity-50 transition cursor-pointer"
                        >
                          {syncingYouTube ? 'Syncing...' : 'Sync YT Account'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={onRefreshRecommendations}
                        disabled={recommendationsLoading}
                        title="Refresh recommendations"
                        aria-label="Refresh recommendations"
                        className="inline-flex items-center justify-center rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 p-1.5 text-zinc-300 disabled:opacity-50 transition cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            recommendationsLoading ? 'animate-spin' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {recommendationsLoading && recommendations.length === 0 ? (
                    <div className="space-y-1.5">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-14 rounded-xl bg-white/[0.04] animate-pulse"
                        />
                      ))}
                    </div>
                  ) : recommendations.length > 0 ? (
                    <div className="space-y-1.5">
                      {recommendations.map((track) => (
                        <TrackResultRow
                          key={`rec-${track.videoId}`}
                          track={track}
                          multiSelect={multiSelect}
                          isSelected={selectedIds.has(track.videoId)}
                          canPreview={tab === 'video'}
                          isPreviewing={tab === 'video' && previewVideoId === track.videoId}
                          onToggleSelect={toggleSelectTrack}
                          onTogglePreview={(t) =>
                            setPreviewVideoId((cur) => (cur === t.videoId ? null : t.videoId))
                          }
                          onPlayNow={(t) => {
                            setPreviewVideoId(null);
                            onPlayNow(t);
                          }}
                          onPlayNext={onPlayNext}
                          onAddToQueue={onAddToQueue}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 py-2">
                      Play a track or click refresh to load personalized YouTube suggestions.
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                    Quick Start Ideas
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_QUERIES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => {
                          setQuery(item);
                          void executeSearch(item, tab);
                        }}
                        className="rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 px-2.5 py-1 text-xs text-rose-200 transition cursor-pointer"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Loading skeleton */}
            {loading && (
              <div className="space-y-2 py-2">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-14 rounded-xl bg-white/[0.04] animate-pulse"
                  />
                ))}
              </div>
            )}

            {/* Search results */}
            {!loading && results.length > 0 && (
              <div className="space-y-1.5">
                {results.map((track) => (
                  <TrackResultRow
                    key={track.videoId}
                    track={track}
                    multiSelect={multiSelect}
                    isSelected={selectedIds.has(track.videoId)}
                    canPreview={tab === 'video'}
                    isPreviewing={tab === 'video' && previewVideoId === track.videoId}
                    onToggleSelect={toggleSelectTrack}
                    onTogglePreview={(t) =>
                      setPreviewVideoId((cur) => (cur === t.videoId ? null : t.videoId))
                    }
                    onPlayNow={(t) => {
                      setPreviewVideoId(null);
                      onPlayNow(t);
                    }}
                    onPlayNext={onPlayNext}
                    onAddToQueue={onAddToQueue}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Multi-select batch action bar */}
      {multiSelect && selectedTracks.length > 0 && (
        <div className="p-3 border-t border-white/10 bg-[#14141f] flex flex-wrap items-center gap-1.5 shrink-0">
          <span className="text-xs font-medium text-zinc-300 mr-auto">
            {selectedTracks.length} selected
          </span>
          <button
            type="button"
            onClick={() => {
              onPlayNext(selectedTracks);
              setMultiSelect(false);
              setSelectedIds(new Set());
            }}
            className="rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            Play Next
          </button>
          <button
            type="button"
            onClick={() => {
              onAddToQueue(selectedTracks);
              setMultiSelect(false);
              setSelectedIds(new Set());
            }}
            className="rounded-lg bg-rose-500 hover:bg-rose-400 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            + Queue
          </button>
          <button
            type="button"
            onClick={() => {
              onCreateQueueFromTracks(
                `Custom Mix (${selectedTracks.length})`,
                selectedTracks
              );
              setMultiSelect(false);
              setSelectedIds(new Set());
            }}
            className="rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 px-2.5 py-1.5 text-xs font-medium text-emerald-200 cursor-pointer"
          >
            New Queue
          </button>
        </div>
      )}
    </section>
  );
}
