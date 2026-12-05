import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { getCache, metric, type RuntimeCache } from '@vercel/functions';
import { formatDuration, getVideoThumbnailUrls, isValidVideoId } from '../shared/url.js';
import type {
  RemoteEnqueueResponse,
  RemoteInboxResponse,
  RemoteQueueRequestItem,
  RemoteSessionCredentials,
  RemoteSessionStatus,
  Track,
  TrackSource,
} from '../shared/types.js';

const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const MAX_REQUESTS_PER_SESSION = 250;

interface StoredSessionMeta {
  sessionId: string;
  hostTokenHash: string;
  guestTokenHash: string;
  active: boolean;
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  nowPlayingTitle?: string;
  nowPlayingArtist?: string;
  queueLength?: number;
}

interface StoredSessionInbox {
  nextSeq: number;
  items: RemoteQueueRequestItem[];
}

export interface KeyValueStore {
  get: <T>(key: string) => Promise<T | null>;
  set: (key: string, value: unknown, ttlSeconds: number) => Promise<void>;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeTokenMatch(providedToken: string, expectedHashHex: string): boolean {
  if (!providedToken || !expectedHashHex) return false;
  const providedBuf = Buffer.from(sha256Hex(providedToken), 'utf8');
  const expectedBuf = Buffer.from(expectedHashHex, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(providedBuf, expectedBuf);
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeImageUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    return raw.slice(0, 500);
  } catch {
    return fallback;
  }
}

export function sanitizeIncomingTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<Track>;
  const videoId = typeof candidate.videoId === 'string' ? candidate.videoId.trim() : '';
  if (!isValidVideoId(videoId)) return null;

  const thumbs = getVideoThumbnailUrls(videoId);
  const title = clampString(candidate.title, 180) || `YouTube Track (${videoId})`;
  const artist = clampString(candidate.artist, 120) || 'YouTube';
  const album = clampString(candidate.album, 120) || undefined;
  const durationSeconds =
    typeof candidate.durationSeconds === 'number' &&
    Number.isFinite(candidate.durationSeconds) &&
    candidate.durationSeconds > 0
      ? Math.min(Math.floor(candidate.durationSeconds), 86_400)
      : 0;
  const rawDurationText = clampString(candidate.durationText, 16);
  const durationText =
    durationSeconds > 0
      ? formatDuration(durationSeconds)
      : rawDurationText && /^[\d:]+$/.test(rawDurationText)
        ? rawDurationText
        : '0:00';
  const source: TrackSource =
    candidate.source === 'youtube' || candidate.source === 'url'
      ? candidate.source
      : 'ytmusic';

  return {
    videoId,
    title,
    artist,
    album,
    durationSeconds,
    durationText,
    thumbnailUrl: sanitizeImageUrl(candidate.thumbnailUrl, thumbs.hq),
    artworkUrl: sanitizeImageUrl(candidate.artworkUrl, thumbs.maxres),
    videoThumbUrl: sanitizeImageUrl(candidate.videoThumbUrl, thumbs.hq),
    source,
  };
}

function createVercelKvStore(): KeyValueStore {
  let cache: RuntimeCache | null = null;
  const getRuntimeCache = () => {
    if (!cache) {
      cache = getCache({
        namespace: 'musique-remote-v1',
        keyHashFunction: sha256Hex,
      });
    }
    return cache;
  };

  return {
    async get<T>(key: string): Promise<T | null> {
      const value = await getRuntimeCache().get(key);
      return (value as T | null | undefined) ?? null;
    },
    async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
      await getRuntimeCache().set(key, value, {
        ttl: ttlSeconds,
        name: key.startsWith('meta:') ? 'remote-meta' : 'remote-inbox',
      });
    },
  };
}

export class RemoteSessionError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'RemoteSessionError';
  }
}

export class RemoteSessionService {
  constructor(private readonly store: KeyValueStore = createVercelKvStore()) {}

  private metaKey(sessionId: string): string {
    return `meta:${sessionId}`;
  }

  private inboxKey(sessionId: string): string {
    return `inbox:${sessionId}`;
  }

  private async requireMeta(sessionId: string): Promise<StoredSessionMeta> {
    const cleanId = sessionId.trim();
    if (!cleanId || cleanId.length > 48) {
      throw new RemoteSessionError('Invalid session ID', 400);
    }
    const meta = await this.store.get<StoredSessionMeta>(this.metaKey(cleanId));
    if (!meta) {
      throw new RemoteSessionError('Phone link session expired or not found', 404);
    }
    if (Date.now() > meta.expiresAt) {
      throw new RemoteSessionError('Phone link session has expired', 410);
    }
    return meta;
  }

