import { getVideoThumbnailUrls, parseYouTubeInput } from '../../shared/url.js';
import type {
  LyricsResponse,
  PlaylistSearchResponse,
  RecommendationsResponse,
  RemoteEnqueueResponse,
  RemoteInboxResponse,
  RemoteNowPlayingPreview,
  RemoteQueuePreviewItem,
  RemoteSessionCredentials,
  RemoteSessionStatus,
  RepeatMode,
  ResolveResponse,
  SearchResponse,
  Track,
} from '../../shared/types.js';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function readErrorJson(res: Response, fallback: string): Promise<ApiRequestError> {
  const err = (await res.json().catch(() => ({}))) as { error?: string };
  return new ApiRequestError(err.error || fallback, res.status);
}

export async function fetchRuntimeConfig(): Promise<{
  googleClientId?: string;
  lanHost?: string;
}> {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return {};
    return (await res.json()) as { googleClientId?: string; lanHost?: string };
  } catch {
    return {};
  }
}

export async function searchTracks(
  query: string,
  mode: 'music' | 'video',
  signal?: AbortSignal
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query, mode });
  const res = await fetch(`/api/search?${params.toString()}`, { signal });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Search failed (${res.status})`);
  }
  return (await res.json()) as SearchResponse;
}

export async function searchPublicPlaylists(
  query: string,
  mode: 'ytmusic' | 'youtube',
  signal?: AbortSignal
): Promise<PlaylistSearchResponse> {
  const params = new URLSearchParams({ q: query, mode });
  const res = await fetch(`/api/search-playlists?${params.toString()}`, { signal });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Playlist search failed (${res.status})`);
  }
  return (await res.json()) as PlaylistSearchResponse;
}

export async function fetchSuggestions(
  query: string,
  signal?: AbortSignal
): Promise<string[]> {
  if (!query.trim()) return [];
  try {
    const params = new URLSearchParams({ q: query });
    const res = await fetch(`/api/suggest?${params.toString()}`, { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { suggestions?: string[] };
    return Array.isArray(data.suggestions) ? data.suggestions : [];
  } catch {
    return [];
  }
}

export async function resolveUrlOrQuery(
  input: string,
  includePlaylist = true
): Promise<ResolveResponse> {
  try {
    const params = new URLSearchParams({
      input,
      playlist: includePlaylist ? '1' : '0',
    });
    const res = await fetch(`/api/resolve?${params.toString()}`);
    if (res.ok) {
      return (await res.json()) as ResolveResponse;
    }
  } catch {
    // Fallback to client-side oEmbed for direct video URLs if API server isn't reachable
  }

  const parsed = parseYouTubeInput(input);
  if (parsed.videoId) {
    const thumbs = getVideoThumbnailUrls(parsed.videoId);
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(parsed.videoId)}&format=json`
      );
      if (oembedRes.ok) {
        const data = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        const track: Track = {
          videoId: parsed.videoId,
          title: data.title || `Track (${parsed.videoId})`,
          artist: data.author_name || 'YouTube',
          durationSeconds: 0,
          durationText: '0:00',
          thumbnailUrl: data.thumbnail_url || thumbs.hq,
          artworkUrl: thumbs.maxres,
          videoThumbUrl: data.thumbnail_url || thumbs.hq,
          source: 'url',
        };
        return { tracks: [track] };
      }
    } catch {
      // Ignore
    }
  }

  throw new Error('Could not resolve input');
}

export async function resolveBatchLines(lines: string[]): Promise<ResolveResponse> {
  const res = await fetch('/api/resolve-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lines }),
  });
  if (!res.ok) {
    throw await readErrorJson(res, 'Batch resolve failed');
  }
  return (await res.json()) as ResolveResponse;
}

export async function createRemoteSession(): Promise<RemoteSessionCredentials> {
  const res = await fetch('/api/remote/sessions', { method: 'POST' });
  if (!res.ok) {
    throw await readErrorJson(res, 'Could not start phone link session');
  }
  return (await res.json()) as RemoteSessionCredentials;
}

export async function ensureRemoteSession(params: {
  sessionId: string;
  hostToken: string;
  guestToken: string;
  nowPlayingTitle?: string;
  nowPlayingArtist?: string;
  nowPlaying?: RemoteNowPlayingPreview | null;
  queueLength?: number;
  repeatMode?: RepeatMode;
  upNext?: RemoteQueuePreviewItem[];
}): Promise<RemoteSessionCredentials> {
  const res = await fetch('/api/remote/sessions/ensure', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw await readErrorJson(res, 'Could not restore fixed phone link session');
  }
  return (await res.json()) as RemoteSessionCredentials;
}

export async function sendRemoteHeartbeat(
  sessionId: string,
  hostToken: string,
  info: {
    nowPlayingTitle?: string;
    nowPlayingArtist?: string;
    nowPlaying?: RemoteNowPlayingPreview | null;
    queueLength?: number;
    repeatMode?: RepeatMode;
    upNext?: RemoteQueuePreviewItem[];
  }
): Promise<RemoteSessionStatus> {
  const res = await fetch(`/api/remote/sessions/${encodeURIComponent(sessionId)}/heartbeat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostToken, ...info }),
  });
  if (!res.ok) {
    throw await readErrorJson(res, 'Failed to sync phone link status');
  }
  return (await res.json()) as RemoteSessionStatus;
}

