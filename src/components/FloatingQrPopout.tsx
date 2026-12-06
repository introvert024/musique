import { useState } from 'react';
import { Check, Copy, ExternalLink, GripHorizontal, Pin, Shuffle, X } from 'lucide-react';
import type { RemoteQrMode } from '../../shared/types.js';
import { QrCodeGraphic } from './QrCodeVisual.js';

interface FloatingQrPopoutProps {
  open: boolean;
  joinUrl: string;
  qrMode: RemoteQrMode;
  accountLabel: string;
  addedCount: number;
  onOpenWindow: () => void;
  onClose: () => void;
}

/**
 * Draggable in-app floating QR pop-out window so users can keep the phone link QR
 * visible anywhere over Musique (or send it to a second display with one click).
 */
export function FloatingQrPopout({
  open,
  joinUrl,
  qrMode,
  accountLabel,
  addedCount,
  onOpenWindow,
  onClose,
}: FloatingQrPopoutProps) {
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: typeof window !== 'undefined' ? Math.max(20, window.innerWidth - 290) : 400,
    top: 72,
  }));
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initLeft = pos.left;
    const initTop = pos.top;

    const onMove = (ev: MouseEvent) => {
      const nextLeft = Math.min(
        window.innerWidth - 256,
        Math.max(8, initLeft + (ev.clientX - startX))
      );
      const nextTop = Math.min(
        window.innerHeight - 320,
        Math.max(56, initTop + (ev.clientY - startY))
      );
      setPos({ left: nextLeft, top: nextTop });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleCopy = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-[80] w-60 rounded-2xl border border-white/20 bg-[#10101a]/95 backdrop-blur-xl shadow-[0_24px_70px_rgba(0,0,0,0.88)] overflow-hidden text-zinc-100 select-none"
    >
      <div
        onMouseDown={startDrag}
        className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.04] cursor-move"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span className="text-[11px] font-semibold text-white truncate">
            QR Pop-Out
          </span>
          {addedCount > 0 && (
            <span className="rounded-full bg-emerald-500/20 border border-emerald-400/30 px-1.5 text-[10px] font-semibold text-emerald-200 tabular-nums shrink-0">
              +{addedCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenWindow}
            title="Open QR window for a different display"
            aria-label="Open QR window for a different display"
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close QR Pop-Out"
            aria-label="Close QR Pop-Out"
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-3 space-y-2.5 text-center">
        <div className="mx-auto w-44 h-44 rounded-xl bg-white p-2 shadow-lg">
          <QrCodeGraphic value={joinUrl} size={220} />
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[10px] text-zinc-400">
          {qrMode === 'fixed' ? (
            <Pin className="w-3 h-3 text-rose-300 shrink-0" />
          ) : (
            <Shuffle className="w-3 h-3 text-amber-300 shrink-0" />
          )}
          <span className="truncate">
            {qrMode === 'fixed' ? `Fixed • ${accountLabel}` : 'Session QR'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!joinUrl}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 py-1.5 text-[11px] font-medium text-zinc-100 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span>{copied ? 'Copied' : 'Copy Link'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenWindow}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 py-1.5 text-[11px] font-medium text-rose-100 cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            <span>2nd Display</span>
          </button>
        </div>
      </div>
    </div>
  );
}
