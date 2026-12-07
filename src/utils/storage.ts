import {
  DEFAULT_CROSSFADE_SETTINGS,
  type CrossfadeCurve,
  type CrossfadeSettings,
} from '../../shared/crossfade.js';
import type {
  DedicatedAudioMode,
  MediaViewMode,
  QueueItem,
  QueueMixTransition,
  RemoteQrMode,
  RemoteSessionCredentials,
  RepeatMode,
  SavedQueue,
} from '../../shared/types.js';
import {
  cloneQueueItemsWithMashups,
  type QueueState,
} from '../../shared/queueEngine.js';

const STORAGE_KEYS = {
  activeQueue: 'musique.activeQueue.v1',
  savedQueues: 'musique.savedQueues.v1',
  settings: 'musique.settings.v2',
  recentSearches: 'musique.recentSearches.v1',
  crossfadeDefaultMigration: 'musique.crossfadeDefaultOn.v1',
  remoteSession: 'musique.remoteSession.v1',
  remoteQrMode: 'musique.remoteQrMode.v1',
  likedSeeds: 'musique.likedSeeds.v1',
  accountSeedQueries: 'musique.accountQueries.v1',
  playHistory: 'musique.playHistory.v1',
} as const;

export interface PersistedSettings {
  mediaView: MediaViewMode;
  captionsEnabled: boolean;
  repeatMode: RepeatMode;
  volume: number;
  muted: boolean;
  dedicatedAudioMode: DedicatedAudioMode;
  leftWidthPercent: number;
  rightWidthPercent: number;
  crossfade: CrossfadeSettings;
}

