import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Bluetooth,
  Disc3,
  Headphones,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Unlock,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  AUDIO_CATEGORY_LABELS,
  type AudioOutputDeviceInfo,
} from '../../shared/audioDevices.js';
import {
  clampCrossfadeDuration,
  CROSSFADE_CURVE_LABELS,
  CROSSFADE_DURATION_PRESETS,
  DEFAULT_CROSSFADE_SETTINGS,
  evaluateCrossfadeGains,
  evaluateOutgoingCrossfadeTrigger,
  MAX_CROSSFADE_SECONDS,
  MIN_CROSSFADE_SECONDS,
  type CrossfadeCurve,
} from '../../shared/crossfade.js';
import type { QueueItem, QueueMixTransition } from '../../shared/types.js';
import { formatDuration } from '../../shared/url.js';
import { DualDeckPlayer, type DualDeckTarget } from './DualDeckPlayer.js';
import { StackedMashupTimeline } from './StackedMashupTimeline.js';
import { TrackThumbnail } from './TrackThumbnail.js';

const CURVE_OPTIONS: Array<{ id: CrossfadeCurve; shortLabel: string }> = [
  { id: 'smooth-s-curve', shortLabel: 'Smooth S' },
  { id: 'equal-power', shortLabel: 'Equal DJ' },
  { id: 'linear', shortLabel: 'Linear' },
  { id: 'exponential', shortLabel: 'Fast Cut' },
];

function buildMixerSlopeSvgPaths(curve: CrossfadeCurve): {
  outPath: string;
  inPath: string;
} {
  const steps = 16;
  const outPts: string[] = [];
  const inPts: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const { outgoing, incoming } = evaluateCrossfadeGains(t, curve);
    const x = (4 + t * 112).toFixed(1);
    const yOut = (36 - outgoing * 30).toFixed(1);
    const yIn = (36 - incoming * 30).toFixed(1);
    outPts.push(`${i === 0 ? 'M' : 'L'} ${x} ${yOut}`);
    inPts.push(`${i === 0 ? 'M' : 'L'} ${x} ${yIn}`);
  }
  return { outPath: outPts.join(' '), inPath: inPts.join(' ') };
}

interface MashupTransitionModalProps {
  open: boolean;
  queueItems?: QueueItem[];
  editingMixIndex?: number | null;
  outgoing: QueueItem | null;
  incoming: QueueItem | null;
  followingTrack?: QueueItem | null;
  onSelectTransitionIndex?: (index: number) => void;
  defaultFadeDurationSeconds: number;
  crossfadeCurve: CrossfadeCurve;
  crossfadeEnabled: boolean;
  preloadFullSong: boolean;
  isOutgoingCurrent: boolean;
  currentPlaybackTime: number;
  liveOutgoingDuration: number;
  audioDevices: AudioOutputDeviceInfo[];
  routableBrowserDevices: AudioOutputDeviceInfo[];
  cueDeviceId: string;
  cueVolume: number;
  cueMuted: boolean;
  labelsHidden: boolean;
  scanningAudio: boolean;
  supportsSelectAudioOutput: boolean;
  supportsPreferredSinkId: boolean;
  audioBridgeActive?: boolean;
  onOpenAudioBridge?: () => boolean | void;
  onSelectCueDevice: (deviceId: string) => void;
  onCueVolumeChange: (volume: number) => void;
  onToggleCueMute: () => void;
  onScanAudioDevices: () => Promise<void>;
  onPickCueDeviceNative: () => Promise<void>;
  onUnlockAudioLabels: () => Promise<boolean>;
  onPingCueDevice: (deviceId?: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenAudioDevicesModal: () => void;
  onInlineCueStateChange: (active: boolean) => void;
  onToggleFullSongBuffer: () => void;
  onSave: (
    outgoingQueueItemId: string,
    mix: QueueMixTransition | undefined
  ) => void;
  onSaveAndTest: (
    outgoingQueueItemId: string,
    mix: QueueMixTransition
  ) => void;
  onClose: () => void;
}

function parseClockToSeconds(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    return Number(clean);
  }
  const parts = clean.split(':').map((p) => p.trim());
  if (parts.length === 2 && parts.every((p) => /^\d+$/.test(p))) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  if (parts.length === 3 && parts.every((p) => /^\d+$/.test(p))) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  return null;
}

/**
 * Generates deterministic, musical-looking pseudo-waveform bar heights [0.22, 1]
 * seeded by track identity so decks feel immediately visual without external audio analysis.
 */
function buildWaveformBars(seedText: string, count = 48): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    hash ^= i + 0x9e3779b9;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 1000) / 1000;
    // Slight intro/outro taper like real song structure
    const edge = Math.min(1, (i + 3) / 8, (count - i + 2) / 8);
    const energy = 0.25 + norm * 0.65 * (0.45 + 0.55 * edge);
    bars.push(Math.max(0.18, Math.min(1, energy)));
  }
  return bars;
}

interface WaveformDeckBarProps {
  bars: number[];
  accent: 'rose' | 'emerald';
  markerSeconds: number;
  totalSeconds: number;
  fadeSeconds: number;
  direction: 'out' | 'in';
  disabled?: boolean;
  onSelectSeconds: (seconds: number) => void;
}

/**
 * VirtualDJ-inspired interactive spectral waveform strip with cue playhead and fade region.
 */