export async function revokeRemoteSession(
  sessionId: string,
  hostToken: string
): Promise<void> {
  const res = await fetch(`/api/remote/sessions/${encodeURIComponent(sessionId)}/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostToken }),
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw await readErrorJson(res, 'Failed to close phone link session');
  }
}

export async function fetchRemoteInbox(
  sessionId: string,
  hostToken: string,
  afterSeq: number
): Promise<RemoteInboxResponse> {
  const qs = new URLSearchParams({
    hostToken,
    afterSeq: String(afterSeq),
  });
  const res = await fetch(
    `/api/remote/sessions/${encodeURIComponent(sessionId)}/inbox?${qs.toString()}`
  );
  if (!res.ok) {
    throw await readErrorJson(res, 'Failed to poll phone inbox');
  }
  return (await res.json()) as RemoteInboxResponse;
}

export async function fetchRemoteGuestStatus(
  sessionId: string,
  guestToken: string
): Promise<RemoteSessionStatus> {
  const qs = new URLSearchParams({ key: guestToken });
  const res = await fetch(
    `/api/remote/sessions/${encodeURIComponent(sessionId)}/status?${qs.toString()}`
  );
  if (!res.ok) {
    throw await readErrorJson(res, 'Phone link session unavailable');
  }
  return (await res.json()) as RemoteSessionStatus;
}

export async function fetchTrackLyrics(
  track: Pick<Track, 'videoId' | 'title' | 'artist' | 'durationSeconds'>,
  signal?: AbortSignal
): Promise<LyricsResponse> {
  const params = new URLSearchParams({
    videoId: track.videoId,
    title: track.title,
    artist: track.artist,
    duration: String(track.durationSeconds || 0),
  });
  const res = await fetch(`/api/lyrics?${params.toString()}`, { signal });
  if (!res.ok) {
    return { videoId: track.videoId, synced: false, source: 'none', lines: [] };
  }
  return (await res.json()) as LyricsResponse;
}

export async function fetchAccountRecommendations(
  params: {
    seedVideoIds: string[];
    seedQueries: string[];
    excludeVideoIds: string[];
    hasAccountLikes?: boolean;
  },
  signal?: AbortSignal
): Promise<RecommendationsResponse> {
  const res = await fetch('/api/recommendations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  });
  if (!res.ok) {
    throw await readErrorJson(res, 'Could not load song recommendations');
  }
  return (await res.json()) as RecommendationsResponse;
}

export async function enqueueRemoteTrack(
  sessionId: string,
  params: {
    guestToken: string;
    requestId: string;
    addedBy?: string;
    track: Track;
  }
): Promise<RemoteEnqueueResponse> {
  const res = await fetch(`/api/remote/sessions/${encodeURIComponent(sessionId)}/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw await readErrorJson(res, 'Failed to add track to queue');
  }
  return (await res.json()) as RemoteEnqueueResponse;
}
