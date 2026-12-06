import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Disc3,
  Headphones,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  AUDIO_CATEGORY_LABELS,
  type HeadphoneCuePreviewPayload,
} from '../../shared/audioDevices.js';
import {
  DEFAULT_CROSSFADE_SETTINGS,
  evaluateOutgoingCrossfadeTrigger,
} from '../../shared/crossfade.js';
import { formatDuration } from '../../shared/url.js';
import {
  applyWindowPreferredAudioOutput,
  playDeviceVerificationChime,
  useAudioDevices,
} from '../hooks/useAudioDevices.js';
import {
  createSyncSenderId,
  loadCuePreviewSnapshot,
  MusiqueSyncBus,
  saveCuePreviewSnapshot,
} from '../utils/sync.js';
import { DualDeckPlayer, type DualDeckTarget } from './DualDeckPlayer.js';

export function HeadphoneCueView() {
  const senderId = useMemo(() => createSyncSenderId(), []);
  const busRef = useRef<MusiqueSyncBus | null>(null);

  const [payload, setPayload] = useState<HeadphoneCuePreviewPayload | null>(() =>
    loadCuePreviewSnapshot()
  );
  const {
    routableBrowserDevices,
    cueDeviceId,
    cueVolume,
    cueMuted,
    setCueDeviceId,
    setCueVolume,
    setCueMuted,
    scanning,
    capabilities,
    scanDevices,
    pickAudioOutputNative,
  } = useAudioDevices();

  const [activeSinkId, setActiveSinkId] = useState<string>(
    () => payload?.cueDeviceId || cueDeviceId || ''
  );
  const [sinkRouteStatus, setSinkRouteStatus] = useState<{
    routed: boolean;
    message: string;
  }>({
    routed: false,
    message: 'Checking browser headphone routing...',
  });

  const [deckMode, setDeckMode] = useState<'outgoing' | 'incoming'>('outgoing');
  const [triggerCount, setTriggerCount] = useState(1);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isCrossfading, setIsCrossfading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState<number>(() => payload?.cueVolume ?? cueVolume);
  const [muted, setMuted] = useState<boolean>(() => payload?.cueMuted ?? cueMuted);
  const [appliedToast, setAppliedToast] = useState(false);

  const autoCrossfadeFiredKeyRef = useRef<string | null>(null);

  useEffect(() => {
    document.title = 'Musique — Headphone Cue Monitor';
    const bus = new MusiqueSyncBus();
    busRef.current = bus;
    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'CMD_SET_CUE_VOLUME' && msg.senderId !== senderId) {
        setVolume(msg.volume);
        setCueVolume(msg.volume);
        if (typeof msg.muted === 'boolean') {
          setMuted(msg.muted);
          setCueMuted(msg.muted);
        }
      }
    });
    return () => {
      unsub();
      bus.close();
      busRef.current = null;
    };
  }, [senderId, setCueVolume, setCueMuted]);

  const applySink = useCallback(async (sinkId: string, labelHint?: string) => {
    if (!sinkId || sinkId === 'default') {
      const res = await applyWindowPreferredAudioOutput(window, '');
      if (res.ok) {
        setSinkRouteStatus({
          routed: true,
          message: 'Using system default output in this Cue window.',
        });
      } else {
        setSinkRouteStatus({
          routed: false,
          message:
            'Select a Bluetooth / Headphone device or use Windows Sound Mixer to isolate this window from Main AUX.',
        });
      }
      return;
    }

    const res = await applyWindowPreferredAudioOutput(window, sinkId);
    if (res.ok) {
      setSinkRouteStatus({
        routed: true,
        message: `Audio routed to ${labelHint || 'selected headphone device'}`,
      });
    } else if (res.unsupported) {
      setSinkRouteStatus({
        routed: false,
        message:
          'Browser lacks setPreferredSinkId() for YouTube iframes — Test Ping still uses your headphones, and you can set Cue window output in Windows Sound Mixer.',
      });
    } else {
      setSinkRouteStatus({
        routed: false,
        message: res.error || 'Click "Route Output" to authorize headphone routing in this window.',
      });
    }
  }, []);

  useEffect(() => {
    const devLabel =
      routableBrowserDevices.find((d) => d.id === activeSinkId)?.label ||
      payload?.cueDeviceLabel;
    void applySink(activeSinkId, devLabel);
  }, [activeSinkId, routableBrowserDevices, payload?.cueDeviceLabel, applySink]);

  const startCueFromBeginning = useCallback((nextPayload?: HeadphoneCuePreviewPayload | null) => {
    const targetPayload = nextPayload ?? payload;
    if (!targetPayload) return;
    autoCrossfadeFiredKeyRef.current = null;
    setDeckMode('outgoing');
    setIsCrossfading(false);
    setTriggerCount((c) => c + 1);
    setIsPlaying(true);
  }, [payload]);

  // Reload whenever main console triggers a new headphone test
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'musique.cue.preview.v1' || !e.newValue) return;
      try {
        const next = JSON.parse(e.newValue) as HeadphoneCuePreviewPayload;
        setPayload(next);
        if (next.cueDeviceId) {
          setActiveSinkId(next.cueDeviceId);
        }
        startCueFromBeginning(next);
      } catch {
        // Ignore parse error
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [startCueFromBeginning]);

  const effectiveFadeSeconds = useMemo(() => {
    if (!payload) return 5;
    return payload.mix.fadeDurationSeconds ?? DEFAULT_CROSSFADE_SETTINGS.durationSeconds;
  }, [payload]);

  const effectiveMixOutSeconds = useMemo(() => {
    if (!payload) return 30;
    if (typeof payload.mix.mixOutAtSeconds === 'number') {
      return Math.max(4, Math.floor(payload.mix.mixOutAtSeconds));
    }
    const dur = Math.max(30, payload.outgoing.durationSeconds || 180);
    return Math.max(4, Math.floor(dur - effectiveFadeSeconds));
  }, [payload, effectiveFadeSeconds]);

  const cueStartSeconds = useMemo(
    () => Math.max(0, effectiveMixOutSeconds - 4),
    [effectiveMixOutSeconds]
  );

  const cueSettings = useMemo(
    () => ({
      ...DEFAULT_CROSSFADE_SETTINGS,
      enabled: true,
      curve: payload?.curve ?? DEFAULT_CROSSFADE_SETTINGS.curve,
      durationSeconds: effectiveFadeSeconds,
      onAutoAdvance: true,
      onManualSkip: true,
    }),
    [payload?.curve, effectiveFadeSeconds]
  );

  const deckTarget: DualDeckTarget | null = useMemo(() => {
    if (!payload) return null;
    if (deckMode === 'outgoing') {
      return {
        track: payload.outgoing,
        itemKey: `cue-out-${payload.outgoing.queueItemId}-${triggerCount}`,
        trigger: 'manual',
        resumeTime: cueStartSeconds,
      };
    }
    return {
      track: payload.incoming,
      itemKey: `cue-in-${payload.incoming.queueItemId}-${triggerCount}`,
      trigger: 'auto',
      resumeTime: Math.max(0, payload.mix.nextStartAtSeconds ?? 0),
      fadeDurationSeconds: effectiveFadeSeconds,
    };
  }, [payload, deckMode, triggerCount, cueStartSeconds, effectiveFadeSeconds]);

  const handleTimeUpdate = useCallback(
    (curr: number, dur: number) => {
      setCurrentTime(curr);
      if (dur > 0) setDuration(dur);
      if (!payload || deckMode !== 'outgoing') return;
      const fireKey = `cue-${triggerCount}`;
      if (autoCrossfadeFiredKeyRef.current === fireKey) return;

      const decision = evaluateOutgoingCrossfadeTrigger({
        currentTime: curr,
        duration: dur,
        settings: cueSettings,
        sessionPaused: false,
        mix: {
          ...payload.mix,
          mixOutAtSeconds: effectiveMixOutSeconds,
          fadeDurationSeconds: effectiveFadeSeconds,
        },
        nextQueueItemId: payload.incoming.queueItemId,
      });

      if (decision.shouldTrigger) {
        autoCrossfadeFiredKeyRef.current = fireKey;
        setDeckMode('incoming');
      }
    },
    [
      payload,
      deckMode,
      triggerCount,
      cueSettings,
      effectiveMixOutSeconds,
      effectiveFadeSeconds,
    ]
  );

  const handlePickNativeInCueWindow = async () => {
    const picked = await pickAudioOutputNative();
    if (!picked) return;
    setActiveSinkId(picked.id);
    setCueDeviceId(picked.id);
    if (payload) {
      saveCuePreviewSnapshot({
        ...payload,
        cueDeviceId: picked.id,
        cueDeviceLabel: picked.label,
      });
    }
    await applySink(picked.id, picked.label);
  };

  const handleApplyMashupToMain = () => {
    if (!payload) return;
    busRef.current?.post({
      type: 'CMD_APPLY_MASHUP_FROM_CUE',
      senderId,
      outgoingQueueItemId: payload.outgoing.queueItemId,
      mix: payload.mix,
    });
    setAppliedToast(true);
    window.setTimeout(() => setAppliedToast(false), 2500);
  };

  if (!payload) {
    return (
      <div className="min-h-screen bg-[#07080d] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
            <Headphones className="w-6 h-6 text-emerald-300" />
          </div>
          <h1 className="font-display text-xl font-bold text-white">
            Headphone Cue Monitor
          </h1>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Open any transition in the DJ Mashup Console on your main Musique window and click <strong>Test in Headphones</strong> to preview your mashup here without interrupting your main AUX audio.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07080d] text-zinc-100 flex flex-col">
      {/* Top Headphone Output Routing Bar */}
      <header className="px-4 py-3 border-b border-white/10 bg-[#0d1019] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center">
            <Headphones className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-sm font-bold text-white">
                Headphone Cue Monitor
              </h1>
              <span className="rounded bg-emerald-500/15 border border-emerald-400/35 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                Isolated Pre-Listen
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Main room speakers stay untouched while you test this mashup
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeSinkId}
            onChange={(e) => {
              setActiveSinkId(e.target.value);
              setCueDeviceId(e.target.value);
            }}
            aria-label="Cue monitor audio output device"
            className="rounded-lg bg-black/65 border border-white/15 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-400 max-w-[230px]"
          >
            <option value="">System Default Output</option>
            {routableBrowserDevices
              .filter((d) => d.id !== 'default')
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} ({AUDIO_CATEGORY_LABELS[d.category]})
                </option>
              ))}
          </select>

          <button
            type="button"
            onClick={() => void scanDevices()}
            disabled={scanning}
            title="Re-scan laptop audio devices"
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 px-2.5 py-1.5 text-xs text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>Detect</span>
          </button>

          {capabilities.supportsSelectAudioOutput && (
            <button
              type="button"
              onClick={() => void handlePickNativeInCueWindow()}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 px-2.5 py-1.5 text-xs font-medium text-sky-200 cursor-pointer"
            >
              <Bluetooth className="w-3.5 h-3.5" />
              <span>Pick Bluetooth / Headphone</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              void playDeviceVerificationChime(
                activeSinkId || undefined,
                window,
                muted ? 0 : volume
              )
            }
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-2.5 py-1.5 text-xs font-medium text-emerald-200 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Ping Headphones</span>
          </button>
        </div>
      </header>

      {/* Output Routing Status Banner */}
      <div
        className={`px-4 py-2 text-xs border-b flex flex-wrap items-center justify-between gap-2 ${
          sinkRouteStatus.routed
            ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200'
            : 'bg-amber-500/10 border-amber-400/25 text-amber-200'
        }`}
      >
        <span className="flex items-center gap-1.5">
          <Disc3 className="w-3.5 h-3.5 shrink-0" />
          <span>{sinkRouteStatus.message}</span>
        </span>
        {appliedToast && (
          <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Applied to Main AUX Queue!
          </span>
        )}
      </div>

      {/* Main Dual-Deck Cue Audition Area */}
      <main className="flex-1 p-4 flex flex-col gap-4 max-w-4xl w-full mx-auto">
        <div className="relative h-[340px] sm:h-[380px] rounded-2xl overflow-hidden border border-white/10 bg-black shadow-2xl">
          {deckTarget && (
            <DualDeckPlayer
              target={deckTarget}
              nextTrack={deckMode === 'outgoing' ? payload.incoming : null}
              nextTrackStartSeconds={payload.mix.nextStartAtSeconds ?? 0}
              active
              isPlaying={isPlaying}
              volume={volume}
              muted={muted}
              mediaView="video"
              captionsEnabled={false}
              crossfade={cueSettings}
              crossfadeSessionPaused={false}
              pureArtwork
              onTimeUpdate={handleTimeUpdate}
              onPlayStateChange={setIsPlaying}
              onEnded={() => setIsPlaying(false)}
              onCrossfadeStateChange={setIsCrossfading}
            />
          )}

          {/* Top overlay status */}
          <div className="absolute top-3 left-3 z-40 pointer-events-none flex items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold border backdrop-blur-md ${
                isCrossfading
                  ? 'bg-sky-500/35 border-sky-400/60 text-sky-100 animate-pulse'
                  : deckMode === 'outgoing'
                    ? 'bg-rose-500/30 border-rose-400/50 text-rose-100'
                    : 'bg-emerald-500/30 border-emerald-400/50 text-emerald-100'
              }`}
            >
              {isCrossfading
                ? `CROSSFADING (${effectiveFadeSeconds}s blend)`
                : deckMode === 'outgoing'
                  ? `Deck 1 • ${formatDuration(currentTime)} (Mix at ${formatDuration(effectiveMixOutSeconds)})`
                  : `Deck 2 • ${formatDuration(currentTime)}`}
            </span>
          </div>
        </div>

        {/* Cue Transport & Commit Strip */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-zinc-300 space-y-0.5">
            <div>
              <strong className="text-rose-300">Deck 1:</strong> {payload.outgoing.title} @{' '}
              <span className="font-mono">{formatDuration(effectiveMixOutSeconds)}</span>
            </div>
            <div>
              <strong className="text-emerald-300">Deck 2:</strong> {payload.incoming.title} @{' '}
              <span className="font-mono">
                {formatDuration(payload.mix.nextStartAtSeconds ?? 0)}
              </span>{' '}
              • <span className="text-sky-300">{effectiveFadeSeconds}s blend</span>
              {duration > 0 ? ` (${formatDuration(duration)})` : ''}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 mr-2">
              <Headphones className="w-3.5 h-3.5 text-emerald-400" />
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setVolume(next);
                  setCueVolume(next);
                  const nextMuted = next > 0 && muted ? false : muted;
                  if (next > 0 && muted) setMuted(false);
                  setCueMuted(nextMuted);
                  busRef.current?.post({
                    type: 'CMD_SET_CUE_VOLUME',
                    senderId,
                    volume: next,
                    muted: nextMuted,
                  });
                }}
                aria-label="Headphone cue monitor volume"
                className="w-20 h-1.5 rounded-full accent-emerald-400 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-zinc-400 w-8 tabular-nums">
                {muted ? 0 : volume}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Resume'}</span>
            </button>

            <button
              type="button"
              onClick={() => startCueFromBeginning()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3 py-2 text-xs font-semibold text-zinc-100 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Replay 4s Cue</span>
            </button>

            <button
              type="button"
              onClick={handleApplyMashupToMain}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-4 py-2 text-xs font-bold text-white shadow-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Apply to Main Queue</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
