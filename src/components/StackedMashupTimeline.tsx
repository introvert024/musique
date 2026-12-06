import { useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Layers,
  ListMusic,
  MoveHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CROSSFADE_CURVE_LABELS,
  evaluateCrossfadeGains,
  type CrossfadeCurve,
} from '../../shared/crossfade.js';
import {
  computeQueueSetSchedule,
  computeStackedMashupTimeline,
  computeTimelineTickMarks,
} from '../../shared/mashupTimeline.js';
import type { QueueItem, QueueMixTransition } from '../../shared/types.js';
import { formatDuration } from '../../shared/url.js';

interface StackedMashupTimelineProps {
  queueItems: QueueItem[];
  editingMixIndex: number | null;
  outgoing: QueueItem;
  incoming: QueueItem;
  followingTrack?: QueueItem | null;
  deck1Bars: number[];
  deck2Bars: number[];
  outgoingDuration: number;
  incomingDuration: number;
  mixOutSeconds: number;
  useCustomOutPoint: boolean;
  nextStartSeconds: number;
  useCustomInStart: boolean;
  fadeSeconds: number;
  fadeCurve: CrossfadeCurve;
  defaultFadeDurationSeconds: number;
  liveDraftMix: QueueMixTransition | undefined;
  liveCuePlayheadSetSeconds: number | null;
  onChangeMixOut: (seconds: number) => void;
  onChangeNextStart: (seconds: number) => void;
  onChangeFadeDuration: (seconds: number) => void;
  onSelectTransitionIndex?: (index: number) => void;
}

/**
 * Generates an SVG path for either the outgoing (`out`) or incoming (`in`) gain envelope
 * inside the crossfade bridge rectangle `[0..100] x [0..100]`.
 */
