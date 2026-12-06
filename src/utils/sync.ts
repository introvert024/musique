import type { HeadphoneCuePreviewPayload } from '../../shared/audioDevices.js';
import type { SyncMessage, SyncPlaybackSnapshot } from '../../shared/types.js';

const CHANNEL_NAME = 'musique-display-sync-v1';
const SNAPSHOT_KEY = 'musique.sync.snapshot.v1';
const CUE_PREVIEW_KEY = 'musique.cue.preview.v1';

export function saveCuePreviewSnapshot(payload: HeadphoneCuePreviewPayload): void {
  try {
    localStorage.setItem(CUE_PREVIEW_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function loadCuePreviewSnapshot(): HeadphoneCuePreviewPayload | null {
  try {
    const raw = localStorage.getItem(CUE_PREVIEW_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as HeadphoneCuePreviewPayload;
  } catch {
    return null;
  }
}

export function createSyncSenderId(): string {
  return `win-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function saveSyncSnapshot(snapshot: SyncPlaybackSnapshot): void {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors
  }
}

export function loadSyncSnapshot(): SyncPlaybackSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SyncPlaybackSnapshot;
  } catch {
    return null;
  }
}

export class MusiqueSyncBus {
  private channel: BroadcastChannel | null = null;
  private listeners = new Set<(msg: SyncMessage) => void>();

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event: MessageEvent<SyncMessage>) => {
        if (!event.data || typeof event.data !== 'object') return;
        for (const listener of this.listeners) {
          listener(event.data);
        }
      };
    }
  }

  post(message: SyncMessage): void {
    if (message.type === 'STATE_SNAPSHOT') {
      saveSyncSnapshot(message.payload);
    }
    this.channel?.postMessage(message);
  }

  subscribe(listener: (msg: SyncMessage) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    this.listeners.clear();
    this.channel?.close();
    this.channel = null;
  }
}
