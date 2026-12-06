import { ListMusic, Repeat1, X } from 'lucide-react';
import { formatDuration } from '../../shared/url.js';
import type { RemoteQueuePreviewItem, RepeatMode } from '../../shared/types.js';

interface PublicQueueOverlayProps {
  items: RemoteQueuePreviewItem[];
  totalUpcoming?: number;
  repeatMode?: RepeatMode;
  compact?: boolean;
  onClose?: () => void;
}

/**
 * Audience-facing upcoming queue card anchored in the bottom-right corner
 * of Stage, Floating Pop-Out, or Dedicated Display.
 */
export function PublicQueueOverlay({
  items,
  totalUpcoming = items.length,
  repeatMode = 'off',
  compact = false,
  onClose,
}: PublicQueueOverlayProps) {
  const maxVisible = compact ? 2 : 4;
  const visibleItems = items.slice(0, maxVisible);
  const remainingCount = Math.max(0, totalUpcoming - visibleItems.length);

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`rounded-2xl border border-white/15 bg-[#0b0b14]/90 backdrop-blur-md shadow-[0_18px_50px_rgba(0,0,0,0.85)] text-zinc-100 select-none ${
        compact ? 'w-[178px] p-2' : 'w-[258px] sm:w-[296px] p-3'
      }`}
    >
      <div
        className={`flex items-center justify-between gap-2 ${
          compact ? 'mb-1.5' : 'mb-2'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <ListMusic className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-rose-300 truncate">
            Up Next
          </span>
          {totalUpcoming > 0 && (
            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 tabular-nums shrink-0">
              {totalUpcoming}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {repeatMode === 'one' && (
            <span
              title="Repeat current song"
              className="inline-flex items-center rounded bg-amber-500/20 border border-amber-400/35 p-0.5 text-amber-200"
            >
              <Repeat1 className="w-3 h-3" />
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Hide upcoming queue"
              aria-label="Hide upcoming queue"
              className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <p className="text-[11px] text-zinc-400 py-1">
          No upcoming songs in queue
        </p>
      ) : (
        <ul className={compact ? 'space-y-1' : 'space-y-1.5'}>
          {visibleItems.map((item, idx) => {
            const isNext = idx === 0;
            const durationLabel =
              item.durationText ||
              (item.durationSeconds > 0
                ? formatDuration(item.durationSeconds)
                : '');

            return (
              <li
                key={`${item.queueItemId}-${idx}`}
                className={`flex items-center gap-2 rounded-xl border px-2 ${
                  compact ? 'py-1' : 'py-1.5'
                } ${
                  isNext
                    ? 'bg-rose-500/12 border-rose-400/30'
                    : 'bg-white/[0.04] border-white/[0.07]'
                }`}
              >
                <span
                  className={`w-4 text-center text-[10px] font-bold tabular-nums shrink-0 ${
                    isNext ? 'text-rose-300' : 'text-zinc-500'
                  }`}
                >
                  {idx + 1}
                </span>

                {!compact && item.thumbnailUrl && (
                  <img
                    src={item.thumbnailUrl}
                    alt=""
                    className="w-7 h-7 rounded-md object-cover bg-zinc-900 shrink-0"
                    loading="lazy"
                  />
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-white truncate leading-tight">
                    {item.title}
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate leading-tight mt-0.5">
                    {item.artist}
                  </p>
                </div>

                {durationLabel && (
                  <span className="text-[10px] text-zinc-400 tabular-nums shrink-0">
                    {durationLabel}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {remainingCount > 0 && (
        <div className="mt-1.5 text-right text-[10px] text-zinc-400 font-medium tabular-nums px-0.5">
          +{remainingCount} more upcoming
        </div>
      )}
    </div>
  );
}
