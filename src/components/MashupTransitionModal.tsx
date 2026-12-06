import { useEffect, useState } from 'react';
import {
  AudioWaveform,
  Clock,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  clampCrossfadeDuration,
  CROSSFADE_DURATION_PRESETS,
  MAX_CROSSFADE_SECONDS,
  MIN_CROSSFADE_SECONDS,
} from '../../shared/crossfade.js';
import type { QueueItem, QueueMixTransition } from '../../shared/types.js';
import { formatDuration } from '../../shared/url.js';
import { TrackThumbnail } from './TrackThumbnail.js';

interface MashupTransitionModalProps {
  open: boolean;
  outgoing: QueueItem | null;
  incoming: QueueItem | null;
  defaultFadeDurationSeconds: number;
  crossfadeEnabled: boolean;
  preloadFullSong: boolean;
  isOutgoingCurrent: boolean;
  currentPlaybackTime: number;
  liveOutgoingDuration: number;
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

export function MashupTransitionModal({
  open,
  outgoing,
  incoming,
  defaultFadeDurationSeconds,
  crossfadeEnabled,
  preloadFullSong,
  isOutgoingCurrent,
  currentPlaybackTime,
  liveOutgoingDuration,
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
  }, [open, outgoing, incoming, outgoingMaxSeconds, incomingMaxSeconds, defaultFadeDurationSeconds]);

  if (!open || !outgoing || !incoming) return null;

  const updateOutPoint = (sec: number) => {
    const clamped = Math.max(2, Math.min(outgoingMaxSeconds - 1, Math.floor(sec)));
    setMixOutSeconds(clamped);
    setMixOutText(formatDuration(clamped));
  };

  const updateInPoint = (sec: number) => {
    const clamped = Math.max(0, Math.min(incomingMaxSeconds, Math.floor(sec)));
    setNextStartSeconds(clamped);
    setNextStartText(formatDuration(clamped));
  };

  const buildPayload = (): QueueMixTransition | undefined => {
    if (!useCustomOutPoint && !useCustomInStart && !useCustomDuration) {
      return undefined;
    }
    return {
      targetQueueItemId: incoming.queueItemId,
      mixOutAtSeconds: useCustomOutPoint ? mixOutSeconds : undefined,
      nextStartAtSeconds: useCustomInStart ? nextStartSeconds : undefined,
      fadeDurationSeconds: useCustomDuration
        ? clampCrossfadeDuration(fadeSeconds)
        : undefined,
    };
  };

  const effectiveFadeSec = useCustomDuration
    ? clampCrossfadeDuration(fadeSeconds)
    : defaultFadeDurationSeconds;

