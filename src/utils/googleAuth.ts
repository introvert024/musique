import {
  formatDuration,
  getVideoThumbnailUrls,
  parseIsoDurationSeconds,
} from '../../shared/url.js';
import type {
  GoogleUserProfile,
  Track,
  YouTubePlaylistSummary,
} from '../../shared/types.js';

interface TokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
  expires_in?: number;
}

interface GoogleOAuth2Namespace {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: string;
    include_granted_scopes?: boolean;
    callback: (response: TokenResponse) => void;
    error_callback?: (err: { type: string; message?: string }) => void;
  }) => {
    requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
  };
  revoke?: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2Namespace;
      };
    };
  }
}

const STORAGE_USER_KEY = 'musique.googleUser.v1';
const STORAGE_CLIENT_ID_KEY = 'musique.googleClientId.v1';
const STORAGE_TOKEN_KEY = 'musique.googleToken.v1';

let gsiPromise: Promise<GoogleOAuth2Namespace> | null = null;

export function loadGoogleGsi(): Promise<GoogleOAuth2Namespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(window.google.accounts.oauth2);
  }
  if (!gsiPromise) {
    gsiPromise = new Promise<GoogleOAuth2Namespace>((resolve, reject) => {
      const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
      const checkReady = () => {
        if (window.google?.accounts?.oauth2) {
          resolve(window.google.accounts.oauth2);
        } else {
          reject(new Error('Google Identity Services loaded without OAuth2 client'));
        }
      };

      if (existing) {
        existing.addEventListener('load', checkReady, { once: true });
        existing.addEventListener(
          'error',
          () => reject(new Error('Failed to load Google Sign-In script')),
          { once: true }
        );
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = checkReady;
      script.onerror = () => reject(new Error('Failed to load Google Sign-In script'));
      document.head.appendChild(script);
    }).catch((err) => {
      gsiPromise = null;
      throw err;
    });
  }
  return gsiPromise;
}

export function loadSavedGoogleUser(): GoogleUserProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleUserProfile;
    return parsed && parsed.sub ? parsed : null;
  } catch {
    return null;
  }
}

export function saveGoogleUser(user: GoogleUserProfile | null): void {
  try {
    if (user) {
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_USER_KEY);
      localStorage.removeItem(STORAGE_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadConfiguredClientId(): string {
  const envId =
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';
  if (envId) return envId;
  try {
    return localStorage.getItem(STORAGE_CLIENT_ID_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveManualClientId(clientId: string): void {
  try {
    const clean = clientId.trim();
    if (clean) localStorage.setItem(STORAGE_CLIENT_ID_KEY, clean);
    else localStorage.removeItem(STORAGE_CLIENT_ID_KEY);
  } catch {
    // Ignore
  }
}

export async function fetchRuntimeGoogleClientId(): Promise<string> {
  const local = loadConfiguredClientId();
  if (local) return local;
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return '';
    const data = (await res.json()) as { googleClientId?: string };
    return typeof data.googleClientId === 'string' ? data.googleClientId.trim() : '';
  } catch {
    return '';
  }
}

export function saveAccessToken(token: string, expiresInSeconds = 3600): void {
  try {
    const expiresAt = Date.now() + expiresInSeconds * 1000;
    sessionStorage.setItem(
      STORAGE_TOKEN_KEY,
      JSON.stringify({ token, expiresAt })
    );
  } catch {
    // Ignore
  }
}

export function loadValidAccessToken(): string | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; expiresAt?: number };
    if (!parsed.token || !parsed.expiresAt || Date.now() >= parsed.expiresAt - 30_000) {
      return null;
    }
    return parsed.token;
  } catch {
    return null;
  }
}

export async function requestGoogleSignIn(
  clientId: string,
  options?: { includeYouTubeScope?: boolean }
): Promise<{ user: GoogleUserProfile; accessToken: string }> {
  const oauth2 = await loadGoogleGsi();
  const scope = options?.includeYouTubeScope
    ? 'openid email profile https://www.googleapis.com/auth/youtube.readonly'
    : 'openid email profile';

  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope,
      include_granted_scopes: true,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(resp.error_description || resp.error || 'Google sign-in cancelled')
          );
          return;
        }
        saveAccessToken(resp.access_token, resp.expires_in ?? 3600);
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Google sign-in popup error'));
      },
    });

    client.requestAccessToken({ prompt: 'select_account' });
  });

  const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!userRes.ok) {
    throw new Error('Failed to fetch Google account profile');
  }
  const profile = (await userRes.json()) as {
    sub: string;
    name?: string;
    email?: string;
    picture?: string;
  };

  const user: GoogleUserProfile = {
    sub: profile.sub,
    name: profile.name || profile.email || 'Google User',
    email: profile.email || '',
    picture: profile.picture,
  };
  saveGoogleUser(user);
  return { user, accessToken };
}

