import { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  ListMusic,
  Loader2,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  GoogleApiErrorAlert,
  isProjectApiDisabledError,
} from './GoogleApiErrorAlert.js';
import type {
  GoogleUserProfile,
  Track,
  YouTubePlaylistSummary,
} from '../../shared/types.js';
import {
  fetchUserYouTubePlaylists,
  fetchYouTubePlaylistTracks,
  loadValidAccessToken,
  requestGoogleSignIn,
  saveManualClientId,
} from '../utils/googleAuth.js';

interface GoogleAuthModalProps {
  open: boolean;
  user: GoogleUserProfile | null;
  clientId: string;
  onClose: () => void;
  onClientIdChange: (nextClientId: string) => void;
  onSignedIn: (user: GoogleUserProfile) => void;
  onSignOut: () => void;
  onImportPlaylistTracks: (playlistTitle: string, tracks: Track[]) => void;
}

export function GoogleAuthModal({
  open,
  user,
  clientId,
  onClose,
  onClientIdChange,
  onSignedIn,
  onSignOut,
  onImportPlaylistTracks,
}: GoogleAuthModalProps) {
  const [manualId, setManualId] = useState(clientId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [showClientOverride, setShowClientOverride] = useState(false);
  const [syncYouTubeOnSignIn, setSyncYouTubeOnSignIn] = useState(true);

  if (!open) return null;

  const activeOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-app.vercel.app';

  const handleSignIn = async (includeYouTubeScope = false) => {
    const effectiveId = (manualId || clientId).trim();
    if (!effectiveId) {
      setError(
        'Enter your Google OAuth Web Client ID below (or set VITE_GOOGLE_CLIENT_ID / GOOGLE_CLIENT_ID on Vercel).'
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (effectiveId !== clientId) {
        saveManualClientId(effectiveId);
        onClientIdChange(effectiveId);
      }
      const { user: signedInUser, accessToken } = await requestGoogleSignIn(effectiveId, {
        includeYouTubeScope,
      });
      onSignedIn(signedInUser);

      if (includeYouTubeScope) {
        setPlaylistsLoading(true);
        const list = await fetchUserYouTubePlaylists(accessToken);
        setPlaylists(list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed');
    } finally {
      setLoading(false);
      setPlaylistsLoading(false);
    }
  };

  const handleLoadMyPlaylists = async () => {
    setPlaylistsLoading(true);
    setError(null);
    try {
      const existingToken = loadValidAccessToken();
      if (existingToken) {
        try {
          const list = await fetchUserYouTubePlaylists(existingToken);
          setPlaylists(list);
          setPlaylistsLoading(false);
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          // Project-level API disabled errors cannot be fixed by re-prompting OAuth consent
          if (isProjectApiDisabledError(msg)) {
            throw err;
          }
          // Otherwise token likely lacks youtube.readonly scope — re-prompt incrementally
        }
      }
      await handleSignIn(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load YouTube playlists');
      setPlaylistsLoading(false);
    }
  };

  const handlePickPlaylist = async (pl: YouTubePlaylistSummary) => {
    const token = loadValidAccessToken();
    if (!token) {
      await handleSignIn(true);
      return;
    }
    setPlaylistsLoading(true);
    setError(null);
    try {
      const tracks = await fetchYouTubePlaylistTracks(token, pl.id);
      if (tracks.length === 0) {
        setError(`"${pl.title}" has no playable public/unlisted tracks.`);
      } else {
        onImportPlaylistTracks(pl.title, tracks);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import playlist');
    } finally {
      setPlaylistsLoading(false);
    }
  };

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(activeOrigin);
      setCopiedOrigin(true);
      window.setTimeout(() => setCopiedOrigin(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#11111a] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-white text-zinc-900 flex items-center justify-center font-bold text-sm">
              G
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                {user ? 'Google Account' : 'Sign in with Google'}
              </h2>
              <p className="text-[11px] text-zinc-400">
                Keep queues scoped to your Google profile & import your playlists
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {error && <GoogleApiErrorAlert error={error} />}

          {user ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl bg-white/[0.04] border border-white/10 p-3">
                {user.picture ? (
                  <img
                    src={user.picture}
                    alt={user.name}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover ring-1 ring-white/20"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-rose-500/20 text-rose-200 flex items-center justify-center font-bold">
                    {user.name[0]?.toUpperCase() || 'G'}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">
                    {user.name}
                  </div>
                  <div className="text-xs text-zinc-400 truncate">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSignOut();
                    setPlaylists([]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/[0.07] hover:bg-rose-500/20 hover:text-rose-200 px-2.5 py-1.5 text-xs text-zinc-300 transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <ListMusic className="w-4 h-4 text-rose-400" />
                    <span>Your YouTube Playlists</span>
                  </div>
                  <button
                    type="button"
                    disabled={playlistsLoading}
                    onClick={() => void handleLoadMyPlaylists()}
                    className="rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-50 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                  >
                    {playlistsLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : playlists.length > 0 ? (
                      'Refresh'
                    ) : (
                      'Load My Playlists'
                    )}
                  </button>
                </div>

                {playlists.length > 0 ? (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {playlists.map((pl) => (
                      <div
                        key={pl.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] p-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {pl.thumbnailUrl && (
                            <img
                              src={pl.thumbnailUrl}
                              alt=""
                              className="w-9 h-9 rounded object-cover shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-zinc-100 truncate">
                              {pl.title}
                            </div>
                            <div className="text-[11px] text-zinc-400">
                              {pl.itemCount} videos
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handlePickPlaylist(pl)}
                          className="rounded-lg bg-rose-500/20 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:text-white transition shrink-0 cursor-pointer"
                        >
                          Import Queue
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-400">
                    Load playlists from your Google account to import exact tracks into your personal manual queue.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Google OAuth 2.0 Account Sign-In</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Each signed-in Google account gets its own saved personal queues and can optionally import personal YouTube playlists.
                </p>
              </div>

              {(!clientId || showClientOverride) && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>
                      {clientId ? 'Switch Google OAuth Client ID' : 'Google OAuth Client ID Required'}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-100/80 leading-relaxed">
                    Set <code className="text-white">GOOGLE_CLIENT_ID</code> (or{' '}
                    <code className="text-white">VITE_GOOGLE_CLIENT_ID</code>) in Vercel Environment Variables, or paste your Web Client ID below for this browser. Add this Authorized JavaScript Origin in Google Cloud Console:
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] text-zinc-200 border border-white/10">
                      {activeOrigin}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyOrigin()}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-[11px] text-zinc-200 cursor-pointer"
                    >
                      {copiedOrigin ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedOrigin ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={manualId}
                    onChange={(e) => setManualId(e.target.value)}
                    placeholder="123456789-xxxx.apps.googleusercontent.com"
                    className="w-full rounded-lg bg-black/60 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-400/60"
                  />
                </div>
              )}

              {clientId && (
                <button
                  type="button"
                  onClick={() => setShowClientOverride((v) => !v)}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer"
                >
                  {showClientOverride
                    ? 'Hide OAuth Client ID override'
                    : 'Use a different Google Cloud OAuth Client ID'}
                </button>
              )}

              <label className="flex items-start gap-2.5 rounded-xl bg-white/[0.03] border border-white/10 p-3 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncYouTubeOnSignIn}
                  onChange={(e) => setSyncYouTubeOnSignIn(e.target.checked)}
                  className="mt-0.5 accent-rose-500 cursor-pointer"
                />
                <span>
                  <strong className="text-white block">
                    Include YouTube Likes &amp; Playlists
                  </strong>
                  Personalized song suggestions below Recent Searches + import your playlists.
                </span>
              </label>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleSignIn(syncYouTubeOnSignIn)}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 font-semibold py-2.5 text-sm shadow-lg transition cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <span className="font-bold text-base text-rose-600">G</span>
                )}
                <span>Continue with Google</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-xl bg-white/[0.05] hover:bg-white/[0.09] py-2 text-xs font-medium text-zinc-300 transition cursor-pointer"
              >
                Use Without Signing In (Guest Mode)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