  async createSession(): Promise<RemoteSessionCredentials> {
    const now = Date.now();
    const sessionId = randomBytes(6).toString('base64url');
    const hostToken = randomBytes(20).toString('base64url');
    const guestToken = randomBytes(12).toString('base64url');
    const expiresAt = now + SESSION_TTL_SECONDS * 1000;

    const meta: StoredSessionMeta = {
      sessionId,
      hostTokenHash: sha256Hex(hostToken),
      guestTokenHash: sha256Hex(guestToken),
      active: true,
      createdAt: now,
      expiresAt,
      updatedAt: now,
    };

    const inbox: StoredSessionInbox = {
      nextSeq: 1,
      items: [],
    };

    await Promise.all([
      this.store.set(this.metaKey(sessionId), meta, SESSION_TTL_SECONDS),
      this.store.set(this.inboxKey(sessionId), inbox, SESSION_TTL_SECONDS),
    ]);

    metric('remote.session.created', 1, { outcome: 'success' });

    return {
      sessionId,
      hostToken,
      guestToken,
      createdAt: now,
      expiresAt,
    };
  }

  /**
   * Re-registers or refreshes a fixed per-account QR session after cache eviction or restart.
   * Rejects attempts to claim an existing session ID without matching hostToken.
   */
  async ensureSession(params: {
    sessionId: string;
    hostToken: string;
    guestToken: string;
    nowPlayingTitle?: string;
    nowPlayingArtist?: string;
    queueLength?: number;
  }): Promise<RemoteSessionCredentials> {
    const idOk = /^[a-zA-Z0-9_-]{8,48}$/.test(params.sessionId);
    const hostOk = /^[a-zA-Z0-9_-]{16,96}$/.test(params.hostToken);
    const guestOk = /^[a-zA-Z0-9_-]{12,64}$/.test(params.guestToken);
    if (!idOk || !hostOk || !guestOk) {
      throw new RemoteSessionError('Invalid fixed session credentials', 400);
    }

    const now = Date.now();
    const existing = await this.store.get<StoredSessionMeta>(
      this.metaKey(params.sessionId)
    );

    if (existing && !safeTokenMatch(params.hostToken, existing.hostTokenHash)) {
      throw new RemoteSessionError('Unauthorized fixed session claim', 403);
    }

    const expiresAt = now + SESSION_TTL_SECONDS * 1000;
    const meta: StoredSessionMeta = {
      sessionId: params.sessionId,
      hostTokenHash: sha256Hex(params.hostToken),
      guestTokenHash: sha256Hex(params.guestToken),
      active: true,
      createdAt: existing?.createdAt ?? now,
      expiresAt,
      updatedAt: now,
      nowPlayingTitle:
        clampString(params.nowPlayingTitle, 180) || existing?.nowPlayingTitle,
      nowPlayingArtist:
        clampString(params.nowPlayingArtist, 120) || existing?.nowPlayingArtist,
      queueLength:
        typeof params.queueLength === 'number' && params.queueLength >= 0
          ? Math.floor(params.queueLength)
          : existing?.queueLength,
    };

    const existingInbox = await this.store.get<StoredSessionInbox>(
      this.inboxKey(params.sessionId)
    );
    const inbox: StoredSessionInbox = existingInbox ?? { nextSeq: 1, items: [] };

    await Promise.all([
      this.store.set(this.metaKey(params.sessionId), meta, SESSION_TTL_SECONDS),
      this.store.set(this.inboxKey(params.sessionId), inbox, SESSION_TTL_SECONDS),
    ]);

    return {
      sessionId: meta.sessionId,
      hostToken: params.hostToken,
      guestToken: params.guestToken,
      createdAt: meta.createdAt,
      expiresAt: meta.expiresAt,
    };
  }

  async updateHeartbeat(
    sessionId: string,
    hostToken: string,
    info: {
      nowPlayingTitle?: string;
      nowPlayingArtist?: string;
      queueLength?: number;
    }
  ): Promise<RemoteSessionStatus> {
    const meta = await this.requireMeta(sessionId);
    if (!safeTokenMatch(hostToken, meta.hostTokenHash)) {
      throw new RemoteSessionError('Unauthorized host token', 403);
    }
    if (!meta.active) {
      throw new RemoteSessionError('Session has been stopped', 410);
    }

    const updated: StoredSessionMeta = {
      ...meta,
      nowPlayingTitle: clampString(info.nowPlayingTitle, 180) || undefined,
      nowPlayingArtist: clampString(info.nowPlayingArtist, 120) || undefined,
      queueLength:
        typeof info.queueLength === 'number' && info.queueLength >= 0
          ? Math.floor(info.queueLength)
          : meta.queueLength,
      updatedAt: Date.now(),
    };

    await this.store.set(this.metaKey(sessionId), updated, SESSION_TTL_SECONDS);

    return {
      active: updated.active,
      sessionId: updated.sessionId,
      nowPlayingTitle: updated.nowPlayingTitle,
      nowPlayingArtist: updated.nowPlayingArtist,
      queueLength: updated.queueLength,
      updatedAt: updated.updatedAt,
    };
  }