export function signOutGoogle(): void {
  const token = loadValidAccessToken();
  if (token && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(token);
    } catch {
      // Ignore
    }
  }
  saveGoogleUser(null);
  try {
    sessionStorage.removeItem(STORAGE_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

export const LIKED_PLAYLIST_ID = '__LIKED__';

async function readGoogleApiError(res: Response, fallback: string): Promise<string> {
  const errBody = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
  };
  return errBody.error?.message || fallback;
}

function mapSnippetToTrack(params: {
  videoId: string;
  title?: string;
  artist?: string;
  thumb?: string;
  durationSeconds?: number;
}): Track {
  const { videoId, title, artist, thumb, durationSeconds = 0 } = params;
  const thumbs = getVideoThumbnailUrls(videoId);
  const resolvedThumb = thumb || thumbs.hq;
  return {
    videoId,
    title: title || `Video (${videoId})`,
    artist: artist?.replace(/\s*-\s*Topic$/, '') || 'YouTube',
    durationSeconds,
    durationText: formatDuration(durationSeconds),
    thumbnailUrl: resolvedThumb,
    artworkUrl: thumbs.maxres,
    videoThumbUrl: resolvedThumb,
    source: 'ytmusic',
  };
}

async function hydrateTrackDurations(
  accessToken: string,
  tracks: Track[]
): Promise<Track[]> {
  if (tracks.length === 0) return tracks;
  const durationMap = new Map<string, number>();

  for (let i = 0; i < tracks.length; i += 50) {
    const ids = tracks
      .slice(i, i + 50)
      .map((t) => t.videoId)
      .join(',');
    try {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(ids)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!res.ok) break;
      const body = (await res.json()) as {
        items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
      };
      for (const item of body.items || []) {
        if (!item.id) continue;
        const secs = parseIsoDurationSeconds(item.contentDetails?.duration);
        if (secs > 0) durationMap.set(item.id, secs);
      }
    } catch {
      break;
    }
  }

  return tracks.map((t) => {
    const secs = durationMap.get(t.videoId);
    if (!secs) return t;
    return {
      ...t,
      durationSeconds: secs,
      durationText: formatDuration(secs),
    };
  });
}

