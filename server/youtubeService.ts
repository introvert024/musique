import YTMusic, { type PlaylistDetailed, type SongDetailed, type VideoDetailed } from 'ytmusic-api';
import yts from 'yt-search';
import { cleanSongSearchTitle, titlesShareWords } from '../shared/lyrics.js';
import { formatDuration, getVideoThumbnailUrls, parseYouTubeInput } from '../shared/url.js';
import type {
  LyricLine,
  LyricsResponse,
  PlaylistSearchResponse,
  RecommendationsResponse,
  ResolveResponse,
  SearchResponse,
  Track,
  YouTubePlaylistSummary,
} from '../shared/types.js';

function pickBestThumbnailUrl(
  thumbnails: Array<{ url: string; width: number; height: number }> | undefined
): string | undefined {
  if (!thumbnails || thumbnails.length === 0) {
    return undefined;
  }
  const sorted = [...thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0));
  const best = sorted[0]?.url;
  if (!best) return undefined;

  // Upgrade small googleusercontent thumbnails to crisp high-res square artwork
  if (best.includes('googleusercontent.com') && /=w\d+-h\d+/.test(best)) {
    return best.replace(/=w\d+-h\d+[^&]*/, '=w800-h800-l90-rj');
  }
  return best;
}

function pickBestThumbnail(
  thumbnails: Array<{ url: string; width: number; height: number }> | undefined,
  fallbackVideoId: string
): string {
  return pickBestThumbnailUrl(thumbnails) || getVideoThumbnailUrls(fallbackVideoId).hq;
}

function mapYtmPlaylist(pl: PlaylistDetailed): YouTubePlaylistSummary {
  return {
    id: pl.playlistId.replace(/^VL/, ''),
    title: pl.name || 'YouTube Music Playlist',
    itemCount: 0,
    thumbnailUrl: pickBestThumbnailUrl(pl.thumbnails),
    author: pl.artist?.name || 'YouTube Music',
    source: 'ytmusic',
  };
}

function mapSongToTrack(song: SongDetailed): Track {
  const thumbs = getVideoThumbnailUrls(song.videoId);
  const cover = pickBestThumbnail(song.thumbnails, song.videoId);
  const durationSeconds = song.duration ?? 0;
  const artistNames =
    song.artists && song.artists.length > 0
      ? song.artists.map((a) => a.name).join(', ')
      : song.artist?.name || 'Unknown Artist';

  return {
    videoId: song.videoId,
    title: song.name,
    artist: artistNames,
    album: song.album?.name ?? undefined,
    durationSeconds,
    durationText: formatDuration(durationSeconds),
    thumbnailUrl: cover,
    artworkUrl: cover,
    videoThumbUrl: thumbs.hq,
    source: 'ytmusic',
  };
}

function mapYtmVideoToTrack(video: VideoDetailed): Track {
  const thumbs = getVideoThumbnailUrls(video.videoId);
  const cover = pickBestThumbnail(video.thumbnails, video.videoId);
  const durationSeconds = video.duration ?? 0;
  const artistNames =
    video.artists && video.artists.length > 0
      ? video.artists.map((a) => a.name).join(', ')
      : video.artist?.name || 'YouTube';

  return {
    videoId: video.videoId,
    title: video.name,
    artist: artistNames,
    durationSeconds,
    durationText: formatDuration(durationSeconds),
    thumbnailUrl: cover,
    artworkUrl: cover,
    videoThumbUrl: thumbs.hq,
    source: 'youtube',
  };
}

export class YouTubeService {
  private ytmusic: YTMusic | null = null;
  private initPromise: Promise<YTMusic> | null = null;
  private lyricsCache = new Map<string, { data: LyricsResponse; cachedAt: number }>();

