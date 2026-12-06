import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  CheckCircle2,
  Headphones,
  Radio,
  Speaker,
  Square,
  Volume2,
} from 'lucide-react';
import type { AudioRoutingStatePayload } from '../../shared/audioDevices.js';
import {
  checkAudioRoutingCapabilities,
  playDeviceVerificationChime,
  setElementAudioSinkId,
} from '../hooks/useAudioDevices.js';
import {
  MusiqueSyncBus,
  createSyncSenderId,
  loadAudioRoutingSnapshot,
} from '../utils/sync.js';

interface DisplayMediaAudioConstraints extends MediaTrackConstraints {
  suppressLocalAudioPlayback?: boolean;
}

interface ExtendedDisplayMediaOptions extends DisplayMediaStreamOptions {
  selfBrowserSurface?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
  audio?: boolean | DisplayMediaAudioConstraints;
}

const DEFAULT_ROUTING: AudioRoutingStatePayload = {
  mainDeviceId: 'default',
  mainDeviceLabel: 'System Default (Current Speakers / AUX)',
  cueDeviceId: '',
  cueDeviceLabel: 'Not selected',
  activeMode: 'main',
  activeDeviceId: 'default',
  activeDeviceLabel: 'System Default (Current Speakers / AUX)',
  mainVolume: 85,
  cueVolume: 85,
  updatedAt: Date.now(),
};

