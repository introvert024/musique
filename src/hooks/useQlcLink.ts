import { useCallback, useEffect, useRef, useState } from 'react';
import { MusiqueSyncBus, createSyncSenderId } from '../utils/sync.js';
import { QlcBrowserDirectClient } from '../utils/qlcBrowserClient.js';

export type QlcEnergyMode = 'AUTO' | 'CHILL' | 'GROOVE' | 'WAVE' | 'FIRE' | 'DROP' | 'SPEECH';
export type QlcParMode = 'CYBER' | 'FIRE' | 'RAINBOW' | 'BOUNCE' | 'WAVE' | 'CHILL' | 'OFF';
export type QlcMoverMode = 'FIG8' | 'CIRCLE' | 'XCROSS' | 'SLOW' | 'SNAP' | 'COLOR';
export type QlcFlashType = 'kick' | 'strobe' | 'blinder' | 'double-strobe' | 'drop-impact' | 'stopall';

export interface QlcStatusSnapshot {
  canControlLocalQlc: boolean;
  enabled: boolean;
  connected: boolean;
  qlcConnected?: boolean;
  host: string;
  wsPort: number;
  oscPort: number;
  syncOffsetMs: number;
  autoStrobe: boolean;
  autoBlackout: boolean;
  randomVariety: boolean;
  lockFullAuto: boolean;
  manualMode: QlcEnergyMode;
  activeMode: Exclude<QlcEnergyMode, 'AUTO'>;
  activePar: QlcParMode;
  activeMover: QlcMoverMode;
  bpm: number;
  beatCount: number;
  lastError: string | null;
}

interface SavedQlcPrefs {
  enabled?: boolean;
  host?: string;
  wsPort?: number;
  oscPort?: number;
  syncOffsetMs?: number;
  autoStrobe?: boolean;
  autoBlackout?: boolean;
  randomVariety?: boolean;
  lockFullAuto?: boolean;
  manualBpm?: number;
}

const QLC_PREFS_KEY = 'musique.qlc.brain.v2';

function loadSavedQlcPrefs(): SavedQlcPrefs {
  try {
    const raw = localStorage.getItem(QLC_PREFS_KEY);
    return raw ? (JSON.parse(raw) as SavedQlcPrefs) : {};
  } catch {
    return {};
  }
}

