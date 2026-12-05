import { formatDuration, getVideoThumbnailUrls } from '../../shared/url.js';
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

export async function fetchUserYouTubePlaylists(
  accessToken: string
): Promise<YouTubePlaylistSummary[]> {
  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=25',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(
      errBody.error?.message ||
        'Could not access your YouTube playlists. Grant YouTube read-only access when signing in.'
    );
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
      contentDetails?: { itemCount?: number };
    }>;
  };

  return (data.items || []).map((pl) => ({
    id: pl.id,
    title: pl.snippet?.title || 'Untitled Playlist',
    itemCount: pl.contentDetails?.itemCount ?? 0,
    thumbnailUrl:
      pl.snippet?.thumbnails?.high?.url ||
      pl.snippet?.thumbnails?.medium?.url ||
      pl.snippet?.thumbnails?.default?.url,
  }));
}

export async function fetchYouTubePlaylistTracks(
  accessToken: string,
  playlistId: string
): Promise<Track[]> {
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=50`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    throw new Error('Failed to load tracks from your YouTube playlist');
  }

  const data = (await res.json()) as {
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

  const tracks: Track[] = [];
  for (const item of data.items || []) {
    const videoId =
      item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
    if (!videoId) continue;
    const title = item.snippet?.title || `Video (${videoId})`;
    if (title === 'Deleted video' || title === 'Private video') continue;

    const thumbs = getVideoThumbnailUrls(videoId);
    const thumb =
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      thumbs.hq;

    tracks.push({
      videoId,
      title,
      artist:
        item.snippet?.videoOwnerChannelTitle?.replace(/\s*-\s*Topic$/, '') ||
        item.snippet?.channelTitle ||
        'YouTube',
      durationSeconds: 0,
      durationText: formatDuration(0),
      thumbnailUrl: thumb,
      artworkUrl: thumbs.maxres,
      videoThumbUrl: thumb,
      source: 'ytmusic',
    });
  }
  return tracks;
}
