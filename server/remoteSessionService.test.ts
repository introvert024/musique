import { describe, expect, it } from 'vitest';
import {
  RemoteSessionError,
  RemoteSessionService,
  sanitizeIncomingTrack,
  type KeyValueStore,
} from './remoteSessionService.js';

function createMemoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string): Promise<T | null> {
      return (map.get(key) as T | undefined) ?? null;
    },
    async set(key: string, value: unknown): Promise<void> {
      map.set(key, structuredClone(value));
    },
  };
}

const VALID_TRACK = {
  videoId: 'dQw4w9WgXcQ',
  title: 'Never Gonna Give You Up',
  artist: 'Rick Astley',
  durationSeconds: 213,
  durationText: '3:33',
  thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  artworkUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
  videoThumbUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  source: 'ytmusic',
};

describe('RemoteSessionService capability-scoped phone link', () => {
  it('enforces guest append-only access and rejects invalid tokens or revoked sessions', async () => {
    const svc = new RemoteSessionService(createMemoryStore());
    const creds = await svc.createSession();

    // Guest status succeeds with guestToken
    const status = await svc.getGuestStatus(creds.sessionId, creds.guestToken);
    expect(status.active).toBe(true);

    // Guest token cannot read host inbox
    await expect(svc.getInbox(creds.sessionId, creds.guestToken, 0)).rejects.toMatchObject({
      statusCode: 403,
    });

    // Wrong guest token cannot enqueue tracks
    await expect(
      svc.enqueueFromGuest(creds.sessionId, {
        guestToken: 'wrong-key',
        track: VALID_TRACK,
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    // Valid guest enqueues track with idempotent deduplication
    const r1 = await svc.enqueueFromGuest(creds.sessionId, {
      guestToken: creds.guestToken,
      requestId: 'req-1',
      addedBy: 'Alex',
      track: VALID_TRACK,
    });
    expect(r1).toEqual({ ok: true, seq: 1, requestId: 'req-1' });

    const rDup = await svc.enqueueFromGuest(creds.sessionId, {
      guestToken: creds.guestToken,
      requestId: 'req-1',
      track: VALID_TRACK,
    });
    expect(rDup).toEqual({ ok: true, seq: 1, requestId: 'req-1', duplicate: true });

    // Host polls new inbox items incrementally by afterSeq
    const inbox1 = await svc.getInbox(creds.sessionId, creds.hostToken, 0);
    expect(inbox1.requests).toHaveLength(1);
    expect(inbox1.requests[0].track.videoId).toBe('dQw4w9WgXcQ');
    expect(inbox1.requests[0].addedBy).toBe('Alex');

    const inbox2 = await svc.getInbox(creds.sessionId, creds.hostToken, 1);
    expect(inbox2.requests).toHaveLength(0);

    // Host revokes link -> guest can no longer add songs
    await svc.revokeSession(creds.sessionId, creds.hostToken);
    await expect(
      svc.enqueueFromGuest(creds.sessionId, {
        guestToken: creds.guestToken,
        track: VALID_TRACK,
      })
    ).rejects.toBeInstanceOf(RemoteSessionError);
  });

  it('sanitizes incoming track payloads and rejects invalid video IDs', () => {
    expect(sanitizeIncomingTrack({ ...VALID_TRACK, videoId: 'bad-id' })).toBeNull();
    const cleaned = sanitizeIncomingTrack({
      videoId: 'MfO6EYbVBFw',
      title: 'Instant Crush',
      thumbnailUrl: 'javascript:alert(1)',
      source: 'youtube',
    });
    expect(cleaned).not.toBeNull();
    expect(cleaned?.thumbnailUrl).toBe('https://i.ytimg.com/vi/MfO6EYbVBFw/hqdefault.jpg');
    expect(cleaned?.source).toBe('youtube');
  });

  it('restores fixed per-account QR credentials via ensureSession while rejecting wrong hosts', async () => {
    const store = createMemoryStore();
    const svc = new RemoteSessionService(store);
    const fixed = await svc.createSession();

    // Simulate cache eviction/restart by using a fresh store with fixed credentials
    const svcAfterRestart = new RemoteSessionService(createMemoryStore());
    const restored = await svcAfterRestart.ensureSession({
      sessionId: fixed.sessionId,
      hostToken: fixed.hostToken,
      guestToken: fixed.guestToken,
      nowPlayingTitle: 'Digital Love',
    });
    expect(restored.sessionId).toBe(fixed.sessionId);
    expect(restored.guestToken).toBe(fixed.guestToken);

    const status = await svcAfterRestart.getGuestStatus(fixed.sessionId, fixed.guestToken);
    expect(status.active).toBe(true);
    expect(status.nowPlayingTitle).toBe('Digital Love');

    // Wrong hostToken cannot hijack an existing active session ID
    await expect(
      svcAfterRestart.ensureSession({
        sessionId: fixed.sessionId,
        hostToken: 'attacker_host_token_123456',
        guestToken: 'attacker_guest_1234',
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
