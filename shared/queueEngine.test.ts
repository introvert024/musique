import { describe, expect, it } from 'vitest';
import {
  advanceTrack,
  appendTracks,
  buildRemoteQueuePreview,
  cloneQueueItemsWithMashups,
  countQueueMashups,
  insertAndPlayNow,
  insertPlayNext,
  previousTrack,
  removeQueueItem,
  reorderQueueItem,
  shufflePersonalQueue,
} from './queueEngine.js';
import { isMatchingMixTransition } from './crossfade.js';
import { parseIsoDurationSeconds, parseYouTubeInput } from './url.js';
import type { Track } from './types.js';

function makeTrack(id: string, title?: string): Track {
  return {
    videoId: id,
    title: title ?? `Song ${id}`,
    artist: 'Test Artist',
    durationSeconds: 180,
    durationText: '3:00',
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    artworkUrl: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    videoThumbUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    source: 'ytmusic',
  };
}

describe('strictly manual queue engine', () => {
  it('appends only user-added tracks and starts index at 0 when empty', () => {
    const t1 = makeTrack('aaaaaaaaaaa');
    const t2 = makeTrack('bbbbbbbbbbb');
    const s1 = appendTracks({ items: [], currentIndex: -1 }, [t1, t2]);
    expect(s1.items.map((i) => i.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(s1.currentIndex).toBe(0);
  });

  it('inserts tracks directly after current index on Play Next', () => {
    let state = appendTracks({ items: [], currentIndex: -1 }, [
      makeTrack('aaaaaaaaaaa'),
      makeTrack('ccccccccccc'),
    ]);
    state = insertPlayNext(state, [makeTrack('bbbbbbbbbbb')]);
    expect(state.items.map((i) => i.videoId)).toEqual([
      'aaaaaaaaaaa',
      'bbbbbbbbbbb',
      'ccccccccccc',
    ]);
    expect(state.currentIndex).toBe(0);
  });

  it('inserts and jumps on Play Now without clearing existing queue', () => {
    let state = appendTracks({ items: [], currentIndex: -1 }, [
      makeTrack('aaaaaaaaaaa'),
      makeTrack('ccccccccccc'),
    ]);
    state = insertAndPlayNow(state, makeTrack('bbbbbbbbbbb'));
    expect(state.items.map((i) => i.videoId)).toEqual([
      'aaaaaaaaaaa',
      'bbbbbbbbbbb',
      'ccccccccccc',
    ]);
    expect(state.currentIndex).toBe(1);
  });

  it('adjusts currentIndex cleanly when removing or reordering items', () => {
    let state = appendTracks({ items: [], currentIndex: -1 }, [
      makeTrack('aaaaaaaaaaa'),
      makeTrack('bbbbbbbbbbb'),
      makeTrack('ccccccccccc'),
    ]);
    state = { ...state, currentIndex: 1 }; // b is playing
    state = removeQueueItem(state, state.items[0].queueItemId);
    expect(state.items[state.currentIndex].videoId).toBe('bbbbbbbbbbb');
    expect(state.currentIndex).toBe(0);

    state = reorderQueueItem(state, 0, 1);
    expect(state.items.map((i) => i.videoId)).toEqual(['ccccccccccc', 'bbbbbbbbbbb']);
    expect(state.currentIndex).toBe(1);
  });

  it('never adds random songs when queue finishes (repeat off)', () => {
    const end = advanceTrack(3, 2, 'off');
    expect(end).toEqual({
      nextIndex: 2,
      shouldPlay: false,
      replaySame: false,
      queueEnded: true,
    });

    const repeatAll = advanceTrack(3, 2, 'all');
    expect(repeatAll).toEqual({
      nextIndex: 0,
      shouldPlay: true,
      replaySame: false,
      queueEnded: false,
    });

    const repeatOne = advanceTrack(3, 1, 'one');
    expect(repeatOne).toEqual({
      nextIndex: 1,
      shouldPlay: true,
      replaySame: true,
      queueEnded: false,
    });
  });

  it('shuffles only existing personal queue items and keeps current song active at index 0', () => {
    let state = appendTracks({ items: [], currentIndex: -1 }, [
      makeTrack('aaaaaaaaaaa'),
      makeTrack('bbbbbbbbbbb'),
      makeTrack('ccccccccccc'),
      makeTrack('ddddddddddd'),
    ]);
    state = { ...state, currentIndex: 2 }; // c is playing
    const shuffled = shufflePersonalQueue(state, () => 0);
    expect(shuffled.items).toHaveLength(4);
    expect(shuffled.currentIndex).toBe(0);
    expect(shuffled.items[0].videoId).toBe('ccccccccccc');
    expect(new Set(shuffled.items.map((i) => i.videoId))).toEqual(
      new Set(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd'])
    );
  });

  it('handles previous track logic cleanly', () => {
    expect(previousTrack(3, 1, 10, 'off')).toEqual({ nextIndex: 1, restartCurrent: true });
    expect(previousTrack(3, 1, 1, 'off')).toEqual({ nextIndex: 0, restartCurrent: false });
    expect(previousTrack(3, 0, 1, 'all')).toEqual({ nextIndex: 2, restartCurrent: false });
  });
});

describe('YouTube & YouTube Music URL parser', () => {
  it('parses standard, music.youtube, youtu.be, shorts, playlist, and raw IDs', () => {
    expect(parseYouTubeInput('https://music.youtube.com/watch?v=MfO6EYbVBFw')).toEqual({
      videoId: 'MfO6EYbVBFw',
      playlistId: undefined,
      isUrl: true,
    });
    expect(parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ?t=42')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      playlistId: undefined,
      isUrl: true,
    });
    expect(
      parseYouTubeInput('https://www.youtube.com/watch?v=MfO6EYbVBFw&list=PL12345')
    ).toEqual({
      videoId: 'MfO6EYbVBFw',
      playlistId: 'PL12345',
      isUrl: true,
    });
    expect(
      parseYouTubeInput('https://music.youtube.com/playlist?list=PL12345')
    ).toEqual({
      playlistId: 'PL12345',
      isUrl: true,
    });
    expect(parseYouTubeInput('dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      isUrl: false,
    });
    expect(parseYouTubeInput('daft punk digital love')).toEqual({
      isUrl: false,
    });
  });

  it('parses ISO 8601 YouTube durations accurately', () => {
    expect(parseIsoDurationSeconds('PT3M45S')).toBe(225);
    expect(parseIsoDurationSeconds('PT1H2M3S')).toBe(3723);
    expect(parseIsoDurationSeconds('PT42S')).toBe(42);
    expect(parseIsoDurationSeconds('PT5M')).toBe(300);
    expect(parseIsoDurationSeconds(undefined)).toBe(0);
    expect(parseIsoDurationSeconds('invalid')).toBe(0);
  });

  it('builds upcoming queue previews preserving guest request metadata and repeat-all wrap', () => {
    const state = appendTracks({ items: [], currentIndex: -1 }, [
      makeTrack('aaaaaaaaaaa', 'First'),
      { ...makeTrack('bbbbbbbbbbb', 'Second'), addedBy: 'Alex', remoteRequestId: 'req-b' },
      makeTrack('ccccccccccc', 'Third'),
    ]);
    const playingSecond = { ...state, currentIndex: 1 };

    const previewOff = buildRemoteQueuePreview(playingSecond, 'off');
    expect(previewOff.map((i) => i.title)).toEqual(['Third']);

    const previewAll = buildRemoteQueuePreview(playingSecond, 'all');
    expect(previewAll.map((i) => i.title)).toEqual(['Third', 'First']);

    const previewStart = buildRemoteQueuePreview(state, 'off');
    expect(previewStart.map((i) => i.remoteRequestId)).toEqual(['req-b', undefined]);
    expect(previewStart[0].addedBy).toBe('Alex');
  });

  it('preserves and remaps custom mashup transitions when saving, loading, or appending queues', () => {
    let seq = 0;
    const savedItems = appendTracks(
      { items: [], currentIndex: -1 },
      [
        makeTrack('aaaaaaaaaaa', 'Deck 1'),
        makeTrack('bbbbbbbbbbb', 'Deck 2'),
        makeTrack('ccccccccccc', 'Deck 3'),
      ],
      () => `orig-${++seq}`
    ).items;

    savedItems[0].mixTransition = {
      targetQueueItemId: savedItems[1].queueItemId,
      mixOutAtSeconds: 112,
      nextStartAtSeconds: 27,
      fadeDurationSeconds: 12,
      fadeCurve: 'equal-power',
    };
    savedItems[1].mixTransition = {
      targetQueueItemId: savedItems[2].queueItemId,
      mixOutAtSeconds: 95,
      nextStartAtSeconds: 10,
      fadeDurationSeconds: 5,
    };

    expect(countQueueMashups(savedItems)).toBe(2);

    let newSeq = 0;
    const reloaded = appendTracks(
      { items: [], currentIndex: -1 },
      cloneQueueItemsWithMashups(savedItems, () => `copy-${++newSeq}`),
      () => `loaded-${++newSeq}`
    );

    expect(reloaded.items[0].queueItemId).not.toBe(savedItems[0].queueItemId);
    expect(
      isMatchingMixTransition(
        reloaded.items[0].mixTransition,
        reloaded.items[1].queueItemId
      )
    ).toBe(true);
    expect(reloaded.items[0].mixTransition).toEqual({
      targetQueueItemId: reloaded.items[1].queueItemId,
      mixOutAtSeconds: 112,
      nextStartAtSeconds: 27,
      fadeDurationSeconds: 12,
      fadeCurve: 'equal-power',
    });
    expect(
      isMatchingMixTransition(
        reloaded.items[1].mixTransition,
        reloaded.items[2].queueItemId
      )
    ).toBe(true);
    expect(countQueueMashups(reloaded.items)).toBe(2);
  });
});