function WaveformDeckBar({
  bars,
  accent,
  markerSeconds,
  totalSeconds,
  fadeSeconds,
  direction,
  disabled = false,
  onSelectSeconds,
}: WaveformDeckBarProps) {
  const safeTotal = Math.max(10, totalSeconds);
  const markerRatio = Math.max(0, Math.min(1, markerSeconds / safeTotal));
  const fadeRatio = Math.max(0.03, Math.min(0.45, fadeSeconds / safeTotal));

  const fadeStartPct =
    direction === 'out'
      ? markerRatio * 100
      : Math.max(0, markerRatio * 100);
  const fadeWidthPct =
    direction === 'out'
      ? Math.min(100 - markerRatio * 100, fadeRatio * 100)
      : Math.min(100 - markerRatio * 100, fadeRatio * 100);

  return (
    <div
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) return;
        const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        onSelectSeconds(Math.round(clickRatio * safeTotal));
      }}
      title={
        direction === 'out'
          ? 'Click anywhere on waveform to set Deck 1 mix-out point'
          : 'Click anywhere on waveform to set Deck 2 drop-in cue'
      }
      className={`relative h-12 w-full rounded-lg border bg-[#06070c] overflow-hidden cursor-pointer select-none px-1 flex items-center gap-[2px] ${
        accent === 'rose' ? 'border-rose-500/30' : 'border-emerald-500/30'
      } ${disabled ? 'opacity-65' : ''}`}
    >
      {/* Crossfade overlap region highlight */}
      <div
        className={`absolute inset-y-0 pointer-events-none ${
          accent === 'rose'
            ? 'bg-gradient-to-r from-rose-500/30 to-transparent'
            : 'bg-gradient-to-r from-emerald-500/30 to-transparent'
        }`}
        style={{
          left: `${fadeStartPct}%`,
          width: `${fadeWidthPct}%`,
        }}
      />

      {bars.map((height, i) => {
        const barRatio = (i + 0.5) / bars.length;
        const isActive =
          direction === 'out' ? barRatio <= markerRatio : barRatio >= markerRatio;
        const barColor =
          accent === 'rose'
            ? isActive
              ? 'bg-gradient-to-t from-rose-600 via-rose-400 to-amber-300'
              : 'bg-zinc-700/60'
            : isActive
              ? 'bg-gradient-to-t from-emerald-600 via-emerald-400 to-cyan-300'
              : 'bg-zinc-700/60';

        return (
          <div
            key={i}
            className="flex-1 h-full flex items-center justify-center pointer-events-none"
          >
            <div
              className={`w-full rounded-full transition-colors ${barColor}`}
              style={{ height: `${Math.round(height * 82)}%` }}
            />
          </div>
        );
      })}

      {/* Cue Playhead Line */}
      <div
        className={`absolute inset-y-0 w-0.5 pointer-events-none shadow-[0_0_8px_currentColor] ${
          accent === 'rose' ? 'bg-rose-400 text-rose-400' : 'bg-emerald-400 text-emerald-400'
        }`}
        style={{ left: `${markerRatio * 100}%` }}
      >
        <div
          className={`-translate-x-1/2 w-2.5 h-2.5 rounded-b-sm ${
            accent === 'rose' ? 'bg-rose-400' : 'bg-emerald-400'
          }`}
        />
      </div>
    </div>
  );
}

interface DeckHeaderProps {
  deckNumber: 1 | 2;
  roleLabel: string;
  accent: 'rose' | 'emerald';
  track: QueueItem;
  cueSeconds: number;
  isDefaultEndOrStart: boolean;
}