export const DEFAULT_SETTINGS: PersistedSettings = {
  mediaView: 'video',
  captionsEnabled: true,
  repeatMode: 'off',
  volume: 85,
  muted: false,
  dedicatedAudioMode: 'keep-main',
  leftWidthPercent: 30,
  rightWidthPercent: 28,
  crossfade: DEFAULT_CROSSFADE_SETTINGS,
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function scopedKey(baseKey: string, accountScope?: string): string {
  if (!accountScope || accountScope === 'guest') return baseKey;
  return `${baseKey}.${accountScope}`;
}

export function loadActiveQueue(accountScope?: string): QueueState {
  const parsed = safeParse<QueueState | null>(
    localStorage.getItem(scopedKey(STORAGE_KEYS.activeQueue, accountScope)),
    null
  );
  if (!parsed || !Array.isArray(parsed.items)) {
    return { items: [], currentIndex: -1 };
  }
  const currentIndex =
    typeof parsed.currentIndex === 'number' &&
    parsed.currentIndex >= -1 &&
    parsed.currentIndex < parsed.items.length
      ? parsed.currentIndex
      : parsed.items.length > 0
        ? 0
        : -1;
  return { items: parsed.items, currentIndex };
}

export function saveActiveQueue(state: QueueState, accountScope?: string): void {
  try {
    localStorage.setItem(
      scopedKey(STORAGE_KEYS.activeQueue, accountScope),
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedQueues(accountScope?: string): SavedQueue[] {
  const parsed = safeParse<SavedQueue[]>(
    localStorage.getItem(scopedKey(STORAGE_KEYS.savedQueues, accountScope)),
    []
  );
  return Array.isArray(parsed) ? parsed : [];
}

export function saveSavedQueues(queues: SavedQueue[], accountScope?: string): void {
  try {
    localStorage.setItem(
      scopedKey(STORAGE_KEYS.savedQueues, accountScope),
      JSON.stringify(queues)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSettings(): PersistedSettings {
  const parsed = safeParse<Partial<PersistedSettings>>(
    localStorage.getItem(STORAGE_KEYS.settings),
    {}
  );
  const merged: PersistedSettings = {
    ...DEFAULT_SETTINGS,
    ...parsed,
    captionsEnabled:
      typeof parsed.captionsEnabled === 'boolean'
        ? parsed.captionsEnabled
        : DEFAULT_SETTINGS.captionsEnabled,
    crossfade: {
      ...DEFAULT_CROSSFADE_SETTINGS,
      ...(parsed.crossfade || {}),
    },
  };

  // Upgrade browsers that stored old enabled:false default before crossfade became default-on
  try {
    if (localStorage.getItem(STORAGE_KEYS.crossfadeDefaultMigration) !== '1') {
      merged.crossfade.enabled = true;
      localStorage.setItem(STORAGE_KEYS.crossfadeDefaultMigration, '1');
      saveSettings(merged);
    }
  } catch {
    // Ignore storage errors
  }

  return merged;
}

export function saveSettings(settings: PersistedSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRecentSearches(): string[] {
  const parsed = safeParse<string[]>(
    localStorage.getItem(STORAGE_KEYS.recentSearches),
    []
  );
  return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
}

export function saveRecentSearches(queries: string[]): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.recentSearches,
      JSON.stringify(queries.slice(0, 8))
    );
  } catch {
    // Ignore storage quota errors
  }
}

const VALID_CURVES = new Set<CrossfadeCurve>([
  'smooth-s-curve',
  'equal-power',
  'linear',
  'exponential',
]);

function sanitizeMixTransition(raw: unknown): QueueMixTransition | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const m = raw as Record<string, unknown>;
  const mixOutAtSeconds =
    typeof m.mixOutAtSeconds === 'number' &&
    Number.isFinite(m.mixOutAtSeconds) &&
    m.mixOutAtSeconds >= 0
      ? m.mixOutAtSeconds
      : undefined;
  const nextStartAtSeconds =
    typeof m.nextStartAtSeconds === 'number' &&
    Number.isFinite(m.nextStartAtSeconds) &&
    m.nextStartAtSeconds >= 0
      ? m.nextStartAtSeconds
      : undefined;
  const fadeDurationSeconds =
    typeof m.fadeDurationSeconds === 'number' &&
    Number.isFinite(m.fadeDurationSeconds) &&
    m.fadeDurationSeconds > 0
      ? m.fadeDurationSeconds
      : undefined;
  const fadeCurve =
    typeof m.fadeCurve === 'string' && VALID_CURVES.has(m.fadeCurve as CrossfadeCurve)
      ? (m.fadeCurve as CrossfadeCurve)
      : undefined;

  if (
    mixOutAtSeconds === undefined &&
    nextStartAtSeconds === undefined &&
    fadeDurationSeconds === undefined &&
    fadeCurve === undefined
  ) {
    return undefined;
  }

  return {
    targetQueueItemId:
      typeof m.targetQueueItemId === 'string' ? m.targetQueueItemId : '',
    mixOutAtSeconds,
    nextStartAtSeconds,
    fadeDurationSeconds,
    fadeCurve,
  };
}

export function exportQueueJson(
  name: string,
  items: QueueItem[],
  crossfade?: CrossfadeSettings
): string {
  return JSON.stringify(
    {
      app: 'musique',
      version: 2,
      name,
      exportedAt: new Date().toISOString(),
      crossfade,
      items,
    },
    null,
    2
  );
}

export function parseImportedQueueJson(raw: string): {
  name: string;
  items: QueueItem[];
  crossfade?: CrossfadeSettings;
} | null {
  try {
    const parsed = JSON.parse(raw) as {
      name?: unknown;
      items?: unknown;
      crossfade?: unknown;
    };
    if (!parsed || !Array.isArray(parsed.items)) return null;
    const rawItems: QueueItem[] = [];
    for (const item of parsed.items) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as QueueItem).videoId === 'string' &&
        typeof (item as QueueItem).title === 'string'
      ) {
        const q = item as QueueItem;
        const mixTransition = sanitizeMixTransition(
          (item as { mixTransition?: unknown }).mixTransition
        );
        rawItems.push({
          videoId: q.videoId,
          title: q.title,
          artist: typeof q.artist === 'string' ? q.artist : 'Unknown Artist',
          album: typeof q.album === 'string' ? q.album : undefined,
          durationSeconds:
            typeof q.durationSeconds === 'number' ? q.durationSeconds : 0,
          durationText:
            typeof q.durationText === 'string' ? q.durationText : '0:00',
          thumbnailUrl:
            typeof q.thumbnailUrl === 'string'
              ? q.thumbnailUrl
              : `https://i.ytimg.com/vi/${q.videoId}/hqdefault.jpg`,
          artworkUrl:
            typeof q.artworkUrl === 'string'
              ? q.artworkUrl
              : `https://i.ytimg.com/vi/${q.videoId}/maxresdefault.jpg`,
          videoThumbUrl:
            typeof q.videoThumbUrl === 'string'
              ? q.videoThumbUrl
              : `https://i.ytimg.com/vi/${q.videoId}/hqdefault.jpg`,
          source: q.source || 'youtube',
          queueItemId:
            typeof q.queueItemId === 'string' && q.queueItemId
              ? q.queueItemId
              : `${q.videoId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          addedAt: Date.now(),
          mixTransition,
        });
      }
    }
    if (rawItems.length === 0) return null;

    const validItems = cloneQueueItemsWithMashups(rawItems);
    const importedCrossfade =
      parsed.crossfade && typeof parsed.crossfade === 'object'
        ? {
            ...DEFAULT_CROSSFADE_SETTINGS,
            ...(parsed.crossfade as Partial<CrossfadeSettings>),
          }
        : undefined;

    return {
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : 'Imported Queue',
      items: validItems,
      crossfade: importedCrossfade,
    };
  } catch {
    return null;
  }
}

export interface PersistedRemoteSession {
  credentials: RemoteSessionCredentials;
  lastSeq: number;
  paused?: boolean;
}

export function loadRemoteQrMode(accountScope?: string): RemoteQrMode {
  try {
    const raw = localStorage.getItem(scopedKey(STORAGE_KEYS.remoteQrMode, accountScope));
    return raw === 'variable' ? 'variable' : 'fixed';
  } catch {
    return 'fixed';
  }
}

export function saveRemoteQrMode(mode: RemoteQrMode, accountScope?: string): void {
  try {
    localStorage.setItem(scopedKey(STORAGE_KEYS.remoteQrMode, accountScope), mode);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadFixedRemoteSession(
  accountScope?: string
): PersistedRemoteSession | null {
  const parsed = safeParse<PersistedRemoteSession | null>(
    localStorage.getItem(scopedKey(STORAGE_KEYS.remoteSession, accountScope)),
    null
  );
  if (
    !parsed ||
    !parsed.credentials?.sessionId ||
    !parsed.credentials?.hostToken ||
    !parsed.credentials?.guestToken
  ) {
    return null;
  }
  return {
    credentials: parsed.credentials,
    lastSeq: typeof parsed.lastSeq === 'number' ? parsed.lastSeq : 0,
    paused: Boolean(parsed.paused),
  };
}

export function saveFixedRemoteSession(
  session: PersistedRemoteSession | null,
  accountScope?: string
): void {
  const key = scopedKey(STORAGE_KEYS.remoteSession, accountScope);
  try {
    if (session) {
      localStorage.setItem(key, JSON.stringify(session));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAccountLikedSeeds(accountScope?: string): string[] {
  const key = scopedKey(STORAGE_KEYS.likedSeeds, accountScope);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveAccountLikedSeeds(
  videoIds: string[],
  accountScope?: string
): void {
  const key = scopedKey(STORAGE_KEYS.likedSeeds, accountScope);
  try {
    const deduped = Array.from(
      new Set(videoIds.map((id) => id.trim()).filter(Boolean))
    ).slice(0, 16);
    localStorage.setItem(key, JSON.stringify(deduped));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAccountSeedQueries(accountScope?: string): string[] {
  const key = scopedKey(STORAGE_KEYS.accountSeedQueries, accountScope);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveAccountSeedQueries(
  queries: string[],
  accountScope?: string
): void {
  const key = scopedKey(STORAGE_KEYS.accountSeedQueries, accountScope);
  try {
    const deduped = Array.from(
      new Set(queries.map((q) => q.trim()).filter(Boolean))
    ).slice(0, 12);
    localStorage.setItem(key, JSON.stringify(deduped));
  } catch {
    // Ignore storage quota errors
  }
}

export interface PlayedSeedEntry {
  videoId: string;
  query: string;
}

export function loadPlayHistorySeeds(accountScope?: string): PlayedSeedEntry[] {
  const key = scopedKey(STORAGE_KEYS.playHistory, accountScope);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is PlayedSeedEntry =>
          Boolean(x) &&
          typeof x.videoId === 'string' &&
          typeof x.query === 'string'
      )
      .slice(0, 16);
  } catch {
    return [];
  }
}

export function recordPlayHistorySeed(
  entry: PlayedSeedEntry,
  accountScope?: string
): void {
  if (!entry.videoId.trim()) return;
  const key = scopedKey(STORAGE_KEYS.playHistory, accountScope);
  try {
    const current = loadPlayHistorySeeds(accountScope);
    const next = [
      entry,
      ...current.filter((item) => item.videoId !== entry.videoId),
    ].slice(0, 16);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}
