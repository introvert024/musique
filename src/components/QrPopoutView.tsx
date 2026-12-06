import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Maximize2,
  Minimize2,
  Smartphone,
} from 'lucide-react';
import type { SyncPlaybackSnapshot } from '../../shared/types.js';
import {
  MusiqueSyncBus,
  createSyncSenderId,
  loadSyncSnapshot,
} from '../utils/sync.js';
import { QrCodeGraphic } from './QrCodeVisual.js';

/**
 * Dedicated full-window QR code view (/qr) designed for dragging onto a second monitor,
 * TV, projector, or keeping popped out cleanly on its own screen.
 */
export function QrPopoutView() {
  const senderId = useMemo(() => createSyncSenderId(), []);
  const busRef = useRef<MusiqueSyncBus | null>(null);

  const [snapshot, setSnapshot] = useState<SyncPlaybackSnapshot | null>(() =>
    loadSyncSnapshot()
  );
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    document.title = 'Musique QR Pop-Out — Scan to Add Songs';
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen requires user interaction
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'f') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  useEffect(() => {
    const bus = new MusiqueSyncBus();
    busRef.current = bus;

    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'STATE_SNAPSHOT') {
        setSnapshot(msg.payload);
      }
    });

    bus.post({ type: 'REQUEST_STATE', senderId });
    bus.post({ type: 'CMD_ENSURE_QR', senderId });

    return () => {
      unsub();
      bus.close();
    };
  }, [senderId]);

  const joinUrl = snapshot?.qrJoinUrl || '';
  const addedCount = snapshot?.remoteAddedCount ?? 0;
  const recentItems = snapshot?.remoteRecentItems ?? [];
  const nowPlaying = snapshot?.currentTrack ?? null;

  return (
    <div
      onDoubleClick={() => void toggleFullscreen()}
      className="min-h-screen w-screen bg-[radial-gradient(circle_at_top,#2a1020_0%,#07070c_65%)] text-zinc-100 flex flex-col items-center justify-center p-6 select-none relative overflow-hidden"
    >
      {/* Top-right fullscreen toggle for 2nd display / projector */}
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen for Different Display (F)'}
        aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
        className="absolute top-4 right-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 px-3 py-2 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition cursor-pointer"
      >
        {isFullscreen ? (
          <>
            <Minimize2 className="w-4 h-4" />
            <span>Exit Fullscreen</span>
          </>
        ) : (
          <>
            <Maximize2 className="w-4 h-4" />
            <span>Fullscreen Display</span>
          </>
        )}
      </button>

      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0e0e18]/90 backdrop-blur-xl shadow-[0_28px_90px_rgba(0,0,0,0.85)] p-6 space-y-5 text-center">
        {/* Header */}
        <div className="flex flex-col items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-rose-500/15 border border-rose-400/30 px-3 py-1 text-xs font-semibold text-rose-200">
            <Smartphone className="w-3.5 h-3.5 text-rose-300" />
            <span>Musique Phone Queue</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            Scan to Request a Song
          </h1>
          <p className="text-xs text-zinc-400 max-w-sm">
            Search YouTube or YT Music from your phone and see live queue timing for your song.
          </p>
        </div>

        {/* Large crisp QR code */}
        <div className="mx-auto w-64 h-64 sm:w-72 sm:h-72 rounded-3xl bg-white p-4 shadow-2xl">
          <QrCodeGraphic value={joinUrl} size={320} />
        </div>

        {/* Live Now Playing & Phone Requests */}
        <div className="rounded-2xl border border-white/10 bg-black/35 p-3 text-left space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Disc3
                className={`w-3.5 h-3.5 text-rose-400 shrink-0 ${
                  snapshot?.isPlaying ? 'animate-spin [animation-duration:6s]' : ''
                }`}
              />
              <span className="truncate text-zinc-200 font-medium">
                {nowPlaying ? nowPlaying.title : 'Ready for requests'}
              </span>
            </div>
            <span className="text-[11px] text-emerald-300 tabular-nums shrink-0 font-semibold">
              {addedCount} added
            </span>
          </div>

          {recentItems.length > 0 && (
            <div className="space-y-1 max-h-24 overflow-y-auto pt-1 border-t border-white/[0.06]">
              {recentItems.slice(0, 4).map((item) => (
                <div
                  key={item.requestId}
                  className="flex items-center justify-between gap-2 text-[11px] text-zinc-300"
                >
                  <span className="truncate">{item.title}</span>
                  <span className="text-zinc-500 shrink-0">
                    {item.addedBy || 'Phone'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
