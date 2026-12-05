import type { Track } from './types.js';

export const TARGET_PREBUFFER_SECONDS = 10;

export function computeBufferedTargetSeconds(
  durationSeconds: number,
  targetSeconds = TARGET_PREBUFFER_SECONDS
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return targetSeconds;
  }
  return Math.min(targetSeconds, Math.max(0.8, durationSeconds - 0.5));
}

export function getPrebufferPriorityOrder(
  items: Pick<Track, 'videoId'>[],
  currentIndex: number
): string[] {
  if (items.length === 0) return [];

  const activeVideoId =
    currentIndex >= 0 && currentIndex < items.length
      ? items[currentIndex]?.videoId
      : undefined;

  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushIfNew = (videoId: string) => {
    if (!videoId || videoId === activeVideoId || seen.has(videoId)) return;
    seen.add(videoId);
    ordered.push(videoId);
  };

  const safeIndex = currentIndex >= 0 && currentIndex < items.length ? currentIndex : -1;

  // Priority 1: every song coming up after the current track
  for (let i = safeIndex + 1; i < items.length; i += 1) {
    pushIfNew(items[i].videoId);
  }
  // Priority 2: earlier songs in queue (for Repeat All or jumping back)
  for (let i = 0; i < safeIndex; i += 1) {
    pushIfNew(items[i].videoId);
  }

  return ordered;
}

export function evaluateBufferProgress(params: {
  currentTime: number;
  duration: number;
  loadedFraction: number;
  elapsedMs: number;
  targetSeconds?: number;
  maxWaitMs?: number;
}): { ready: boolean; bufferedSeconds: number } {
  const target = params.targetSeconds ?? TARGET_PREBUFFER_SECONDS;
  const maxWaitMs = params.maxWaitMs ?? 11_000;
  const curr = Number.isFinite(params.currentTime) ? Math.max(0, params.currentTime) : 0;
  const dur = Number.isFinite(params.duration) ? Math.max(0, params.duration) : 0;
  const frac = Number.isFinite(params.loadedFraction)
    ? Math.max(0, Math.min(1, params.loadedFraction))
    : 0;

  const loadedSec = dur > 0 && frac > 0 ? Math.max(curr, frac * dur) : curr;
  const requiredSec = computeBufferedTargetSeconds(dur, target);
  const bufferedSeconds = Math.min(target, Math.max(0, Math.round(loadedSec)));

  const readyByFractionOrCurr = curr >= 0.35 && loadedSec >= requiredSec;
  const readyByTimeout = params.elapsedMs >= maxWaitMs && (curr >= 0.25 || frac > 0);

  return {
    ready: readyByFractionOrCurr || readyByTimeout,
    bufferedSeconds: readyByFractionOrCurr ? Math.min(target, Math.round(requiredSec)) : bufferedSeconds,
  };
}