export function AudioBridgeView() {
  const senderId = useMemo(() => createSyncSenderId(), []);
  const syncBusRef = useRef<MusiqueSyncBus | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [routing, setRouting] = useState<AudioRoutingStatePayload>(
    () => loadAudioRoutingSnapshot() ?? DEFAULT_ROUTING
  );
  const routingRef = useRef<AudioRoutingStatePayload>(routing);
  const [bridgeActive, setBridgeActive] = useState<boolean>(false);
  const bridgeActiveRef = useRef<boolean>(false);
  const [connecting, setConnecting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const capabilities = useMemo(() => checkAudioRoutingCapabilities(window), []);

  useEffect(() => {
    routingRef.current = routing;
  }, [routing]);

  useEffect(() => {
    bridgeActiveRef.current = bridgeActive;
  }, [bridgeActive]);

  const emitStatus = useCallback(
    (active: boolean, activeDeviceId: string, activeDeviceLabel: string, error?: string) => {
      syncBusRef.current?.post({
        type: 'AUDIO_BRIDGE_STATUS',
        senderId,
        active,
        activeDeviceId,
        activeDeviceLabel,
        error,
      });
    },
    [senderId]
  );

  const stopBridge = useCallback(
    (silent = false) => {
      const stream = streamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          track.onended = null;
          track.stop();
        }
        streamRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.srcObject = null;
      }
      setBridgeActive(false);
      emitStatus(false, '', '');
      if (!silent) {
        setStatusNote(
          'Audio Bridge stopped. Main window returned to browser/Windows default output.'
        );
      }
    },
    [emitStatus]
  );

  const applySinkToBridgeAudio = useCallback(
    async (nextRouting: AudioRoutingStatePayload) => {
      const audioEl = audioRef.current;
      if (!audioEl || !bridgeActiveRef.current) return;
      const res = await setElementAudioSinkId(audioEl, nextRouting.activeDeviceId);
      if (res.ok) {
        setErrorMessage(null);
        emitStatus(
          true,
          nextRouting.activeDeviceId,
          nextRouting.activeDeviceLabel
        );
      } else {
        setErrorMessage(res.error || 'Could not switch output device.');
        emitStatus(
          true,
          nextRouting.activeDeviceId,
          nextRouting.activeDeviceLabel,
          res.error
        );
      }
    },
    [emitStatus]
  );

  useEffect(() => {
    const bus = new MusiqueSyncBus();
    syncBusRef.current = bus;

    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'STATE_AUDIO_ROUTING' && msg.senderId !== senderId) {
        setRouting(msg.payload);
        routingRef.current = msg.payload;
        if (bridgeActiveRef.current) {
          void applySinkToBridgeAudio(msg.payload);
        }
      } else if (msg.type === 'CMD_AUDIO_BRIDGE_PING' && msg.senderId !== senderId) {
        void playDeviceVerificationChime(
          msg.deviceId,
          window,
          msg.volumePct ?? 85
        );
      }
    });

    bus.post({ type: 'REQUEST_AUDIO_ROUTING', senderId });

    const handleBeforeUnload = () => {
      const s = streamRef.current;
      if (s) {
        for (const track of s.getTracks()) {
          track.stop();
        }
      }
      bus.post({
        type: 'AUDIO_BRIDGE_STATUS',
        senderId,
        active: false,
        activeDeviceId: '',
        activeDeviceLabel: '',
      });
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsub();
      handleBeforeUnload();
      bus.close();
      syncBusRef.current = null;
    };
  }, [applySinkToBridgeAudio, senderId]);

  const handleStartBridge = async () => {
    setErrorMessage(null);
    setStatusNote(null);

    if (!capabilities.supportsTabCaptureBridge) {
      setErrorMessage('This browser does not support getDisplayMedia() tab capture.');
      return;
    }
    if (!capabilities.supportsElementSinkId) {
      setErrorMessage(
        'This browser does not support HTMLMediaElement.setSinkId() for routing output devices.'
      );
      return;
    }

    stopBridge(true);
    setConnecting(true);

    try {
      const options: ExtendedDisplayMediaOptions = {
        video: {
          displaySurface: 'browser',
        },
        audio: {
          suppressLocalAudioPlayback: true,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
      };

      const captured = await navigator.mediaDevices.getDisplayMedia(options);
      const audioTracks = captured.getAudioTracks();
      const videoTracks = captured.getVideoTracks();

      if (audioTracks.length === 0) {
        for (const track of captured.getTracks()) {
          track.stop();
        }
        const msg =
          'No tab audio was shared. Click Connect again, pick the "musique" browser tab, and keep "Also share tab audio" ON.';
        setErrorMessage(msg);
        emitStatus(false, '', '', msg);
        return;
      }

      // Pause frame processing on the video track without tearing down tab capture
      for (const vt of videoTracks) {
        vt.enabled = false;
        vt.onended = () => {
          stopBridge();
        };
      }
      audioTracks[0].onended = () => {
        stopBridge();
      };

      streamRef.current = captured;
      const audioOnlyStream = new MediaStream(audioTracks);
      const audioEl = audioRef.current;
      if (!audioEl) {
        throw new Error('Bridge audio output element not ready.');
      }

      audioEl.srcObject = audioOnlyStream;
      audioEl.volume = 1;
      audioEl.muted = false;

      const currentRouting = routingRef.current;
      const sinkRes = await setElementAudioSinkId(
        audioEl,
        currentRouting.activeDeviceId
      );
      if (!sinkRes.ok) {
        throw new Error(sinkRes.error || 'Could not apply selected audio sink.');
      }

      await audioEl.play();
      bridgeActiveRef.current = true;
      setBridgeActive(true);
      setStatusNote(
        `Routing live to ${currentRouting.activeDeviceLabel}. You can minimize this window while using Musique.`
      );
      emitStatus(
        true,
        currentRouting.activeDeviceId,
        currentRouting.activeDeviceLabel
      );
    } catch (err) {
      const isCancelled =
        err instanceof DOMException && err.name === 'NotAllowedError';
      const msg = isCancelled
        ? 'Tab sharing cancelled. Select the "musique" browser tab and click Share to enable hardware speaker vs headphone routing.'
        : err instanceof Error
          ? err.message
          : 'Could not start tab audio routing.';
      setErrorMessage(msg);
      emitStatus(false, '', '', msg);
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07080e] text-zinc-100 flex items-center justify-center p-4">
      {/* Offscreen HTMLAudioElement running inside its own separate WebContents so suppressLocalAudioPlayback never mutes or loops back */}
      <audio ref={audioRef} autoPlay playsInline className="hidden" />

      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0d101b] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                bridgeActive
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300'
                  : 'bg-sky-500/20 border-sky-400/40 text-sky-300'
              }`}
            >
              <AudioWaveform className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-sm font-bold text-white">
                Musique Audio Output Bridge
              </h1>
              <p className="text-[11px] text-zinc-400">
                Bypass Windows Default for YouTube Speakers vs Headphones
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border ${
              bridgeActive
                ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                : 'bg-white/[0.06] border-white/15 text-zinc-300'
            }`}
          >
            <Radio
              className={`w-3 h-3 ${bridgeActive ? 'text-emerald-400 animate-pulse' : 'text-zinc-400'}`}
            />
            <span>{bridgeActive ? 'Routed Live' : 'Standby'}</span>
          </span>
        </div>

        <div className="p-5 space-y-4">
          {/* Active Output Routing Overview */}
          <div className="grid grid-cols-1 gap-2.5">
            <div
              className={`rounded-xl border p-3 transition ${
                routing.activeMode === 'main'
                  ? 'border-rose-400/50 bg-rose-950/20'
                  : 'border-white/10 bg-black/35'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-200">
                  <Speaker className="w-3.5 h-3.5 text-rose-400" />
                  <span>Main Room / AUX Output</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {routing.activeMode === 'main' && bridgeActive && (
                    <span className="rounded-full bg-rose-500/25 border border-rose-400/45 px-2 py-0.5 text-[10px] font-semibold text-rose-100">
                      Active Now
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void playDeviceVerificationChime(
                        routing.mainDeviceId,
                        window,
                        routing.mainVolume
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2 py-0.5 text-[10px] text-zinc-200 cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>Ping</span>
                  </button>
                </div>
              </div>
              <div className="mt-1.5 text-xs font-medium text-white truncate">
                {routing.mainDeviceLabel}
              </div>
            </div>

            <div
              className={`rounded-xl border p-3 transition ${
                routing.activeMode === 'cue'
                  ? 'border-emerald-400/50 bg-emerald-950/25'
                  : 'border-white/10 bg-black/35'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-200">
                  <Headphones className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Headphones / Mashup Cue</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {routing.activeMode === 'cue' && bridgeActive && (
                    <span className="rounded-full bg-emerald-500/25 border border-emerald-400/45 px-2 py-0.5 text-[10px] font-semibold text-emerald-100">
                      Cueing Now
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void playDeviceVerificationChime(
                        routing.cueDeviceId || undefined,
                        window,
                        routing.cueVolume
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2 py-0.5 text-[10px] text-zinc-200 cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>Ping</span>
                  </button>
                </div>
              </div>
              <div className="mt-1.5 text-xs font-medium text-white truncate">
                {routing.cueDeviceLabel || 'Select headphones in Audio settings'}
              </div>
            </div>
          </div>

          {/* Primary Action */}
          {!bridgeActive ? (
            <button
              type="button"
              onClick={() => void handleStartBridge()}
              disabled={connecting}
              className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-60 px-4 py-3 text-xs font-bold text-slate-950 shadow-lg transition cursor-pointer"
            >
              {connecting
                ? 'Choose "musique" Tab in Browser Prompt...'
                : 'Connect "musique" Tab & Route Audio'}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex-1 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Connected! Minimize this window — sound follows Main AUX &amp; Headphone Cue automatically.
                </span>
              </div>
              <button
                type="button"
                onClick={() => stopBridge()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 px-3 py-2 text-xs font-semibold text-rose-200 cursor-pointer shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          )}

          {statusNote && !errorMessage && (
            <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200">
              {statusNote}
            </div>
          )}

          {errorMessage && (
            <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Setup Checklist */}
          <div className="rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-[11px] text-zinc-400 leading-relaxed space-y-1">
            <div className="font-semibold text-zinc-200">Quick 1-time setup:</div>
            <p>
              1. Click <strong className="text-zinc-200">Connect &ldquo;musique&rdquo; Tab &amp; Route Audio</strong> above.
            </p>
            <p>
              2. In the browser picker, click the <strong className="text-zinc-200">Tab</strong> list, choose <strong className="text-white">musique</strong>, leave <strong className="text-emerald-300">Also share tab audio</strong> checked, and click <strong className="text-zinc-200">Share</strong>.
            </p>
            <p>
              3. Keep this window open (you can minimize it) — it isolates YouTube from Windows Default speakers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