export async function fetchUserYouTubePlaylists(
  accessToken: string
): Promise<YouTubePlaylistSummary[]> {
  const playlists: YouTubePlaylistSummary[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 3; page += 1) {
    const qs = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      mine: 'true',
      maxResults: '50',
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/playlists?${qs.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) {
      throw new Error(
        await readGoogleApiError(
          res,
          'Could not access your YouTube playlists. Grant YouTube read-only access when signing in.'
        )
      );
    }

    const data = (await res.json()) as {
      nextPageToken?: string;
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
        contentDetails?: { itemCount?: number };
        status?: { privacyStatus?: string };
      }>;
    };

    for (const pl of data.items || []) {
      playlists.push({
        id: pl.id,
        title: pl.snippet?.title || 'Untitled Playlist',
        itemCount: pl.contentDetails?.itemCount ?? 0,
        thumbnailUrl:
          pl.snippet?.thumbnails?.high?.url ||
          pl.snippet?.thumbnails?.medium?.url ||
          pl.snippet?.thumbnails?.default?.url,
        author: pl.snippet?.channelTitle || 'Your Library',
        privacyStatus: pl.status?.privacyStatus,
        source: 'google',
      });
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  // Also expose the user's Liked Music & Videos feed at the top if accessible
  try {
    const likedRes = await fetch(
      'https://www.googleapis.com/youtube/v3/videos?part=snippet&myRating=like&maxResults=1',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (likedRes.ok) {
      const likedData = (await likedRes.json()) as {
        pageInfo?: { totalResults?: number };
        items?: Array<{
          snippet?: {
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
              default?: { url?: string };
            };
          };
        }>;
      };
      const firstThumb =
        likedData.items?.[0]?.snippet?.thumbnails?.high?.url ||
        likedData.items?.[0]?.snippet?.thumbnails?.medium?.url ||
        likedData.items?.[0]?.snippet?.thumbnails?.default?.url;
      playlists.unshift({
        id: LIKED_PLAYLIST_ID,
        title: 'Liked Music & Videos',
        itemCount: likedData.pageInfo?.totalResults ?? 0,
        thumbnailUrl: firstThumb,
        author: 'YouTube & YT Music Likes',
        privacyStatus: 'private',
        source: 'google',
        isLikedPlaylist: true,
      });
    }
  } catch {
    // Non-fatal if liked count query fails
  }

  return playlists;
}

export async function fetchYouTubePlaylistTracks(
  accessToken: string,
  playlistId: string
): Promise<Track[]> {
  if (playlistId === LIKED_PLAYLIST_ID) {
    const likedTracks: Track[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 3; page += 1) {
      const qs = new URLSearchParams({
        part: 'snippet,contentDetails',
        myRating: 'like',
        maxResults: '50',
      });
      if (pageToken) qs.set('pageToken', pageToken);

      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?${qs.toString()}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!res.ok) {
        throw new Error(
          await readGoogleApiError(res, 'Failed to load your liked tracks')
        );
      }
      const data = (await res.json()) as {
        nextPageToken?: string;
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            channelTitle?: string;
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
              default?: { url?: string };
            };
          };
          contentDetails?: { duration?: string };
        }>;
      };

      for (const item of data.items || []) {
        if (!item.id) continue;
        likedTracks.push(
          mapSnippetToTrack({
            videoId: item.id,
            title: item.snippet?.title,
            artist: item.snippet?.channelTitle,
            thumb:
              item.snippet?.thumbnails?.high?.url ||
              item.snippet?.thumbnails?.medium?.url ||
              item.snippet?.thumbnails?.default?.url,
            durationSeconds: parseIsoDurationSeconds(item.contentDetails?.duration),
          })
        );
      }

      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }

    return likedTracks;
  }

  const tracks: Track[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 3; page += 1) {
    const qs = new URLSearchParams({
      part: 'snippet,contentDetails',
      playlistId,
      maxResults: '50',
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?${qs.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) {
      throw new Error(
        await readGoogleApiError(
          res,
          'Failed to load tracks from your YouTube playlist'
        )
      );
    }

    const data = (await res.json()) as {
      nextPageToken?: string;
      items?: Array<{
        snippet?: {
          title?: string;
          videoOwnerChannelTitle?: string;
          channelTitle?: string;
          resourceId?: { videoId?: string };
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
        contentDetails?: { videoId?: string };
      }>;
    };

    for (const item of data.items || []) {
      const videoId =
        item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
      if (!videoId) continue;
      const title = item.snippet?.title || `Video (${videoId})`;
      if (title === 'Deleted video' || title === 'Private video') continue;

      tracks.push(
        mapSnippetToTrack({
          videoId,
          title,
          artist: item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle,
          thumb:
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.default?.url,
        })
      );
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return hydrateTrackDurations(accessToken, tracks);
}

export interface AccountYouTubeSeeds {
  videoIds: string[];
  queries: string[];
}

/**
 * Silently gathers personalized seed video IDs and music queries from the user's
 * YouTube account (Music likes prioritized, personal playlists, and subscriptions).
 * Returns empty lists if the user lacks youtube.readonly scope or YouTube Data API isn't enabled.
 */
export async function fetchAccountYouTubeSeeds(
  accessToken: string
): Promise<AccountYouTubeSeeds> {
  const musicVideoIds: string[] = [];
  const otherVideoIds: string[] = [];
  const seedQueries: string[] = [];
  const seenIds = new Set<string>();
  const seenQueries = new Set<string>();

  const pushQuery = (raw?: string) => {
    const clean = raw?.replace(/\s*\((official|music)\s+video\)|\s*\[official.*?\]/gi, '').trim();
    if (!clean || clean.length < 2) return;
    const lower = clean.toLowerCase();
    if (seenQueries.has(lower)) return;
    seenQueries.add(lower);
    seedQueries.push(clean);
  };

  // 1) Liked YouTube / YT Music videos (categoryId "10" = Music prioritized)
  try {
    const res = await fetch(
      'https://www.googleapis.com/youtube/v3/videos?part=id,snippet&myRating=like&maxResults=12',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            channelTitle?: string;
            categoryId?: string;
          };
        }>;
      };
      for (const item of data.items || []) {
        const id = item.id?.trim();
        if (!id || seenIds.has(id)) continue;
        seenIds.add(id);
        const isMusic = item.snippet?.categoryId === '10';
        if (isMusic) {
          musicVideoIds.push(id);
        } else {
          otherVideoIds.push(id);
        }
        const title = item.snippet?.title?.trim();
        const channel = item.snippet?.channelTitle?.replace(/\s*-\s*Topic$/, '').trim();
        if (title) {
          pushQuery(channel && !title.toLowerCase().includes(channel.toLowerCase()) ? `${title} ${channel}` : title);
        }
      }
    }
  } catch {
    // Silent fallback
  }

  // 2) Top personal YouTube playlist tracks (if likes didn't yield many music tracks)
  if (musicVideoIds.length < 4) {
    try {
      const plRes = await fetch(
        'https://www.googleapis.com/youtube/v3/playlists?part=id,snippet&mine=true&maxResults=3',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (plRes.ok) {
        const plData = (await plRes.json()) as {
          items?: Array<{ id?: string }>;
        };
        const firstPlaylistId = plData.items?.find((p) => p.id)?.id;
        if (firstPlaylistId) {
          const itemsRes = await fetch(
            `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
              firstPlaylistId
            )}&maxResults=6`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (itemsRes.ok) {
            const itemsData = (await itemsRes.json()) as {
              items?: Array<{
                snippet?: {
                  title?: string;
                  videoOwnerChannelTitle?: string;
                  resourceId?: { videoId?: string };
                };
                contentDetails?: { videoId?: string };
              }>;
            };
            for (const entry of itemsData.items || []) {
              const id = (
                entry.contentDetails?.videoId || entry.snippet?.resourceId?.videoId
              )?.trim();
              if (!id || seenIds.has(id)) continue;
              seenIds.add(id);
              musicVideoIds.push(id);
              const title = entry.snippet?.title;
              if (title && title !== 'Deleted video' && title !== 'Private video') {
                pushQuery(title);
              }
            }
          }
        }
      }
    } catch {
      // Silent fallback
    }
  }

  // 3) Subscribed channels (adds taste artist/creator context)
  try {
    const subRes = await fetch(
      'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=6',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (subRes.ok) {
      const subData = (await subRes.json()) as {
        items?: Array<{ snippet?: { title?: string } }>;
      };
      for (const item of subData.items || []) {
        pushQuery(item.snippet?.title?.replace(/\s*-\s*Topic$/, ''));
      }
    }
  } catch {
    // Silent fallback
  }

  return {
    videoIds: [...musicVideoIds, ...otherVideoIds].slice(0, 16),
    queries: seedQueries.slice(0, 12),
  };
}

/**
 * Legacy helper returning just liked/account seed video IDs.
 */
export async function fetchLikedSeedVideoIds(
  accessToken: string
): Promise<string[]> {
  const { videoIds } = await fetchAccountYouTubeSeeds(accessToken);
  return videoIds;
}
