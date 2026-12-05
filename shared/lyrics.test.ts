import { describe, expect, it } from 'vitest';
import {
  cleanSongSearchTitle,
  findActiveLyricIndex,
  titlesShareWords,
} from './lyrics.js';
import type { LyricLine } from './types.js';

describe('lyrics & caption helpers', () => {
  it('cleans YouTube video suffixes and matches song titles', () => {
    expect(cleanSongSearchTitle('Instant Crush (Official Video) [4K]')).toBe('Instant Crush');
    expect(
      titlesShareWords('Beach Weather - Sex, Drugs, Etc. (Official Audio)', 'Sex, Drugs, Etc.')
    ).toBe(true);
    expect(titlesShareWords('Classical Chopin Nocturne', 'Blinding Lights')).toBe(false);
  });

  it('tracks active line index accurately for synced and static lyrics', () => {
    const timed: LyricLine[] = [
      { text: 'Intro', startMs: 0, endMs: 5000 },
      { text: 'Verse one', startMs: 5000, endMs: 12000 },
      { text: 'Chorus', startMs: 12000, endMs: 20000 },
    ];
    expect(findActiveLyricIndex(timed, 1.5, true, 200)).toBe(0);
    expect(findActiveLyricIndex(timed, 4.9, true, 200)).toBe(1); // 250ms visual lead
    expect(findActiveLyricIndex(timed, 14.0, true, 200)).toBe(2);

    const staticLines: LyricLine[] = [
      { text: 'Line 1', startMs: null, endMs: null },
      { text: 'Line 2', startMs: null, endMs: null },
      { text: 'Line 3', startMs: null, endMs: null },
      { text: 'Line 4', startMs: null, endMs: null },
    ];
    expect(findActiveLyricIndex(staticLines, 50, false, 100)).toBe(2);
    expect(findActiveLyricIndex([], 10, true, 100)).toBe(-1);
  });
});
