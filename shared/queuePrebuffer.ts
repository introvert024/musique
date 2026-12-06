import type { Track } from './types.js';

export const TARGET_PREBUFFER_SECONDS = 10;
export const FULL_SONG_BUFFER_FRACTION = 0.94;

export type PrebufferMode = 'fast-10s' | 'full-song';

export function computeBufferedTargetSeconds(
  durationSeconds: number,
  targetSeconds = TARGET_PREBUFFER_SECONDS,
  mode: PrebufferMode = 'fast-10s'
): number {
  if (mode === 'full-song') {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      return 120;
    }
    return Math.max(1, Math.floor(durationSeconds * FULL_SONG_BUFFER_FRACTION));
  }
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
  mode?: PrebufferMode;
  startSeconds?: number;
  targetSeconds?: number;
  maxWaitMs?: number;
}): { ready: boolean; bufferedSeconds: number; percent: number } {
  const mode: PrebufferMode = params.mode ?? 'fast-10s';
  const startSec = Number.isFinite(params.startSeconds)
    ? Math.max(0, params.startSeconds!)
    : 0;
  const target = params.targetSeconds ?? TARGET_PREBUFFER_SECONDS;
  const curr = Number.isFinite(params.currentTime) ? Math.max(0, params.currentTime) : 0;
  const dur = Number.isFinite(params.duration) ? Math.max(0, params.duration) : 0;
  const frac = Number.isFinite(params.loadedFraction)
    ? Math.max(0, Math.min(1, params.loadedFraction))
    : 0;

  const defaultMaxWait =
    mode === 'full-song'
      ? Math.min(45_000, Math.max(20_000, dur > 0 ? dur * 180 : 25_000))
      : 11_000;
  const maxWaitMs = params.maxWaitMs ?? defaultMaxWait;

  const remainingFromStart = dur > startSec ? dur - startSec : dur;
  const playedAhead = Math.max(0, curr - startSec);
  const loadedAhead =
    dur > 0 && frac > 0 ? Math.max(playedAhead, frac * dur - startSec) : playedAhead;
  const requiredSec = computeBufferedTargetSeconds(remainingFromStart, target, mode);

  const bufferedSeconds =
    mode === 'full-song'
      ? Math.max(0, Math.round(dur > 0 ? Math.max(curr, frac * dur) : loadedAhead))
      : Math.min(target, Math.max(0, Math.round(loadedAhead)));

  const readyByFractionOrCurr =
    mode === 'full-song'
      ? frac >= FULL_SONG_BUFFER_FRACTION ||
        (dur > 0 && loadedAhead >= requiredSec && curr >= 0.35)
      : playedAhead >= 0.35 && loadedAhead >= requiredSec;

  const readyByTimeout =
    params.elapsedMs >= maxWaitMs &&
    (mode === 'full-song'
      ? frac > 0.05 || playedAhead >= 0.35
      : playedAhead >= 0.25 || frac > 0);

  const ready = readyByFractionOrCurr || readyByTimeout;
  const rawPct =
    dur > 0
      ? Math.round(
          Math.min(100, Math.max(0, (Math.max(curr, frac * dur) / dur) * 100))
        )
      : ready
        ? 100
        : Math.min(95, Math.round((params.elapsedMs / maxWaitMs) * 100));

  return {
    ready,
    bufferedSeconds:
      mode === 'full-song'
        ? bufferedSeconds
        : readyByFractionOrCurr
          ? Math.min(target, Math.round(requiredSec))
          : bufferedSeconds,
    percent: readyByFractionOrCurr ? 100 : rawPct,
  };
}

/**
 * In full-song mashup buffer mode, steps forward cleanly through unbuffered regions of a track
 * so YouTube's player fetches mid-song and late-song byte ranges for instant mashup seeking.
 */
export function computeNextSeekSweepSeconds(params: {
  currentTime: number;
  duration: number;
  loadedFraction: number;
  elapsedSinceSeekMs: number;
}): number | null {
  const { currentTime, duration, loadedFraction, elapsedSinceSeekMs } = params;
  if (!Number.isFinite(duration) || duration <= 28) return null;
  if (loadedFraction >= FULL_SONG_BUFFER_FRACTION) return null;
  if (elapsedSinceSeekMs < 2000) return null;

  const step = Math.max(25, Math.floor(duration / 6));
  const candidate = Math.min(
    Math.floor(duration - 8),
    Math.max(Math.floor(currentTime + step), Math.floor(loadedFraction * duration + 12))
  );
  if (candidate <= currentTime + 8 || currentTime >= duration - 12) return null;
  return candidate;
}
