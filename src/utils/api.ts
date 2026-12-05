import { getVideoThumbnailUrls, parseYouTubeInput } from '../../shared/url.js';
import type {
  PlaylistSearchResponse,
  ResolveResponse,
  SearchResponse,
  Track,
} from '../../shared/types.js';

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
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Batch resolve failed');
  }
  return (await res.json()) as ResolveResponse;
}
