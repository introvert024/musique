import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Film,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import { findActiveLyricIndex } from '../../shared/lyrics.js';
import type { LyricsResponse, MediaViewMode, Track } from '../../shared/types.js';
import { formatDuration } from '../../shared/url.js';

interface LyricsStageViewProps {
  track: Track;
  lyrics: LyricsResponse | null;
  loading: boolean;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  compact?: boolean;
  pure?: boolean;
  onSeek?: (seconds: number) => void;
  onSwitchMediaView?: (mode: MediaViewMode) => void;
}

function LiveEqualizerBars({
  playing,
  size = 'sm',
}: {
  playing: boolean;
  size?: 'sm' | 'md';
}) {
  const heightClass = size === 'md' ? 'h-4' : 'h-3';
  const barWidth = size === 'md' ? 'w-[3px]' : 'w-[2px]';
  return (
    <span
      className={`inline-flex items-end gap-[2px] ${heightClass}`}
      aria-hidden="true"
    >
      <span
        className={`${barWidth} h-full rounded-full bg-rose-400 origin-bottom ${
          playing ? 'eq-bar-1' : 'scale-y-[0.3] opacity-55'
        }`}
      />
      <span
        className={`${barWidth} h-full rounded-full bg-amber-300 origin-bottom ${
          playing ? 'eq-bar-2' : 'scale-y-[0.45] opacity-55'
        }`}
      />
      <span
        className={`${barWidth} h-full rounded-full bg-rose-300 origin-bottom ${
          playing ? 'eq-bar-3' : 'scale-y-[0.25] opacity-55'
        }`}
      />
      <span
        className={`${barWidth} h-full rounded-full bg-sky-300 origin-bottom ${
          playing ? 'eq-bar-4' : 'scale-y-[0.4] opacity-55'
        }`}
      />
    </span>
  );
}

