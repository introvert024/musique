import { describe, expect, it } from 'vitest';
import {
  computeBufferedTargetSeconds,
  computeNextSeekSweepSeconds,
  evaluateBufferProgress,
  FULL_SONG_BUFFER_FRACTION,
  getPrebufferPriorityOrder,
  TARGET_PREBUFFER_SECONDS,
} from './queuePrebuffer.js';

describe('whole-queue 10-second prebuffer planning', () => {
  it('orders every queued song after currentIndex first, then wraps cleanly without active track', () => {
    const items = [
      { videoId: 'a' },
      { videoId: 'b' },
      { videoId: 'c' },
      { videoId: 'd' },
      { videoId: 'b' }, // duplicate entry
    ];

    expect(getPrebufferPriorityOrder(items, 1)).toEqual(['c', 'd', 'a']);
    expect(getPrebufferPriorityOrder(items, -1)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('targets 10 seconds for standard songs and caps short clips', () => {
    expect(TARGET_PREBUFFER_SECONDS).toBe(10);
    expect(computeBufferedTargetSeconds(180)).toBe(10);
    expect(computeBufferedTargetSeconds(6)).toBe(5.5);
    expect(computeBufferedTargetSeconds(0)).toBe(10);
  });

  it('marks track ready once >= 10s chunk fraction or playback duration is buffered', () => {
    const partial = evaluateBufferProgress({
      currentTime: 1,
      duration: 200,
      loadedFraction: 0.02, // 4s
      elapsedMs: 1200,
    });
    expect(partial.ready).toBe(false);
    expect(partial.bufferedSeconds).toBe(4);

    const readyByChunks = evaluateBufferProgress({
      currentTime: 0.6,
      duration: 200,
      loadedFraction: 0.06, // 12s >= 10s
      elapsedMs: 1600,
    });
    expect(readyByChunks.ready).toBe(true);
    expect(readyByChunks.bufferedSeconds).toBe(10);

    const readyByTimeout = evaluateBufferProgress({
      currentTime: 0.4,
      duration: 0,
      loadedFraction: 0,
      elapsedMs: 11_000,
    });
    expect(readyByTimeout.ready).toBe(true);
  });

  it('supports full-song mashup buffering target, percent tracking, and chunk sweep hops', () => {
    expect(computeBufferedTargetSeconds(200, 10, 'full-song')).toBe(
      Math.floor(200 * FULL_SONG_BUFFER_FRACTION)
    );

    const midProgress = evaluateBufferProgress({
      currentTime: 40,
      duration: 200,
      loadedFraction: 0.45,
      elapsedMs: 5000,
      mode: 'full-song',
    });
    expect(midProgress.ready).toBe(false);
    expect(midProgress.percent).toBe(45);

    const fullReady = evaluateBufferProgress({
      currentTime: 180,
      duration: 200,
      loadedFraction: 0.95,
      elapsedMs: 10_000,
      mode: 'full-song',
    });
    expect(fullReady.ready).toBe(true);
    expect(fullReady.percent).toBe(100);

    const hop = computeNextSeekSweepSeconds({
      currentTime: 5,
      duration: 240,
      loadedFraction: 0.08,
      elapsedSinceSeekMs: 2500,
    });
    expect(hop).toBeGreaterThan(20);
    expect(hop).toBeLessThan(235);
  });
});
