import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Pin,
  Power,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  RemoteQrMode,
  RemoteQueueRequestItem,
  RemoteSessionCredentials,
} from '../../shared/types.js';

interface LinkPhoneModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  session: RemoteSessionCredentials | null;
  qrMode: RemoteQrMode;
  accountLabel: string;
  lanHost?: string;
  addedHistory: RemoteQueueRequestItem[];
  onClose: () => void;
  onQrModeChange: (mode: RemoteQrMode) => void;
  onStartOrRotateSession: () => void;
  onStopSession: () => void;
}

export function LinkPhoneModal({
  open,
  loading,
  error,
  session,
  qrMode,
  accountLabel,
  lanHost,
  addedHistory,
  onClose,
  onQrModeChange,
  onStartOrRotateSession,
  onStopSession,
}: LinkPhoneModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const isLocalhost =
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1'].includes(window.location.hostname);

  const effectiveOrigin = useMemo(() => {
    if (typeof window === 'undefined') return 'https://musique-zeta.vercel.app';
    if (isLocalhost && lanHost) {
      const portPart = window.location.port ? `:${window.location.port}` : '';
      return `${window.location.protocol}//${lanHost}${portPart}`;
    }
    return window.location.origin;
  }, [isLocalhost, lanHost]);

  const joinUrl = useMemo(() => {
    if (!session) return '';
    return `${effectiveOrigin}/remote?session=${encodeURIComponent(
      session.sessionId
    )}&key=${encodeURIComponent(session.guestToken)}`;
  }, [effectiveOrigin, session]);

  useEffect(() => {
    let cancelled = false;
    if (!open || !joinUrl) {
      setQrDataUrl('');
      return;
    }

    QRCode.toDataURL(joinUrl, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0b0b12',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [open, joinUrl]);

  if (!open) return null;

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
    <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#11111a] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-500/35 text-rose-300 flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Link Phone (Add-Only)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Scan QR code to search &amp; queue songs from your phone
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Link Phone modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Append-only Permission Guarantee */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-[11px] text-emerald-100/90 leading-relaxed">
              <strong className="text-white">Append-Only Phone Access:</strong> Linked phones can only search YouTube / YT Music or paste song links to add tracks to the end of your queue. They cannot delete, reorder, skip, pause, or alter playback.
            </p>
          </div>

          {/* QR Code Persistence Mode: Fixed per Account (default) vs Variable Every Time */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-zinc-200">QR Code Mode</span>
              <span className="text-[11px] text-zinc-400 truncate max-w-[190px]">
                {accountLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/50 border border-white/10">
              <button
                type="button"
                onClick={() => onQrModeChange('fixed')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition cursor-pointer ${
                  qrMode === 'fixed'
                    ? 'bg-rose-500 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Pin className="w-3.5 h-3.5 shrink-0" />
                <span>Fixed for Account</span>
              </button>
              <button
                type="button"
                onClick={() => onQrModeChange('variable')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium transition cursor-pointer ${
                  qrMode === 'variable'
                    ? 'bg-rose-500 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5 shrink-0" />
                <span>Variable Every Time</span>
              </button>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              {qrMode === 'fixed'
                ? `Keeps one permanent QR code scoped to ${accountLabel} across sessions and reloads.`
                : 'Generates a brand-new temporary QR code on each new session or disconnect.'}
            </p>
          </div>

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-400" />
              <span>Creating secure QR session...</span>
            </div>
          ) : session ? (
            <>
              {/* QR Code Card */}
              <div className="flex flex-col items-center gap-3 rounded-2xl bg-white/[0.04] border border-white/10 p-4">
                <div className="rounded-2xl bg-white p-3 shadow-xl">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Scan QR code to add music from phone"
                      className="w-52 h-52 block"
                    />
                  ) : (
                    <div className="w-52 h-52 flex items-center justify-center text-xs text-zinc-500">
                      Generating QR...
                    </div>
                  )}
                </div>

                {isLocalhost && (
                  <p className="text-[11px] text-amber-300/90 text-center leading-relaxed">
                    {lanHost
                      ? `Using Wi-Fi LAN address (${lanHost}) so phones on the same Wi-Fi can scan. For mobile data, use the hosted Vercel URL.`
                      : 'Running on localhost — phones need the hosted Vercel URL or LAN IP to reach this device.'}
                  </p>
                )}

                <div className="w-full flex items-center gap-1.5">
                  <code className="flex-1 truncate rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] text-zinc-300 border border-white/10">
                    {joinUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-[11px] text-zinc-200 cursor-pointer shrink-0"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <a
                    href={joinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open phone view in new tab"
                    className="inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/15 p-1.5 text-zinc-200"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {/* Recent Phone Additions */}
              <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-200 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    Listening for songs from phone
                  </span>
                  <span className="text-[11px] text-zinc-400 tabular-nums">
                    {addedHistory.length} added
                  </span>
                </div>

                {addedHistory.length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-1 pt-1">
                    {addedHistory.slice(0, 8).map((item) => (
                      <div
                        key={item.requestId}
                        className="flex items-center justify-between gap-2 text-[11px] text-zinc-300 bg-white/[0.03] rounded-lg px-2 py-1"
                      >
                        <span className="truncate font-medium">
                          {item.track.title}
                        </span>
                        <span className="text-zinc-500 shrink-0">
                          {item.addedBy || 'Phone'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Host Actions */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onStartOrRotateSession}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 py-2 text-xs font-medium text-zinc-100 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{qrMode === 'fixed' ? 'Reset Fixed QR' : 'New QR Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={onStopSession}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 py-2 text-xs font-medium text-rose-200 transition cursor-pointer"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Disconnect Phones</span>
                </button>
              </div>
            </>
          ) : (
            <div className="py-6 text-center space-y-3">
              <p className="text-xs text-zinc-400">
                No phone link session is currently active.
              </p>
              <button
                type="button"
                onClick={onStartOrRotateSession}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
                <span>Generate QR Code</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