  private async getClient(): Promise<YTMusic> {
    if (this.ytmusic) return this.ytmusic;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const client = new YTMusic();
        await client.initialize({
          cache: { ttl: 120_000, size: 150 },
        });
        this.ytmusic = client;
        return client;
      })().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  async search(query: string, mode: 'music' | 'video'): Promise<SearchResponse> {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      return { query: '', mode, results: [] };
    }

    const warnings: string[] = [];

    if (mode === 'music') {
      try {
        const client = await this.getClient();
        const songs = await client.searchSongs(cleanQuery, { limit: 20 });
        const mapped = songs
          .filter((s) => Boolean(s.videoId))
          .map(mapSongToTrack);

        if (mapped.length >= 6) {
          return { query: cleanQuery, mode, results: mapped.slice(0, 20) };
        }

        // Top up with YT Music videos if few formal songs matched
        const ytmVideos = await client.searchVideos(cleanQuery, { limit: 12 });
        const seen = new Set(mapped.map((m) => m.videoId));
        for (const v of ytmVideos) {
          if (v.videoId && !seen.has(v.videoId)) {
            seen.add(v.videoId);
            mapped.push(mapYtmVideoToTrack(v));
          }
        }
        if (mapped.length > 0) {
          return { query: cleanQuery, mode, results: mapped.slice(0, 20) };
        }
      } catch (err) {
        warnings.push(
          err instanceof Error
            ? `YT Music lookup fallback triggered: ${err.message}`
            : 'YT Music lookup fallback triggered'
        );
      }
    }

    // Standard YouTube video search (primary for video mode, fallback for music mode)
    try {
      const result = await yts(cleanQuery);
      const tracks: Track[] = (result.videos || [])
        .filter((v) => Boolean(v.videoId))
        .slice(0, 20)
        .map((v) => {
          const thumbs = getVideoThumbnailUrls(v.videoId);
          const durationSeconds = v.seconds ?? v.duration?.seconds ?? 0;
          const thumb = v.thumbnail || v.image || thumbs.hq;
          return {
            videoId: v.videoId,
            title: v.title,
            artist: v.author?.name || 'YouTube',
            durationSeconds,
            durationText: v.timestamp || formatDuration(durationSeconds),
            thumbnailUrl: thumb,
            artworkUrl: thumbs.maxres,
            videoThumbUrl: thumb,
            source: 'youtube',
          };
        });
      return {
        query: cleanQuery,
        mode,
        results: tracks,
        warnings: warnings.length ? warnings : undefined,
      };
    } catch (err) {
      // Final fallback to YTMusic searchVideos if yts failed
      try {
        const client = await this.getClient();
        const vids = await client.searchVideos(cleanQuery, { limit: 20 });
        return {
          query: cleanQuery,
          mode,
          results: vids.filter((v) => Boolean(v.videoId)).map(mapYtmVideoToTrack),
          warnings: warnings.length ? warnings : undefined,
        };
      } catch {
        throw err;
      }
    }
  }

  async searchPlaylists(
    query: string,
    mode: 'ytmusic' | 'youtube' = 'ytmusic'
  ): Promise<PlaylistSearchResponse> {
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      return { query: '', mode, playlists: [] };
    }

    const warnings: string[] = [];
    const playlists: YouTubePlaylistSummary[] = [];
    const seenIds = new Set<string>();

    const pushPlaylist = (item: YouTubePlaylistSummary) => {
      if (!item.id || seenIds.has(item.id)) return;
      seenIds.add(item.id);
      playlists.push(item);
    };

    if (mode === 'ytmusic') {
      try {
        const client = await this.getClient();
        const found = await client.searchPlaylists(cleanQuery, { limit: 20 });
        for (const p of found) {
          if (p.playlistId) pushPlaylist(mapYtmPlaylist(p));
        }
      } catch (err) {
        warnings.push(
          err instanceof Error
            ? `YT Music playlist lookup fallback triggered: ${err.message}`
            : 'YT Music playlist lookup fallback triggered'
        );
      }
    }

    if (mode === 'youtube' || playlists.length === 0) {
      try {
        const ytQuery = /\bplaylist\b/i.test(cleanQuery)
          ? cleanQuery
          : `${cleanQuery} playlist`;
        const res = await yts(ytQuery);
        for (const p of res.playlists || []) {
          if (!p.listId) continue;
          const id = p.listId.replace(/^VL/, '');
          if (id.startsWith('RD')) continue; // Auto mixes cannot be enumerated cleanly
          pushPlaylist({
            id,
            title: typeof p.title === 'string' && p.title ? p.title : 'YouTube Playlist',
            itemCount: p.videoCount ?? 0,
            thumbnailUrl: p.thumbnail || p.image,
            author: p.author?.name || 'YouTube',
            source: 'youtube',
          });
        }
      } catch (err) {
        if (playlists.length === 0) {
          warnings.push(
            err instanceof Error
              ? `YouTube playlist fallback triggered: ${err.message}`
              : 'YouTube playlist fallback triggered'
          );
        }
      }
    }

    // Top up with curated public playlists from YTMusic when YouTube mode has few results
    if (mode === 'youtube' && playlists.length < 6) {
      try {
        const client = await this.getClient();
        const found = await client.searchPlaylists(cleanQuery, { limit: 20 });
        for (const p of found) {
          if (p.playlistId) pushPlaylist(mapYtmPlaylist(p));
        }
      } catch {
        // Keep whatever YouTube playlists we already found
      }
    }

    return {
      query: cleanQuery,
      mode,
      playlists: playlists.slice(0, 20),
      warnings: warnings.length ? warnings : undefined,
    };
  }

  async resolveVideoById(videoId: string): Promise<Track | null> {
    const thumbs = getVideoThumbnailUrls(videoId);

    // 1. Try YouTube Music song metadata first (gives rich square cover + artist/album)
    try {
      const client = await this.getClient();
      const song = await client.getSong(videoId);
      if (song && song.videoId) {
        const cover = pickBestThumbnail(song.thumbnails, videoId);
        return {
          videoId: song.videoId,
          title: song.name,
          artist: song.artist?.name || 'Unknown Artist',
          durationSeconds: song.duration ?? 0,
          durationText: formatDuration(song.duration ?? 0),
          thumbnailUrl: cover,
          artworkUrl: cover,
          videoThumbUrl: thumbs.hq,
          source: 'ytmusic',
        };
      }
    } catch {
      // Fall through to standard YouTube lookup
    }

    // 2. Try yt-search videoId lookup
    try {
      const v = await yts({ videoId });
      if (v && v.videoId) {
        const durationSeconds = v.seconds ?? v.duration?.seconds ?? 0;
        const thumb = v.thumbnail || v.image || thumbs.hq;
        return {
          videoId: v.videoId,
          title: v.title,
          artist: v.author?.name || 'YouTube',
          durationSeconds,
          durationText: v.timestamp || formatDuration(durationSeconds),
          thumbnailUrl: thumb,
          artworkUrl: thumbs.maxres,
          videoThumbUrl: thumb,
          source: 'youtube',
        };
      }
    } catch {
      // Fall through to oEmbed
    }

    // 3. Final fallback: official YouTube oEmbed endpoint
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`
      );
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        return {
          videoId,
          title: data.title || `YouTube Video (${videoId})`,
          artist: data.author_name || 'YouTube',
          durationSeconds: 0,
          durationText: '0:00',
          thumbnailUrl: data.thumbnail_url || thumbs.hq,
          artworkUrl: thumbs.maxres,
          videoThumbUrl: data.thumbnail_url || thumbs.hq,
          source: 'url',
        };
      }
    } catch {
      // Ignore
    }

    return null;
  }

  async resolvePlaylist(playlistId: string): Promise<ResolveResponse> {
    const warnings: string[] = [];
    const normalizedId = playlistId.replace(/^VL/, '');

    // 1. Try ytmusic-api playlist lookup
    try {
      const client = await this.getClient();
      const [meta, videos] = await Promise.all([
        client.getPlaylist(normalizedId).catch(() => null),
        client.getPlaylistVideos(normalizedId),
      ]);
      if (videos && videos.length > 0) {
        return {
          playlistTitle: meta?.name || 'YouTube Playlist',
          tracks: videos.filter((v) => Boolean(v.videoId)).map(mapYtmVideoToTrack),
        };
      }
    } catch (err) {
      warnings.push(
        err instanceof Error ? err.message : 'Could not load via YouTube Music playlist API'
      );
    }

    // 2. Fallback to yt-search listId
    try {
      const pl = await yts({ listId: normalizedId });
      const tracks: Track[] = (pl.videos || [])
        .filter((v) => Boolean(v.videoId))
        .map((v) => {
          const thumbs = getVideoThumbnailUrls(v.videoId);
          const durationSeconds = v.duration?.seconds ?? 0;
          return {
            videoId: v.videoId,
            title: v.title,
            artist: v.author?.name || 'YouTube',
            durationSeconds,
            durationText: v.duration?.timestamp || formatDuration(durationSeconds),
            thumbnailUrl: v.thumbnail || thumbs.hq,
            artworkUrl: thumbs.maxres,
            videoThumbUrl: v.thumbnail || thumbs.hq,
            source: 'youtube',
          };
        });
      return {
        playlistTitle: pl.title || 'YouTube Playlist',
        tracks,
        warnings: warnings.length ? warnings : undefined,
      };
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : 'Playlist fallback failed');
    }

    return { tracks: [], warnings };
  }

  async resolveInput(rawInput: string, preferPlaylist = false): Promise<ResolveResponse> {
    const parsed = parseYouTubeInput(rawInput);

    if (parsed.playlistId && (preferPlaylist || !parsed.videoId)) {
      const pl = await this.resolvePlaylist(parsed.playlistId);
      if (pl.tracks.length > 0) return pl;
    }

    if (parsed.videoId) {
      const track = await this.resolveVideoById(parsed.videoId);
      return {
        tracks: track ? [track] : [],
        warnings: track ? undefined : [`Could not resolve video ID ${parsed.videoId}`],
      };
    }

    // Plain-text line (e.g., from batch song-list paste): pick top YT Music match
    const searchRes = await this.search(rawInput, 'music');
    if (searchRes.results.length > 0) {
      return { tracks: [searchRes.results[0]] };
    }
    return {
      tracks: [],
      warnings: [`No match found for "${rawInput}"`],
    };
  }

  async resolveBatch(lines: string[]): Promise<ResolveResponse> {
    const cleaned = lines
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 30);

    const tracks: Track[] = [];
    const warnings: string[] = [];

    // Bounded concurrency of 4
    const concurrency = 4;
    for (let i = 0; i < cleaned.length; i += concurrency) {
      const slice = cleaned.slice(i, i + concurrency);
      const settled = await Promise.all(
        slice.map((line) => this.resolveInput(line, true).catch(() => ({ tracks: [], warnings: [`Failed: ${line}`] })))
      );
      for (const item of settled) {
        tracks.push(...item.tracks);
        if (item.warnings) warnings.push(...item.warnings);
      }
    }

    return {
      tracks,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  async getSuggestions(query: string): Promise<string[]> {
    const clean = query.trim();
    if (!clean) return [];
    try {
      const client = await this.getClient();
      const suggestions = await client.getSearchSuggestions(clean);
      return suggestions.slice(0, 8);
    } catch {
      return [];
    }
  }

  private async fetchDirectLyricsLines(
    client: YTMusic,
    targetVideoId: string
  ): Promise<{ synced: boolean; lines: LyricLine[] } | null> {
    try {
      const timed = await client.getTimedLyrics(targetVideoId);
      if (Array.isArray(timed) && timed.length > 0) {
        const cleaned = timed
          .filter((l) => typeof l.text === 'string' && l.text.trim().length > 0)
          .map((l) => ({
            text: l.text.trim(),
            startMs:
              typeof l.startTime === 'number' && Number.isFinite(l.startTime)
                ? l.startTime
                : null,
            endMs:
              typeof l.endTime === 'number' && Number.isFinite(l.endTime)
                ? l.endTime
                : null,
          }));
        if (cleaned.length > 0) {
          const hasTimestamps = cleaned.some((l) => l.startMs !== null);
          return { synced: hasTimestamps, lines: cleaned };
        }
      }
    } catch {
      // Fall through to plain lyrics lookup
    }

    try {
      const plain = await client.getLyrics(targetVideoId);
      if (Array.isArray(plain) && plain.length > 0) {
        const lines: LyricLine[] = plain
          .filter((line) => typeof line === 'string' && line.trim().length > 0)
          .map((line) => ({ text: line.trim(), startMs: null, endMs: null }));
        if (lines.length > 0) {
          return { synced: false, lines };
        }
      }
    } catch {
      // No direct lyrics
    }

    return null;
  }

  async getTrackLyrics(params: {
    videoId: string;
    title?: string;
    artist?: string;
    durationSeconds?: number;
  }): Promise<LyricsResponse> {
    const videoId = params.videoId.trim();
    const cacheKey = `${videoId}:${params.title?.trim() || ''}`;
    const cached = this.lyricsCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 30 * 60_000) {
      return cached.data;
    }

    const remember = (result: LyricsResponse): LyricsResponse => {
      if (this.lyricsCache.size > 200) {
        const firstKey = this.lyricsCache.keys().next().value;
        if (firstKey) this.lyricsCache.delete(firstKey);
      }
      this.lyricsCache.set(cacheKey, { data: result, cachedAt: Date.now() });
      return result;
    };

    try {
      const client = await this.getClient();

      // 1. Direct YT Music lyric lookup (works for songs and many official music videos)
      const direct = await this.fetchDirectLyricsLines(client, videoId);
      if (direct) {
        return remember({
          videoId,
          synced: direct.synced,
          source: direct.synced ? 'ytmusic-timed' : 'ytmusic-static',
          lines: direct.lines,
        });
      }

      // 2. Fallback for YouTube Music Videos: look up corresponding song on YT Music
      const cleanTitle = params.title ? cleanSongSearchTitle(params.title) : '';
      if (cleanTitle) {
        const searchQuery = params.artist
          ? `${cleanTitle} ${params.artist}`.trim()
          : cleanTitle;
        const songs = await client.searchSongs(searchQuery, { limit: 3 });
        for (const song of songs) {
          if (!song.videoId || song.videoId === videoId) continue;
          if (!titlesShareWords(cleanTitle, song.name)) continue;

          const matched = await this.fetchDirectLyricsLines(client, song.videoId);
          if (!matched) continue;

          // Keep timestamps only when song and video durations align closely (within 8s)
          const durA = params.durationSeconds ?? 0;
          const durB = song.duration ?? 0;
          const durationsMatch =
            durA > 0 && durB > 0 ? Math.abs(durA - durB) <= 8 : false;

          return remember({
            videoId,
            synced: matched.synced && durationsMatch,
            source: 'ytmusic-matched',
            lines: durationsMatch
              ? matched.lines
              : matched.lines.map((l) => ({ ...l, startMs: null, endMs: null })),
          });
        }
      }
    } catch {
      // Return none cleanly
    }

    return remember({
      videoId,
      synced: false,
      source: 'none',
      lines: [],
    });
  }

  async getRecommendations(params: {
    seedVideoIds?: string[];
    seedQueries?: string[];
    excludeVideoIds?: string[];
    hasAccountLikes?: boolean;
  }): Promise<RecommendationsResponse> {
    const rawIds = (params.seedVideoIds || [])
      .map((id) => id.trim())
      .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));
    const seedQueries = (params.seedQueries || [])
      .map((q) => q.trim())
      .filter(Boolean)
      .slice(0, 4);
    const excludeSet = new Set(params.excludeVideoIds || []);

    const seedIds: string[] = [];
    const seenSeeds = new Set<string>();
    for (const id of rawIds) {
      if (!seenSeeds.has(id)) {
        seenSeeds.add(id);
        seedIds.push(id);
      }
      if (seedIds.length >= 3) break;
    }

    const client = await this.getClient();

    // Always resolve up to 2 taste/search queries alongside video IDs so both
    // recent searches and non-YTMusic liked YouTube video titles yield mixes.
    if (seedQueries.length > 0 && seedIds.length < 4) {
      const neededQueries = seedQueries.slice(0, seedIds.length === 0 ? 3 : 2);
      const lookups = await Promise.allSettled(
        neededQueries.map((q) => client.searchSongs(q, { limit: 1 }))
      );
      for (const res of lookups) {
        if (res.status === 'fulfilled' && res.value[0]?.videoId) {
          const vid = res.value[0].videoId;
          if (!seenSeeds.has(vid)) {
            seenSeeds.add(vid);
            seedIds.push(vid);
          }
        }
      }
    }

    const reason: RecommendationsResponse['reason'] = params.hasAccountLikes
      ? 'account-likes'
      : seedIds.length > 0
        ? 'account-activity'
        : 'discover';

    if (seedIds.length === 0) {
      // Cold-start discover seeds when user has no history yet
      const defaults = await Promise.allSettled([
        client.searchSongs('The Weeknd Blinding Lights', { limit: 1 }),
        client.searchSongs('Daft Punk Instant Crush', { limit: 1 }),
      ]);
      for (const d of defaults) {
        if (d.status === 'fulfilled' && d.value[0]?.videoId) {
          seedIds.push(d.value[0].videoId);
        }
      }
    }

    const upNextLists = await Promise.allSettled(
      seedIds.slice(0, 4).map((id) => client.getUpNexts(id))
    );

    const candidateBuckets: Track[][] = upNextLists
      .filter(
        (r): r is PromiseFulfilledResult<SongDetailed[]> =>
          r.status === 'fulfilled' && Array.isArray(r.value)
      )
      .map((r) => r.value.filter((s) => Boolean(s.videoId)).map(mapSongToTrack))
      .filter((b) => b.length > 0);

    // If direct ID mixes yielded too few songs (e.g. non-music YouTube IDs), fall back to seedQueries
    if (candidateBuckets.length === 0 && seedQueries.length > 0) {
      const fallbackSearches = await Promise.allSettled(
        seedQueries.slice(0, 2).map((q) => client.searchSongs(q, { limit: 10 }))
      );
      for (const res of fallbackSearches) {
        if (res.status === 'fulfilled' && res.value.length > 0) {
          candidateBuckets.push(res.value.filter((s) => Boolean(s.videoId)).map(mapSongToTrack));
        }
      }
    }

    // Interleave recommendations across taste seeds so mixes stay balanced
    const tracks: Track[] = [];
    const pickedIds = new Set<string>([...excludeSet, ...seedIds]);
    const maxLen = candidateBuckets.reduce((m, b) => Math.max(m, b.length), 0);

    for (let i = 0; i < maxLen && tracks.length < 18; i += 1) {
      for (const bucket of candidateBuckets) {
        const candidate = bucket[i];
        if (!candidate || pickedIds.has(candidate.videoId)) continue;
        pickedIds.add(candidate.videoId);
        tracks.push(candidate);
        if (tracks.length >= 18) break;
      }
    }

    return { tracks, reason };
  }
}

export const youtubeService = new YouTubeService();
