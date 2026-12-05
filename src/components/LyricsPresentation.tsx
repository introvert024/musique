import { useEffect, useMemo, useRef } from 'react';
import { Disc3, Film, Image as ImageIcon, Loader2, Sparkles, Subtitles } from 'lucide-react';
import { findActiveLyricIndex } from '../../shared/lyrics.js';
import type { LyricsResponse, MediaViewMode, Track } from '../../shared/types.js';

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
  const activeLineRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null);

  const lines = lyrics?.lines ?? [];
  const synced = Boolean(lyrics?.synced);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(lines, currentTime, synced, effectiveDuration),
    [lines, currentTime, synced, effectiveDuration]
  );

  // Keep active lyric centered smoothly as the song plays
  useEffect(() => {
    if (activeIdx < 0 || !activeLineRef.current) return;
    activeLineRef.current.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeIdx]);

  const bgArt = track.artworkUrl || track.thumbnailUrl;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090910] flex flex-col select-none">
      {/* Blurred Spotlight Cover Backdrop */}
      <img
        src={bgArt}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-35 saturate-150 transition-all duration-1000"
      />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(244,63,94,0.16)_0%,rgba(7,7,12,0.82)_68%,rgba(5,5,8,0.95)_100%)]" />

      {/* Subtle Track Badge Header (hidden in tiny popout or distraction-free pure display) */}
      {!compact && !pure && (
        <div className="relative z-10 px-5 pt-4 pb-2 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 rounded-full bg-black/45 border border-white/10 pl-1.5 pr-3.5 py-1 backdrop-blur-md">
            <img
              src={track.thumbnailUrl}
              alt=""
              className="w-6 h-6 rounded-full object-cover shrink-0"
            />
            <div className="min-w-0 flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-white truncate max-w-[180px]">
                {track.title}
              </span>
              <span className="text-zinc-500">•</span>
              <span className="text-zinc-300 truncate max-w-[140px]">
                {track.artist}
              </span>
            </div>
          </div>

          {lines.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-rose-200 backdrop-blur-md shrink-0">
              <Sparkles className="w-3 h-3 text-rose-400" />
              <span>{synced ? 'Synced Lyrics' : 'YouTube Lyrics'}</span>
            </span>
          )}
        </div>
      )}

      {/* Front & Center Kinetic Lyric Presentation Canvas */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto px-6 sm:px-10 py-8 flex flex-col items-center">
        {loading ? (
          <div className="my-auto flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-rose-400" />
            <p className="font-display text-sm sm:text-base font-medium text-zinc-200">
              Fetching captions &amp; lyrics from YouTube...
            </p>
          </div>
        ) : lines.length === 0 ? (
          <div className="my-auto flex flex-col items-center text-center max-w-md space-y-4">
            <img
              src={bgArt}
              alt={track.title}
              className={`w-28 h-28 rounded-2xl object-cover shadow-2xl ring-1 ring-white/15 transition-transform duration-500 ${
                isPlaying ? 'scale-100' : 'scale-95'
              }`}
            />
            <div>
              <h3 className="font-display text-lg font-bold text-white line-clamp-1">
                {track.title}
              </h3>
              <p className="text-xs text-zinc-400 mt-1 flex items-center justify-center gap-1.5">
                <Disc3
                  className={`w-3.5 h-3.5 text-rose-400 ${isPlaying ? 'animate-spin' : ''}`}
                  style={{ animationDuration: '6s' }}
                />
                <span>{track.artist}</span>
              </p>
            </div>
            <div className="rounded-xl bg-black/50 border border-white/10 px-4 py-3 text-xs text-zinc-300 backdrop-blur-md">
              No captions or lyrics were found on YouTube for this track.
            </div>
            {onSwitchMediaView && !pure && !compact && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSwitchMediaView('picture')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-medium text-zinc-100 transition cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Picture</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchMediaView('video')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Video</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="w-full max-w-3xl my-auto py-[16vh] space-y-5 sm:space-y-6 text-center">
            {lines.map((line, idx) => {
              const isActive = idx === activeIdx;
              const isPast = idx < activeIdx;
              const canClickSeek = Boolean(onSeek && synced && line.startMs !== null);
              const textSizeClass = compact
                ? isActive
                  ? 'text-base sm:text-lg font-bold'
                  : 'text-xs sm:text-sm font-medium'
                : pure
                  ? isActive
                    ? 'text-3xl sm:text-5xl lg:text-6xl font-bold'
                    : 'text-xl sm:text-3xl font-semibold'
                  : isActive
                    ? 'text-2xl sm:text-3xl lg:text-4xl font-bold'
                    : 'text-base sm:text-xl font-semibold';

              const colorClass = isActive
                ? 'text-white scale-[1.03] drop-shadow-[0_4px_24px_rgba(255,255,255,0.28)] opacity-100'
                : isPast
                  ? 'text-zinc-500/70 opacity-60 hover:opacity-90'
                  : 'text-zinc-300/75 opacity-80 hover:opacity-100';

              if (canClickSeek) {
                return (
                  <button
                    key={`${idx}-${line.text.slice(0, 12)}`}
                    ref={isActive ? (el) => { activeLineRef.current = el; } : undefined}
                    type="button"
                    onClick={() => onSeek?.((line.startMs ?? 0) / 1000)}
                    className={`block w-full text-center font-display tracking-tight leading-snug transition-all duration-300 cursor-pointer ${textSizeClass} ${colorClass}`}
                  >
                    {line.text}
                  </button>
                );
              }

              return (
                <div
                  key={`${idx}-${line.text.slice(0, 12)}`}
                  ref={isActive ? (el) => { activeLineRef.current = el; } : undefined}
                  className={`font-display tracking-tight leading-snug transition-all duration-300 ${textSizeClass} ${colorClass}`}
                >
                  {line.text}
                </div>
              );
            })}
          </div>
        )}
      </div>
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

  if (lines.length === 0 || activeIdx < 0) return null;

  const activeLine = lines[activeIdx];
  const nextLine = !compact && activeIdx + 1 < lines.length ? lines[activeIdx + 1] : null;
  if (!activeLine?.text) return null;

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 z-[35] flex justify-center px-4 ${
        compact ? 'bottom-2.5' : pure ? 'bottom-8' : 'bottom-5'
      }`}
    >
      <div
        className={`max-w-2xl text-center rounded-2xl bg-black/75 border border-white/12 shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-md transition-all duration-200 ${
          compact ? 'px-3 py-1.5' : pure ? 'px-6 py-3' : 'px-5 py-2.5'
        }`}
      >
        <div
          className={`font-display font-bold tracking-tight text-white leading-snug flex items-center justify-center gap-2 ${
            compact
              ? 'text-xs'
              : pure
                ? 'text-xl sm:text-3xl'
                : 'text-sm sm:text-lg'
          }`}
        >
          {!compact && (
            <Subtitles className="w-3.5 h-3.5 text-rose-400 shrink-0 hidden sm:inline" />
          )}
          <span>{activeLine.text}</span>
        </div>
        {nextLine?.text && lyrics?.synced && (
          <p
            className={`font-display text-zinc-400 mt-0.5 truncate ${
              pure ? 'text-sm sm:text-base' : 'text-[11px] sm:text-xs'
            }`}
          >
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
}
