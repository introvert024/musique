import type { CrossfadeCurve } from './crossfade.js';
import type { QueueItem, QueueMixTransition } from './types.js';

export interface StackedMashupTimelineInput {
  track1Duration: number;
  mixOutAtSeconds: number;
  track2Duration: number;
  nextStartAtSeconds: number;
  fadeDurationSeconds: number;
}

export interface StackedMashupTimeline {
  track1Duration: number;
  track2Duration: number;
  mixOutAtSeconds: number;
  nextStartAtSeconds: number;
  fadeDurationSeconds: number;
  track1StartSet: number;
  crossfadeStartSet: number;
  crossfadeEndSet: number;
  track2OriginSet: number;
  track2EndSet: number;
  totalSetDuration: number;
  track1SkippedTail: number;
  track2SkippedIntro: number;
  timeSavedSeconds: number;
  canvasMinSeconds: number;
  canvasMaxSeconds: number;
}

export interface QueueSetScheduleEntry {
  queueIndex: number;
  queueItemId: string;
  title: string;
  artist: string;
  durationSeconds: number;
  /** Audio enters set clock here */
  setStartSeconds: number;
  /** Audio starts crossfading out here (or ends if last track) */
  setMixOutSeconds: number;
  /** Crossfade finishes and next track takes 100% here */
  setEndSeconds: number;
  trackStartOffsetSeconds: number;
  fadeDurationSeconds: number;
  hasCustomMashup: boolean;
  fadeCurve?: CrossfadeCurve;
}

/**
 * Computes aligned master-set timeline coordinates for stacking Deck 1 (top lane)
 * directly over Deck 2 (bottom lane) with synchronized crossfade overlap.
 */
export function computeStackedMashupTimeline(
  input: StackedMashupTimelineInput
): StackedMashupTimeline {
  const track1Duration = Math.max(10, Math.round(input.track1Duration || 180));
  const track2Duration = Math.max(10, Math.round(input.track2Duration || 180));
  const fadeDurationSeconds = Math.max(
    0.5,
    Math.min(20, Math.round((input.fadeDurationSeconds || 5) * 2) / 2)
  );

  const mixOutAtSeconds = Math.max(
    1,
    Math.min(track1Duration - 1, Math.round(input.mixOutAtSeconds))
  );
  const nextStartAtSeconds = Math.max(
    0,
    Math.min(track2Duration - 2, Math.round(input.nextStartAtSeconds))
  );

  const track1StartSet = 0;
  const crossfadeStartSet = mixOutAtSeconds;
  const crossfadeEndSet = crossfadeStartSet + fadeDurationSeconds;
  const track2OriginSet = crossfadeStartSet - nextStartAtSeconds;
  const track2Playable = Math.max(1, track2Duration - nextStartAtSeconds);
  const track2EndSet = crossfadeStartSet + track2Playable;

  const totalSetDuration = Math.max(crossfadeEndSet, track2EndSet);
  const track1SkippedTail = Math.max(0, track1Duration - crossfadeEndSet);
  const track2SkippedIntro = nextStartAtSeconds;
  const sequentialSum = track1Duration + track2Duration;
  const timeSavedSeconds = Math.max(0, sequentialSum - totalSetDuration);

  const canvasMinSeconds = Math.min(0, track2OriginSet);
  const canvasMaxSeconds = Math.max(track1Duration, track2EndSet, totalSetDuration);

  return {
    track1Duration,
    track2Duration,
    mixOutAtSeconds,
    nextStartAtSeconds,
    fadeDurationSeconds,
    track1StartSet,
    crossfadeStartSet,
    crossfadeEndSet,
    track2OriginSet,
    track2EndSet,
    totalSetDuration,
    track1SkippedTail,
    track2SkippedIntro,
    timeSavedSeconds,
    canvasMinSeconds,
    canvasMaxSeconds,
  };
}

/**
 * Generates clean musical clock ruler ticks within `[viewStart, viewEnd]`.
 */
export function computeTimelineTickMarks(
  viewStart: number,
  viewEnd: number
): number[] {
  const span = Math.max(5, viewEnd - viewStart);
  const candidates = [5, 10, 15, 30, 60, 120, 180];
  const step = candidates.find((c) => span / c <= 9) ?? 300;
  const firstTick = Math.ceil(viewStart / step) * step;
  const ticks: number[] = [];
  for (let t = firstTick; t <= viewEnd + 0.001; t += step) {
    if (t >= 0) ticks.push(Math.round(t));
  }
  return ticks;
}

/**
 * Projects sequential songs in a DJ queue onto a shared cumulative set clock so
 * the user can see when each song plays, blends, and hands off to the next track.
 */
export function computeQueueSetSchedule(
  items: QueueItem[],
  defaultFadeDurationSeconds: number,
  overrideAt?: { index: number; mix: QueueMixTransition | undefined }
): QueueSetScheduleEntry[] {
  const safeDefaultFade = Math.max(0.5, defaultFadeDurationSeconds || 5);
  const entries: QueueSetScheduleEntry[] = [];
  let cursorSetTime = 0;
  let nextTrackEntryOffset = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const nextItem = items[i + 1];
    const durationSeconds = Math.max(15, Math.round(item.durationSeconds || 180));

    const activeOverride =
      overrideAt && overrideAt.index === i ? overrideAt.mix : item.mixTransition;
    const hasValidTransition =
      Boolean(nextItem) &&
      Boolean(activeOverride) &&
      (!activeOverride?.targetQueueItemId ||
        activeOverride.targetQueueItemId === nextItem.queueItemId);

    const fadeSec = hasValidTransition && typeof activeOverride?.fadeDurationSeconds === 'number'
      ? Math.max(0.5, activeOverride.fadeDurationSeconds)
      : nextItem
        ? safeDefaultFade
        : 0;

    let playDuration: number;
    if (!nextItem) {
      playDuration = Math.max(1, durationSeconds - nextTrackEntryOffset);
    } else if (
      hasValidTransition &&
      typeof activeOverride?.mixOutAtSeconds === 'number'
    ) {
      const targetMixOut = Math.min(
        durationSeconds - 1,
        Math.max(nextTrackEntryOffset + 1, activeOverride.mixOutAtSeconds)
      );
      playDuration = Math.max(1, targetMixOut - nextTrackEntryOffset);
    } else {
      playDuration = Math.max(2, durationSeconds - nextTrackEntryOffset - fadeSec);
    }

    const setStartSeconds = cursorSetTime;
    const setMixOutSeconds = setStartSeconds + playDuration;
    const setEndSeconds = setMixOutSeconds + fadeSec;

    entries.push({
      queueIndex: i,
      queueItemId: item.queueItemId,
      title: item.title,
      artist: item.artist,
      durationSeconds,
      setStartSeconds,
      setMixOutSeconds,
      setEndSeconds,
      trackStartOffsetSeconds: nextTrackEntryOffset,
      fadeDurationSeconds: fadeSec,
      hasCustomMashup: Boolean(hasValidTransition),
      fadeCurve: hasValidTransition ? activeOverride?.fadeCurve : undefined,
    });

    if (nextItem) {
      nextTrackEntryOffset =
        hasValidTransition && typeof activeOverride?.nextStartAtSeconds === 'number'
          ? Math.max(
              0,
              Math.min(
                Math.max(10, Math.round(nextItem.durationSeconds || 180)) - 2,
                Math.round(activeOverride.nextStartAtSeconds)
              )
            )
          : 0;
      cursorSetTime = setMixOutSeconds;
    }
  }

  return entries;
}
