import { describe, expect, it } from 'vitest';
import {
  clampCrossfadeDuration,
  DEFAULT_CROSSFADE_SETTINGS,
  evaluateCrossfadeGains,
  evaluateOutgoingCrossfadeTrigger,
  isMatchingMixTransition,
  shouldCrossfadeOnTrigger,
} from './crossfade.js';

describe('crossfade curve math and trigger rules', () => {
  it('smooth S-curve starts at (1, 0), crosses at (0.5, 0.5), and ends at (0, 1)', () => {
    const start = evaluateCrossfadeGains(0, 'smooth-s-curve');
    expect(start.outgoing).toBeCloseTo(1, 5);
    expect(start.incoming).toBeCloseTo(0, 5);

    const mid = evaluateCrossfadeGains(0.5, 'smooth-s-curve');
    expect(mid.outgoing).toBeCloseTo(0.5, 5);
    expect(mid.incoming).toBeCloseTo(0.5, 5);

    const end = evaluateCrossfadeGains(1, 'smooth-s-curve');
    expect(end.outgoing).toBeCloseTo(0, 5);
    expect(end.incoming).toBeCloseTo(1, 5);
  });

  it('equal-power curve keeps squared gain sum equal to 1 across transition', () => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const { outgoing, incoming } = evaluateCrossfadeGains(t, 'equal-power');
      expect(outgoing * outgoing + incoming * incoming).toBeCloseTo(1, 5);
    }
  });

  it('enables crossfade by default with preloading active', () => {
    expect(DEFAULT_CROSSFADE_SETTINGS.enabled).toBe(true);
    expect(DEFAULT_CROSSFADE_SETTINGS.preloadNextTrack).toBe(true);
    expect(shouldCrossfadeOnTrigger(DEFAULT_CROSSFADE_SETTINGS, false, 'manual')).toBe(true);
    expect(shouldCrossfadeOnTrigger(DEFAULT_CROSSFADE_SETTINGS, false, 'auto')).toBe(true);
  });

  it('respects manual skip, auto-advance, and session pause toggles', () => {
    const active = { ...DEFAULT_CROSSFADE_SETTINGS };
    expect(shouldCrossfadeOnTrigger(active, false, 'manual')).toBe(true);
    expect(shouldCrossfadeOnTrigger(active, false, 'auto')).toBe(true);
    expect(shouldCrossfadeOnTrigger(active, true, 'manual')).toBe(false);
    expect(shouldCrossfadeOnTrigger({ ...active, onManualSkip: false }, false, 'manual')).toBe(
      false
    );
    expect(shouldCrossfadeOnTrigger({ ...active, onAutoAdvance: false }, false, 'auto')).toBe(
      false
    );
  });

  it('clamps custom crossfade durations between 0.5s and 20s in 0.5s increments', () => {
    expect(clampCrossfadeDuration(0.1)).toBe(0.5);
    expect(clampCrossfadeDuration(7.4)).toBe(7.5);
    expect(clampCrossfadeDuration(35)).toBe(20);
  });

  it('triggers mid-song mashup crossfades cleanly with custom entry offset & fade time', () => {
    const mix = {
      targetQueueItemId: 'song-b',
      mixOutAtSeconds: 75,
      nextStartAtSeconds: 42,
      fadeDurationSeconds: 8.5,
      fadeCurve: 'equal-power' as const,
    };

    // Before mid-song mix-out point: does not trigger even though track is playing
    const before = evaluateOutgoingCrossfadeTrigger({
      currentTime: 74,
      duration: 210,
      settings: DEFAULT_CROSSFADE_SETTINGS,
      sessionPaused: false,
      mix,
      nextQueueItemId: 'song-b',
    });
    expect(before.shouldTrigger).toBe(false);
    expect(before.fadeDurationSeconds).toBe(8.5);
    expect(before.nextStartAtSeconds).toBe(42);
    expect(before.fadeCurve).toBe('equal-power');

    // At/past mid-song mix-out point: triggers immediately into Track B's 0:42 drop
    const atPoint = evaluateOutgoingCrossfadeTrigger({
      currentTime: 75.2,
      duration: 210,
      settings: DEFAULT_CROSSFADE_SETTINGS,
      sessionPaused: false,
      mix,
      nextQueueItemId: 'song-b',
    });
    expect(atPoint.shouldTrigger).toBe(true);
    expect(atPoint.fadeDurationSeconds).toBe(8.5);
    expect(atPoint.nextStartAtSeconds).toBe(42);
    expect(atPoint.fadeCurve).toBe('equal-power');

    // If queue was reordered so Song C follows instead of Song B, mashup override is ignored cleanly
    expect(isMatchingMixTransition(mix, 'song-c')).toBe(false);
    const reordered = evaluateOutgoingCrossfadeTrigger({
      currentTime: 76,
      duration: 210,
      settings: DEFAULT_CROSSFADE_SETTINGS,
      sessionPaused: false,
      mix,
      nextQueueItemId: 'song-c',
    });
    expect(reordered.shouldTrigger).toBe(false);
    expect(reordered.nextStartAtSeconds).toBe(0);
    expect(reordered.fadeDurationSeconds).toBe(DEFAULT_CROSSFADE_SETTINGS.durationSeconds);
  });
});
