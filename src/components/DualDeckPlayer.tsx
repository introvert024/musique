import { useEffect, useRef, useState } from 'react';
import {
  evaluateCrossfadeGains,
  shouldCrossfadeOnTrigger,
  type CrossfadeSettings,
} from '../../shared/crossfade.js';
import type { MediaViewMode, Track } from '../../shared/types.js';
import {
  describeYTError,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from '../utils/ytApiLoader.js';
import { ArtworkDisplay } from './ArtworkDisplay.js';

export interface DualDeckTarget {
  track: Track;
  itemKey: string;
  trigger: 'manual' | 'auto' | 'instant';
  resumeTime?: number;
}

interface DualDeckPlayerProps {
  target: DualDeckTarget | null;
  active: boolean;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  mediaView: MediaViewMode;
  crossfade: CrossfadeSettings;
  crossfadeSessionPaused: boolean;
  hideControls?: boolean;
  compactArtwork?: boolean;
  pureArtwork?: boolean;
  artworkVariant?: 'cover' | 'video-still';
  onToggleArtworkVariant?: () => void;
  seekRequest?: { seconds: number; nonce: number } | null;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  onCrossfadeStateChange?: (isCrossfading: boolean) => void;
}

type DeckId = 0 | 1;

export function DualDeckPlayer({
  target,
  active,
  isPlaying,
  volume,
  muted,
  mediaView,
  crossfade,
  crossfadeSessionPaused,
  hideControls = false,
  compactArtwork = false,
  pureArtwork = false,
  artworkVariant = 'cover',
  onToggleArtworkVariant,
  seekRequest,
  onTimeUpdate,
  onPlayStateChange,
  onEnded,
  onError,
  onCrossfadeStateChange,
}: DualDeckPlayerProps) {
  const host0Ref = useRef<HTMLDivElement | null>(null);
  const host1Ref = useRef<HTMLDivElement | null>(null);

  const playersRef = useRef<[YTPlayerInstance | null, YTPlayerInstance | null]>([
    null,
    null,
  ]);
  const readyRef = useRef<[boolean, boolean]>([false, false]);
  const loadedKeysRef = useRef<[string | null, string | null]>([null, null]);

  const activeDeckRef = useRef<DeckId>(0);
  const [activeDeck, setActiveDeck] = useState<DeckId>(0);
  const [deckTracks, setDeckTracks] = useState<[Track | null, Track | null]>([
    null,
    null,
  ]);
  const [deckOpacities, setDeckOpacities] = useState<[number, number]>([1, 0]);
  const [isFading, setIsFading] = useState(false);

  const lastTargetKeyRef = useRef<string | null>(null);
  const lastSeekNonceRef = useRef<number>(-1);
  const fadeTimerRef = useRef<number | null>(null);
  const fadeWaitTimerRef = useRef<number | null>(null);
  const pendingFadeStartRef = useRef<{
    oldDeck: DeckId;
    newDeck: DeckId;
    durationMs: number;
  } | null>(null);

  const callbacksRef = useRef({
    onTimeUpdate,
    onPlayStateChange,
    onEnded,
    onError,
    onCrossfadeStateChange,
  });
  callbacksRef.current = {
    onTimeUpdate,
    onPlayStateChange,
    onEnded,
    onError,
    onCrossfadeStateChange,
  };

  const propsRef = useRef({
    target,
    active,
    isPlaying,
    volume,
    muted,
    crossfade,
    crossfadeSessionPaused,
    hideControls,
  });
  propsRef.current = {
    target,
    active,
    isPlaying,
    volume,
    muted,
    crossfade,
    crossfadeSessionPaused,
    hideControls,
  };

  const getEffectiveVolume = () => (propsRef.current.muted ? 0 : propsRef.current.volume);

  const stopFadeTimers = () => {
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (fadeWaitTimerRef.current !== null) {
      window.clearTimeout(fadeWaitTimerRef.current);
      fadeWaitTimerRef.current = null;
    }
    pendingFadeStartRef.current = null;
  };

  const finishCrossfade = (oldDeck: DeckId, newDeck: DeckId) => {
    stopFadeTimers();
    const oldPlayer = playersRef.current[oldDeck];
    const newPlayer = playersRef.current[newDeck];
    try {
      if (oldPlayer && readyRef.current[oldDeck]) {
        oldPlayer.setVolume(0);
        oldPlayer.pauseVideo();
      }
      if (newPlayer && readyRef.current[newDeck]) {
        const eff = getEffectiveVolume();
        if (propsRef.current.muted) newPlayer.mute();
        else newPlayer.unMute();
        newPlayer.setVolume(eff);
      }
    } catch {
      // Ignore cleanup errors
    }
    loadedKeysRef.current[oldDeck] = null;
    setDeckOpacities(newDeck === 0 ? [1, 0] : [0, 1]);
    setIsFading(false);
    callbacksRef.current.onCrossfadeStateChange?.(false);
  };

  const runCrossfadeRamp = (oldDeck: DeckId, newDeck: DeckId, durationMs: number) => {
    stopFadeTimers();
    const startTime = performance.now();

    fadeTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startTime;
      const progress = Math.min(1, Math.max(0, elapsed / durationMs));
      const { outgoing, incoming } = evaluateCrossfadeGains(
        progress,
        propsRef.current.crossfade.curve
      );

      const effVol = getEffectiveVolume();
      const oldPlayer = playersRef.current[oldDeck];
      const newPlayer = playersRef.current[newDeck];

      try {
        if (oldPlayer && readyRef.current[oldDeck]) {
          if (effVol === 0) oldPlayer.mute();
          else {
            oldPlayer.unMute();
            oldPlayer.setVolume(Math.round(outgoing * effVol));
          }
        }
        if (newPlayer && readyRef.current[newDeck]) {
          if (effVol === 0) newPlayer.mute();
          else {
            newPlayer.unMute();
            newPlayer.setVolume(Math.round(incoming * effVol));
          }
        }
      } catch {
        // Ignore transient YT API errors
      }

      setDeckOpacities(newDeck === 0 ? [incoming, outgoing] : [outgoing, incoming]);

      if (progress >= 1) {
        finishCrossfade(oldDeck, newDeck);
      }
    }, 33);
  };

  // Initialize both YouTube player decks once
  useEffect(() => {
    let disposed = false;

    const mountDeck = (deckId: DeckId, host: HTMLDivElement | null) => {
      if (!host) return;
      const mountEl = document.createElement('div');
      mountEl.style.width = '100%';
      mountEl.style.height = '100%';
      host.innerHTML = '';
      host.appendChild(mountEl);

      void loadYouTubeIframeApi()
        .then((YT) => {
          if (disposed) return;

          const player = new YT.Player(mountEl, {
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay: 0,
              controls: propsRef.current.hideControls ? 0 : 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              iv_load_policy: 3,
              origin: window.location.origin,
            },
            events: {
              onReady: (e) => {
                if (disposed) return;
                readyRef.current[deckId] = true;

                const s = propsRef.current;
                if (
                  deckId === activeDeckRef.current &&
                  s.active &&
                  s.target &&
                  loadedKeysRef.current[deckId] !== s.target.itemKey
                ) {
                  loadedKeysRef.current[deckId] = s.target.itemKey;
                  setDeckTracks((prev) => {
                    const next: [Track | null, Track | null] = [...prev] as [
                      Track | null,
                      Track | null,
                    ];
                    next[deckId] = s.target!.track;
                    return next;
                  });
                  e.target.setVolume(s.muted ? 0 : s.volume);
                  if (s.muted) e.target.mute();
                  else e.target.unMute();

                  if (s.isPlaying) {
                    e.target.loadVideoById({
                      videoId: s.target.track.videoId,
                      startSeconds: s.target.resumeTime || 0,
                    });
                  } else {
                    e.target.cueVideoById({
                      videoId: s.target.track.videoId,
                      startSeconds: s.target.resumeTime || 0,
                    });
                  }
                }
              },
              onStateChange: (e) => {
                if (disposed) return;

                // Start crossfade ramp as soon as incoming deck actually starts playing
                const pending = pendingFadeStartRef.current;
                if (pending && pending.newDeck === deckId && e.data === 1) {
                  const { oldDeck, newDeck, durationMs } = pending;
                  pendingFadeStartRef.current = null;
                  runCrossfadeRamp(oldDeck, newDeck, durationMs);
                }

                // Only primary active deck drives transport UI & queue end
                if (!propsRef.current.active || deckId !== activeDeckRef.current) return;

                if (e.data === 1) {
                  callbacksRef.current.onPlayStateChange?.(true);
                } else if (e.data === 2) {
                  callbacksRef.current.onPlayStateChange?.(false);
                } else if (e.data === 0) {
                  callbacksRef.current.onEnded?.();
                }
              },
              onError: (e) => {
                if (disposed) return;
                if (deckId === activeDeckRef.current) {
                  callbacksRef.current.onError?.(describeYTError(e.data));
                }
              },
            },
          });

          playersRef.current[deckId] = player;
        })
        .catch((err) => {
          if (!disposed && deckId === activeDeckRef.current) {
            callbacksRef.current.onError?.(
              err instanceof Error ? err.message : 'Unable to load YouTube player'
            );
          }
        });
    };

    mountDeck(0, host0Ref.current);
    mountDeck(1, host1Ref.current);

    return () => {
      disposed = true;
      stopFadeTimers();
      readyRef.current = [false, false];
      loadedKeysRef.current = [null, null];
      for (const id of [0, 1] as DeckId[]) {
        try {
          playersRef.current[id]?.destroy();
        } catch {
          // Ignore
        }
        playersRef.current[id] = null;
      }
    };
  }, []);

  // Handle track changes, active changes, and dual-deck crossfade orchestration
  useEffect(() => {
    const currDeck = activeDeckRef.current;

    if (!active || !target) {
      stopFadeTimers();
      setIsFading(false);
      callbacksRef.current.onCrossfadeStateChange?.(false);
      for (const id of [0, 1] as DeckId[]) {
        try {
          if (readyRef.current[id]) {
            playersRef.current[id]?.pauseVideo();
          }
        } catch {
          // Ignore
        }
        loadedKeysRef.current[id] = null;
      }
      lastTargetKeyRef.current = null;
      return;
    }

    // Same target item still loaded
    if (lastTargetKeyRef.current === target.itemKey) {
      return;
    }

    const hadPreviousTrack = lastTargetKeyRef.current !== null;
    lastTargetKeyRef.current = target.itemKey;

    const triggerKind = target.trigger === 'instant' ? null : target.trigger;
    const canCrossfade =
      hadPreviousTrack &&
      isPlaying &&
      triggerKind !== null &&
      shouldCrossfadeOnTrigger(crossfade, crossfadeSessionPaused, triggerKind);

    const otherDeck: DeckId = currDeck === 0 ? 1 : 0;

    if (canCrossfade && readyRef.current[otherDeck]) {
      // Finish/halt any previous stale fade before ping-ponging to standby deck
      stopFadeTimers();

      const oldDeck = currDeck;
      const newDeck = otherDeck;
      activeDeckRef.current = newDeck;
      setActiveDeck(newDeck);

      setDeckTracks((prev) => {
        const next: [Track | null, Track | null] = [...prev] as [
          Track | null,
          Track | null,
        ];
        next[newDeck] = target.track;
        return next;
      });
      setDeckOpacities(newDeck === 0 ? [0, 1] : [1, 0]);
      setIsFading(true);
      callbacksRef.current.onCrossfadeStateChange?.(true);

      const newPlayer = playersRef.current[newDeck];
      const durationMs = Math.max(500, crossfade.durationSeconds * 1000);

      try {
        if (newPlayer) {
          if (muted) newPlayer.mute();
          else newPlayer.unMute();
          newPlayer.setVolume(0);
          loadedKeysRef.current[newDeck] = target.itemKey;
          pendingFadeStartRef.current = { oldDeck, newDeck, durationMs };
          newPlayer.loadVideoById({
            videoId: target.track.videoId,
            startSeconds: target.resumeTime || 0,
          });

          // Safety fallback: begin ramp within 1.8s even if YT state event is delayed
          fadeWaitTimerRef.current = window.setTimeout(() => {
            const pending = pendingFadeStartRef.current;
            if (pending && pending.newDeck === newDeck) {
              pendingFadeStartRef.current = null;
              runCrossfadeRamp(pending.oldDeck, pending.newDeck, pending.durationMs);
            }
          }, 1800);
        }
      } catch {
        finishCrossfade(oldDeck, newDeck);
      }
      return;
    }

    // Standard non-crossfaded switch on current active deck
    stopFadeTimers();
    setIsFading(false);
    callbacksRef.current.onCrossfadeStateChange?.(false);

    try {
      if (readyRef.current[otherDeck]) {
        playersRef.current[otherDeck]?.setVolume(0);
        playersRef.current[otherDeck]?.pauseVideo();
      }
    } catch {
      // Ignore
    }
    loadedKeysRef.current[otherDeck] = null;

    setDeckTracks((prev) => {
      const next: [Track | null, Track | null] = [...prev] as [
        Track | null,
        Track | null,
      ];
      next[currDeck] = target.track;
      return next;
    });
    setDeckOpacities(currDeck === 0 ? [1, 0] : [0, 1]);

    const player = playersRef.current[currDeck];
    if (player && readyRef.current[currDeck]) {
      loadedKeysRef.current[currDeck] = target.itemKey;
      try {
        player.setVolume(muted ? 0 : volume);
        if (muted) player.mute();
        else player.unMute();
        if (isPlaying) {
          player.loadVideoById({
            videoId: target.track.videoId,
            startSeconds: target.resumeTime || 0,
          });
        } else {
          player.cueVideoById({
            videoId: target.track.videoId,
            startSeconds: target.resumeTime || 0,
          });
        }
      } catch {
        // Ignore
      }
    }
  }, [
    active,
    target,
    isPlaying,
    crossfade,
    crossfadeSessionPaused,
    muted,
    volume,
  ]);

  // Sync play/pause transitions on active deck (and cancel active fade if paused)
  useEffect(() => {
    if (!active || !target) return;
    const deck = activeDeckRef.current;
    const other: DeckId = deck === 0 ? 1 : 0;
    const player = playersRef.current[deck];
    if (!player || !readyRef.current[deck]) return;
    if (loadedKeysRef.current[deck] !== target.itemKey) return;

    try {
      const ytState = player.getPlayerState();
      if (isPlaying && ytState !== 1 && ytState !== 3) {
        player.playVideo();
      } else if (!isPlaying && (ytState === 1 || ytState === 3)) {
        if (isFading) {
          finishCrossfade(other, deck);
        }
        player.pauseVideo();
      }
    } catch {
      // Ignore
    }
  }, [active, target, isPlaying, isFading]);

  // Sync volume & mute when not actively animating a crossfade
  useEffect(() => {
    if (isFading) return;
    const deck = activeDeckRef.current;
    const player = playersRef.current[deck];
    if (!player || !readyRef.current[deck]) return;
    try {
      player.setVolume(volume);
      if (muted) player.mute();
      else player.unMute();
    } catch {
      // Ignore
    }
  }, [volume, muted, isFading]);

  // Handle explicit seek on active deck
  useEffect(() => {
    if (!active || !seekRequest) return;
    if (seekRequest.nonce === lastSeekNonceRef.current) return;
    lastSeekNonceRef.current = seekRequest.nonce;

    const deck = activeDeckRef.current;
    const other: DeckId = deck === 0 ? 1 : 0;
    if (isFading) {
      finishCrossfade(other, deck);
    }

    const player = playersRef.current[deck];
    if (player && readyRef.current[deck]) {
      try {
        player.seekTo(seekRequest.seconds, true);
      } catch {
        // Ignore
      }
    }
  }, [active, seekRequest, isFading]);

  // Poll active deck progress every 250ms
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      const deck = activeDeckRef.current;
      const player = playersRef.current[deck];
      if (!player || !readyRef.current[deck]) return;
      try {
        const curr = player.getCurrentTime();
        const dur = player.getDuration();
        if (Number.isFinite(curr) && Number.isFinite(dur)) {
          callbacksRef.current.onTimeUpdate?.(curr, dur);
        }
      } catch {
        // Ignore
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [active]);

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      {/* Dual YouTube Video Decks */}
      {([0, 1] as DeckId[]).map((deckId) => {
        const isPrimary = activeDeck === deckId;
        const opacity = mediaView === 'video' ? deckOpacities[deckId] : 0;
        return (
          <div
            key={`video-deck-${deckId}`}
            style={{ opacity }}
            className={`absolute inset-0 transition-opacity duration-75 ${
              mediaView === 'video' && (isPrimary || isFading)
                ? isPrimary
                  ? 'z-10 pointer-events-auto'
                  : 'z-[5] pointer-events-none'
                : 'z-0 pointer-events-none'
            }`}
          >
            <div
              ref={deckId === 0 ? host0Ref : host1Ref}
              className="w-full h-full"
            />
          </div>
        );
      })}

      {/* Dual Picture / Artwork Decks */}
      {mediaView === 'picture' &&
        ([0, 1] as DeckId[]).map((deckId) => {
          const deckTrack = deckTracks[deckId];
          const opacity = deckOpacities[deckId];
          if (!deckTrack || opacity <= 0.005) return null;
          const isPrimary = activeDeck === deckId;
          return (
            <div
              key={`art-deck-${deckId}-${deckTrack.videoId}`}
              style={{ opacity }}
              className={`absolute inset-0 ${
                isPrimary ? 'z-30' : 'z-20 pointer-events-none'
              }`}
            >
              <ArtworkDisplay
                track={deckTrack}
                isPlaying={isPlaying}
                compact={compactArtwork}
                pure={pureArtwork}
                artworkVariant={artworkVariant}
                onToggleArtworkVariant={isPrimary ? onToggleArtworkVariant : undefined}
              />
            </div>
          );
        })}
    </div>
  );
}