function saveQlcPrefs(prefs: SavedQlcPrefs): void {
  try {
    localStorage.setItem(QLC_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

const DEFAULT_STATUS: QlcStatusSnapshot = {
  canControlLocalQlc: true,
  enabled: false,
  connected: false,
  qlcConnected: false,
  host: '127.0.0.1',
  wsPort: 8888,
  oscPort: 7701,
  syncOffsetMs: 0,
  autoStrobe: true,
  autoBlackout: true,
  randomVariety: true,
  lockFullAuto: true,
  manualMode: 'AUTO',
  activeMode: 'GROOVE',
  activePar: 'CYBER',
  activeMover: 'FIG8',
  bpm: 120,
  beatCount: 0,
  lastError: null,
};

export function useQlcLink(opts: {
  isPlaying: boolean;
  currentTime: number;
  isCrossfading: boolean;
  audioBridgeActive: boolean;
}) {
  const { isPlaying, currentTime, isCrossfading, audioBridgeActive } = opts;
  const senderId = useRef(createSyncSenderId());
  const savedPrefs = useRef<SavedQlcPrefs>(loadSavedQlcPrefs());

  const [status, setStatus] = useState<QlcStatusSnapshot>(() => ({
    ...DEFAULT_STATUS,
    ...savedPrefs.current,
  }));
  const [manualBpm, setManualBpm] = useState<number>(
    savedPrefs.current.manualBpm && savedPrefs.current.manualBpm >= 60
      ? savedPrefs.current.manualBpm
      : 124
  );
  const [usingFftTelemetry, setUsingFftTelemetry] = useState(false);
  const [isDirectBrowserWs, setIsDirectBrowserWs] = useState(false);
  const [detectingQlc, setDetectingQlc] = useState(false);

  const lastFftAtRef = useRef<number>(0);
  const tapTimesRef = useRef<number[]>([]);
  const directClientRef = useRef<QlcBrowserDirectClient | null>(null);
  const useDirectBrowserRef = useRef(false);
  const playbackRef = useRef({ isPlaying, currentTime, isCrossfading, audioBridgeActive });
  playbackRef.current = { isPlaying, currentTime, isCrossfading, audioBridgeActive };

  const statusRef = useRef(status);
  statusRef.current = status;

  const activateDirectBrowserClient = useCallback((prefs?: SavedQlcPrefs) => {
    if (!directClientRef.current) {
      directClientRef.current = new QlcBrowserDirectClient((next) => {
        setStatus(next);
      });
    }
    useDirectBrowserRef.current = true;
    setIsDirectBrowserWs(true);

    const p = prefs ?? savedPrefs.current;
    const configured = directClientRef.current.configure({
      enabled: Boolean(p.enabled),
      ...(typeof p.host === 'string' ? { host: p.host } : {}),
      ...(typeof p.wsPort === 'number' ? { wsPort: p.wsPort } : {}),
      ...(typeof p.oscPort === 'number' ? { oscPort: p.oscPort } : {}),
      ...(typeof p.syncOffsetMs === 'number' ? { syncOffsetMs: p.syncOffsetMs } : {}),
      ...(typeof p.autoStrobe === 'boolean' ? { autoStrobe: p.autoStrobe } : {}),
      ...(typeof p.autoBlackout === 'boolean' ? { autoBlackout: p.autoBlackout } : {}),
      ...(typeof p.randomVariety === 'boolean' ? { randomVariety: p.randomVariety } : {}),
      ...(typeof p.lockFullAuto === 'boolean' ? { lockFullAuto: p.lockFullAuto } : {}),
    });
    setStatus(configured);
    return configured;
  }, []);

  const postTelemetry = useCallback((payload: Record<string, unknown>) => {
    if (!statusRef.current.enabled || !statusRef.current.canControlLocalQlc) return;
    if (useDirectBrowserRef.current && directClientRef.current) {
      directClientRef.current.ingestTelemetry(payload);
      return;
    }
    void fetch('/api/qlc/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }, []);

  const updateConfig = useCallback(async (patch: Record<string, unknown>) => {
    const nextPrefs: SavedQlcPrefs = {
      ...savedPrefs.current,
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.host === 'string' ? { host: patch.host } : {}),
      ...(typeof patch.wsPort === 'number' ? { wsPort: patch.wsPort } : {}),
      ...(typeof patch.oscPort === 'number' ? { oscPort: patch.oscPort } : {}),
      ...(typeof patch.syncOffsetMs === 'number'
        ? { syncOffsetMs: patch.syncOffsetMs }
        : {}),
      ...(typeof patch.autoStrobe === 'boolean'
        ? { autoStrobe: patch.autoStrobe }
        : {}),
      ...(typeof patch.autoBlackout === 'boolean'
        ? { autoBlackout: patch.autoBlackout }
        : {}),
      ...(typeof patch.randomVariety === 'boolean'
        ? { randomVariety: patch.randomVariety }
        : {}),
      ...(typeof patch.lockFullAuto === 'boolean'
        ? { lockFullAuto: patch.lockFullAuto }
        : {}),
    };
    savedPrefs.current = nextPrefs;
    saveQlcPrefs(nextPrefs);

    if (useDirectBrowserRef.current && directClientRef.current) {
      const next = directClientRef.current.configure(patch);
      setStatus(next);
      return next;
    }

    try {
      const res = await fetch('/api/qlc/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const next = (await res.json()) as QlcStatusSnapshot;
        if (!next.canControlLocalQlc) {
          return activateDirectBrowserClient(nextPrefs);
        }
        setStatus(next);
        return next;
      }
    } catch {
      // Ignore network errors
    }
    return statusRef.current;
  }, [activateDirectBrowserClient]);

  const autoDetectQlc = useCallback(async () => {
    setDetectingQlc(true);
    try {
      let next: QlcStatusSnapshot = statusRef.current;
      if (useDirectBrowserRef.current && directClientRef.current) {
        next = await directClientRef.current.autoDetect();
      } else {
        const res = await fetch('/api/qlc/probe', { method: 'POST' });
        if (res.ok) {
          next = (await res.json()) as QlcStatusSnapshot;
        }
      }
      setStatus(next);
      if (next.connected) {
        const nextPrefs: SavedQlcPrefs = {
          ...savedPrefs.current,
          enabled: next.enabled,
          host: next.host,
          wsPort: next.wsPort,
        };
        savedPrefs.current = nextPrefs;
        saveQlcPrefs(nextPrefs);
      }
      return next;
    } catch {
      return statusRef.current;
    } finally {
      setDetectingQlc(false);
    }
  }, []);

  // Sync saved preferences to server (or browser-direct WebSocket on Vercel) on initial mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const p = savedPrefs.current;
        const statusRes = await fetch('/api/qlc/status');
        if (!active) return;

        if (statusRes.ok) {
          const initialStatus = (await statusRes.json()) as QlcStatusSnapshot;
          if (!initialStatus.canControlLocalQlc) {
            activateDirectBrowserClient(p);
            return;
          }

          if (Object.keys(p).length > 0) {
            const res = await fetch('/api/qlc/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                enabled: Boolean(p.enabled),
                host: p.host,
                wsPort: p.wsPort,
                oscPort: p.oscPort,
                syncOffsetMs: p.syncOffsetMs,
                autoStrobe: p.autoStrobe,
                autoBlackout: p.autoBlackout,
                randomVariety: p.randomVariety,
                lockFullAuto: p.lockFullAuto,
              }),
            });
            if (active && res.ok) {
              setStatus((await res.json()) as QlcStatusSnapshot);
              return;
            }
          }

          setStatus(initialStatus);
        }
      } catch {
        // Ignore offline/serverless init
      }
    })();
    return () => {
      active = false;
      directClientRef.current?.dispose();
      directClientRef.current = null;
      useDirectBrowserRef.current = false;
    };
  }, [activateDirectBrowserClient]);

  // Poll QLC+ connection status smoothly while link is enabled (local Node bridge only)
  useEffect(() => {
    if (!status.enabled || isDirectBrowserWs) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/qlc/status');
        if (res.ok) {
          setStatus((await res.json()) as QlcStatusSnapshot);
        }
      } catch {
        // Ignore
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [status.enabled, isDirectBrowserWs]);

  // Listen for zero-delay FFT audio telemetry from AudioBridgeView over BroadcastChannel
  useEffect(() => {
    const bus = new MusiqueSyncBus();
    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'QLC_AUDIO_TELEMETRY' && msg.senderId !== senderId.current) {
        lastFftAtRef.current = Date.now();
        setUsingFftTelemetry(true);
        postTelemetry({
          isPlaying: playbackRef.current.isPlaying,
          bass: msg.bass,
          mid: msg.mid,
          high: msg.high,
          rms: msg.rms,
          beat: msg.beat,
          drop: msg.drop,
          buildup: msg.buildup,
          bpm: msg.bpm,
          isCrossfading: playbackRef.current.isCrossfading,
          source: 'bridge-fft',
        });
      }
    });
    return () => {
      unsub();
      bus.close();
    };
  }, [postTelemetry]);

  // Immediate Play/Pause & Crossfade notifications for instant blackout / mashup impact
  useEffect(() => {
    if (!status.enabled || !status.canControlLocalQlc) return;
    postTelemetry({
      isPlaying,
      isCrossfading,
      bass: isPlaying ? 0.65 : 0,
      mid: isPlaying ? 0.5 : 0,
      high: isPlaying ? 0.45 : 0,
      rms: isPlaying ? 0.55 : 0,
      beat: isPlaying && isCrossfading,
      bpm: manualBpm,
      source: 'playback-clock',
    });
  }, [isPlaying, isCrossfading, status.enabled, status.canControlLocalQlc, manualBpm, postTelemetry]);

  // Playback-clock beat generator when Audio Bridge FFT is not running
  useEffect(() => {
    if (!status.enabled || !status.canControlLocalQlc || !isPlaying) return;

    const beatIntervalMs = Math.max(333, Math.min(1000, 60000 / Math.max(60, manualBpm)));
    const tickMs = 50;
    let lastBeatIdx = -1;

    const timer = window.setInterval(() => {
      const fftFresh = Date.now() - lastFftAtRef.current < 1500;
      if (fftFresh) return;
      setUsingFftTelemetry(false);

      const lookaheadMs =
        statusRef.current.syncOffsetMs < 0 ? Math.abs(statusRef.current.syncOffsetMs) : 0;
      const nowMs = performance.now() + lookaheadMs;
      const beatIdx = Math.floor(nowMs / beatIntervalMs);
      const isBeat = beatIdx !== lastBeatIdx;
      if (isBeat) lastBeatIdx = beatIdx;

      const phase = (nowMs % beatIntervalMs) / beatIntervalMs;
      const pulseDecay = Math.max(0, 1 - phase * 1.6);
      const bass = playbackRef.current.isCrossfading
        ? 0.72 + pulseDecay * 0.28
        : 0.35 + pulseDecay * 0.55;

      postTelemetry({
        isPlaying: true,
        isCrossfading: playbackRef.current.isCrossfading,
        bass,
        mid: 0.45 + pulseDecay * 0.3,
        high: phase > 0.45 && phase < 0.6 ? 0.72 : 0.32,
        rms: 0.48 + pulseDecay * 0.35,
        beat: isBeat,
        bpm: manualBpm,
        source: 'playback-clock',
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [status.enabled, status.canControlLocalQlc, isPlaying, manualBpm, postTelemetry]);

  const setTempoBpm = useCallback((nextBpm: number) => {
    const clamped = Math.max(60, Math.min(180, Math.round(nextBpm)));
    setManualBpm(clamped);
    savedPrefs.current = { ...savedPrefs.current, manualBpm: clamped };
    saveQlcPrefs(savedPrefs.current);
  }, []);

  const tapBpm = useCallback(() => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2000);
    recent.push(now);
    tapTimesRef.current = recent.slice(-6);
    if (recent.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < recent.length; i += 1) {
        intervals.push(recent[i] - recent[i - 1]);
      }
      const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      if (avg > 250 && avg < 1500) {
        setTempoBpm(60000 / avg);
      }
    }
  }, [setTempoBpm]);

  return {
    status,
    manualBpm,
    usingFftTelemetry,
    isDirectBrowserWs,
    detectingQlc,
    updateConfig,
    autoDetectQlc,
    setTempoBpm,
    tapBpm,
  };
}