  async revokeSession(sessionId: string, hostToken: string): Promise<void> {
    const meta = await this.requireMeta(sessionId);
    if (!safeTokenMatch(hostToken, meta.hostTokenHash)) {
      throw new RemoteSessionError('Unauthorized host token', 403);
    }

    const updated: StoredSessionMeta = {
      ...meta,
      active: false,
      updatedAt: Date.now(),
    };
    await this.store.set(this.metaKey(sessionId), updated, 3600);
    metric('remote.session.revoked', 1, { outcome: 'success' });
  }

  async getInbox(
    sessionId: string,
    hostToken: string,
    afterSeq = 0
  ): Promise<RemoteInboxResponse> {
    const meta = await this.requireMeta(sessionId);
    if (!safeTokenMatch(hostToken, meta.hostTokenHash)) {
      throw new RemoteSessionError('Unauthorized host token', 403);
    }

    const inbox =
      (await this.store.get<StoredSessionInbox>(this.inboxKey(sessionId))) || {
        nextSeq: 1,
        items: [],
      };

    return {
      active: meta.active,
      requests: inbox.items.filter((item) => item.seq > afterSeq),
      totalAdded: inbox.items.length,
    };
  }

  async getGuestStatus(
    sessionId: string,
    guestToken: string
  ): Promise<RemoteSessionStatus> {
    const meta = await this.requireMeta(sessionId);
    if (!safeTokenMatch(guestToken, meta.guestTokenHash)) {
      throw new RemoteSessionError('Invalid phone invite link', 403);
    }

    return {
      active: meta.active,
      sessionId: meta.sessionId,
      nowPlayingTitle: meta.nowPlayingTitle,
      nowPlayingArtist: meta.nowPlayingArtist,
      queueLength: meta.queueLength,
      updatedAt: meta.updatedAt,
    };
  }

  async enqueueFromGuest(
    sessionId: string,
    params: {
      guestToken: string;
      requestId?: string;
      addedBy?: string;
      track: unknown;
    }
  ): Promise<RemoteEnqueueResponse> {
    const meta = await this.requireMeta(sessionId);
    if (!safeTokenMatch(params.guestToken, meta.guestTokenHash)) {
      metric('remote.track.enqueued', 1, { outcome: 'forbidden' });
      throw new RemoteSessionError('Invalid or revoked phone link', 403);
    }
    if (!meta.active) {
      metric('remote.track.enqueued', 1, { outcome: 'revoked' });
      throw new RemoteSessionError('Host ended this phone session', 410);
    }

    const track = sanitizeIncomingTrack(params.track);
    if (!track) {
      metric('remote.track.enqueued', 1, { outcome: 'invalid' });
      throw new RemoteSessionError('Only valid YouTube / YT Music tracks can be added', 400);
    }

    const inbox =
      (await this.store.get<StoredSessionInbox>(this.inboxKey(sessionId))) || {
        nextSeq: 1,
        items: [],
      };

    const requestId =
      clampString(params.requestId, 64) || randomBytes(8).toString('hex');
    const existing = inbox.items.find((i) => i.requestId === requestId);
    if (existing) {
      return {
        ok: true,
        seq: existing.seq,
        requestId: existing.requestId,
        duplicate: true,
      };
    }

    if (inbox.items.length >= MAX_REQUESTS_PER_SESSION) {
      throw new RemoteSessionError('Session queue limit reached', 429);
    }

    const seq = inbox.nextSeq;
    const entry: RemoteQueueRequestItem = {
      seq,
      requestId,
      track,
      addedBy: clampString(params.addedBy, 32) || undefined,
      addedAt: Date.now(),
    };

    const updatedInbox: StoredSessionInbox = {
      nextSeq: seq + 1,
      items: [...inbox.items, entry],
    };

    await this.store.set(this.inboxKey(sessionId), updatedInbox, SESSION_TTL_SECONDS);
    metric('remote.track.enqueued', 1, {
      outcome: 'success',
      source: track.source,
    });

    return {
      ok: true,
      seq,
      requestId,
    };
  }
}

export const remoteSessionService = new RemoteSessionService();
