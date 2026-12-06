import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ExternalLink, Loader2, X } from 'lucide-react';
import type { QrOverlayLayout } from '../../shared/types.js';

export function QrCodeGraphic({
  value,
  size = 240,
  className = 'w-full h-full block',
  alt = 'Scan QR code to add music from phone',
}: {
  value: string;
  size?: number;
  className?: string;
  alt?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setDataUrl('');
      return;
    }

    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0b0b12',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!value || !dataUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center text-zinc-500">
        <Loader2 className="w-5 h-5 animate-spin text-rose-400" />
      </div>
    );
  }

  return <img src={dataUrl} alt={alt} className={className} />;
}

interface QrCornerOverlayProps {
  joinUrl: string;
  layout?: QrOverlayLayout;
  compact?: boolean;
  addedCount?: number;
  onClose: () => void;
  onPopoutWindow?: () => void;
}

/**
 * Clean, high-contrast scannable QR card anchored on Stage, Floating Pop-Out, or Dedicated Display.
 * Supports either a small bottom corner card ('corner') or a full-screen overlay ('fullscreen').
 */
export function QrCornerOverlay({
  joinUrl,
  layout = 'corner',
  compact = false,
  addedCount = 0,
  onClose,
  onPopoutWindow,
}: QrCornerOverlayProps) {
  if (layout === 'fullscreen') {
    return (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{ containerType: 'size' }}
        className="relative w-full h-full flex flex-col items-center justify-center bg-[#07070d]/92 backdrop-blur-xl text-zinc-100 select-none overflow-hidden p-3 sm:p-6"
      >
        <div className="absolute top-3 left-3 flex items-center gap-1.5 opacity-60 hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={onClose}
            title="Hide QR overlay"
            aria-label="Hide QR overlay"
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 p-1.5 text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          {onPopoutWindow && !compact && (
            <button
              type="button"
              onClick={onPopoutWindow}
              title="Open QR in separate window for another display"
              aria-label="Open QR in separate window"
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 p-1.5 text-zinc-200 cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center text-center max-w-full">
          <p
            className={`font-display font-bold text-white tracking-tight ${
              compact ? 'text-sm sm:text-base mb-1.5' : 'text-lg sm:text-2xl md:text-3xl mb-1'
            }`}
          >
            Scan to Request a Song
          </p>
          {!compact && (
            <p className="text-xs sm:text-sm text-zinc-400 mb-3 sm:mb-5 max-w-md">
              Search and add songs from your phone.
            </p>
          )}

          <div
            className={`rounded-3xl bg-white shadow-[0_24px_80px_rgba(0,0,0,0.85)] ring-4 ring-emerald-400/35 ${
              compact
                ? 'w-[min(52cqh,52cqw,200px)] h-[min(52cqh,52cqw,200px)] p-2'
                : 'w-[min(56cqh,56cqw,400px)] h-[min(56cqh,56cqw,400px)] p-3 sm:p-4'
            }`}
          >
            <QrCodeGraphic value={joinUrl} size={compact ? 280 : 440} />
          </div>

          {addedCount > 0 && (
            <div className="mt-3 inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-400/35 px-3 py-1 text-xs font-semibold text-emerald-200 tabular-nums">
              +{addedCount} added
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`rounded-2xl border border-white/20 bg-[#0b0b14]/90 backdrop-blur-md shadow-[0_18px_50px_rgba(0,0,0,0.85)] text-zinc-100 select-none ${
        compact ? 'p-2 w-[124px]' : 'p-2.5 w-[166px]'
      }`}
    >
      <div className="flex items-center justify-between gap-1 mb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300 truncate">
          Scan to Add
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          {onPopoutWindow && !compact && (
            <button
              type="button"
              onClick={onPopoutWindow}
              title="Open QR in separate window for another display"
              aria-label="Open QR in separate window"
              className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Hide QR overlay"
            aria-label="Hide QR overlay"
            className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div
        className={`mx-auto rounded-xl bg-white p-1.5 shadow-inner ${
          compact ? 'w-[100px] h-[100px]' : 'w-[142px] h-[142px]'
        }`}
      >
        <QrCodeGraphic value={joinUrl} size={compact ? 180 : 240} />
      </div>

      {addedCount > 0 && (
        <div className="mt-1.5 flex justify-end text-[10px] text-emerald-300 font-semibold tabular-nums px-0.5">
          +{addedCount} added
        </div>
      )}
    </div>
  );
}