export function LyricsStageView({
  track,
  lyrics,
  loading,
  currentTime,
  duration,
  isPlaying,
  compact = false,
  pure = false,
  onSeek,
  onSwitchMediaView,
}: LyricsStageViewProps) {
  const effectiveDuration = duration || track.durationSeconds || 0;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Record<number, HTMLElement | null>>({});
  const scrollAnimRef = useRef<number | null>(null);
  const lastTrackIdRef = useRef<string>(track.videoId);
  const manualScrollUntilRef = useRef<number>(0);

  const lines = lyrics?.lines ?? [];
  const synced = Boolean(lyrics?.synced);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(lines, currentTime, synced, effectiveDuration),
    [lines, currentTime, synced, effectiveDuration]
  );

  // Smooth cubic-eased container scroll with zero layout shift snapping
  useEffect(() => {
    const container = scrollContainerRef.current;
    const activeEl = activeIdx >= 0 ? lineRefs.current[activeIdx] : null;
    if (!container || !activeEl) return;

    const isNewTrack = lastTrackIdRef.current !== track.videoId;
    lastTrackIdRef.current = track.videoId;

    // Respect recent manual scroll unless user changed track
    if (!isNewTrack && Date.now() < manualScrollUntilRef.current) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    const startScroll = container.scrollTop;
    const targetScroll = Math.max(
      0,
      startScroll +
        (elRect.top - containerRect.top) -
        container.clientHeight / 2 +
        elRect.height / 2
    );

    if (scrollAnimRef.current !== null) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }

    if (isNewTrack || Math.abs(targetScroll - startScroll) < 2) {
      container.scrollTop = targetScroll;
      return;
    }

    const durationMs = 540;
    const startTime = performance.now();
    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      container.scrollTop = startScroll + (targetScroll - startScroll) * eased;
      if (t < 1) {
        scrollAnimRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimRef.current = null;
      }
    };

    scrollAnimRef.current = requestAnimationFrame(step);

    return () => {
      if (scrollAnimRef.current !== null) {
        cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }
    };
  }, [activeIdx, lines.length, track.videoId]);

  const fallbackImgUrl = `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;
  const [artSrc, setArtSrc] = useState<string>(track.artworkUrl || track.thumbnailUrl || fallbackImgUrl);
  useEffect(() => {
    setArtSrc(track.artworkUrl || track.thumbnailUrl || fallbackImgUrl);
  }, [track.artworkUrl, track.thumbnailUrl, fallbackImgUrl]);

  const bgArt = artSrc;
  const handleArtError = () => {
    if (artSrc !== track.thumbnailUrl && track.thumbnailUrl) {
      setArtSrc(track.thumbnailUrl);
    } else if (artSrc !== fallbackImgUrl) {
      setArtSrc(fallbackImgUrl);
    }
  };
  const progressPct =
    effectiveDuration > 0
      ? Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100))
      : 0;

  return (
    <div className="@container relative w-full h-full overflow-hidden bg-[#080810] flex flex-col select-none">
      {/* Ambient Layered Dynamic Cover Backdrop */}
      <img
        src={bgArt}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        onError={handleArtError}
        className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-40 saturate-150 transition-all duration-1000"
      />
      <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-rose-500/20 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-amber-500/15 blur-3xl pointer-events-none" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_35%,rgba(244,63,94,0.16)_0%,rgba(9,10,18,0.80)_58%,rgba(5,5,9,0.94)_100%)]" />

      {/* Top Showcase Track Header (shown on compact-width Split Stage; hidden inside tiny PiP popout or when wide side-panel shows) */}
      {!compact && (
        <div
          className={`relative z-10 px-4 sm:px-5 pt-3.5 pb-1.5 shrink-0 ${
            lines.length > 0 && !loading ? '@2xl:hidden' : ''
          }`}
        >
          <div className="rounded-2xl border border-white/12 bg-black/45 backdrop-blur-xl overflow-hidden shadow-[0_10px_35px_rgba(0,0,0,0.45)]">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-zinc-900 ring-1 ring-white/20 shadow-lg shrink-0">
                  <img
                    src={bgArt}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={handleArtError}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-display text-xs sm:text-sm font-bold text-white truncate">
                      {track.title}
                    </span>
                    <LiveEqualizerBars playing={isPlaying} />
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-300/85 truncate mt-0.5">
                    <span className="truncate">{track.artist}</span>
                    {effectiveDuration > 0 && (
                      <>
                        <span className="text-zinc-600">•</span>
                        <span className="font-mono text-[10px] text-zinc-400 tabular-nums shrink-0">
                          {formatDuration(currentTime)} / {formatDuration(effectiveDuration)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {lines.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {synced && activeIdx >= 0 && (
                    <span className="hidden sm:inline-flex rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-mono text-zinc-300 tabular-nums">
                      {activeIdx + 1}/{lines.length}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/18 border border-rose-400/35 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-rose-200 backdrop-blur-md">
                    <Sparkles className="w-3 h-3 text-rose-400" />
                    <span>{synced ? 'Synced' : 'Lyrics'}</span>
                  </span>
                </div>
              )}
            </div>

            {effectiveDuration > 0 && (
              <div className="h-[2px] w-full bg-white/[0.06]">
                <div
                  className="h-full bg-gradient-to-r from-rose-400 via-amber-300 to-rose-500 transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Presentation Body */}
      {loading ? (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
          <div className="w-14 h-14 rounded-2xl border border-rose-400/30 bg-rose-500/15 backdrop-blur-md flex items-center justify-center shadow-lg">
            <Loader2 className="w-6 h-6 animate-spin text-rose-300" />
          </div>
          <div>
            <p className="font-display text-sm sm:text-base font-semibold text-white">
              Syncing Lyrics &amp; Captions
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              Loading time-aligned lines from YouTube...
            </p>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md w-full rounded-3xl border border-white/12 bg-black/45 backdrop-blur-xl p-6 shadow-2xl space-y-4">
            <div className="relative mx-auto w-28 h-28 rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/20">
              <img
                src={bgArt}
                alt={track.title}
                referrerPolicy="no-referrer"
                onError={handleArtError}
                className={`w-full h-full object-cover transition-transform duration-700 ${
                  isPlaying ? 'scale-105' : 'scale-100'
                }`}
              />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-white line-clamp-1">
                {track.title}
              </h3>
              <p className="text-xs text-zinc-300 mt-1 flex items-center justify-center gap-1.5">
                <Disc3
                  className={`w-3.5 h-3.5 text-rose-400 ${isPlaying ? 'animate-spin' : ''}`}
                  style={{ animationDuration: '6s' }}
                />
                <span>{track.artist}</span>
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-4 py-2.5 text-xs text-zinc-300">
              No synchronized lyrics or YouTube captions were found for this track.
            </div>
            {onSwitchMediaView && !pure && !compact && (
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSwitchMediaView('picture')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 px-3.5 py-2 text-xs font-medium text-zinc-100 transition cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Picture</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchMediaView('video')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Video</span>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          className={`relative z-10 flex-1 min-h-0 grid grid-cols-1 ${
            !compact
              ? '@2xl:grid-cols-[260px_minmax(0,1fr)] @4xl:grid-cols-[320px_minmax(0,1fr)]'
              : ''
          }`}
        >
          {/* Wide-Stage / Dedicated Display Apple-Music-Style Left Showcase Column */}
          {!compact && (
            <aside className="hidden @2xl:flex flex-col justify-center items-center px-6 py-6 border-r border-white/[0.08] bg-black/20 backdrop-blur-sm">
              <div className="w-full max-w-[260px] space-y-4 text-center">
                {/* Floating Album Artwork Showcase */}
                <div className="relative mx-auto w-44 h-44 @4xl:w-56 @4xl:h-56">
                  <div
                    className={`absolute -inset-2 rounded-3xl bg-gradient-to-br from-rose-500/35 via-amber-500/20 to-sky-500/25 blur-xl transition-opacity duration-700 ${
                      isPlaying ? 'opacity-90' : 'opacity-40'
                    }`}
                  />
                  <div className="relative w-full h-full rounded-2xl overflow-hidden ring-1 ring-white/25 shadow-[0_24px_60px_rgba(0,0,0,0.85)] bg-zinc-900">
                    <img
                      src={bgArt}
                      alt={track.title}
                      referrerPolicy="no-referrer"
                      onError={handleArtError}
                      className={`w-full h-full object-cover transition-transform duration-700 ${
                        isPlaying ? 'scale-[1.03]' : 'scale-100'
                      }`}
                    />
                  </div>
                </div>

                {/* Metadata Card */}
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/18 border border-rose-400/30 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-200 mb-1">
                    <LiveEqualizerBars playing={isPlaying} />
                    <span>{synced ? 'Synced Lyrics' : 'Lyrics Stage'}</span>
                  </div>
                  <h3 className="font-display text-base @4xl:text-lg font-bold text-white leading-snug line-clamp-2">
                    {track.title}
                  </h3>
                  <p className="text-xs text-zinc-300/90 truncate">{track.artist}</p>
                </div>

                {/* Elegant Playback Progress Strip */}
                {effectiveDuration > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-400 via-amber-300 to-rose-500 transition-[width] duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 tabular-nums">
                      <span>{formatDuration(currentTime)}</span>
                      {synced && activeIdx >= 0 && (
                        <span>
                          Line {activeIdx + 1} / {lines.length}
                        </span>
                      )}
                      <span>{formatDuration(effectiveDuration)}</span>
                    </div>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Smoothly Fade-Masked Kinetic Lyric Flow (GPU-scaled so neighboring lines never shift/jump) */}
          <div
            ref={scrollContainerRef}
            onWheel={() => {
              manualScrollUntilRef.current = Date.now() + 2500;
            }}
            onTouchStart={() => {
              manualScrollUntilRef.current = Date.now() + 2500;
            }}
            className="relative min-w-0 h-full overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent_0%,black_14%,black_84%,transparent_100%)] px-5 sm:px-9"
          >
            <div
              className={`w-full max-w-2xl mx-auto flex flex-col items-center ${
                compact ? 'py-10 space-y-2' : 'py-[18vh] space-y-2.5 sm:space-y-3'
              }`}
            >
              {lines.map((line, idx) => {
                const isActive = idx === activeIdx;
                const dist = Math.abs(idx - activeIdx);
                const canClickSeek = Boolean(onSeek && synced && line.startMs !== null);
                const timestampText =
                  synced && line.startMs !== null
                    ? formatDuration(Math.floor(line.startMs / 1000))
                    : null;

                // Keep base font-size uniform so active switches NEVER trigger text wrap reflow or snapping jumps
                const baseTextSize = compact
                  ? 'text-sm sm:text-base font-semibold'
                  : pure
                    ? 'text-xl sm:text-3xl font-bold'
                    : 'text-base sm:text-xl font-bold';

                const depthClass = isActive
                  ? 'scale-[1.04] opacity-100 blur-0 text-white drop-shadow-[0_2px_18px_rgba(255,255,255,0.28)]'
                  : dist === 1
                    ? 'scale-100 opacity-75 blur-0 text-zinc-200'
                    : dist === 2
                      ? 'scale-[0.98] opacity-50 text-zinc-300'
                      : 'scale-[0.96] opacity-30 text-zinc-400';

                const cardFrameClass = isActive
                  ? compact
                    ? 'rounded-xl bg-white/[0.10] border border-white/20 px-3 py-2 shadow-[0_8px_28px_rgba(244,63,94,0.22)] backdrop-blur-md'
                    : 'rounded-2xl bg-gradient-to-r from-rose-500/20 via-white/[0.11] to-amber-500/18 border border-white/25 px-4 sm:px-6 py-3 sm:py-3.5 shadow-[0_14px_45px_rgba(244,63,94,0.24)] backdrop-blur-md'
                  : canClickSeek
                    ? 'rounded-2xl px-4 sm:px-6 py-3 sm:py-3.5 border border-transparent hover:bg-white/[0.06] hover:border-white/10 hover:opacity-95'
                    : 'rounded-2xl px-4 sm:px-6 py-3 sm:py-3.5 border border-transparent';

                const lineInner = (
                  <div className="flex items-center gap-3 w-full">
                    {!compact && timestampText && (
                      <span
                        className={`hidden sm:inline-flex items-center justify-end gap-1.5 w-11 shrink-0 font-mono text-[10px] tabular-nums transition-colors duration-300 ${
                          isActive
                            ? 'text-rose-300 font-semibold'
                            : 'text-zinc-500/75 group-hover:text-zinc-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full transition-opacity duration-300 ${
                            isActive ? 'bg-rose-400 opacity-100' : 'opacity-0'
                          }`}
                        />
                        <span>{timestampText}</span>
                      </span>
                    )}
                    <div
                      dir="auto"
                      style={{ unicodeBidi: 'plaintext' }}
                      className={`flex-1 min-w-0 text-center font-display tracking-tight leading-snug ${baseTextSize}`}
                    >
                      {line.text}
                    </div>
                    {!compact && timestampText && (
                      <span className="hidden sm:inline-block w-11 shrink-0" aria-hidden="true" />
                    )}
                  </div>
                );

                const sharedTransition =
                  'group w-full origin-center transition-[transform,opacity,filter,background-color,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]';

                if (canClickSeek) {
                  return (
                    <button
                      key={`${idx}-${line.text.slice(0, 12)}`}
                      ref={(el) => {
                        lineRefs.current[idx] = el;
                      }}
                      type="button"
                      title={timestampText ? `Jump to ${timestampText}` : undefined}
                      onClick={() => {
                        manualScrollUntilRef.current = 0;
                        onSeek?.((line.startMs ?? 0) / 1000);
                      }}
                      className={`${sharedTransition} ${depthClass} ${cardFrameClass} cursor-pointer`}
                    >
                      {lineInner}
                    </button>
                  );
                }

                return (
                  <div
                    key={`${idx}-${line.text.slice(0, 12)}`}
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    className={`${sharedTransition} ${depthClass} ${cardFrameClass}`}
                  >
                    {lineInner}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface LyricsCaptionOverlayProps {
  lyrics: LyricsResponse | null;
  currentTime: number;
  duration: number;
  compact?: boolean;
  pure?: boolean;
}

interface CaptionFrameState {
  key: string;
  text: string;
  nextText: string | null;
}

export function LyricsCaptionOverlay({
  lyrics,
  currentTime,
  duration,
  compact = false,
  pure = false,
}: LyricsCaptionOverlayProps) {
  const lines = lyrics?.lines ?? [];
  const activeIdx = useMemo(
    () =>
      findActiveLyricIndex(
        lines,
        currentTime,
        Boolean(lyrics?.synced),
        duration
      ),
    [lines, currentTime, lyrics?.synced, duration]
  );

  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const nextLine =
    !compact && activeIdx >= 0 && activeIdx + 1 < lines.length
      ? lines[activeIdx + 1]
      : null;

  const activeKey = activeLine?.text ? `${activeIdx}:${activeLine.text}` : '';
  const nextPreviewText = lyrics?.synced && nextLine?.text ? nextLine.text : null;

  const [captionState, setCaptionState] = useState<{
    current: CaptionFrameState | null;
    exiting: { key: string; text: string } | null;
  }>(() => ({
    current: activeLine?.text
      ? {
          key: activeKey,
          text: activeLine.text,
          nextText: nextPreviewText,
        }
      : null,
    exiting: null,
  }));
  const prevFrameRef = useRef<CaptionFrameState | null>(captionState.current);
  const clearExitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!activeLine?.text) {
      prevFrameRef.current = null;
      setCaptionState({ current: null, exiting: null });
      return;
    }

    const prevFrame = prevFrameRef.current;
    const isLineChange = Boolean(prevFrame && prevFrame.key !== activeKey);
    const nextFrame: CaptionFrameState = {
      key: activeKey,
      text: activeLine.text,
      nextText: nextPreviewText,
    };
    prevFrameRef.current = nextFrame;

    setCaptionState({
      current: nextFrame,
      exiting: isLineChange && prevFrame ? { key: prevFrame.key, text: prevFrame.text } : null,
    });

    if (isLineChange) {
      if (clearExitTimerRef.current !== null) {
        window.clearTimeout(clearExitTimerRef.current);
      }
      clearExitTimerRef.current = window.setTimeout(() => {
        setCaptionState((prev) => (prev.exiting ? { ...prev, exiting: null } : prev));
        clearExitTimerRef.current = null;
      }, 290);
    }
  }, [activeKey, activeLine?.text, nextPreviewText]);

  useEffect(
    () => () => {
      if (clearExitTimerRef.current !== null) {
        window.clearTimeout(clearExitTimerRef.current);
      }
    },
    []
  );

  const currentCaption = captionState.current;
  const exitingCaption = captionState.exiting;
  if (!currentCaption) return null;

  const mainTextSizeClass = compact
    ? 'text-xs'
    : pure
      ? 'text-xl sm:text-3xl'
      : 'text-sm sm:text-lg';

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 z-[35] flex justify-center px-4 ${
        compact ? 'bottom-2.5' : pure ? 'bottom-8' : 'bottom-5'
      }`}
    >
      <div
        className={`w-[min(92%,36rem)] text-center rounded-2xl bg-[#0a0b12]/82 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-all duration-300 ease-out overflow-hidden ${
          compact ? 'px-3 py-1.5' : pure ? 'px-6 py-3.5' : 'px-5 py-2.5'
        }`}
      >
        <div className="flex items-center justify-center gap-2 min-w-0">
          {!compact && (
            <Subtitles className="w-3.5 h-3.5 text-rose-400 shrink-0 hidden sm:inline" />
          )}

          {/* Smooth sliding + crossfading caption stage */}
          <div className="relative flex-1 min-w-0 overflow-hidden">
            {exitingCaption && (
              <div
                key={`exit-${exitingCaption.key}`}
                dir="auto"
                style={{ unicodeBidi: 'plaintext' }}
                className={`pointer-events-none absolute inset-x-0 top-0 font-display font-bold tracking-tight text-white leading-snug text-center animate-lyric-exit ${mainTextSizeClass}`}
              >
                {exitingCaption.text}
              </div>
            )}

            <div
              key={`enter-${currentCaption.key}`}
              dir="auto"
              style={{ unicodeBidi: 'plaintext' }}
              className={`font-display font-bold tracking-tight text-white leading-snug text-center animate-lyric-enter ${mainTextSizeClass}`}
            >
              {currentCaption.text}
            </div>
          </div>
        </div>

        <div
          dir="auto"
          style={{ unicodeBidi: 'plaintext' }}
          className={`font-display text-zinc-400 mt-1 truncate transition-opacity duration-300 ${
            pure ? 'text-sm sm:text-base' : 'text-[11px] sm:text-xs'
          } ${currentCaption.nextText ? 'opacity-80' : 'opacity-0 h-0 mt-0 overflow-hidden'}`}
        >
          {currentCaption.nextText || ''}
        </div>
      </div>
    </div>
  );
}
