import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  classifyAudioDeviceCategory,
  toSinkIdArgument,
  type AudioOutputDeviceInfo,
  type AudioRoutingStatePayload,
  type HostAudioDevicesResponse,
} from '../../shared/audioDevices.js';
import {
  MusiqueSyncBus,
  createSyncSenderId,
  saveAudioRoutingSnapshot,
} from '../utils/sync.js';

const MAIN_AUDIO_KEY = 'musique.mainAudioDeviceId.v1';
const CUE_AUDIO_KEY = 'musique.cueAudioDeviceId.v1';
const CUE_VOLUME_KEY = 'musique.cueAudioVolume.v1';
const CUE_MUTED_KEY = 'musique.cueAudioMuted.v1';

export function loadSavedCueVolume(): number {
  try {
    const raw = localStorage.getItem(CUE_VOLUME_KEY);
    if (raw === null) return 85;
    const num = Number(raw);
    return Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : 85;
  } catch {
    return 85;
  }
}

export function loadSavedCueMuted(): boolean {
  try {
    return localStorage.getItem(CUE_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

interface MediaDevicesWithAudioOutput extends MediaDevices {
  selectAudioOutput?: (options?: { deviceId?: string }) => Promise<MediaDeviceInfo>;
  setPreferredSinkId?: (sinkId: string) => Promise<void>;
}

interface AudioContextWithSinkId extends AudioContext {
  setSinkId?: (sinkId: string) => Promise<void>;
}

type HTMLMediaElementWithSinkId = HTMLMediaElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

function loadSavedDeviceId(key: string, fallback = ''): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function saveDeviceId(key: string, deviceId: string): void {
  try {
    if (deviceId) {
      localStorage.setItem(key, deviceId);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function checkAudioRoutingCapabilities(win: Window = window): {
  supportsPreferredSinkId: boolean;
  supportsSelectAudioOutput: boolean;
  supportsAudioContextSinkId: boolean;
  supportsElementSinkId: boolean;
  supportsTabCaptureBridge: boolean;
} {
  const md = win.navigator?.mediaDevices as MediaDevicesWithAudioOutput | undefined;
  const AudioCtx = (win as unknown as {
    AudioContext?: typeof AudioContext & { prototype?: AudioContextWithSinkId };
  }).AudioContext;
  const MediaElProto = (win as unknown as {
    HTMLMediaElement?: { prototype?: HTMLMediaElementWithSinkId };
  }).HTMLMediaElement?.prototype;
  return {
    supportsPreferredSinkId: Boolean(md && typeof md.setPreferredSinkId === 'function'),
    supportsSelectAudioOutput: Boolean(md && typeof md.selectAudioOutput === 'function'),
    supportsAudioContextSinkId: Boolean(
      AudioCtx?.prototype && typeof AudioCtx.prototype.setSinkId === 'function'
    ),
    supportsElementSinkId: Boolean(
      MediaElProto && typeof MediaElProto.setSinkId === 'function'
    ),
    supportsTabCaptureBridge: Boolean(md && typeof md.getDisplayMedia === 'function'),
  };
}

/**
 * Applies `.setSinkId()` on a same-origin HTMLAudioElement / HTMLVideoElement cleanly.
 */
export async function setElementAudioSinkId(
  element: HTMLMediaElement,
  deviceId?: string
): Promise<{ ok: boolean; error?: string }> {
  const mediaEl = element as HTMLMediaElementWithSinkId;
  if (typeof mediaEl.setSinkId !== 'function') {
    return {
      ok: false,
      error: 'Browser does not support HTMLMediaElement.setSinkId().',
    };
  }
  try {
    await mediaEl.setSinkId(toSinkIdArgument(deviceId));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to route audio element to selected output device.',
    };
  }
}

/**
 * Applies document-level audio output routing to a specific top-level window/tab
 * (which also covers child frames like YouTube embeds in Chromium `setPreferredSinkId` builds).
 */
export async function applyWindowPreferredAudioOutput(
  targetWindow: Window,
  deviceId: string
): Promise<{ ok: boolean; unsupported?: boolean; error?: string }> {
  const md = targetWindow.navigator?.mediaDevices as
    | MediaDevicesWithAudioOutput
    | undefined;
  if (!md || typeof md.setPreferredSinkId !== 'function') {
    return {
      ok: false,
      unsupported: true,
      error: 'Browser does not expose document setPreferredSinkId() for cross-origin iframes.',
    };
  }

  try {
    // Empty string resets to system default in the spec; 'default' uses default sink
    await md.setPreferredSinkId(toSinkIdArgument(deviceId));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to switch window audio output',
    };
  }
}

/**
 * Plays a gentle 2-note DJ verification chime through the specified AudioContext sinkId
 * so the user can physically confirm headphone/Bluetooth vs speaker routing.
 */
export async function playDeviceVerificationChime(
  deviceId?: string,
  targetWindow: Window = window,
  volumePct = 85
): Promise<{ ok: boolean; error?: string }> {
  const AudioCtxCtor = (targetWindow as unknown as {
    AudioContext?: new (options?: AudioContextOptions & { sinkId?: string }) => AudioContextWithSinkId;
  }).AudioContext;

  if (!AudioCtxCtor) {
    return { ok: false, error: 'Web Audio API is unavailable' };
  }

  let ctx: AudioContextWithSinkId | null = null;
  try {
    const cleanSink = deviceId && deviceId !== 'default' ? deviceId : undefined;
    ctx = new AudioCtxCtor(cleanSink ? { sinkId: cleanSink } : undefined);
    if (cleanSink && typeof ctx.setSinkId === 'function') {
      await ctx.setSinkId(cleanSink);
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (volumePct <= 0) {
      void ctx.close().catch(() => {});
      return { ok: true };
    }
    const scale = Math.max(0.05, Math.min(1, volumePct / 100));
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14 * scale, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.09 * scale, now + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    gain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(523.25, now); // C5
    osc1.frequency.setValueAtTime(783.99, now + 0.12); // G5
    osc1.connect(gain);
    osc1.start(now);
    osc1.stop(now + 0.36);

    window.setTimeout(() => {
      void ctx?.close().catch(() => {});
    }, 500);

    return { ok: true };
  } catch (err) {
    void ctx?.close().catch(() => {});
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not send test chime to device',
    };
  }
}

export function useAudioDevices() {
  const [browserDevices, setBrowserDevices] = useState<AudioOutputDeviceInfo[]>([]);
  const [laptopDevices, setLaptopDevices] = useState<AudioOutputDeviceInfo[]>([]);
  const [canQueryHost, setCanQueryHost] = useState<boolean>(false);
  const [hostPlatform, setHostPlatform] = useState<string>('');
  const [labelsHidden, setLabelsHidden] = useState<boolean>(false);
  const [scanning, setScanning] = useState<boolean>(false);
  const [lastScanError, setLastScanError] = useState<string | null>(null);

  const [mainDeviceId, setMainDeviceIdState] = useState<string>(() =>
    loadSavedDeviceId(MAIN_AUDIO_KEY, 'default')
  );
  const [cueDeviceId, setCueDeviceIdState] = useState<string>(() =>
    loadSavedDeviceId(CUE_AUDIO_KEY, '')
  );
  const [cueVolume, setCueVolumeState] = useState<number>(() =>
    loadSavedCueVolume()
  );
  const [cueMuted, setCueMutedState] = useState<boolean>(() =>
    loadSavedCueMuted()
  );

  const [audioBridgeActive, setAudioBridgeActive] = useState<boolean>(false);
  const [audioBridgeDeviceLabel, setAudioBridgeDeviceLabel] = useState<string>('');
  const [audioBridgeError, setAudioBridgeError] = useState<string | null>(null);
  const audioBridgeActiveRef = useRef<boolean>(false);
  const bridgeWinRef = useRef<Window | null>(null);
  const bridgeBusRef = useRef<MusiqueSyncBus | null>(null);
  const bridgeSenderId = useMemo(() => createSyncSenderId(), []);

  const capabilities = useMemo(() => checkAudioRoutingCapabilities(window), []);

  useEffect(() => {
    audioBridgeActiveRef.current = audioBridgeActive;
  }, [audioBridgeActive]);

  useEffect(() => {
    const bus = new MusiqueSyncBus();
    bridgeBusRef.current = bus;
    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'AUDIO_BRIDGE_STATUS') {
        setAudioBridgeActive(Boolean(msg.active));
        setAudioBridgeDeviceLabel(msg.activeDeviceLabel || '');
        setAudioBridgeError(msg.error || null);
      }
    });
    return () => {
      unsub();
      bus.close();
      bridgeBusRef.current = null;
    };
  }, []);

  const setMainDeviceId = useCallback((id: string) => {
    const next = id || 'default';
    setMainDeviceIdState(next);
    saveDeviceId(MAIN_AUDIO_KEY, next);
  }, []);

  const setCueDeviceId = useCallback((id: string) => {
    setCueDeviceIdState(id);
    saveDeviceId(CUE_AUDIO_KEY, id);
  }, []);

  const setCueVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    setCueVolumeState(clamped);
    try {
      localStorage.setItem(CUE_VOLUME_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setCueMuted = useCallback((muted: boolean) => {
    setCueMutedState(muted);
    try {
      localStorage.setItem(CUE_MUTED_KEY, muted ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const scanDevices = useCallback(async () => {
    setScanning(true);
    setLastScanError(null);
    try {
      // 1. Enumerate browser MediaDevices outputs
      const md = navigator.mediaDevices;
      if (md && typeof md.enumerateDevices === 'function') {
        const list = await md.enumerateDevices();
        const outputs = list.filter((d) => d.kind === 'audiooutput');
        const hasBlankLabel = outputs.some((d) => !d.label.trim());
        setLabelsHidden(hasBlankLabel && outputs.length > 0);

        const mappedBrowser: AudioOutputDeviceInfo[] = outputs.map((d, idx) => {
          const fallbackLabel =
            d.deviceId === 'default'
              ? 'Default Audio Output'
              : d.deviceId === 'communications'
                ? 'Communications Output'
                : `Audio Output ${idx + 1}`;
          const label = d.label.trim() || fallbackLabel;
          return {
            id: d.deviceId,
            label,
            category: classifyAudioDeviceCategory(d.label.trim(), d.deviceId),
            source: 'browser',
            isDefault: d.deviceId === 'default',
            canRouteSinkId: true,
          };
        });
        setBrowserDevices(mappedBrowser);
      }

      // 2. Query host laptop playback endpoints if running locally on Windows
      try {
        const res = await fetch('/api/audio/devices');
        if (res.ok) {
          const data = (await res.json()) as HostAudioDevicesResponse;
          setCanQueryHost(Boolean(data.canQueryHost));
          setHostPlatform(data.platform || '');
          setLaptopDevices(Array.isArray(data.hostDevices) ? data.hostDevices : []);
        }
      } catch {
        // Offline / serverless optional
      }
    } catch (err) {
      setLastScanError(
        err instanceof Error ? err.message : 'Unable to enumerate audio devices'
      );
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void scanDevices();
    const md = navigator.mediaDevices;
    if (!md || typeof md.addEventListener !== 'function') return;

    const handleDeviceChange = () => {
      void scanDevices();
    };
    md.addEventListener('devicechange', handleDeviceChange);
    return () => {
      md.removeEventListener('devicechange', handleDeviceChange);
    };
  }, [scanDevices]);

  const pickAudioOutputNative = useCallback(async (): Promise<AudioOutputDeviceInfo | null> => {
    const md = navigator.mediaDevices as MediaDevicesWithAudioOutput | undefined;
    if (!md || typeof md.selectAudioOutput !== 'function') {
      return null;
    }
    try {
      const picked = await md.selectAudioOutput();
      const info: AudioOutputDeviceInfo = {
        id: picked.deviceId,
        label: picked.label || 'Selected Headphone / Audio Device',
        category: classifyAudioDeviceCategory(picked.label || '', picked.deviceId),
        source: 'browser',
        isDefault: picked.deviceId === 'default',
        canRouteSinkId: true,
      };
      await scanDevices();
      return info;
    } catch {
      return null;
    }
  }, [scanDevices]);

  const unlockAudioLabels = useCallback(async (): Promise<boolean> => {
    const md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') {
      return false;
    }
    try {
      const stream = await md.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) {
        track.stop();
      }
      await scanDevices();
      return true;
    } catch {
      return false;
    }
  }, [scanDevices]);

  const mergedDevices = useMemo(() => {
    const knownBrowserLabels = new Set(
      browserDevices
        .filter((d) => !d.isDefault && d.label)
        .map((d) => d.label.toLowerCase())
    );
    const extraHostDevices = laptopDevices.filter(
      (hd) => !knownBrowserLabels.has(hd.label.toLowerCase())
    );
    return [...browserDevices, ...extraHostDevices];
  }, [browserDevices, laptopDevices]);

  const routableBrowserDevices = useMemo(
    () => browserDevices.filter((d) => d.canRouteSinkId),
    [browserDevices]
  );

  const selectedMainDevice = useMemo(
    () =>
      routableBrowserDevices.find((d) => d.id === mainDeviceId) ??
      routableBrowserDevices[0] ??
      null,
    [routableBrowserDevices, mainDeviceId]
  );

  const selectedCueDevice = useMemo(
    () =>
      mergedDevices.find((d) => d.id === cueDeviceId) ??
      null,
    [mergedDevices, cueDeviceId]
  );

  const openAudioBridgeWindow = useCallback(
    (routingState?: AudioRoutingStatePayload): boolean => {
      if (routingState) {
        saveAudioRoutingSnapshot(routingState);
        bridgeBusRef.current?.post({
          type: 'STATE_AUDIO_ROUTING',
          senderId: bridgeSenderId,
          payload: routingState,
        });
      }
      if (bridgeWinRef.current && !bridgeWinRef.current.closed) {
        bridgeWinRef.current.focus();
        return true;
      }
      const win = window.open(
        '/audio-bridge',
        'musique-audio-bridge',
        'popup=yes,width=480,height=600,resizable=yes'
      );
      if (!win) {
        setAudioBridgeError(
          'Pop-up window blocked by browser. Allow pop-ups for localhost / musique or open /audio-bridge in a new tab.'
        );
        return false;
      }
      setAudioBridgeError(null);
      bridgeWinRef.current = win;
      return true;
    },
    [bridgeSenderId]
  );

  const pingAudioDevice = useCallback(
    async (
      deviceId?: string,
      volumePct = 85
    ): Promise<{ ok: boolean; error?: string }> => {
      if (audioBridgeActiveRef.current && bridgeBusRef.current) {
        // When main tab is locally muted via suppressLocalAudioPlayback, play ping
        // from the unmuted Audio Output Bridge window so it hits the target device directly.
        bridgeBusRef.current.post({
          type: 'CMD_AUDIO_BRIDGE_PING',
          senderId: bridgeSenderId,
          deviceId,
          volumePct,
        });
        return { ok: true };
      }
      return playDeviceVerificationChime(deviceId, window, volumePct);
    },
    [bridgeSenderId]
  );

  return {
    browserDevices,
    routableBrowserDevices,
    laptopDevices,
    mergedDevices,
    mainDeviceId,
    cueDeviceId,
    cueVolume,
    cueMuted,
    selectedMainDevice,
    selectedCueDevice,
    setMainDeviceId,
    setCueDeviceId,
    setCueVolume,
    setCueMuted,
    labelsHidden,
    canQueryHost,
    hostPlatform,
    scanning,
    lastScanError,
    capabilities,
    audioBridgeActive,
    audioBridgeDeviceLabel,
    audioBridgeError,
    scanDevices,
    pickAudioOutputNative,
    unlockAudioLabels,
    openAudioBridgeWindow,
    pingAudioDevice,
  };
}