  const canPreviewLive = isOutgoingCurrent && useCustomOutPoint;

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0e0e16] shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-400/35 text-rose-300 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Advanced Queue Mashup
              </h2>
              <p className="text-[11px] text-zinc-400">
                Set exact mid-song mix points &amp; crossfade timing between these 2 tracks
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Mashup editor"
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
          {!crossfadeEnabled && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Note: Global Crossfade is currently disabled. Enable Crossfade in Crossfade settings to hear dual-deck blending on this transition.
            </div>
          )}

          {/* Full-Song Mashup Pre-Buffer Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">
                Buffer Entire Song for Mashups
              </div>
              <div className="text-[11px] text-sky-100/80">
                {preloadFullSong
                  ? 'Full-song pre-buffering ON (~100% of queued tracks loaded for mid-song drops)'
                  : 'Currently buffering 10s intro only — enable to buffer full tracks across the queue'}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleFullSongBuffer}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold border transition cursor-pointer ${
                preloadFullSong
                  ? 'bg-emerald-500 text-white border-emerald-400'
                  : 'bg-white/10 hover:bg-white/20 text-zinc-100 border-white/15'
              }`}
            >
              {preloadFullSong ? 'Full ON' : 'Enable Full'}
            </button>
          </div>

          {/* Track A -> Track B Visual Preview */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-white/[0.03] border border-white/10 p-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                <TrackThumbnail
                  videoId={outgoing.videoId}
                  src={outgoing.thumbnailUrl}
                  alt={outgoing.title}
                />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                  Track A (Mix Out)
                </div>
                <div className="text-xs font-medium text-white truncate">
                  {outgoing.title}
                </div>
              </div>
            </div>

            <div className="px-2 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] font-semibold text-sky-200 shrink-0">
              {effectiveFadeSec}s fade
            </div>

            <div className="flex items-center gap-2 min-w-0 justify-end text-right">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  Track B (Enter)
                </div>
                <div className="text-xs font-medium text-white truncate">
                  {incoming.title}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                <TrackThumbnail
                  videoId={incoming.videoId}
                  src={incoming.thumbnailUrl}
                  alt={incoming.title}
                />
              </div>
            </div>
          </div>

          {/* 1. Outgoing Track A Mix-Out Point */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Clock className="w-3.5 h-3.5 text-rose-400" />
                <span>Crossfade Out of Track A</span>
              </div>
              <div className="flex items-center p-0.5 rounded-lg bg-black/50 border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => setUseCustomOutPoint(false)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    !useCustomOutPoint ? 'bg-white/15 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  End of song
                </button>
                <button
                  type="button"
                  onClick={() => setUseCustomOutPoint(true)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    useCustomOutPoint ? 'bg-rose-500 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  Mid-song point
                </button>
              </div>
            </div>

            {useCustomOutPoint && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={2}
                    max={Math.max(5, outgoingMaxSeconds - 1)}
                    step={1}
                    value={mixOutSeconds}
                    onChange={(e) => updateOutPoint(Number(e.target.value))}
                    aria-label="Track A mix out timestamp seconds"
                    className="flex-1 h-1.5 rounded-full accent-rose-500 bg-white/15 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={mixOutText}
                    onChange={(e) => {
                      setMixOutText(e.target.value);
                      const parsed = parseClockToSeconds(e.target.value);
                      if (parsed !== null && parsed >= 2 && parsed < outgoingMaxSeconds) {
                        setMixOutSeconds(parsed);
                      }
                    }}
                    onBlur={() => setMixOutText(formatDuration(mixOutSeconds))}
                    aria-label="Track A mix out MM:SS"
                    className="w-16 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-xs text-center font-mono text-white focus:outline-none focus:border-rose-400"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: '25%', frac: 0.25 },
                    { label: '50% Middle', frac: 0.5 },
                    { label: '75%', frac: 0.75 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => updateOutPoint(outgoingMaxSeconds * p.frac)}
                      className="rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-2 py-1 text-[11px] text-zinc-200 cursor-pointer"
                    >
                      {p.label} ({formatDuration(Math.floor(outgoingMaxSeconds * p.frac))})
                    </button>
                  ))}
                  {isOutgoingCurrent && currentPlaybackTime >= 2 && (
                    <button
                      type="button"
                      onClick={() => updateOutPoint(currentPlaybackTime)}
                      className="rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 px-2 py-1 text-[11px] font-medium text-rose-200 cursor-pointer"
                    >
                      Use Live Time ({formatDuration(currentPlaybackTime)})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. Incoming Track B Drop-In Point */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Start Track B At</span>
              </div>
              <div className="flex items-center p-0.5 rounded-lg bg-black/50 border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => setUseCustomInStart(false)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    !useCustomInStart ? 'bg-white/15 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  Start (0:00)
                </button>
                <button
                  type="button"
                  onClick={() => setUseCustomInStart(true)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    useCustomInStart ? 'bg-emerald-500 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  Custom Drop
                </button>
              </div>
            </div>

            {useCustomInStart && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={incomingMaxSeconds}
                    step={1}
                    value={nextStartSeconds}
                    onChange={(e) => updateInPoint(Number(e.target.value))}
                    aria-label="Track B start timestamp seconds"
                    className="flex-1 h-1.5 rounded-full accent-emerald-500 bg-white/15 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={nextStartText}
                    onChange={(e) => {
                      setNextStartText(e.target.value);
                      const parsed = parseClockToSeconds(e.target.value);
                      if (parsed !== null && parsed >= 0 && parsed <= incomingMaxSeconds) {
                        setNextStartSeconds(parsed);
                      }
                    }}
                    onBlur={() => setNextStartText(formatDuration(nextStartSeconds))}
                    aria-label="Track B start MM:SS"
                    className="w-16 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-xs text-center font-mono text-white focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: '0:15', sec: 15 },
                    { label: '0:30', sec: 30 },
                    { label: '25%', sec: Math.floor(incomingMaxSeconds * 0.25) },
                    { label: '50% Middle', sec: Math.floor(incomingMaxSeconds * 0.5) },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => updateInPoint(p.sec)}
                      className="rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-2 py-1 text-[11px] text-zinc-200 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3. Custom Transition Crossfade Duration */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <AudioWaveform className="w-3.5 h-3.5 text-sky-400" />
                <span>Transition Crossfade Time</span>
              </div>
              <div className="flex items-center p-0.5 rounded-lg bg-black/50 border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => setUseCustomDuration(false)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    !useCustomDuration ? 'bg-white/15 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  Default ({defaultFadeDurationSeconds}s)
                </button>
                <button
                  type="button"
                  onClick={() => setUseCustomDuration(true)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    useCustomDuration ? 'bg-sky-500 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  Custom
                </button>
              </div>
            </div>

            {useCustomDuration && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={MIN_CROSSFADE_SECONDS}
                    max={MAX_CROSSFADE_SECONDS}
                    step={0.5}
                    value={fadeSeconds}
                    onChange={(e) => setFadeSeconds(Number(e.target.value))}
                    aria-label="Custom transition duration seconds"
                    className="flex-1 h-1.5 rounded-full accent-sky-500 bg-white/15 cursor-pointer"
                  />
                  <span className="w-14 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-xs text-center font-semibold tabular-nums text-sky-300">
                    {fadeSeconds}s
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CROSSFADE_DURATION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFadeSeconds(preset)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border transition cursor-pointer ${
                        fadeSeconds === preset
                          ? 'bg-sky-500 text-white border-sky-400'
                          : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-zinc-300'
                      }`}
                    >
                      {preset}s
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Mashup Summary Strip */}
          <div className="rounded-xl bg-gradient-to-r from-rose-500/10 via-sky-500/10 to-emerald-500/10 border border-white/10 p-3 text-xs text-zinc-200 leading-relaxed">
            {useCustomOutPoint
              ? `Track A plays until ${formatDuration(mixOutSeconds)}, then crossfades for ${effectiveFadeSec}s`
              : `Track A plays until ${effectiveFadeSec}s before the end, then crossfades for ${effectiveFadeSec}s`}{' '}
            into <strong className="text-white">{incoming.title}</strong> starting at{' '}
            <strong className="text-emerald-300">
              {useCustomInStart ? formatDuration(nextStartSeconds) : '0:00'}
            </strong>
            .
          </div>

          {/* Footer Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onSave(outgoing.queueItemId, undefined);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <div className="ml-auto flex items-center gap-2">
              {canPreviewLive && (
                <button
                  type="button"
                  onClick={() => {
                    const payload = buildPayload();
                    if (payload) {
                      onSaveAndTest(outgoing.queueItemId, payload);
                      onClose();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-3 py-2 text-xs font-semibold text-emerald-200 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Test Mix (4s before)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onSave(outgoing.queueItemId, buildPayload());
                  onClose();
                }}
                className="rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-semibold text-white shadow-lg cursor-pointer"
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
