import { CheckSquare, Eye, EyeOff, Play, Plus, Square } from 'lucide-react';
import type { Track } from '../../shared/types.js';
import { MutedVideoPreview } from './MutedVideoPreview.js';
import { TrackThumbnail } from './TrackThumbnail.js';

interface TrackResultRowProps {
  track: Track;
  multiSelect: boolean;
  isSelected: boolean;
  canPreview?: boolean;
  isPreviewing?: boolean;
  onToggleSelect: (videoId: string) => void;
  onTogglePreview?: (track: Track) => void;
  onPlayNow: (track: Track) => void;
  onPlayNext: (tracks: Track[]) => void;
  onAddToQueue: (tracks: Track[]) => void;
}

export function TrackResultRow({
  track,
  multiSelect,
  isSelected,
  canPreview = false,
  isPreviewing = false,
  onToggleSelect,
  onTogglePreview,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
}: TrackResultRowProps) {
  return (
    <div>
      <div
        className={`group flex items-center gap-2.5 rounded-xl p-2 border transition ${
          isSelected
            ? 'bg-rose-500/15 border-rose-400/40'
            : isPreviewing
              ? 'bg-amber-500/10 border-amber-400/35'
              : 'bg-white/[0.02] hover:bg-white/[0.06] border-transparent hover:border-white/[0.08]'
        }`}
      >
        {multiSelect && (
          <button
            type="button"
            onClick={() => onToggleSelect(track.videoId)}
            aria-label={`Select ${track.title}`}
            className="text-zinc-300 hover:text-rose-400 shrink-0 cursor-pointer"
          >
            {isSelected ? (
              <CheckSquare className="w-4 h-4 text-rose-400" />
            ) : (
              <Square className="w-4 h-4 text-zinc-500" />
            )}
          </button>
        )}

        {/* Thumbnail with Play trigger */}
        <button
          type="button"
          onClick={() => (multiSelect ? onToggleSelect(track.videoId) : onPlayNow(track))}
          title={multiSelect ? 'Select track' : 'Play now'}
          className="relative w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0 cursor-pointer"
        >
          <TrackThumbnail
            videoId={track.videoId}
            src={track.thumbnailUrl}
            alt={track.title}
            className="w-full h-full object-cover"
          />
          {!multiSelect && (
            <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
              <Play className="w-4 h-4 text-white fill-white" />
            </div>
          )}
        </button>

        {/* Track Metadata */}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-zinc-100 truncate">{track.title}</div>
          <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1.5">
            <span className="truncate">{track.artist}</span>
            {track.durationText !== '0:00' && (
              <span className="text-zinc-500 shrink-0 tabular-nums">• {track.durationText}</span>
            )}
          </div>
        </div>

        {/* Queue Action Buttons */}
        {!multiSelect && (
          <div className="flex items-center gap-1 shrink-0">
            {canPreview && onTogglePreview && (
              <button
                type="button"
                onClick={() => onTogglePreview(track)}
                title={isPreviewing ? 'Close silent preview' : 'Preview video without sound'}
                aria-label={isPreviewing ? 'Close silent preview' : 'Preview video without sound'}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                  isPreviewing
                    ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                    : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/10 text-zinc-300'
                }`}
              >
                {isPreviewing ? (
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden md:inline">Preview</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onPlayNext([track])}
              title="Play Next (insert right after current song)"
              className="hidden sm:inline-flex rounded-lg bg-white/[0.06] hover:bg-white/[0.14] px-2 py-1 text-[11px] font-medium text-zinc-300 transition cursor-pointer"
            >
              Next
            </button>
            <button
              type="button"
              onClick={() => onAddToQueue([track])}
              title="Add to end of your personal queue"
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 hover:bg-rose-500 border border-rose-500/30 hover:border-rose-400 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:text-white transition cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Queue</span>
            </button>
          </div>
        )}
      </div>

      {canPreview && isPreviewing && !multiSelect && (
        <MutedVideoPreview
          videoId={track.videoId}
          title={track.title}
          onClose={() => onTogglePreview?.(track)}
        />
      )}
    </div>
  );
}
