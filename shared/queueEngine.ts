import { isMatchingMixTransition } from './crossfade.js';
import type {
  QueueItem,
  QueueMixTransition,
  RemoteQueuePreviewItem,
  RepeatMode,
  Track,
} from './types.js';

export type QueuableTrack = Track & {
  addedBy?: string;
  remoteRequestId?: string;
  queueItemId?: string;
  mixTransition?: QueueMixTransition;
};

export function createQueueItem(
  track: QueuableTrack,
  makeId?: () => string
): QueueItem {
  const queueItemId = makeId
    ? makeId()
    : `${track.videoId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const copy: QueueItem = {
    ...track,
    queueItemId,
    addedAt: Date.now(),
  };
  if (track.mixTransition) {
    copy.mixTransition = { ...track.mixTransition };
  }
  return copy;
}

/**
 * Clones a list of tracks/queue items with fresh `queueItemId`s while remapping
 * `mixTransition.targetQueueItemId` so custom DJ mashups survive saving, loading,
 * appending, and JSON export/import cleanly.
 */
export function cloneQueueItemsWithMashups(
  tracks: QueuableTrack[],
  makeId?: () => string
): QueueItem[] {
  if (tracks.length === 0) return [];
  const oldIdToNewId = new Map<string, string>();
  const cloned = tracks.map((src) => {
    const nextItem = createQueueItem(src, makeId);
    if (typeof src.queueItemId === 'string' && src.queueItemId) {
      oldIdToNewId.set(src.queueItemId, nextItem.queueItemId);
    }
    return nextItem;
  });

  for (let i = 0; i < cloned.length; i += 1) {
    const mix = cloned[i].mixTransition;
    if (!mix) continue;
    const oldTarget = mix.targetQueueItemId;
    if (oldTarget && oldIdToNewId.has(oldTarget)) {
      cloned[i].mixTransition = {
        ...mix,
        targetQueueItemId: oldIdToNewId.get(oldTarget)!,
      };
    } else if (!oldTarget && i + 1 < cloned.length) {
      cloned[i].mixTransition = {
        ...mix,
        targetQueueItemId: cloned[i + 1].queueItemId,
      };
    } else {
      delete cloned[i].mixTransition;
    }
  }

  return cloned;
}

/**
 * Counts how many adjacent transitions in a queue have valid custom mashup settings.
 */
export function countQueueMashups(items: QueueItem[]): number {
  let count = 0;
  for (let i = 0; i < items.length - 1; i += 1) {
    if (isMatchingMixTransition(items[i].mixTransition, items[i + 1].queueItemId)) {
      count += 1;
    }
  }
  return count;
}

export interface QueueState {
  items: QueueItem[];
  currentIndex: number;
}

export function appendTracks(
  state: QueueState,
  tracks: QueuableTrack[],
  makeId?: () => string
): QueueState {
  if (tracks.length === 0) return state;
  const newItems = cloneQueueItemsWithMashups(tracks, makeId);
  const items = [...state.items, ...newItems];
  const currentIndex = state.currentIndex === -1 && items.length > 0 ? 0 : state.currentIndex;
  return { items, currentIndex };
}

export function insertPlayNext(
  state: QueueState,
  tracks: QueuableTrack[],
  makeId?: () => string
): QueueState {
  if (tracks.length === 0) return state;
  const newItems = tracks.map((t) => createQueueItem(t, makeId));

  if (state.items.length === 0 || state.currentIndex < 0) {
    return {
      items: [...newItems, ...state.items],
      currentIndex: 0,
    };
  }

  const insertAt = Math.min(state.currentIndex + 1, state.items.length);
  const items = [
    ...state.items.slice(0, insertAt),
    ...newItems,
    ...state.items.slice(insertAt),
  ];
  return { items, currentIndex: state.currentIndex };
}

export function insertAndPlayNow(
  state: QueueState,
  track: QueuableTrack,
  makeId?: () => string
): QueueState {
  const item = createQueueItem(track, makeId);
  if (state.items.length === 0 || state.currentIndex < 0) {
    return { items: [item], currentIndex: 0 };
  }
  const insertAt = Math.min(state.currentIndex + 1, state.items.length);
  const items = [
    ...state.items.slice(0, insertAt),
    item,
    ...state.items.slice(insertAt),
  ];
  return { items, currentIndex: insertAt };
}

export function removeQueueItem(state: QueueState, queueItemId: string): QueueState {
  const removeIndex = state.items.findIndex((i) => i.queueItemId === queueItemId);
  if (removeIndex === -1) return state;

  const items = state.items.filter((i) => i.queueItemId !== queueItemId);
  if (items.length === 0) {
    return { items: [], currentIndex: -1 };
  }

  let currentIndex = state.currentIndex;
  if (removeIndex < state.currentIndex) {
    currentIndex = state.currentIndex - 1;
  } else if (removeIndex === state.currentIndex) {
    currentIndex = Math.min(state.currentIndex, items.length - 1);
  }
  return { items, currentIndex };
}

export function reorderQueueItem(
  state: QueueState,
  fromIndex: number,
  toIndex: number
): QueueState {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= state.items.length ||
    toIndex >= state.items.length ||
    fromIndex === toIndex
  ) {
    return state;
  }

  const activeId =
    state.currentIndex >= 0 && state.currentIndex < state.items.length
      ? state.items[state.currentIndex].queueItemId
      : null;

  const items = [...state.items];
  const [moved] = items.splice(fromIndex, 1);
  items.splice(toIndex, 0, moved);

  const currentIndex = activeId
    ? items.findIndex((item) => item.queueItemId === activeId)
    : -1;

  return { items, currentIndex };
}

/**
 * Shuffles ONLY the songs already inside the user's personal queue.
 * Never adds, suggests, or pulls external tracks.
 * Keeps the currently playing track pinned at index 0 so playback is uninterrupted.
 */
export function shufflePersonalQueue(
  state: QueueState,
  randomFn: () => number = Math.random
): QueueState {
  if (state.items.length <= 1) return state;

  const hasCurrent = state.currentIndex >= 0 && state.currentIndex < state.items.length;
  const current = hasCurrent ? state.items[state.currentIndex] : null;
  const pool = hasCurrent
    ? state.items.filter((_, idx) => idx !== state.currentIndex)
    : [...state.items];

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  if (current) {
    return { items: [current, ...pool], currentIndex: 0 };
  }
  return { items: pool, currentIndex: state.currentIndex };
}

export interface AdvanceResult {
  nextIndex: number;
  shouldPlay: boolean;
  replaySame: boolean;
  queueEnded: boolean;
}

/**
 * Strictly advances only through the user's manually queued tracks.
 * Once the final track finishes (unless Repeat All or Repeat One is active),
 * playback stops cleanly — no random/related songs are ever added.
 */
export function advanceTrack(
  queueLength: number,
  currentIndex: number,
  repeatMode: RepeatMode
): AdvanceResult {
  if (queueLength <= 0) {
    return { nextIndex: -1, shouldPlay: false, replaySame: false, queueEnded: true };
  }

  if (repeatMode === 'one' && currentIndex >= 0 && currentIndex < queueLength) {
    return { nextIndex: currentIndex, shouldPlay: true, replaySame: true, queueEnded: false };
  }

  if (currentIndex + 1 < queueLength) {
    return { nextIndex: currentIndex + 1, shouldPlay: true, replaySame: false, queueEnded: false };
  }

  if (repeatMode === 'all') {
    return { nextIndex: 0, shouldPlay: true, replaySame: queueLength === 1, queueEnded: false };
  }

  return { nextIndex: currentIndex, shouldPlay: false, replaySame: false, queueEnded: true };
}

export function previousTrack(
  queueLength: number,
  currentIndex: number,
  currentTimeSeconds: number,
  repeatMode: RepeatMode
): { nextIndex: number; restartCurrent: boolean } {
  if (queueLength <= 0) {
    return { nextIndex: -1, restartCurrent: false };
  }

  if (currentTimeSeconds > 3) {
    return { nextIndex: Math.max(0, currentIndex), restartCurrent: true };
  }

  if (currentIndex > 0) {
    return { nextIndex: currentIndex - 1, restartCurrent: false };
  }

  if (repeatMode === 'all') {
    return { nextIndex: queueLength - 1, restartCurrent: false };
  }

  return { nextIndex: 0, restartCurrent: true };
}

export function toRemoteQueuePreviewItem(
  item: QueueItem
): RemoteQueuePreviewItem {
  return {
    queueItemId: item.queueItemId,
    videoId: item.videoId,
    title: item.title,
    artist: item.artist,
    durationSeconds: item.durationSeconds,
    durationText: item.durationText,
    thumbnailUrl: item.thumbnailUrl,
    addedBy: item.addedBy,
    remoteRequestId: item.remoteRequestId,
  };
}

/**
 * Returns upcoming tracks in true playback order after currentIndex,
 * wrapping around when repeatMode is 'all'.
 */
export function buildRemoteQueuePreview(
  state: QueueState,
  repeatMode: RepeatMode = 'off',
  maxItems = 50
): RemoteQueuePreviewItem[] {
  const { items, currentIndex } = state;
  if (items.length === 0 || maxItems <= 0) return [];

  if (currentIndex < 0 || currentIndex >= items.length) {
    return items.slice(0, maxItems).map(toRemoteQueuePreviewItem);
  }

  const upcoming = items.slice(currentIndex + 1);
  if (repeatMode === 'all' && items.length > 1) {
    upcoming.push(...items.slice(0, currentIndex));
  }

  return upcoming.slice(0, maxItems).map(toRemoteQueuePreviewItem);
}
