import cors from 'cors';
import express, { type Response } from 'express';
import os from 'node:os';
import { metric } from '@vercel/functions';
import { detectHostLaptopAudioDevices } from './audioDevicesService.js';
import { qlcService, type QlcConfigInput, type QlcTelemetryInput } from './qlcService.js';
import { RemoteSessionError, remoteSessionService } from './remoteSessionService.js';
import { youtubeService } from './youtubeService.js';

function isPrivateLanIpv4(ip: string): boolean {
  return (
    ip.startsWith('192.168.') ||
    ip.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
  );
}

function getLocalLanHost(): string | undefined {
  if (process.env.VERCEL) return undefined;
  const nets = os.networkInterfaces();
  let fallbackNonLinkLocal: string | undefined;
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const addr of list) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // Skip Windows APIPA link-local
      if (isPrivateLanIpv4(addr.address)) return addr.address;
      if (!fallbackNonLinkLocal) fallbackNonLinkLocal = addr.address;
    }
  }
  return fallbackNonLinkLocal;
}

function sendRemoteError(res: Response, err: unknown, fallback: string) {
  if (err instanceof RemoteSessionError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: message });
}

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'musique-api' });
  });

  app.get('/api/config', (_req, res) => {
    const googleClientId =
      process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '';
    res.json({ googleClientId, lanHost: getLocalLanHost() });
  });

  app.get('/api/audio/devices', async (_req, res) => {
    const result = await detectHostLaptopAudioDevices();
    metric('audio.devices.detect', 1, {
      platform: result.platform,
      detected: result.hostDevices.length > 0 ? 'true' : 'false',
    });
    res.json(result);
  });

  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const mode = req.query.mode === 'video' ? 'video' : 'music';

    if (!q.trim()) {
      res.json({ query: '', mode, results: [] });
      return;
    }

    try {
      const data = await youtubeService.search(q, mode);
      metric('youtube.search', 1, { mode, outcome: 'success' });
      res.json(data);
    } catch (err) {
      metric('youtube.search', 1, { mode, outcome: 'error' });
      const message = err instanceof Error ? err.message : 'Search failed';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/search-playlists', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const mode = req.query.mode === 'youtube' ? 'youtube' : 'ytmusic';

    if (!q.trim()) {
      res.json({ query: '', mode, playlists: [] });
      return;
    }

    try {
      const data = await youtubeService.searchPlaylists(q, mode);
      metric('youtube.playlist_search', 1, { mode, outcome: 'success' });
      res.json(data);
    } catch (err) {
      metric('youtube.playlist_search', 1, { mode, outcome: 'error' });
      const message = err instanceof Error ? err.message : 'Playlist search failed';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/suggest', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    if (!q.trim()) {
      res.json({ suggestions: [] });
      return;
    }
    const suggestions = await youtubeService.getSuggestions(q);
    res.json({ suggestions });
  });

  app.get('/api/lyrics', async (req, res) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!videoId) {
      res.status(400).json({ error: 'Missing videoId parameter' });
      return;
    }

    const title = typeof req.query.title === 'string' ? req.query.title : undefined;
    const artist = typeof req.query.artist === 'string' ? req.query.artist : undefined;
    const durationRaw = Number(req.query.duration || 0);

    try {
      const data = await youtubeService.getTrackLyrics({
        videoId,
        title,
        artist,
        durationSeconds: Number.isFinite(durationRaw) ? durationRaw : 0,
      });
      metric('youtube.lyrics', 1, {
        outcome: data.lines.length > 0 ? 'hit' : 'miss',
        source: data.source,
      });
      res.json(data);
    } catch (err) {
      metric('youtube.lyrics', 1, { outcome: 'error' });
      const message = err instanceof Error ? err.message : 'Lyrics lookup failed';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/resolve', async (req, res) => {
    const input = typeof req.query.input === 'string' ? req.query.input : '';
    const includePlaylist = req.query.playlist === '1' || req.query.playlist === 'true';

    if (!input.trim()) {
      res.status(400).json({ error: 'Missing input parameter' });
      return;
    }

    try {
      const data = await youtubeService.resolveInput(input, includePlaylist);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not resolve input';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/resolve-batch', async (req, res) => {
    const lines = Array.isArray(req.body?.lines)
      ? req.body.lines.filter((x: unknown): x is string => typeof x === 'string')
      : [];

    if (lines.length === 0) {
      res.status(400).json({ error: 'Provide at least one URL or song query line' });
      return;
    }

    try {
      const data = await youtubeService.resolveBatch(lines);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch resolve failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/recommendations', async (req, res) => {
    const seedVideoIds = Array.isArray(req.body?.seedVideoIds)
      ? req.body.seedVideoIds.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    const seedQueries = Array.isArray(req.body?.seedQueries)
      ? req.body.seedQueries.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    const excludeVideoIds = Array.isArray(req.body?.excludeVideoIds)
      ? req.body.excludeVideoIds.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    const hasAccountLikes = Boolean(req.body?.hasAccountLikes);

    try {
      const data = await youtubeService.getRecommendations({
        seedVideoIds,
        seedQueries,
        excludeVideoIds,
        hasAccountLikes,
      });
      metric('youtube.recommendations', 1, {
        reason: data.reason,
        outcome: data.tracks.length > 0 ? 'hit' : 'empty',
      });
      res.json(data);
    } catch (err) {
      metric('youtube.recommendations', 1, { outcome: 'error' });
      const message = err instanceof Error ? err.message : 'Recommendations lookup failed';
      res.status(500).json({ error: message });
    }
  });

  // --- Link Phone (strict append-only guest queue) ---

  app.post('/api/remote/sessions', async (_req, res) => {
    try {
      const session = await remoteSessionService.createSession();
      res.status(201).json(session);
    } catch (err) {
      sendRemoteError(res, err, 'Failed to create phone link session');
    }
  });

  app.post('/api/remote/sessions/ensure', async (req, res) => {
    try {
      const ensured = await remoteSessionService.ensureSession({
        sessionId: typeof req.body?.sessionId === 'string' ? req.body.sessionId : '',
        hostToken: typeof req.body?.hostToken === 'string' ? req.body.hostToken : '',
        guestToken: typeof req.body?.guestToken === 'string' ? req.body.guestToken : '',
        nowPlayingTitle: req.body?.nowPlayingTitle,
        nowPlayingArtist: req.body?.nowPlayingArtist,
        nowPlaying: req.body?.nowPlaying,
        queueLength: req.body?.queueLength,
        repeatMode: req.body?.repeatMode,
        upNext: req.body?.upNext,
      });
      res.json(ensured);
    } catch (err) {
      sendRemoteError(res, err, 'Failed to restore fixed phone link session');
    }
  });

  app.post('/api/remote/sessions/:sessionId/heartbeat', async (req, res) => {
    const hostToken = typeof req.body?.hostToken === 'string' ? req.body.hostToken : '';
    try {
      const status = await remoteSessionService.updateHeartbeat(
        req.params.sessionId,
        hostToken,
        {
          nowPlayingTitle: req.body?.nowPlayingTitle,
          nowPlayingArtist: req.body?.nowPlayingArtist,
          nowPlaying: req.body?.nowPlaying,
          queueLength: req.body?.queueLength,
          repeatMode: req.body?.repeatMode,
          upNext: req.body?.upNext,
        }
      );
      res.json(status);
    } catch (err) {
      sendRemoteError(res, err, 'Heartbeat update failed');
    }
  });

  app.post('/api/remote/sessions/:sessionId/revoke', async (req, res) => {
    const hostToken = typeof req.body?.hostToken === 'string' ? req.body.hostToken : '';
    try {
      await remoteSessionService.revokeSession(req.params.sessionId, hostToken);
      res.json({ ok: true });
    } catch (err) {
      sendRemoteError(res, err, 'Failed to close phone link session');
    }
  });

  app.get('/api/remote/sessions/:sessionId/inbox', async (req, res) => {
    const hostToken = typeof req.query.hostToken === 'string' ? req.query.hostToken : '';
    const afterSeq = Number(req.query.afterSeq || 0);
    try {
      const inbox = await remoteSessionService.getInbox(
        req.params.sessionId,
        hostToken,
        Number.isFinite(afterSeq) ? afterSeq : 0
      );
      res.json(inbox);
    } catch (err) {
      sendRemoteError(res, err, 'Failed to read phone inbox');
    }
  });

  app.get('/api/remote/sessions/:sessionId/status', async (req, res) => {
    const guestToken = typeof req.query.key === 'string' ? req.query.key : '';
    try {
      const status = await remoteSessionService.getGuestStatus(
        req.params.sessionId,
        guestToken
      );
      res.json(status);
    } catch (err) {
      sendRemoteError(res, err, 'Failed to read room status');
    }
  });

  app.post('/api/remote/sessions/:sessionId/queue', async (req, res) => {
    const guestToken = typeof req.body?.guestToken === 'string' ? req.body.guestToken : '';
    try {
      const result = await remoteSessionService.enqueueFromGuest(req.params.sessionId, {
        guestToken,
        requestId: req.body?.requestId,
        addedBy: req.body?.addedBy,
        track: req.body?.track,
      });
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      sendRemoteError(res, err, 'Failed to add song to queue');
    }
  });

  // QLC+ 5 Direct Light Link & Beat Sync
  app.get('/api/qlc/status', (_req, res) => {
    res.json(qlcService.getStatus());
  });

  app.post('/api/qlc/config', (req, res) => {
    const body = (req.body || {}) as QlcConfigInput;
    res.json(qlcService.configure(body));
  });

  app.post('/api/qlc/probe', async (_req, res) => {
    res.json(await qlcService.autoDetect());
  });

  app.post('/api/qlc/telemetry', (req, res) => {
    const body = (req.body || {}) as QlcTelemetryInput;
    qlcService.ingestTelemetry(body);
    res.json({ ok: true });
  });

  return app;
}
