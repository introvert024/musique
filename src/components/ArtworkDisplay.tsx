import { useEffect, useMemo, useState } from 'react';
import { Disc3, Image as ImageIcon } from 'lucide-react';
import type { Track } from '../../shared/types.js';

interface ArtworkDisplayProps {
  track: Track;
  isPlaying: boolean;
  compact?: boolean;
  pure?: boolean;
  artworkVariant?: 'cover' | 'video-still';
  onToggleArtworkVariant?: () => void;
}

export function ArtworkDisplay({
  track,
  isPlaying,
  compact = false,
  pure = false,
  artworkVariant = 'cover',
  onToggleArtworkVariant,
}: ArtworkDisplayProps) {
  const candidates = useMemo(() => {
    const preferred =
      artworkVariant === 'video-still'
        ? `https://i.ytimg.com/vi/${track.videoId}/maxresdefault.jpg`
        : track.artworkUrl || track.thumbnailUrl;
    const raw = [
      preferred,
      track.artworkUrl,
      track.thumbnailUrl,
      `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
      `https://i.ytimg.com/vi/${track.videoId}/mqdefault.jpg`,
    ].filter((u): u is string => Boolean(u && u.trim()));
    return Array.from(new Set(raw));
  }, [track.videoId, track.artworkUrl, track.thumbnailUrl, artworkVariant]);

  const [candidateIdx, setCandidateIdx] = useState(0);

  useEffect(() => {
    setCandidateIdx(0);
  }, [candidates]);

  const imgSrc = candidates[Math.min(candidateIdx, Math.max(0, candidates.length - 1))] || '';

  const handleImgError = () => {
    setCandidateIdx((idx) => (idx + 1 < candidates.length ? idx + 1 : idx));
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0a0a10] flex flex-col items-center justify-center select-none">
      {/* Ambient blurred cover aura */}
      {imgSrc && (
        <img
          src={imgSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={handleImgError}
          className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-45 saturate-150 transition-all duration-700"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/60" />

      {/* Artwork variant badge (YT Music Cover vs YT Video Still) */}
      {!compact && !pure && onToggleArtworkVariant && (
        <button
          type="button"
          onClick={onToggleArtworkVariant}
          title="Switch between YouTube Music Cover Art and YouTube Video Still"
          className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 px-3 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur-md transition cursor-pointer"
        >
          <ImageIcon className="w-3.5 h-3.5 text-rose-400" />
          <span>
            {artworkVariant === 'cover' ? 'YT Music Cover' : 'YouTube Still'}
          </span>
        </button>
      )}

      {/* Centered album / video picture frame */}
      <div
        className={`relative z-10 flex flex-col items-center justify-center ${
          compact ? 'p-3 gap-2' : pure ? 'p-6' : 'p-6 gap-4 max-w-[85%]'
        }`}
      >
        <div
          className={`relative overflow-hidden rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-1 ring-white/15 transition-transform duration-500 ${
            isPlaying ? 'scale-100' : 'scale-[0.97]'
          } ${
            artworkVariant === 'video-still'
              ? compact
                ? 'w-44 aspect-video'
                : pure
                  ? 'w-[min(82vw,1120px)] aspect-video'
                  : 'w-[min(420px,70vw)] aspect-video'
              : compact
                ? 'w-32 h-32'
                : pure
                  ? 'w-[min(72vh,72vw)] aspect-square'
                  : 'w-[min(280px,42vh)] aspect-square'
          }`}
        >
          {imgSrc && (
            <img
              src={imgSrc}
              alt={track.title}
              referrerPolicy="no-referrer"
              onError={handleImgError}
              className="w-full h-full object-cover"
            />
          )}

          {/* Subtle animated equalizer when playing (hidden in pure/compact modes) */}
          {isPlaying && !compact && !pure && (
            <div className="absolute bottom-2.5 right-2.5 flex items-end gap-0.5 rounded-full bg-black/65 px-2 py-1.5 backdrop-blur-md">
              <span className="w-0.5 h-3 bg-rose-400 rounded-full origin-bottom eq-bar-1" />
              <span className="w-0.5 h-3 bg-rose-400 rounded-full origin-bottom eq-bar-2" />
              <span className="w-0.5 h-3 bg-rose-400 rounded-full origin-bottom eq-bar-3" />
              <span className="w-0.5 h-3 bg-rose-400 rounded-full origin-bottom eq-bar-4" />
            </div>
          )}
        </div>

        {!compact && !pure && (
          <div className="text-center max-w-md px-2">
            <h3 className="font-display text-lg sm:text-xl font-bold text-white line-clamp-1">
              {track.title}
            </h3>
            <p className="text-sm text-zinc-300/90 mt-0.5 line-clamp-1 flex items-center justify-center gap-1.5">
              <Disc3
                className={`w-3.5 h-3.5 text-rose-400 shrink-0 ${
                  isPlaying ? 'animate-spin' : ''
                }`}
                style={{ animationDuration: '6s' }}
              />
              <span>{track.artist}</span>
              {track.album ? (
                <span className="text-zinc-400">• {track.album}</span>
              ) : null}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