function buildCurvePolygonPoints(
  direction: 'out' | 'in',
  curve: CrossfadeCurve
): string {
  const steps = 16;
  const coords: string[] = [];
  if (direction === 'out') {
    coords.push('0,100', '0,0');
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const { outgoing } = evaluateCrossfadeGains(t, curve);
      const x = Math.round(t * 100);
      const y = Math.round((1 - outgoing) * 100);
      coords.push(`${x},${y}`);
    }
    coords.push('100,100');
  } else {
    coords.push('0,100');
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const { incoming } = evaluateCrossfadeGains(t, curve);
      const x = Math.round(t * 100);
      const y = Math.round((1 - incoming) * 100);
      coords.push(`${x},${y}`);
    }
    coords.push('100,100');
  }
  return coords.join(' ');
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function StackedMashupTimeline({
  queueItems,
  editingMixIndex,
  outgoing,
  incoming,
  followingTrack,
  deck1Bars,
  deck2Bars,
  outgoingDuration,
  incomingDuration,
  mixOutSeconds,
  useCustomOutPoint,
  nextStartSeconds,
  useCustomInStart,
  fadeSeconds,
  fadeCurve,
  defaultFadeDurationSeconds,
  liveDraftMix,
  liveCuePlayheadSetSeconds,
  onChangeMixOut,
  onChangeNextStart,
  onChangeFadeDuration,
  onSelectTransitionIndex,
}: StackedMashupTimelineProps) {
  const [zoomToBlend, setZoomToBlend] = useState(false);
  const [dragFeedback, setDragFeedback] = useState<string | null>(null);
  const tracksContainerRef = useRef<HTMLDivElement | null>(null);

  const timeline = useMemo(
    () =>
      computeStackedMashupTimeline({
        track1Duration: outgoingDuration,
        mixOutAtSeconds: mixOutSeconds,
        track2Duration: incomingDuration,
        nextStartAtSeconds: nextStartSeconds,
        fadeDurationSeconds: fadeSeconds,
      }),
    [outgoingDuration, mixOutSeconds, incomingDuration, nextStartSeconds, fadeSeconds]
  );

  const queueSchedule = useMemo(() => {
    if (queueItems.length < 2) return [];
    return computeQueueSetSchedule(
      queueItems,
      defaultFadeDurationSeconds,
      editingMixIndex !== null
        ? { index: editingMixIndex, mix: liveDraftMix }
        : undefined
    );
  }, [queueItems, defaultFadeDurationSeconds, editingMixIndex, liveDraftMix]);

  // Visible window bounds on the Master Set Clock
  const { viewStart, viewEnd, viewSpan } = useMemo(() => {
    if (!zoomToBlend) {
      const start = timeline.canvasMinSeconds;
      const end = Math.max(start + 15, timeline.canvasMaxSeconds);
      return { viewStart: start, viewEnd: end, viewSpan: end - start };
    }
    const halfWindow = Math.max(18, timeline.fadeDurationSeconds + 14);
    const center = (timeline.crossfadeStartSet + timeline.crossfadeEndSet) * 0.5;
    const rawStart = Math.max(timeline.canvasMinSeconds, Math.floor(center - halfWindow));
    const rawEnd = Math.min(timeline.canvasMaxSeconds, Math.ceil(center + halfWindow));
    const span = Math.max(16, rawEnd - rawStart);
    return { viewStart: rawStart, viewEnd: rawStart + span, viewSpan: span };
  }, [zoomToBlend, timeline]);

  const toPct = (setSec: number) =>
    ((setSec - viewStart) / Math.max(1, viewSpan)) * 100;

  const widthPct = (durSec: number) =>
    (Math.max(0, durSec) / Math.max(1, viewSpan)) * 100;

  const ticks = useMemo(
    () => computeTimelineTickMarks(viewStart, viewEnd),
    [viewStart, viewEnd]
  );

  const curveOutPoints = useMemo(
    () => buildCurvePolygonPoints('out', fadeCurve),
    [fadeCurve]
  );
  const curveInPoints = useMemo(
    () => buildCurvePolygonPoints('in', fadeCurve),
    [fadeCurve]
  );

  const startHorizontalDrag = (
    e: React.PointerEvent,
    onDeltaSeconds: (deltaSec: number, moved: boolean) => void,
    onClickWithoutDrag?: (clientX: number) => void
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const container = tracksContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;

    const startX = e.clientX;
    let maxMovedPx = 0;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      maxMovedPx = Math.max(maxMovedPx, Math.abs(dx));
      const deltaSec = (dx / rect.width) * viewSpan;
      onDeltaSeconds(deltaSec, maxMovedPx >= 4);
    };

    const handleUp = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setDragFeedback(null);
      if (maxMovedPx < 4 && onClickWithoutDrag) {
        onClickWithoutDrag(upEvent.clientX);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const clientXToSetSeconds = (clientX: number): number => {
    const container = tracksContainerRef.current;
    if (!container) return 0;
    const rect = container.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return viewStart + ratio * viewSpan;
  };

  // Track 1 Geometry on View
  const deck1LeftPct = toPct(0);
  const deck1FullWidthPct = widthPct(timeline.track1Duration);
  const deck1ActiveRatio = clamp(
    timeline.crossfadeStartSet / Math.max(1, timeline.track1Duration),
    0,
    1
  );

  // Crossfade Bridge Geometry
  const blendLeftPct = toPct(timeline.crossfadeStartSet);
  const blendWidthPct = widthPct(timeline.fadeDurationSeconds);

  // Track 2 Geometry on View
  const deck2LeftPct = toPct(timeline.track2OriginSet);
  const deck2FullWidthPct = widthPct(timeline.track2Duration);
  const deck2DropRatio = clamp(
    timeline.nextStartAtSeconds / Math.max(1, timeline.track2Duration),
    0,
    1
  );

  // Playhead Position during Inline Headphone Audition
  const playheadPct =
    liveCuePlayheadSetSeconds !== null ? toPct(liveCuePlayheadSetSeconds) : null;

  return (
    <div className="rounded-xl border border-white/12 bg-[#070910] p-3 sm:p-3.5 space-y-2.5">
      {/* Multi-Track Queue Set Schedule Overview (shows entire set flow & lets DJ jump transitions) */}
      {queueSchedule.length >= 2 && (
        <div className="rounded-lg border border-white/10 bg-black/45 px-2.5 py-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-zinc-300">
              <ListMusic className="w-3.5 h-3.5 text-sky-400" />
              <span>Set Flow Timeline ({queueSchedule.length} Tracks)</span>
            </span>
            <span className="text-zinc-400 font-mono">
              Total Queue Set Time:{' '}
              <strong className="text-white">
                {formatDuration(
                  queueSchedule[queueSchedule.length - 1]?.setEndSeconds ?? 0
                )}
              </strong>
            </span>
          </div>

          <div className="flex items-stretch gap-1 overflow-x-auto pb-0.5 scrollbar-thin">
            {queueSchedule.map((entry, idx) => {
              const isDeck1 = editingMixIndex === idx;
              const isDeck2 = editingMixIndex !== null && editingMixIndex + 1 === idx;
              const canSelectTransition =
                idx < queueSchedule.length - 1 && Boolean(onSelectTransitionIndex);
              return (
                <div key={entry.queueItemId} className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!canSelectTransition && !isDeck2}
                    onClick={() => {
                      if (idx < queueSchedule.length - 1) {
                        onSelectTransitionIndex?.(idx);
                      } else if (idx > 0) {
                        onSelectTransitionIndex?.(idx - 1);
                      }
                    }}
                    title={
                      idx < queueSchedule.length - 1
                        ? `Edit transition: ${entry.title} → ${queueSchedule[idx + 1]?.title}`
                        : `Edit transition into ${entry.title}`
                    }
                    className={`rounded-md border px-2 py-1 text-left transition cursor-pointer min-w-[118px] max-w-[170px] ${
                      isDeck1
                        ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                        : isDeck2
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                          : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[9px] font-mono">
                      <span className="font-bold">
                        {isDeck1 ? 'DECK 1' : isDeck2 ? 'DECK 2' : `#${idx + 1}`}
                      </span>
                      <span className="text-zinc-400">
                        {formatDuration(entry.setStartSeconds)}→
                        {formatDuration(entry.setMixOutSeconds)}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold truncate text-white">
                      {entry.title}
                    </div>
                    {entry.trackStartOffsetSeconds > 0 && (
                      <div className="text-[9px] text-emerald-300 font-mono">
                        Enters @ {formatDuration(entry.trackStartOffsetSeconds)}
                      </div>
                    )}
                  </button>

                  {idx < queueSchedule.length - 1 && (
                    <button
                      type="button"
                      onClick={() => onSelectTransitionIndex?.(idx)}
                      title={`Switch to mashup transition #${idx + 1} (${entry.fadeDurationSeconds}s crossfade)`}
                      className={`rounded px-1.5 py-0.5 text-[9px] font-mono font-bold border cursor-pointer transition ${
                        editingMixIndex === idx
                          ? 'bg-sky-500/30 border-sky-400 text-sky-100 shadow-[0_0_8px_rgba(56,189,248,0.3)]'
                          : entry.hasCustomMashup
                            ? 'bg-sky-500/15 border-sky-400/35 text-sky-300 hover:bg-sky-500/25'
                            : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {entry.fadeDurationSeconds}s
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Timeline Header Controls & Set Timing Badges */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-white mr-1">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Stacked Mix Timeline</span>
          </span>

          <span className="rounded-md bg-rose-500/15 border border-rose-400/35 px-2 py-0.5 font-mono text-rose-200">
            <strong>1:</strong> 0:00 → {formatDuration(timeline.crossfadeStartSet)}
            {!useCustomOutPoint && ' (Auto Out)'}
          </span>

          <span className="rounded-md bg-sky-500/20 border border-sky-400/45 px-2 py-0.5 font-mono text-sky-200">
            <AudioWaveform className="w-3 h-3 inline mr-1" />
            {timeline.fadeDurationSeconds}s Blend ({formatDuration(timeline.crossfadeStartSet)} →{' '}
            {formatDuration(Math.round(timeline.crossfadeEndSet))})
          </span>

          <span className="rounded-md bg-emerald-500/15 border border-emerald-400/35 px-2 py-0.5 font-mono text-emerald-200">
            <strong>2:</strong> {formatDuration(timeline.crossfadeStartSet)} →{' '}
            {formatDuration(timeline.track2EndSet)}
            {useCustomInStart
              ? ` (Drop @ ${formatDuration(timeline.nextStartAtSeconds)})`
              : ' (From 0:00)'}
          </span>

          <span className="rounded-md bg-white/[0.07] border border-white/15 px-2 py-0.5 font-mono text-zinc-200">
            Pair Runtime: <strong>{formatDuration(timeline.totalSetDuration)}</strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {dragFeedback && (
            <span className="rounded-md bg-amber-500/20 border border-amber-400/45 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-200">
              {dragFeedback}
            </span>
          )}
          <div className="inline-flex items-center rounded-lg bg-black/70 border border-white/10 p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setZoomToBlend(false)}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition cursor-pointer ${
                !zoomToBlend
                  ? 'bg-white/15 text-white font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ZoomOut className="w-3 h-3" />
              <span>Full Mix</span>
            </button>
            <button
              type="button"
              onClick={() => setZoomToBlend(true)}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition cursor-pointer ${
                zoomToBlend
                  ? 'bg-sky-500 text-white font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ZoomIn className="w-3 h-3" />
              <span>Zoom Blend</span>
            </button>
          </div>
        </div>
      </div>

      {/* Stacked Two-Track Parallel Timeline Canvas */}
      <div
        ref={tracksContainerRef}
        className="relative rounded-xl border border-white/12 bg-[#04060b] px-2 pt-5 pb-2.5 overflow-hidden select-none"
      >
        {/* Master Time Ruler & Vertical Grid Lines */}
        <div className="relative h-full">
          {ticks.map((tickSec) => {
            const left = toPct(tickSec);
            if (left < 0 || left > 100) return null;
            return (
              <div
                key={tickSec}
                className="pointer-events-none absolute -top-4 bottom-0 border-l border-white/[0.07]"
                style={{ left: `${left}%` }}
              >
                <span className="absolute -top-0.5 left-1 text-[9px] font-mono text-zinc-500">
                  {formatDuration(tickSec)}
                </span>
              </div>
            );
          })}

          {/* Crossfade Overlap Vertical Column spanning Lane 1 -> Lane 2 */}
          <div
            className="pointer-events-none absolute -top-1 bottom-0 z-10 border-x border-sky-400/50 bg-sky-500/[0.11]"
            style={{
              left: `${clamp(blendLeftPct, -20, 110)}%`,
              width: `${Math.max(0.8, blendWidthPct)}%`,
            }}
          />

          {/* Live Cue Audition Playhead Needle */}
          {playheadPct !== null && playheadPct >= 0 && playheadPct <= 100 && (
            <div
              className="pointer-events-none absolute -top-4 bottom-0 z-30 w-0.5 bg-white shadow-[0_0_10px_#38bdf8]"
              style={{ left: `${playheadPct}%` }}
            >
              <div className="-translate-x-1/2 -top-1 relative inline-block rounded bg-sky-400 px-1 py-[1px] text-[9px] font-mono font-bold text-slate-950 whitespace-nowrap">
                {formatDuration(liveCuePlayheadSetSeconds ?? 0)}
              </div>
            </div>
          )}

          {/* LANE 1 (TOP): DECK 1 • OUTGOING SONG */}
          <div className="relative h-14 rounded-lg bg-white/[0.025] border border-white/[0.07] overflow-hidden mb-1">
            {/* Full Track 1 Container positioned at t=0 */}
            <div
              onPointerDown={(e) => {
                const startOut = timeline.mixOutAtSeconds;
                startHorizontalDrag(
                  e,
                  (deltaSec, moved) => {
                    if (!moved) return;
                    const nextOut = clamp(
                      Math.round(startOut + deltaSec),
                      2,
                      Math.max(3, Math.floor(outgoingDuration) - 1)
                    );
                    setDragFeedback(`Track 1 Out: ${formatDuration(nextOut)}`);
                    onChangeMixOut(nextOut);
                  },
                  (clickX) => {
                    const setSec = clientXToSetSeconds(clickX);
                    const nextOut = clamp(
                      Math.round(setSec),
                      2,
                      Math.max(3, Math.floor(outgoingDuration) - 1)
                    );
                    onChangeMixOut(nextOut);
                  }
                );
              }}
              title="Click or drag Track 1 mix-out point left/right"
              className="absolute inset-y-0.5 rounded-md border border-rose-500/45 bg-[#190c14]/90 overflow-hidden cursor-ew-resize flex items-center"
              style={{
                left: `${deck1LeftPct}%`,
                width: `${deck1FullWidthPct}%`,
              }}
            >
              {/* Waveform bars colored bright before mix-out, dimmed in trimmed tail */}
              <div className="absolute inset-0 flex items-center gap-[1px] px-0.5 pointer-events-none">
                {deck1Bars.map((h, i) => {
                  const barRatio = (i + 0.5) / deck1Bars.length;
                  const active = barRatio <= deck1ActiveRatio;
                  return (
                    <div
                      key={i}
                      className="flex-1 h-full flex items-center justify-center"
                    >
                      <div
                        className={`w-full rounded-full ${
                          active
                            ? 'bg-gradient-to-t from-rose-600 via-rose-400 to-amber-300'
                            : 'bg-zinc-700/35'
                        }`}
                        style={{ height: `${Math.round(h * 76)}%` }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Trimmed Post-Fade Outro Hatched Mask */}
              {timeline.track1SkippedTail > 2 && (
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 bg-black/65 border-l border-dashed border-rose-300/30 flex items-center justify-end pr-2"
                  style={{
                    width: `${clamp(
                      (timeline.track1SkippedTail / Math.max(1, timeline.track1Duration)) *
                        100,
                      0,
                      100
                    )}%`,
                  }}
                >
                  <span className="text-[9px] font-mono text-zinc-400 truncate">
                    Skipped -{formatDuration(timeline.track1SkippedTail)}
                  </span>
                </div>
              )}

              {/* Lane 1 Waveform end */}
            </div>

            {/* Lane 1 Label Badge pinned inside visible region to the left of Mix-Out */}
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 z-10 px-1.5 py-0.5 rounded bg-black/80 border border-rose-400/35 text-[10px] font-semibold text-rose-100 truncate max-w-[52%]"
              style={{
                left: `${clamp(deck1LeftPct < 0 ? 1.5 : deck1LeftPct + 1.2, 1.5, 48)}%`,
              }}
            >
              <span className="text-rose-400 font-bold mr-1">1 •</span>
              {outgoing.title}
              <span className="text-zinc-400 font-mono ml-1.5">
                (0:00 → {formatDuration(timeline.crossfadeStartSet)})
              </span>
            </div>

            {/* Draggable Glowing Rose MIX-OUT Edge Handle */}
            <div
              onPointerDown={(e) => {
                const startOut = timeline.mixOutAtSeconds;
                startHorizontalDrag(e, (deltaSec) => {
                  const nextOut = clamp(
                    Math.round(startOut + deltaSec),
                    2,
                    Math.max(3, Math.floor(outgoingDuration) - 1)
                  );
                  setDragFeedback(`Track 1 Mix-Out: ${formatDuration(nextOut)}`);
                  onChangeMixOut(nextOut);
                });
              }}
              title="Drag to adjust when Song 1 mixes out"
              className="absolute top-0 bottom-0 z-20 w-3 -ml-1.5 cursor-ew-resize group flex flex-col items-center justify-center"
              style={{ left: `${blendLeftPct}%` }}
            >
              <div className="w-0.5 h-full bg-rose-400 shadow-[0_0_8px_#fb7185]" />
              <span className="absolute top-0.5 rounded bg-rose-500 px-1 text-[8px] font-mono font-bold text-white shadow whitespace-nowrap">
                OUT {formatDuration(timeline.mixOutAtSeconds)}
              </span>
            </div>
          </div>

          {/* CENTER CONNECTOR ROW: CROSSFADE OVERLAP CURVE & DRAGGABLE WIDTH */}
          <div className="relative h-6 mb-1 flex items-center">
            <div className="w-full h-px bg-white/10" />
            <div
              className="absolute top-0 bottom-0 z-20 rounded border border-sky-400/60 bg-sky-950/90 flex items-center justify-center overflow-visible"
              style={{
                left: `${clamp(blendLeftPct, 0, 96)}%`,
                width: `${Math.max(4, Math.min(45, blendWidthPct))}%`,
              }}
            >
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="w-full h-full opacity-80"
              >
                <polygon points={curveOutPoints} fill="rgba(251,113,133,0.42)" />
                <polygon points={curveInPoints} fill="rgba(52,211,153,0.42)" />
              </svg>
              <span className="pointer-events-none absolute text-[9px] font-mono font-bold text-white drop-shadow whitespace-nowrap">
                {timeline.fadeDurationSeconds}s {CROSSFADE_CURVE_LABELS[fadeCurve]}
              </span>

              {/* Draggable Right Edge to Stretch / Shrink Fade Width */}
              <div
                onPointerDown={(e) => {
                  const startFade = timeline.fadeDurationSeconds;
                  startHorizontalDrag(e, (deltaSec) => {
                    const rawFade = clamp(startFade + deltaSec, 0.5, 20);
                    const snapped = Math.round(rawFade * 2) / 2;
                    setDragFeedback(`Crossfade Blend: ${snapped}s`);
                    onChangeFadeDuration(snapped);
                  });
                }}
                title="Drag right edge left/right to resize crossfade duration (0.5s – 20s)"
                className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center"
              >
                <div className="w-1 h-4 rounded-full bg-sky-300 shadow-[0_0_6px_#38bdf8]" />
              </div>
            </div>
          </div>

          {/* LANE 2 (BOTTOM): DECK 2 • INCOMING SONG (STACKED ALIGNED BELOW SONG 1) */}
          <div className="relative h-14 rounded-lg bg-white/[0.025] border border-white/[0.07] overflow-hidden">
            {/* Full Track 2 Clip positioned so Entry Cue aligns right under Deck 1 Mix-Out */}
            <div
              onPointerDown={(e) => {
                const startNext = timeline.nextStartAtSeconds;
                const container = tracksContainerRef.current;
                const rect = container?.getBoundingClientRect();
                startHorizontalDrag(
                  e,
                  (deltaSec, moved) => {
                    if (!moved) return;
                    // Dragging Deck 2 LEFT advances Drop point later into Track 2; dragging RIGHT brings Drop point earlier
                    const nextDrop = clamp(
                      Math.round(startNext - deltaSec),
                      0,
                      Math.max(2, Math.floor(incomingDuration) - 2)
                    );
                    setDragFeedback(`Track 2 Drop-In: ${formatDuration(nextDrop)}`);
                    onChangeNextStart(nextDrop);
                  },
                  (clickX) => {
                    if (!rect || rect.width <= 0) return;
                    const clickedSetSec = clientXToSetSeconds(clickX);
                    const secInTrack2 = clamp(
                      Math.round(clickedSetSec - timeline.track2OriginSet),
                      0,
                      Math.max(2, Math.floor(incomingDuration) - 2)
                    );
                    onChangeNextStart(secInTrack2);
                  }
                );
              }}
              title="Drag Song 2 horizontally to slide where it enters under Song 1, or click a beat inside Song 2 to set its drop-in point"
              className="absolute inset-y-0.5 rounded-md border border-emerald-500/45 bg-[#071813]/95 overflow-hidden cursor-grab active:cursor-grabbing flex items-center"
              style={{
                left: `${deck2LeftPct}%`,
                width: `${deck2FullWidthPct}%`,
              }}
            >
              {/* Waveform bars: dimmed before Entry Drop, bright emerald after Entry Drop */}
              <div className="absolute inset-0 flex items-center gap-[1px] px-0.5 pointer-events-none">
                {deck2Bars.map((h, i) => {
                  const barRatio = (i + 0.5) / deck2Bars.length;
                  const active = barRatio >= deck2DropRatio;
                  return (
                    <div
                      key={i}
                      className="flex-1 h-full flex items-center justify-center"
                    >
                      <div
                        className={`w-full rounded-full ${
                          active
                            ? 'bg-gradient-to-t from-emerald-600 via-emerald-400 to-cyan-300'
                            : 'bg-zinc-600/30'
                        }`}
                        style={{ height: `${Math.round(h * 76)}%` }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Skipped Intro Shading */}
              {timeline.track2SkippedIntro > 1 && (
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 bg-black/65 border-r border-dashed border-emerald-300/35 flex items-center px-1.5"
                  style={{
                    width: `${clamp(
                      (timeline.track2SkippedIntro / Math.max(1, timeline.track2Duration)) *
                        100,
                      0,
                      100
                    )}%`,
                  }}
                >
                  <span className="text-[9px] font-mono text-zinc-400 truncate">
                    Intro cut {formatDuration(timeline.track2SkippedIntro)}
                  </span>
                </div>
              )}

              {/* Lane 2 Waveform Clip End Marker for Track 3 only when end fits inside view */}
            </div>

            {/* Lane 2 Label Badge anchored cleanly right after Entry Cue on the visible lane */}
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 z-10 px-1.5 py-0.5 rounded bg-black/80 border border-emerald-400/35 text-[10px] font-semibold text-emerald-100 truncate max-w-[56%] flex items-center gap-1"
              style={{
                left: `${clamp(blendLeftPct + 1.2, 2, 68)}%`,
              }}
            >
              <MoveHorizontal className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="text-emerald-400 font-bold">2 •</span>
              <span className="truncate">{incoming.title}</span>
              <span className="text-zinc-400 font-mono shrink-0">
                ({formatDuration(timeline.crossfadeStartSet)} →{' '}
                {formatDuration(timeline.track2EndSet)})
              </span>
            </div>

            {/* Glowing Emerald DROP-IN Cue Handle aligned right under Deck 1 Mix-Out */}
            <div
              onPointerDown={(e) => {
                const startNext = timeline.nextStartAtSeconds;
                startHorizontalDrag(e, (deltaSec) => {
                  const nextDrop = clamp(
                    Math.round(startNext - deltaSec),
                    0,
                    Math.max(2, Math.floor(incomingDuration) - 2)
                  );
                  setDragFeedback(`Track 2 Drop-In: ${formatDuration(nextDrop)}`);
                  onChangeNextStart(nextDrop);
                });
              }}
              title="Drag to shift Deck 2 drop-in cue"
              className="absolute top-0 bottom-0 z-20 w-3 -ml-1.5 cursor-ew-resize flex flex-col items-center justify-center"
              style={{ left: `${blendLeftPct}%` }}
            >
              <div className="w-0.5 h-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              <span className="absolute bottom-0.5 rounded bg-emerald-500 px-1 text-[8px] font-mono font-bold text-slate-950 shadow whitespace-nowrap">
                IN @{formatDuration(timeline.nextStartAtSeconds)}
              </span>
            </div>

            {/* Upcoming Song #3 Marker (only rendered when Track 2 end falls inside visible viewport) */}
            {followingTrack &&
              toPct(timeline.track2EndSet) >= 18 &&
              toPct(timeline.track2EndSet) <= 101 && (
                <div
                  className="pointer-events-none absolute top-1 bottom-1 z-20 -translate-x-full pr-1 flex items-center"
                  style={{ left: `${Math.min(99.5, toPct(timeline.track2EndSet))}%` }}
                >
                  <span className="rounded bg-black/85 border border-white/15 px-1.5 py-0.5 text-[9px] font-mono text-zinc-300 whitespace-nowrap">
                    Next: <strong className="text-white">{followingTrack.title.slice(0, 16)}</strong> @{' '}
                    {formatDuration(timeline.track2EndSet)}
                  </span>
                </div>
              )}
          </div>
        </div>

        {/* Micro Interaction Legend */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400 px-0.5">
          <span>
            Drag <strong className="text-rose-300">Track 1 OUT</strong> or{' '}
            <strong className="text-emerald-300">slide Track 2</strong> horizontally to align beat drops • Drag{' '}
            <strong className="text-sky-300">Blend edge</strong> to stretch/tighten crossfade.
          </span>
          {timeline.track1SkippedTail > 0 && (
            <span className="font-mono text-zinc-400">
              Time saved: <strong className="text-emerald-300">{formatDuration(timeline.timeSavedSeconds)}</strong>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
