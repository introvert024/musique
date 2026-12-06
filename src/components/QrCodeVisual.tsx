import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ExternalLink, Loader2, X } from 'lucide-react';
import type { RemoteQrMode } from '../../shared/types.js';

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
  qrMode?: RemoteQrMode;
  compact?: boolean;
  addedCount?: number;
  onClose: () => void;
  onPopoutWindow?: () => void;
}

/**
 * Clean, high-contrast scannable QR card anchored on Stage, Floating Pop-Out, or Dedicated Display.
 */
export function QrCornerOverlay({
  joinUrl,
  qrMode = 'fixed',
  compact = false,
  addedCount = 0,
  onClose,
  onPopoutWindow,
}: QrCornerOverlayProps) {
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

      <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-zinc-400 px-0.5">
        <span className="truncate">
          {qrMode === 'fixed' ? 'Fixed QR' : 'Session QR'}
        </span>
        {addedCount > 0 && (
          <span className="text-emerald-300 font-semibold tabular-nums shrink-0">
            +{addedCount}
          </span>
        )}
      </div>
    </div>
  );
}
