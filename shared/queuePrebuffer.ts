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
  startSeconds?: number;
  targetSeconds?: number;
  maxWaitMs?: number;
}): { ready: boolean; bufferedSeconds: number } {
  const startSec = Number.isFinite(params.startSeconds)
    ? Math.max(0, params.startSeconds!)
    : 0;
  const target = params.targetSeconds ?? TARGET_PREBUFFER_SECONDS;
  const maxWaitMs = params.maxWaitMs ?? 11_000;
  const curr = Number.isFinite(params.currentTime) ? Math.max(0, params.currentTime) : 0;
  const dur = Number.isFinite(params.duration) ? Math.max(0, params.duration) : 0;
  const frac = Number.isFinite(params.loadedFraction)
    ? Math.max(0, Math.min(1, params.loadedFraction))
    : 0;

  const remainingFromStart = dur > startSec ? dur - startSec : dur;
  const playedAhead = Math.max(0, curr - startSec);
  const loadedAhead =
    dur > 0 && frac > 0 ? Math.max(playedAhead, frac * dur - startSec) : playedAhead;
  const requiredSec = computeBufferedTargetSeconds(remainingFromStart, target);
  const bufferedSeconds = Math.min(target, Math.max(0, Math.round(loadedAhead)));

  const readyByFractionOrCurr = playedAhead >= 0.35 && loadedAhead >= requiredSec;
  const readyByTimeout =
    params.elapsedMs >= maxWaitMs && (playedAhead >= 0.25 || frac > 0);

  return {
    ready: readyByFractionOrCurr || readyByTimeout,
    bufferedSeconds: readyByFractionOrCurr ? Math.min(target, Math.round(requiredSec)) : bufferedSeconds,
  };
}