function DeckPlatterCard({
  deckNumber,
  roleLabel,
  accent,
  track,
  cueSeconds,
  isDefaultEndOrStart,
}: DeckHeaderProps) {
  const isDeck1 = accent === 'rose';
  return (
    <div className="flex items-center gap-3 min-w-0">
      {/* Turntable Jog Wheel */}
      <div
        className={`relative w-14 h-14 rounded-full p-1 shrink-0 bg-[radial-gradient(circle,#262938_0%,#0b0d14_70%,#040508_100%)] border-2 shadow-inner flex items-center justify-center ${
          isDeck1
            ? 'border-rose-500/70 shadow-[0_0_18px_rgba(244,63,94,0.22)]'
            : 'border-emerald-500/70 shadow-[0_0_18px_rgba(16,185,129,0.22)]'
        }`}
      >
        {/* Concentric vinyl grooves */}
        <div className="absolute inset-1 rounded-full border border-white/10 pointer-events-none" />
        <div className="absolute inset-2 rounded-full border border-white/[0.06] pointer-events-none" />

        {/* Center album art disc label */}
        <div className="w-8 h-8 rounded-full overflow-hidden ring-2 ring-black/80 bg-zinc-900 relative">
          <TrackThumbnail
            videoId={track.videoId}
            src={track.thumbnailUrl}
            alt={track.title}
          />
          <div className="absolute inset-0 m-auto w-2 h-2 rounded-full bg-[#090a0f] border border-white/40" />
        </div>
      </div>

      {/* Deck Badge + LCD Time */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
              isDeck1
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
            }`}
          >
            <Disc3 className="w-2.5 h-2.5 shrink-0" />
            <span>
              Deck {deckNumber} • {roleLabel}
            </span>
          </span>
          <span
            className={`font-mono text-xs font-bold tabular-nums px-1.5 py-0.5 rounded bg-black/75 border whitespace-nowrap shrink-0 ${
              isDeck1
                ? 'text-rose-300 border-rose-500/30'
                : 'text-emerald-300 border-emerald-500/30'
            }`}
          >
            {isDefaultEndOrStart && deckNumber === 1
              ? 'AUTO END'
              : isDefaultEndOrStart && deckNumber === 2
                ? '0:00'
                : formatDuration(cueSeconds)}
          </span>
        </div>
        <div className="text-xs font-semibold text-white truncate mt-1">
          {track.title}
        </div>
        <div className="text-[11px] text-zinc-400 truncate">
          {track.artist}
          {track.durationText ? ` • ${track.durationText}` : ''}
        </div>
      </div>
    </div>
  );
}

export function MashupTransitionModal({
  open,
  queueItems = [],
  editingMixIndex = null,
  outgoing,
  incoming,
  followingTrack = null,
  onSelectTransitionIndex,
  defaultFadeDurationSeconds,
  crossfadeCurve,
  crossfadeEnabled,
  preloadFullSong,
  isOutgoingCurrent,
  currentPlaybackTime,
  liveOutgoingDuration,
  audioDevices,
  routableBrowserDevices,
  cueDeviceId,
  cueVolume,
  cueMuted,
  labelsHidden,
  scanningAudio,
  supportsSelectAudioOutput,
  supportsPreferredSinkId,
  audioBridgeActive = false,
  onOpenAudioBridge,
  onSelectCueDevice,
  onCueVolumeChange,
  onToggleCueMute,
  onScanAudioDevices,
  onPickCueDeviceNative,
  onUnlockAudioLabels,
  onPingCueDevice,
  onOpenAudioDevicesModal,
  onInlineCueStateChange,
  onToggleFullSongBuffer,
  onSave,
  onSaveAndTest,
  onClose,
}: MashupTransitionModalProps) {
  const outgoingMaxSeconds = Math.max(
    30,
    Math.floor(
      (isOutgoingCurrent && liveOutgoingDuration > 0
        ? liveOutgoingDuration
        : outgoing?.durationSeconds) || 300
    )
  );
  const incomingMaxSeconds = Math.max(
    30,
    Math.floor((incoming?.durationSeconds || 300) - 5)
  );

  const [useCustomOutPoint, setUseCustomOutPoint] = useState(false);
  const [mixOutSeconds, setMixOutSeconds] = useState(60);
  const [mixOutText, setMixOutText] = useState('1:00');

  const [useCustomInStart, setUseCustomInStart] = useState(false);
  const [nextStartSeconds, setNextStartSeconds] = useState(30);
  const [nextStartText, setNextStartText] = useState('0:30');

  const [useCustomDuration, setUseCustomDuration] = useState(false);
  const [fadeSeconds, setFadeSeconds] = useState(defaultFadeDurationSeconds);
  const [useCustomCurve, setUseCustomCurve] = useState(false);
  const [fadeCurveOverride, setFadeCurveOverride] = useState<CrossfadeCurve>(crossfadeCurve);

  // Inline Headphone Cue Preview State (plays directly inside modal overlay without opening popups)
  const [cuePreviewActive, setCuePreviewActive] = useState(false);
  const [cuePlaying, setCuePlaying] = useState(false);
  const [cueDeckMode, setCueDeckMode] = useState<'outgoing' | 'incoming'>('outgoing');
  const [cueNonce, setCueNonce] = useState(0);
  const [cueTime, setCueTime] = useState(0);
  const [cueCrossfading, setCueCrossfading] = useState(false);
  const [cueSpec, setCueSpec] = useState<QueueMixTransition | null>(null);
  const cueAutoFiredRef = useRef<number | null>(null);

  const stopInlineCue = useCallback(() => {
    cueAutoFiredRef.current = null;
    setCuePreviewActive(false);
    setCuePlaying(false);
    setCueCrossfading(false);
    setCueDeckMode('outgoing');
    onInlineCueStateChange(false);
  }, [onInlineCueStateChange]);

  useEffect(() => {
    if (!open) {
      cueAutoFiredRef.current = null;
      setCuePreviewActive(false);
      setCuePlaying(false);
      setCueCrossfading(false);
      onInlineCueStateChange(false);
    }
  }, [open, onInlineCueStateChange]);

  useEffect(() => {
    if (!open || !outgoing || !incoming) return;
    const existing =
      outgoing.mixTransition?.targetQueueItemId === incoming.queueItemId
        ? outgoing.mixTransition
        : undefined;

    const hasOut = typeof existing?.mixOutAtSeconds === 'number';
    const defaultMidOut = Math.max(5, Math.floor(outgoingMaxSeconds * 0.5));
    const initOut = hasOut ? Math.floor(existing!.mixOutAtSeconds!) : defaultMidOut;
    setUseCustomOutPoint(hasOut);
    setMixOutSeconds(initOut);
    setMixOutText(formatDuration(initOut));

    const hasIn =
      typeof existing?.nextStartAtSeconds === 'number' &&
      existing.nextStartAtSeconds > 0;
    const defaultMidIn = Math.max(10, Math.floor(incomingMaxSeconds * 0.25));
    const initIn = hasIn ? Math.floor(existing!.nextStartAtSeconds!) : defaultMidIn;
    setUseCustomInStart(hasIn);
    setNextStartSeconds(initIn);
    setNextStartText(formatDuration(initIn));

    const hasDur = typeof existing?.fadeDurationSeconds === 'number';
    setUseCustomDuration(hasDur);
    setFadeSeconds(
      hasDur ? clampCrossfadeDuration(existing!.fadeDurationSeconds!) : defaultFadeDurationSeconds
    );

    const hasCurve = typeof existing?.fadeCurve === 'string';
    setUseCustomCurve(hasCurve);
    setFadeCurveOverride(hasCurve ? existing!.fadeCurve! : crossfadeCurve);
  }, [
    open,
    outgoing,
    incoming,
    outgoingMaxSeconds,
    incomingMaxSeconds,
    defaultFadeDurationSeconds,
    crossfadeCurve,
  ]);

  const deck1Bars = useMemo(
    () => buildWaveformBars(outgoing ? `${outgoing.videoId}-${outgoing.title}` : 'deck1', 46),
    [outgoing]
  );
  const deck2Bars = useMemo(
    () => buildWaveformBars(incoming ? `${incoming.videoId}-${incoming.title}` : 'deck2', 46),
    [incoming]
  );
  const timelineDeck1Bars = useMemo(
    () => buildWaveformBars(outgoing ? `${outgoing.videoId}-${outgoing.title}-tl` : 'tl1', 180),
    [outgoing]
  );
  const timelineDeck2Bars = useMemo(
    () => buildWaveformBars(incoming ? `${incoming.videoId}-${incoming.title}-tl` : 'tl2', 180),
    [incoming]
  );

  const effectiveFadeCurve: CrossfadeCurve = useCustomCurve
    ? fadeCurveOverride
    : crossfadeCurve;

  const inlineCueFadeSec = clampCrossfadeDuration(
    cueSpec?.fadeDurationSeconds ?? defaultFadeDurationSeconds
  );
  const inlineCueMixOutSec = Math.max(
    4,
    Math.floor(cueSpec?.mixOutAtSeconds ?? Math.max(4, outgoingMaxSeconds - inlineCueFadeSec))
  );
  const inlineCueSettings = useMemo(
    () => ({
      ...DEFAULT_CROSSFADE_SETTINGS,
      enabled: true,
      curve: cueSpec?.fadeCurve ?? effectiveFadeCurve,
      durationSeconds: inlineCueFadeSec,
      onAutoAdvance: true,
      onManualSkip: true,
    }),
    [cueSpec?.fadeCurve, effectiveFadeCurve, inlineCueFadeSec]
  );

  const inlineDeckTarget: DualDeckTarget | null = useMemo(() => {
    if (!cuePreviewActive || !outgoing || !incoming || !cueSpec) return null;
    if (cueDeckMode === 'outgoing') {
      return {
        track: outgoing,
        itemKey: `inline-cue-out-${outgoing.queueItemId}-${cueNonce}`,
        trigger: 'manual',
        resumeTime: Math.max(0, inlineCueMixOutSec - 4),
      };
    }
    return {
      track: incoming,
      itemKey: `inline-cue-in-${incoming.queueItemId}-${cueNonce}`,
      trigger: 'auto',
      resumeTime: Math.max(0, cueSpec.nextStartAtSeconds ?? 0),
      fadeDurationSeconds: inlineCueFadeSec,
      fadeCurve: cueSpec.fadeCurve ?? effectiveFadeCurve,
    };
  }, [
    cuePreviewActive,
    outgoing,
    incoming,
    cueSpec,
    cueDeckMode,
    cueNonce,
    inlineCueMixOutSec,
    inlineCueFadeSec,
    effectiveFadeCurve,
  ]);

  const liveCuePlayheadSetSeconds = useMemo(() => {
    if (!cuePreviewActive) return null;
    if (cueDeckMode === 'outgoing') return cueTime;
    const dropOffset = cueSpec?.nextStartAtSeconds ?? 0;
    return inlineCueMixOutSec + Math.max(0, cueTime - dropOffset);
  }, [cuePreviewActive, cueDeckMode, cueTime, cueSpec, inlineCueMixOutSec]);

  const handleInlineCueTimeUpdate = useCallback(
    (curr: number, dur: number) => {
      setCueTime(curr);
      if (!cuePreviewActive || cueDeckMode !== 'outgoing' || !incoming || !cueSpec) return;
      if (cueAutoFiredRef.current === cueNonce) return;

      const decision = evaluateOutgoingCrossfadeTrigger({
        currentTime: curr,
        duration: dur,
        settings: inlineCueSettings,
        sessionPaused: false,
        mix: {
          ...cueSpec,
          mixOutAtSeconds: inlineCueMixOutSec,
          fadeDurationSeconds: inlineCueFadeSec,
        },
        nextQueueItemId: incoming.queueItemId,
      });

      if (decision.shouldTrigger) {
        cueAutoFiredRef.current = cueNonce;
        setCueDeckMode('incoming');
      }
    },
    [
      cuePreviewActive,
      cueDeckMode,
      incoming,
      cueSpec,
      cueNonce,
      inlineCueSettings,
      inlineCueMixOutSec,
      inlineCueFadeSec,
    ]
  );

  if (!open || !outgoing || !incoming) return null;

  const updateOutPoint = (sec: number, activateCustom = true) => {
    const clamped = Math.max(2, Math.min(outgoingMaxSeconds - 1, Math.floor(sec)));
    if (activateCustom) setUseCustomOutPoint(true);
    setMixOutSeconds(clamped);
    setMixOutText(formatDuration(clamped));
  };

  const updateInPoint = (sec: number, activateCustom = true) => {
    const clamped = Math.max(0, Math.min(incomingMaxSeconds, Math.floor(sec)));
    if (activateCustom) setUseCustomInStart(clamped > 0);
    setNextStartSeconds(clamped);
    setNextStartText(formatDuration(clamped));
  };

  const applyEasyMixPreset = (
    preset: 'end' | 'mid-drop' | 'quick-cut' | 'vocal-swap' | 'long-blend'
  ) => {
    if (preset === 'end') {
      setUseCustomOutPoint(false);
      setUseCustomInStart(false);
      setUseCustomDuration(false);
      setFadeSeconds(defaultFadeDurationSeconds);
      setUseCustomCurve(false);
      setFadeCurveOverride(crossfadeCurve);
      return;
    }
    if (preset === 'mid-drop') {
      updateOutPoint(Math.floor(outgoingMaxSeconds * 0.5), true);
      updateInPoint(Math.min(30, incomingMaxSeconds), true);
      setUseCustomDuration(true);
      setFadeSeconds(5);
      setUseCustomCurve(true);
      setFadeCurveOverride('equal-power');
      return;
    }
    if (preset === 'quick-cut') {
      updateOutPoint(Math.floor(outgoingMaxSeconds * 0.5), true);
      updateInPoint(Math.floor(incomingMaxSeconds * 0.25), true);
      setUseCustomDuration(true);
      setFadeSeconds(1.5);
      setUseCustomCurve(true);
      setFadeCurveOverride('exponential');
      return;
    }
    if (preset === 'vocal-swap') {
      updateOutPoint(Math.floor(outgoingMaxSeconds * 0.65), true);
      updateInPoint(Math.floor(incomingMaxSeconds * 0.35), true);
      setUseCustomDuration(true);
      setFadeSeconds(8);
      setUseCustomCurve(true);
      setFadeCurveOverride('equal-power');
      return;
    }
    // long-blend
    updateOutPoint(Math.floor(outgoingMaxSeconds * 0.5), true);
    updateInPoint(Math.min(15, incomingMaxSeconds), true);
    setUseCustomDuration(true);
    setFadeSeconds(12);
    setUseCustomCurve(true);
    setFadeCurveOverride('smooth-s-curve');
  };

  const buildPayload = (): QueueMixTransition | undefined => {
    if (
      !useCustomOutPoint &&
      !useCustomInStart &&
      !useCustomDuration &&
      !useCustomCurve
    ) {
      return undefined;
    }
    return {
      targetQueueItemId: incoming.queueItemId,
      mixOutAtSeconds: useCustomOutPoint ? mixOutSeconds : undefined,
      nextStartAtSeconds: useCustomInStart ? nextStartSeconds : undefined,
      fadeDurationSeconds: useCustomDuration
        ? clampCrossfadeDuration(fadeSeconds)
        : undefined,
      fadeCurve: useCustomCurve ? fadeCurveOverride : undefined,
    };
  };

  const effectiveFadeSec = useCustomDuration
    ? clampCrossfadeDuration(fadeSeconds)
    : defaultFadeDurationSeconds;

  const displayedOutSeconds = useCustomOutPoint
    ? mixOutSeconds
    : Math.max(2, outgoingMaxSeconds - Math.round(effectiveFadeSec));
  const displayedInSeconds = useCustomInStart ? nextStartSeconds : 0;
  const mixerSlope = buildMixerSlopeSvgPaths(effectiveFadeCurve);

  const canPreviewLive = isOutgoingCurrent && useCustomOutPoint;

  const buildHeadphonePreviewPayload = (): QueueMixTransition => ({
    targetQueueItemId: incoming.queueItemId,
    mixOutAtSeconds: useCustomOutPoint ? mixOutSeconds : displayedOutSeconds,
    nextStartAtSeconds: useCustomInStart ? nextStartSeconds : 0,
    fadeDurationSeconds: effectiveFadeSec,
    fadeCurve: effectiveFadeCurve,
  });

  const handleSelectTransitionFromTimeline = (targetIndex: number) => {
    if (editingMixIndex === targetIndex || !onSelectTransitionIndex) return;
    stopInlineCue();
    onSave(outgoing.queueItemId, buildPayload());
    onSelectTransitionIndex(targetIndex);
  };

  const extraLaptopOutputs = audioDevices.filter((d) => !d.canRouteSinkId);
  const selectedCueDeviceLabel =
    routableBrowserDevices.find((d) => d.id === cueDeviceId)?.label ||
    'Selected Headphones';

  const startInlineHeadphoneCue = () => {
    const nextMix = buildHeadphonePreviewPayload();
    setCueSpec(nextMix);
    cueAutoFiredRef.current = null;
    setCueDeckMode('outgoing');
    setCueCrossfading(false);
    setCueNonce((n) => n + 1);
    setCuePreviewActive(true);
    setCuePlaying(true);
    onInlineCueStateChange(true);
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopInlineCue();
          onClose();
        }
      }}
    >
      <div className="w-full max-w-5xl rounded-2xl border border-white/15 bg-[#090b12] shadow-[0_28px_90px_rgba(0,0,0,0.9)] overflow-hidden text-zinc-100">
        {/* VirtualDJ Top Console Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-white/10 bg-gradient-to-r from-rose-950/35 via-[#0e111b] to-emerald-950/35 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500/30 to-emerald-500/25 border border-white/15 text-white flex items-center justify-center">
              <Disc3 className="w-4 h-4 text-rose-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-white tracking-tight">
                  DJ Mashup Studio
                </h2>
                <span className="rounded bg-white/10 border border-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  Pro Timeline + 2-Deck Mix
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Drag stacked tracks to align transitions, shape the crossfade curve, and preview on headphones
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleFullSongBuffer}
              title="Pre-buffer full queued songs for instant mid-song cue drops"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold border transition cursor-pointer ${
                preloadFullSong
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-zinc-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  preloadFullSong ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'
                }`}
              />
              <span>{preloadFullSong ? 'Full Buffer ON' : 'Full Buffer OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopInlineCue();
                onClose();
              }}
              aria-label="Close Mashup editor"
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {!crossfadeEnabled && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Global Crossfade is currently off — enable Crossfade in the Stage bar to hear dual-deck blending live.
            </div>
          )}

          {/* 1-Click VirtualDJ Auto-Mix Presets (Super Easy Mode) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.025] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>Easy Mix Presets</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyEasyMixPreset('end')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border transition cursor-pointer ${
                  !useCustomOutPoint && !useCustomInStart && !useCustomDuration
                    ? 'bg-white/15 border-white/30 text-white'
                    : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/10 text-zinc-300'
                }`}
              >
                Normal End
              </button>
              <button
                type="button"
                onClick={() => applyEasyMixPreset('mid-drop')}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Mid-Song Drop (5s)</span>
              </button>
              <button
                type="button"
                onClick={() => applyEasyMixPreset('quick-cut')}
                className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition cursor-pointer"
              >
                Quick Slam (1.5s)
              </button>
              <button
                type="button"
                onClick={() => applyEasyMixPreset('vocal-swap')}
                className="rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 px-2.5 py-1 text-[11px] font-medium text-violet-200 transition cursor-pointer"
              >
                Vocal Swap (8s)
              </button>
              <button
                type="button"
                onClick={() => applyEasyMixPreset('long-blend')}
                className="rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition cursor-pointer"
              >
                Long Mashup (12s)
              </button>
            </div>
          </div>

          {/* Pro Stacked Dual-Lane Mashup Timeline (Song 1 Over Song 2 + Queue Flow) */}
          <StackedMashupTimeline
            queueItems={queueItems}
            editingMixIndex={editingMixIndex}
            outgoing={outgoing}
            incoming={incoming}
            followingTrack={followingTrack}
            deck1Bars={timelineDeck1Bars}
            deck2Bars={timelineDeck2Bars}
            outgoingDuration={outgoingMaxSeconds}
            incomingDuration={incomingMaxSeconds}
            mixOutSeconds={displayedOutSeconds}
            useCustomOutPoint={useCustomOutPoint}
            nextStartSeconds={displayedInSeconds}
            useCustomInStart={useCustomInStart}
            fadeSeconds={effectiveFadeSec}
            fadeCurve={effectiveFadeCurve}
            defaultFadeDurationSeconds={defaultFadeDurationSeconds}
            liveDraftMix={buildPayload()}
            liveCuePlayheadSetSeconds={liveCuePlayheadSetSeconds}
            onChangeMixOut={(sec) => updateOutPoint(sec, true)}
            onChangeNextStart={(sec) => updateInPoint(sec, sec > 0)}
            onChangeFadeDuration={(dur) => {
              setUseCustomDuration(true);
              setFadeSeconds(clampCrossfadeDuration(dur));
            }}
            onSelectTransitionIndex={handleSelectTransitionFromTimeline}
          />

          {/* Dual-Deck + Center DJ Crossfader Console */}
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_176px_minmax(0,1fr)] gap-3 items-stretch">
            {/* DECK 1 (OUTGOING / ROSE) */}
            <div className="min-w-0 rounded-xl border border-rose-500/25 bg-gradient-to-b from-rose-950/20 to-[#0c0e17] p-3.5 flex flex-col gap-3">
              <DeckPlatterCard
                deckNumber={1}
                roleLabel="Mix Out"
                accent="rose"
                track={outgoing}
                cueSeconds={displayedOutSeconds}
                isDefaultEndOrStart={!useCustomOutPoint}
              />

              {/* Mode Switch */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap">
                  Exit Timing
                </span>
                <div className="flex items-center p-0.5 rounded-lg bg-black/60 border border-white/10 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setUseCustomOutPoint(false)}
                    className={`px-2 py-0.5 rounded-md transition cursor-pointer whitespace-nowrap ${
                      !useCustomOutPoint ? 'bg-white/15 text-white font-medium' : 'text-zinc-400'
                    }`}
                  >
                    End of song
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseCustomOutPoint(true)}
                    className={`px-2 py-0.5 rounded-md transition cursor-pointer whitespace-nowrap ${
                      useCustomOutPoint ? 'bg-rose-500 text-white font-medium' : 'text-zinc-400'
                    }`}
                  >
                    Mid-song
                  </button>
                </div>
              </div>

              {/* Deck 1 Interactive Waveform */}
              <WaveformDeckBar
                bars={deck1Bars}
                accent="rose"
                markerSeconds={displayedOutSeconds}
                totalSeconds={outgoingMaxSeconds}
                fadeSeconds={effectiveFadeSec}
                direction="out"
                disabled={!useCustomOutPoint}
                onSelectSeconds={(sec) => updateOutPoint(sec, true)}
              />

              {/* Deck 1 Slider + Clock + Hot Cue Pads */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="range"
                    min={2}
                    max={Math.max(5, outgoingMaxSeconds - 1)}
                    step={1}
                    value={displayedOutSeconds}
                    onChange={(e) => updateOutPoint(Number(e.target.value), true)}
                    aria-label="Track A mix out timestamp seconds"
                    className="flex-1 min-w-0 h-1.5 rounded-full accent-rose-500 bg-white/15 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={useCustomOutPoint ? mixOutText : formatDuration(displayedOutSeconds)}
                    onChange={(e) => {
                      setUseCustomOutPoint(true);
                      setMixOutText(e.target.value);
                      const parsed = parseClockToSeconds(e.target.value);
                      if (parsed !== null && parsed >= 2 && parsed < outgoingMaxSeconds) {
                        setMixOutSeconds(parsed);
                      }
                    }}
                    onBlur={() => setMixOutText(formatDuration(mixOutSeconds))}
                    aria-label="Track A mix out MM:SS"
                    className="w-14 shrink-0 rounded-lg bg-black/75 border border-rose-500/35 px-1.5 py-1 text-xs text-center font-mono text-rose-200 focus:outline-none focus:border-rose-400"
                  />
                </div>

                {/* Beat Nudge Trim + Tactile Hot Cue Pads */}
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="text-zinc-500 font-semibold uppercase tracking-wider">
                    Nudge
                  </span>
                  <div className="flex items-center gap-1">
                    {[-5, -1, 1, 5].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => updateOutPoint(displayedOutSeconds + delta, true)}
                        className="rounded bg-white/[0.06] hover:bg-rose-500/25 border border-white/10 px-1.5 py-0.5 font-mono text-zinc-200 cursor-pointer transition"
                      >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tactile Hot Cue Pads */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: '25%', sec: Math.floor(outgoingMaxSeconds * 0.25) },
                    { label: '50%', sec: Math.floor(outgoingMaxSeconds * 0.5) },
                    { label: '75%', sec: Math.floor(outgoingMaxSeconds * 0.75) },
                    { label: '-15s', sec: Math.max(4, outgoingMaxSeconds - 15) },
                  ].map((pad) => {
                    const active = useCustomOutPoint && Math.abs(mixOutSeconds - pad.sec) <= 1;
                    return (
                      <button
                        key={pad.label}
                        type="button"
                        onClick={() => updateOutPoint(pad.sec, true)}
                        className={`rounded-lg border py-1.5 px-1 text-center transition cursor-pointer ${
                          active
                            ? 'bg-rose-500/30 border-rose-400 text-white shadow-[0_0_12px_rgba(244,63,94,0.28)]'
                            : 'bg-black/45 hover:bg-rose-500/15 border-white/10 text-zinc-200'
                        }`}
                      >
                        <div className="text-[10px] font-bold leading-none">{pad.label}</div>
                        <div className="text-[9px] text-zinc-400 font-mono mt-0.5">
                          {formatDuration(pad.sec)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {isOutgoingCurrent && currentPlaybackTime >= 2 && (
                  <button
                    type="button"
                    onClick={() => updateOutPoint(currentPlaybackTime, true)}
                    className="w-full rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 px-2 py-1 text-[11px] font-semibold text-rose-200 transition cursor-pointer"
                  >
                    Grab Live Beat ({formatDuration(currentPlaybackTime)})
                  </button>
                )}
              </div>
            </div>

            {/* CENTER DJ MIXER / CROSSFADER */}
            <div className="rounded-xl border border-white/12 bg-[linear-gradient(180deg,#151824_0%,#0c0e16_100%)] p-3 flex flex-col justify-between gap-3">
              <div className="text-center space-y-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-sky-300">
                  <AudioWaveform className="w-3.5 h-3.5" />
                  <span>Mixer Blend</span>
                </div>
                <div className="font-mono text-2xl font-extrabold text-white tabular-nums leading-none">
                  {effectiveFadeSec}s
                </div>
                <div className="text-[10px] text-zinc-400">
                  {useCustomDuration ? 'Custom X-Fade' : `Default (${defaultFadeDurationSeconds}s)`}
                </div>
              </div>

              {/* Dual Crossfade Slope SVG (Updates Dynamically with Selected Curve) */}
              <div className="rounded-lg bg-black/60 border border-white/10 p-2">
                <svg viewBox="0 0 120 42" className="w-full h-10 overflow-visible">
                  <line x1="0" y1="38" x2="120" y2="38" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                  <path
                    d={mixerSlope.outPath}
                    fill="none"
                    stroke="#fb7185"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <path
                    d={mixerSlope.inPath}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <circle cx="60" cy="21" r="2.8" fill="#38bdf8" />
                </svg>
                <div className="flex items-center justify-between gap-1 text-[8.5px] font-semibold uppercase tracking-wide px-0.5 mt-1">
                  <span className="text-rose-300 whitespace-nowrap shrink-0">D1</span>
                  <span className="text-sky-300 truncate text-center">
                    {CROSSFADE_CURVE_LABELS[effectiveFadeCurve]}
                  </span>
                  <span className="text-emerald-300 whitespace-nowrap shrink-0">D2</span>
                </div>
              </div>

              {/* Physical Fader Control + Per-Transition Curve Style */}
              <div className="space-y-2">
                <div className="flex items-center justify-center p-0.5 rounded-lg bg-black/60 border border-white/10 text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      setUseCustomDuration(false);
                      setFadeSeconds(defaultFadeDurationSeconds);
                    }}
                    className={`flex-1 py-1 rounded-md transition cursor-pointer ${
                      !useCustomDuration ? 'bg-white/15 text-white font-semibold' : 'text-zinc-400'
                    }`}
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseCustomDuration(true)}
                    className={`flex-1 py-1 rounded-md transition cursor-pointer ${
                      useCustomDuration ? 'bg-sky-500 text-white font-semibold' : 'text-zinc-400'
                    }`}
                  >
                    Custom
                  </button>
                </div>

                {/* Crossfader Rail */}
                <div className="rounded-lg bg-black/70 border border-white/10 px-2.5 py-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[9px] text-zinc-500 font-mono">
                    <span>{MIN_CROSSFADE_SECONDS}s</span>
                    <Volume2 className="w-3 h-3 text-sky-400" />
                    <span>{MAX_CROSSFADE_SECONDS}s</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_CROSSFADE_SECONDS}
                    max={MAX_CROSSFADE_SECONDS}
                    step={0.5}
                    value={effectiveFadeSec}
                    onChange={(e) => {
                      setUseCustomDuration(true);
                      setFadeSeconds(Number(e.target.value));
                    }}
                    aria-label="Custom transition duration seconds"
                    className="w-full h-2 rounded-full accent-sky-400 bg-white/15 cursor-pointer"
                  />
                </div>

                {/* Crossfade Duration Presets */}
                <div className="grid grid-cols-3 gap-1">
                  {CROSSFADE_DURATION_PRESETS.map((preset) => {
                    const active = effectiveFadeSec === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setUseCustomDuration(true);
                          setFadeSeconds(preset);
                        }}
                        className={`rounded-md py-1 text-[10px] font-semibold border transition cursor-pointer ${
                          active
                            ? 'bg-sky-500 text-white border-sky-400'
                            : 'bg-black/45 hover:bg-white/10 border-white/10 text-zinc-300'
                        }`}
                      >
                        {preset}s
                      </button>
                    );
                  })}
                </div>

                {/* Blend Curve Style Selector */}
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  {CURVE_OPTIONS.map((opt) => {
                    const active = effectiveFadeCurve === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setUseCustomCurve(true);
                          setFadeCurveOverride(opt.id);
                        }}
                        title={`Use ${CROSSFADE_CURVE_LABELS[opt.id]} blend curve for this mashup`}
                        className={`rounded-md py-1 px-1 text-[9px] font-semibold border transition cursor-pointer truncate ${
                          active
                            ? 'bg-violet-500/30 text-violet-100 border-violet-400/60'
                            : 'bg-black/45 hover:bg-white/10 border-white/10 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* DECK 2 (INCOMING / EMERALD) */}
            <div className="min-w-0 rounded-xl border border-emerald-500/25 bg-gradient-to-b from-emerald-950/20 to-[#0c0e17] p-3.5 flex flex-col gap-3">
              <DeckPlatterCard
                deckNumber={2}
                roleLabel="Drop In"
                accent="emerald"
                track={incoming}
                cueSeconds={displayedInSeconds}
                isDefaultEndOrStart={!useCustomInStart}
              />

              {/* Mode Switch */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap">
                  Entry Cue
                </span>
                <div className="flex items-center p-0.5 rounded-lg bg-black/60 border border-white/10 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setUseCustomInStart(false)}
                    className={`px-2 py-0.5 rounded-md transition cursor-pointer whitespace-nowrap ${
                      !useCustomInStart ? 'bg-white/15 text-white font-medium' : 'text-zinc-400'
                    }`}
                  >
                    Start (0:00)
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseCustomInStart(true)}
                    className={`px-2 py-0.5 rounded-md transition cursor-pointer whitespace-nowrap ${
                      useCustomInStart ? 'bg-emerald-500 text-white font-medium' : 'text-zinc-400'
                    }`}
                  >
                    Custom Drop
                  </button>
                </div>
              </div>

              {/* Deck 2 Interactive Waveform */}
              <WaveformDeckBar
                bars={deck2Bars}
                accent="emerald"
                markerSeconds={displayedInSeconds}
                totalSeconds={incomingMaxSeconds}
                fadeSeconds={effectiveFadeSec}
                direction="in"
                disabled={!useCustomInStart}
                onSelectSeconds={(sec) => updateInPoint(sec, true)}
              />

              {/* Deck 2 Slider + Clock + Hot Cue Pads */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="range"
                    min={0}
                    max={incomingMaxSeconds}
                    step={1}
                    value={displayedInSeconds}
                    onChange={(e) => updateInPoint(Number(e.target.value), true)}
                    aria-label="Track B start timestamp seconds"
                    className="flex-1 min-w-0 h-1.5 rounded-full accent-emerald-500 bg-white/15 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={useCustomInStart ? nextStartText : '0:00'}
                    onChange={(e) => {
                      setUseCustomInStart(true);
                      setNextStartText(e.target.value);
                      const parsed = parseClockToSeconds(e.target.value);
                      if (parsed !== null && parsed >= 0 && parsed <= incomingMaxSeconds) {
                        setNextStartSeconds(parsed);
                      }
                    }}
                    onBlur={() => setNextStartText(formatDuration(nextStartSeconds))}
                    aria-label="Track B start MM:SS"
                    className="w-14 shrink-0 rounded-lg bg-black/75 border border-emerald-500/35 px-1.5 py-1 text-xs text-center font-mono text-emerald-200 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                {/* Drop Nudge Trim + Tactile Hot Cue Pads */}
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="text-zinc-500 font-semibold uppercase tracking-wider">
                    Drop Nudge
                  </span>
                  <div className="flex items-center gap-1">
                    {[-5, -1, 1, 5].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => {
                          const target = Math.max(0, displayedInSeconds + delta);
                          updateInPoint(target, target > 0);
                        }}
                        className="rounded bg-white/[0.06] hover:bg-emerald-500/25 border border-white/10 px-1.5 py-0.5 font-mono text-zinc-200 cursor-pointer transition"
                      >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tactile Hot Cue Pads */}
                <div className="grid grid-cols-5 gap-1">
                  {[
                    { label: '0:00', sec: 0 },
                    { label: '0:15', sec: 15 },
                    { label: '0:30', sec: 30 },
                    { label: '25%', sec: Math.floor(incomingMaxSeconds * 0.25) },
                    { label: '50%', sec: Math.floor(incomingMaxSeconds * 0.5) },
                  ].map((pad) => {
                    const clampedPad = Math.min(incomingMaxSeconds, pad.sec);
                    const active =
                      pad.sec === 0
                        ? !useCustomInStart
                        : useCustomInStart && Math.abs(nextStartSeconds - clampedPad) <= 1;
                    return (
                      <button
                        key={pad.label}
                        type="button"
                        onClick={() => updateInPoint(clampedPad, pad.sec > 0)}
                        className={`rounded-lg border py-1.5 px-1 text-center transition cursor-pointer ${
                          active
                            ? 'bg-emerald-500/30 border-emerald-400 text-white shadow-[0_0_12px_rgba(16,185,129,0.28)]'
                            : 'bg-black/45 hover:bg-emerald-500/15 border-white/10 text-zinc-200'
                        }`}
                      >
                        <div className="text-[10px] font-bold leading-none">{pad.label}</div>
                        <div className="text-[9px] text-zinc-400 font-mono mt-0.5">
                          {formatDuration(clampedPad)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Live Mix Timeline Summary & Headphone Cue Output Selector */}
          <div className="rounded-xl bg-gradient-to-r from-rose-500/10 via-sky-500/10 to-emerald-500/10 border border-white/10 px-3.5 py-2.5 space-y-2.5 text-xs text-zinc-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                {useCustomOutPoint
                  ? `Deck 1 mixes out at ${formatDuration(mixOutSeconds)}`
                  : `Deck 1 plays until ${effectiveFadeSec}s before end`}{' '}
                →{' '}
                <strong className="text-sky-300">
                  {effectiveFadeSec}s {CROSSFADE_CURVE_LABELS[effectiveFadeCurve]} blend
                </strong>{' '}
                → Deck 2 (<strong className="text-white">{incoming.title}</strong>) drops at{' '}
                <strong className="text-emerald-300">
                  {useCustomInStart ? formatDuration(nextStartSeconds) : '0:00'}
                </strong>
              </div>
              {useCustomCurve && (
                <button
                  type="button"
                  onClick={() => {
                    setUseCustomCurve(false);
                    setFadeCurveOverride(crossfadeCurve);
                  }}
                  className="text-[10px] text-zinc-400 hover:text-white underline cursor-pointer"
                >
                  Use Global Curve ({CROSSFADE_CURVE_LABELS[crossfadeCurve]})
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Cue Headphones:</span>
                </span>
                <select
                  value={cueDeviceId}
                  onChange={(e) => onSelectCueDevice(e.target.value)}
                  aria-label="Select headphone or Bluetooth cue output device"
                  className="min-w-[160px] flex-1 max-w-[260px] rounded-lg bg-black/65 border border-white/15 px-2 py-1 text-[11px] text-white focus:outline-none focus:border-emerald-400"
                >
                  <option value="">Default / Pick Headphones...</option>
                  {routableBrowserDevices
                    .filter((d) => d.id !== 'default')
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label} ({AUDIO_CATEGORY_LABELS[d.category]})
                      </option>
                    ))}
                </select>
                {extraLaptopOutputs.length > 0 && (
                  <span className="text-[10px] text-amber-300 whitespace-nowrap hidden sm:inline">
                    +{extraLaptopOutputs.length} detected on laptop
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void onScanAudioDevices()}
                  disabled={scanningAudio}
                  title="Scan all audio devices connected to this laptop"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 px-2 py-1 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${scanningAudio ? 'animate-spin' : ''}`} />
                  <span>Detect</span>
                </button>

                {supportsSelectAudioOutput && (
                  <button
                    type="button"
                    onClick={() => void onPickCueDeviceNative()}
                    title="Pick Bluetooth or wired headphones from browser"
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 px-2 py-1 text-[11px] font-medium text-sky-200 cursor-pointer"
                  >
                    <Bluetooth className="w-3 h-3" />
                    <span>Pick OS</span>
                  </button>
                )}

                {labelsHidden && (
                  <button
                    type="button"
                    onClick={() => void onUnlockAudioLabels()}
                    title="Unlock laptop headphone names in browser"
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 px-2 py-1 text-[11px] font-medium text-amber-200 cursor-pointer"
                  >
                    <Unlock className="w-3 h-3" />
                    <span>Unlock Names</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void onPingCueDevice(cueDeviceId || undefined)}
                  title="Send short test chime to selected headphones"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 px-2 py-1 text-[11px] text-emerald-200 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Ping</span>
                </button>

                {audioBridgeActive ? (
                  <span
                    title="YouTube audio is actively routed through the Audio Output Bridge"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-2 py-1 text-[10px] font-semibold text-emerald-200 whitespace-nowrap"
                  >
                    <Radio className="w-3 h-3 text-emerald-400 animate-pulse" />
                    <span>Routed</span>
                  </span>
                ) : (
                  !supportsPreferredSinkId &&
                  onOpenAudioBridge && (
                    <button
                      type="button"
                      onClick={() => onOpenAudioBridge()}
                      title="Route real YouTube audio away from Windows Default so Main plays on Speakers/AUX and Test in Headphones plays in your Headphones"
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 px-2 py-1 text-[11px] font-medium text-sky-200 cursor-pointer whitespace-nowrap"
                    >
                      <AudioWaveform className="w-3 h-3" />
                      <span>Route Output</span>
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={onOpenAudioDevicesModal}
                  className="rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-2 py-1 text-[11px] text-zinc-300 cursor-pointer"
                >
                  All Devices ({audioDevices.length})
                </button>
              </div>
            </div>
          </div>

          {/* Inline Headphone Cue Preview Player (plays directly inside this overlay) */}
          {cuePreviewActive && inlineDeckTarget && (
            <div className="rounded-xl border border-teal-400/35 bg-gradient-to-r from-teal-950/35 via-[#0b1018] to-emerald-950/35 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                      cueCrossfading
                        ? 'bg-sky-500/25 border-sky-400/50 text-sky-100 animate-pulse'
                        : cueDeckMode === 'outgoing'
                          ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                          : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                    }`}
                  >
                    <Headphones className="w-3 h-3" />
                    <span>
                      {cueCrossfading
                        ? `Crossfading (${inlineCueFadeSec}s)`
                        : cueDeckMode === 'outgoing'
                          ? `Deck 1 • ${formatDuration(cueTime)} -> Fade at ${formatDuration(inlineCueMixOutSec)}`
                          : `Deck 2 Dropped • ${formatDuration(cueTime)}`}
                    </span>
                  </span>

                  <span className="text-[11px] text-zinc-300 truncate">
                    {supportsPreferredSinkId && cueDeviceId
                      ? `Routed to ${selectedCueDeviceLabel}`
                      : 'Main AUX muted during inline preview'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onToggleCueMute}
                    aria-label={cueMuted ? 'Unmute cue preview' : 'Mute cue preview'}
                    className="text-emerald-300 hover:text-emerald-200 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={cueMuted ? 0 : cueVolume}
                    onChange={(e) => onCueVolumeChange(Number(e.target.value))}
                    aria-label="Inline headphone cue volume"
                    className="w-16 h-1 accent-emerald-400 cursor-pointer"
                  />
                  <span className="text-[10px] font-mono text-zinc-300 w-7 text-right tabular-nums">
                    {cueMuted ? 0 : cueVolume}%
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="relative w-full sm:w-48 h-28 rounded-xl overflow-hidden border border-white/15 bg-black shrink-0">
                  <DualDeckPlayer
                    target={inlineDeckTarget}
                    nextTrack={cueDeckMode === 'outgoing' ? incoming : null}
                    nextTrackStartSeconds={cueSpec?.nextStartAtSeconds ?? 0}
                    active
                    isPlaying={cuePlaying}
                    volume={cueVolume}
                    muted={cueMuted}
                    mediaView="video"
                    captionsEnabled={false}
                    crossfade={inlineCueSettings}
                    crossfadeSessionPaused={false}
                    pureArtwork
                    onTimeUpdate={handleInlineCueTimeUpdate}
                    onPlayStateChange={setCuePlaying}
                    onEnded={() => setCuePlaying(false)}
                    onCrossfadeStateChange={setCueCrossfading}
                  />
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div className="text-[11px] text-zinc-300 space-y-1">
                    <div className="truncate">
                      <span className="text-rose-300 font-semibold">Deck 1:</span> {outgoing.title} @{' '}
                      <span className="font-mono">{formatDuration(inlineCueMixOutSec)}</span>
                    </div>
                    <div className="truncate">
                      <span className="text-emerald-300 font-semibold">Deck 2:</span> {incoming.title} @{' '}
                      <span className="font-mono">
                        {formatDuration(cueSpec?.nextStartAtSeconds ?? 0)}
                      </span>{' '}
                      • <span className="text-sky-300">{inlineCueFadeSec}s blend</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCuePlaying((p) => !p)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      {cuePlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{cuePlaying ? 'Pause' : 'Resume'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={startInlineHeadphoneCue}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 px-2.5 py-1 text-[11px] font-semibold text-teal-100 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Replay 4s</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopInlineCue}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 px-2.5 py-1 text-[11px] font-semibold text-rose-200 cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop Preview</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                stopInlineCue();
                onSave(outgoing.queueItemId, undefined);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startInlineHeadphoneCue}
                title="Audition this mashup inline right inside this overlay"
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/45 px-3 py-2 text-xs font-semibold text-teal-100 cursor-pointer"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>{cuePreviewActive ? 'Replay in Headphones' : 'Test in Headphones'}</span>
              </button>

              {canPreviewLive && (
                <button
                  type="button"
                  onClick={() => {
                    const payload = buildPayload();
                    if (payload) {
                      stopInlineCue();
                      onSaveAndTest(outgoing.queueItemId, payload);
                      onClose();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-3 py-2 text-xs font-semibold text-emerald-200 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Test Live (Main)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  stopInlineCue();
                  onSave(outgoing.queueItemId, buildPayload());
                  onClose();
                }}
                className="rounded-xl bg-gradient-to-r from-rose-500 to-rose-400 hover:from-rose-400 hover:to-rose-300 px-4 py-2 text-xs font-semibold text-white shadow-lg cursor-pointer"
              >
                Save Mashup
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
