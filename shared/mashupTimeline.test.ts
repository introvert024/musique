import { describe, expect, it } from 'vitest';
import {
  computeQueueSetSchedule,
  computeStackedMashupTimeline,
  computeTimelineTickMarks,
} from './mashupTimeline.js';
import type { QueueItem } from './types.js';

function makeQueueItem(
  queueItemId: string,
  title: string,
  durationSeconds: number,
  mixTransition?: QueueItem['mixTransition']
): QueueItem {
  return {
    queueItemId,
    addedAt: 1000,
    videoId: `vid-${queueItemId}`,
    title,
    artist: 'Artist',
    durationSeconds,
    durationText: '3:00',
    thumbnailUrl: '',
    artworkUrl: '',
    videoThumbUrl: '',
    source: 'ytmusic',
    mixTransition,
  };
}

describe('mashupTimeline', () => {
  it('aligns stacked Deck 1 mix-out directly above Deck 2 drop-in on master set clock', () => {
    const tl = computeStackedMashupTimeline({
      track1Duration: 224, // 3:44
      mixOutAtSeconds: 112, // 1:52
      track2Duration: 114, // 1:54
      nextStartAtSeconds: 27, // 0:27
      fadeDurationSeconds: 1.5,
    });

    expect(tl.track1StartSet).toBe(0);
    expect(tl.crossfadeStartSet).toBe(112);
    expect(tl.crossfadeEndSet).toBe(113.5);
    // Track 2's 0:27 lines up at 112s set time -> 0:00 origin at 112 - 27 = 85s
    expect(tl.track2OriginSet).toBe(85);
    // Track 2 plays remaining (114 - 27) = 87s after 112s -> finishes at 199s (3:19)
    expect(tl.track2EndSet).toBe(199);
    expect(tl.totalSetDuration).toBe(199);
    expect(tl.track1SkippedTail).toBe(110.5);
    expect(tl.track2SkippedIntro).toBe(27);
    expect(tl.canvasMinSeconds).toBe(0);
    expect(tl.canvasMaxSeconds).toBe(224);
  });

  it('expands canvasMinSeconds negatively when nextStartAtSeconds exceeds mixOutAtSeconds', () => {
    const tl = computeStackedMashupTimeline({
      track1Duration: 180,
      mixOutAtSeconds: 30,
      track2Duration: 180,
      nextStartAtSeconds: 60,
      fadeDurationSeconds: 5,
    });
    expect(tl.track2OriginSet).toBe(-30);
    expect(tl.canvasMinSeconds).toBe(-30);
  });

  it('computes readable ruler ticks for both full overview and zoomed blend ranges', () => {
    const overviewTicks = computeTimelineTickMarks(0, 224);
    expect(overviewTicks).toContain(0);
    expect(overviewTicks).toContain(60);
    expect(overviewTicks.length).toBeLessThanOrEqual(10);

    const zoomedTicks = computeTimelineTickMarks(92, 132);
    expect(zoomedTicks).toContain(95);
    expect(zoomedTicks).toContain(130);
  });

  it('projects a multi-track queue set schedule with custom mix points and live override', () => {
    const items: QueueItem[] = [
      makeQueueItem('q1', 'M.', 224, {
        targetQueueItemId: 'q2',
        mixOutAtSeconds: 112,
        nextStartAtSeconds: 27,
        fadeDurationSeconds: 1.5,
      }),
      makeQueueItem('q2', 'Attention', 114, {
        targetQueueItemId: 'q3',
        mixOutAtSeconds: 90,
        nextStartAtSeconds: 10,
        fadeDurationSeconds: 5,
      }),
      makeQueueItem('q3', 'Lost In Love', 200),
    ];

    const schedule = computeQueueSetSchedule(items, 5);
    expect(schedule).toHaveLength(3);

    // Track 1: 0 -> 112 (1.5s fade -> 113.5)
    expect(schedule[0]).toMatchObject({
      title: 'M.',
      setStartSeconds: 0,
      setMixOutSeconds: 112,
      trackStartOffsetSeconds: 0,
      hasCustomMashup: true,
    });
    // Track 2 enters at 112 from offset 0:27, plays until 0:90 inside Track 2 (63s -> set 175)
    expect(schedule[1]).toMatchObject({
      title: 'Attention',
      setStartSeconds: 112,
      setMixOutSeconds: 175,
      trackStartOffsetSeconds: 27,
      fadeDurationSeconds: 5,
    });
    // Track 3 enters at 175 from offset 0:10, finishes after 190s (set 365)
    expect(schedule[2]).toMatchObject({
      title: 'Lost In Love',
      setStartSeconds: 175,
      setMixOutSeconds: 365,
      trackStartOffsetSeconds: 10,
    });
  });
});
