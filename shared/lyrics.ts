import type { LyricLine } from './types.js';

/**
 * Strips common YouTube video suffixes so song-matching finds YT Music lyrics reliably.
 */
export function cleanSongSearchTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\((?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer)|hd|4k|lyrics?|explicit)\)/gi, '')
    .replace(/\[(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer)|hd|4k|lyrics?|explicit)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function titlesShareWords(a: string, b: string): boolean {
  const tokenize = (s: string) =>
    cleanSongSearchTitle(s)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
  const wordsA = tokenize(a);
  const wordsB = new Set(tokenize(b));
  if (wordsA.length === 0 || wordsB.size === 0) return false;
  const matches = wordsA.filter((w) => wordsB.has(w)).length;
  return matches / Math.min(wordsA.length, wordsB.size) >= 0.5;
}

/**
 * Returns the index of the active lyric/caption line for the current playback timestamp.
 * Supports both millisecond-synced lyrics and proportional static lyric presentation.
 */
export function findActiveLyricIndex(
  lines: LyricLine[],
  currentTimeSeconds: number,
  synced: boolean,
  durationSeconds = 0
): number {
  if (lines.length === 0) return -1;
  const currSec = Number.isFinite(currentTimeSeconds) ? Math.max(0, currentTimeSeconds) : 0;

  if (synced) {
    const leadMs = currSec * 1000 + 250;
    let activeIdx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const start = lines[i].startMs;
      if (start !== null && start <= leadMs) {
        activeIdx = i;
      } else if (start !== null && start > leadMs) {
        break;
      }
    }
    if (activeIdx === -1) return 0;
    return activeIdx;
  }

  // Static fallback: advance proportionally once duration is known (> 10s)
  if (durationSeconds > 10) {
    const ratio = Math.min(0.999, Math.max(0, currSec / durationSeconds));
    return Math.min(lines.length - 1, Math.floor(ratio * lines.length));
  }

  return 0;
}
