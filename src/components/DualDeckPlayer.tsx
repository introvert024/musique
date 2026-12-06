import { useEffect, useRef, useState } from 'react';
import {
  evaluateCrossfadeGains,
  shouldCrossfadeOnTrigger,
  type CrossfadeCurve,
  type CrossfadeSettings,
} from '../../shared/crossfade.js';
import {
  evaluateBufferProgress,
  TARGET_PREBUFFER_SECONDS,
} from '../../shared/queuePrebuffer.js';
import type { LyricsResponse, MediaViewMode, Track } from '../../shared/types.js';
import {
  describeYTError,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from '../utils/ytApiLoader.js';
import { ArtworkDisplay } from './ArtworkDisplay.js';
import { LyricsCaptionOverlay, LyricsStageView } from './LyricsPresentation.js';

export interface DualDeckTarget {
  track: Track;
  itemKey: string;
  trigger: 'manual' | 'auto' | 'instant';
  resumeTime?: number;
  fadeDurationSeconds?: number;
  fadeCurve?: CrossfadeCurve;
}

export interface PreloadStatus {
  videoId: string;
  state: 'buffering' | 'ready';
}

interface DualDeckPlayerProps {
  target: DualDeckTarget | null;
  nextTrack?: Track | null;
  nextTrackStartSeconds?: number;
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
  playbackTime?: number;
  playbackDuration?: number;
  captionsEnabled?: boolean;
  lyricsData?: LyricsResponse | null;
  lyricsLoading?: boolean;
  onSeek?: (seconds: number) => void;
  onSwitchMediaView?: (mode: MediaViewMode) => void;
  seekRequest?: { seconds: number; nonce: number } | null;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  onCrossfadeStateChange?: (isCrossfading: boolean) => void;
  onPreloadStatusChange?: (status: PreloadStatus | null) => void;
}

type DeckId = 0 | 1;

export function DualDeckPlayer({
  target,
  nextTrack = null,
  nextTrackStartSeconds = 0,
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
  playbackTime = 0,
  playbackDuration = 0,
  captionsEnabled = true,
  lyricsData = null,
  lyricsLoading = false,
  onSeek,
  onSwitchMediaView,
  seekRequest,
  onTimeUpdate,
  onPlayStateChange,
  onEnded,
  onError,
  onCrossfadeStateChange,
  onPreloadStatusChange,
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

  // Standby deck pre-buffer tracking
  const prebufferRef = useRef<{
    deckId: DeckId;
    videoId: string;
    startSeconds: number;
    status: 'buffering' | 'ready';
    startedAt: number;
  } | null>(null);
  const prebufferScheduleTimerRef = useRef<number | null>(null);
  const prebufferChunkTimerRef = useRef<number | null>(null);
  const prebufferFailSafeRef = useRef<number | null>(null);

  const clearPrebufferTimers = () => {
    if (prebufferScheduleTimerRef.current !== null) {
      window.clearTimeout(prebufferScheduleTimerRef.current);
      prebufferScheduleTimerRef.current = null;
    }
    if (prebufferChunkTimerRef.current !== null) {
      window.clearInterval(prebufferChunkTimerRef.current);
      prebufferChunkTimerRef.current = null;
    }
    if (prebufferFailSafeRef.current !== null) {
      window.clearTimeout(prebufferFailSafeRef.current);
      prebufferFailSafeRef.current = null;
    }
  };

  const callbacksRef = useRef({
    onTimeUpdate,
    onPlayStateChange,
    onEnded,
    onError,
    onCrossfadeStateChange,
    onPreloadStatusChange,
  });
  callbacksRef.current = {
    onTimeUpdate,
    onPlayStateChange,
    onEnded,
    onError,
    onCrossfadeStateChange,
    onPreloadStatusChange,
  };

  const propsRef = useRef({
    target,
    nextTrack,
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
    nextTrack,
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
        propsRef.current.target?.fadeCurve ?? propsRef.current.crossfade.curve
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
                try {
                  const iframe = e.target.getIframe?.();
                  if (iframe) {
                    iframe.setAttribute(
                      'allow',
                      'autoplay; encrypted-media; speaker-selection'
                    );
                  }
                } catch {
                  // Ignore cross-browser iframe attribute errors
                }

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

                // Capture first 10s of upcoming audio/video chunks silently when warming standby deck
                const warm = prebufferRef.current;
                if (
                  warm &&
                  warm.deckId === deckId &&
                  warm.status === 'buffering' &&
                  deckId !== activeDeckRef.current &&
                  e.data === 1
                ) {
                  try {
                    e.target.mute();
                    e.target.setVolume(0);
                  } catch {
                    // Ignore
                  }
                  if (prebufferChunkTimerRef.current !== null) {
                    window.clearInterval(prebufferChunkTimerRef.current);
                  }
                  prebufferChunkTimerRef.current = window.setInterval(() => {
                    const currentWarm = prebufferRef.current;
                    if (
                      !currentWarm ||
                      currentWarm.deckId !== deckId ||
                      currentWarm.videoId !== warm.videoId ||
                      deckId === activeDeckRef.current
                    ) {
                      if (prebufferChunkTimerRef.current !== null) {
                        window.clearInterval(prebufferChunkTimerRef.current);
                        prebufferChunkTimerRef.current = null;
                      }
                      return;
                    }
                    try {
                      e.target.mute();
                      e.target.setVolume(0);
                      const curr = e.target.getCurrentTime?.() ?? 0;
                      const dur = e.target.getDuration?.() ?? 0;
                      const frac = e.target.getVideoLoadedFraction?.() ?? 0;
                      const bufferMode = propsRef.current.crossfade.preloadFullSong
                        ? 'full-song'
                        : 'fast-10s';
                      const progress = evaluateBufferProgress({
                        currentTime: curr,
                        duration: dur,
                        loadedFraction: frac,
                        elapsedMs: Date.now() - currentWarm.startedAt,
                        mode: bufferMode,
                        startSeconds: currentWarm.startSeconds,
                        targetSeconds: TARGET_PREBUFFER_SECONDS,
                        maxWaitMs: bufferMode === 'full-song' ? 30_000 : 7500,
                      });
                      if (!progress.ready) return;

                      e.target.pauseVideo();
                      e.target.seekTo(currentWarm.startSeconds, true);
                    } catch {
                      return;
                    }
                    if (prebufferChunkTimerRef.current !== null) {
                      window.clearInterval(prebufferChunkTimerRef.current);
                      prebufferChunkTimerRef.current = null;
                    }
                    if (prebufferFailSafeRef.current !== null) {
                      window.clearTimeout(prebufferFailSafeRef.current);
                      prebufferFailSafeRef.current = null;
                    }
                    prebufferRef.current = {
                      deckId,
                      videoId: warm.videoId,
                      startSeconds: currentWarm.startSeconds,
                      status: 'ready',
                      startedAt: currentWarm.startedAt,
                    };
                    callbacksRef.current.onPreloadStatusChange?.({
                      videoId: warm.videoId,
                      state: 'ready',
                    });
                  }, 250);
                  return;
                }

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
                if (prebufferRef.current?.deckId === deckId) {
                  clearPrebufferTimers();
                  prebufferRef.current = null;
                  callbacksRef.current.onPreloadStatusChange?.(null);
                  return;
                }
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
      clearPrebufferTimers();
      readyRef.current = [false, false];
      loadedKeysRef.current = [null, null];
      prebufferRef.current = null;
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
      clearPrebufferTimers();
      prebufferRef.current = null;
      callbacksRef.current.onPreloadStatusChange?.(null);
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
      // Keep current track artwork displayed in Picture / Lyrics mode even when local video playback is inactive
      if (target?.track) {
        setDeckTracks(currDeck === 0 ? [target.track, null] : [null, target.track]);
        setDeckOpacities(currDeck === 0 ? [1, 0] : [0, 1]);
      } else {
        setDeckTracks([null, null]);
      }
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
      shouldCrossfadeOnTrigger(
        crossfade,
        crossfadeSessionPaused,
        triggerKind,
        target.fadeDurationSeconds
      );

    const targetStartSeconds = Math.max(0, target.resumeTime || 0);
    const otherDeck: DeckId = currDeck === 0 ? 1 : 0;
    const prebufferedMatch =
      prebufferRef.current &&
      prebufferRef.current.deckId === otherDeck &&
      prebufferRef.current.videoId === target.track.videoId &&
      prebufferRef.current.status === 'ready' &&
      Math.abs(prebufferRef.current.startSeconds - targetStartSeconds) < 1;

    // Cancel any ongoing standby pre-buffering since we are switching decks now
    clearPrebufferTimers();
    prebufferRef.current = null;
    callbacksRef.current.onPreloadStatusChange?.(null);

    if (canCrossfade && readyRef.current[otherDeck]) {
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
      const effectiveFadeSec = target.fadeDurationSeconds ?? crossfade.durationSeconds;
      const durationMs = Math.max(300, effectiveFadeSec * 1000);

      try {
        if (newPlayer) {
          if (muted) newPlayer.mute();
          else newPlayer.unMute();
          newPlayer.setVolume(0);
          loadedKeysRef.current[newDeck] = target.itemKey;
          pendingFadeStartRef.current = { oldDeck, newDeck, durationMs };

          if (prebufferedMatch) {
            const curT = newPlayer.getCurrentTime?.() || 0;
            if (Math.abs(curT - targetStartSeconds) > 0.35) {
              newPlayer.seekTo(targetStartSeconds, true);
            }
            newPlayer.playVideo();
          } else {
            newPlayer.loadVideoById({
              videoId: target.track.videoId,
              startSeconds: targetStartSeconds,
            });
          }

          // Safety fallback if YT state event is delayed
          fadeWaitTimerRef.current = window.setTimeout(() => {
            const pending = pendingFadeStartRef.current;
            if (pending && pending.newDeck === newDeck) {
              pendingFadeStartRef.current = null;
              runCrossfadeRamp(pending.oldDeck, pending.newDeck, pending.durationMs);
            }
          }, prebufferedMatch ? 650 : 1800);
        }
      } catch {
        finishCrossfade(oldDeck, newDeck);
      }
      return;
    }

    // Fast gapless handoff when standby deck already pre-buffered this track (even with crossfade off)
    if (prebufferedMatch && isPlaying && readyRef.current[otherDeck]) {
      stopFadeTimers();
      setIsFading(false);
      callbacksRef.current.onCrossfadeStateChange?.(false);

      const oldPlayer = playersRef.current[currDeck];
      const newPlayer = playersRef.current[otherDeck];
      try {
        if (readyRef.current[currDeck] && oldPlayer) {
          oldPlayer.setVolume(0);
          oldPlayer.pauseVideo();
        }
      } catch {
        // Ignore
      }
      loadedKeysRef.current[currDeck] = null;

      activeDeckRef.current = otherDeck;
      setActiveDeck(otherDeck);
      setDeckTracks((prev) => {
        const next: [Track | null, Track | null] = [...prev] as [
          Track | null,
          Track | null,
        ];
        next[otherDeck] = target.track;
        return next;
      });
      setDeckOpacities(otherDeck === 0 ? [1, 0] : [0, 1]);

      if (newPlayer) {
        loadedKeysRef.current[otherDeck] = target.itemKey;
        try {
          if (muted) newPlayer.mute();
          else newPlayer.unMute();
          newPlayer.setVolume(volume);
          const curT = newPlayer.getCurrentTime?.() || 0;
          if (Math.abs(curT - targetStartSeconds) > 0.35) {
            newPlayer.seekTo(targetStartSeconds, true);
          }
          newPlayer.playVideo();
        } catch {
          // Ignore
        }
      }
      return;
    }

    // Standard switch on current active deck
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

  // Pre-buffer next upcoming track's chunks silently on standby deck
  useEffect(() => {
    clearPrebufferTimers();

    if (
      !active ||
      !isPlaying ||
      isFading ||
      !crossfade.preloadNextTrack ||
      !target ||
      !nextTrack ||
      nextTrack.videoId === target.track.videoId
    ) {
      if (!isFading && prebufferRef.current) {
        if (!nextTrack || prebufferRef.current.videoId !== nextTrack.videoId) {
          prebufferRef.current = null;
          callbacksRef.current.onPreloadStatusChange?.(null);
        }
      }
      return;
    }

    const standbyDeck: DeckId = activeDeck === 0 ? 1 : 0;
    const desiredStartSeconds = Math.max(0, nextTrackStartSeconds || 0);
    const existing = prebufferRef.current;
    if (
      existing &&
      existing.deckId === standbyDeck &&
      existing.videoId === nextTrack.videoId &&
      Math.abs(existing.startSeconds - desiredStartSeconds) < 1
    ) {
      return;
    }

    // Delay briefly so active track claims initial bandwidth first
    prebufferScheduleTimerRef.current = window.setTimeout(() => {
      if (
        !propsRef.current.active ||
        !propsRef.current.isPlaying ||
        !readyRef.current[standbyDeck]
      ) {
        return;
      }

      const standbyPlayer = playersRef.current[standbyDeck];
      if (!standbyPlayer) return;

      prebufferRef.current = {
        deckId: standbyDeck,
        videoId: nextTrack.videoId,
        startSeconds: desiredStartSeconds,
        status: 'buffering',
        startedAt: Date.now(),
      };
      callbacksRef.current.onPreloadStatusChange?.({
        videoId: nextTrack.videoId,
        state: 'buffering',
      });

      setDeckTracks((prev) => {
        const next: [Track | null, Track | null] = [...prev] as [
          Track | null,
          Track | null,
        ];
        next[standbyDeck] = nextTrack;
        return next;
      });

      try {
        standbyPlayer.mute();
        standbyPlayer.setVolume(0);
        standbyPlayer.loadVideoById({
          videoId: nextTrack.videoId,
          startSeconds: desiredStartSeconds,
        });

        // Failsafe if standby pre-buffer takes longer
        const failSafeTimeoutMs = propsRef.current.crossfade.preloadFullSong
          ? 34_000
          : 8500;
        prebufferFailSafeRef.current = window.setTimeout(() => {
          const cur = prebufferRef.current;
          if (cur && cur.deckId === standbyDeck && cur.status === 'buffering') {
            if (prebufferChunkTimerRef.current !== null) {
              window.clearInterval(prebufferChunkTimerRef.current);
              prebufferChunkTimerRef.current = null;
            }
            try {
              standbyPlayer.mute();
              standbyPlayer.pauseVideo();
              standbyPlayer.seekTo(cur.startSeconds, true);
            } catch {
              // Ignore
            }
            prebufferRef.current = {
              deckId: standbyDeck,
              videoId: cur.videoId,
              startSeconds: cur.startSeconds,
              status: 'ready',
              startedAt: cur.startedAt,
            };
            callbacksRef.current.onPreloadStatusChange?.({
              videoId: cur.videoId,
              state: 'ready',
            });
          }
        }, failSafeTimeoutMs);
      } catch {
        prebufferRef.current = null;
        callbacksRef.current.onPreloadStatusChange?.(null);
      }
    }, 1500);

    return () => {
      if (prebufferScheduleTimerRef.current !== null) {
        window.clearTimeout(prebufferScheduleTimerRef.current);
        prebufferScheduleTimerRef.current = null;
      }
    };
  }, [
    active,
    isPlaying,
    isFading,
    activeDeck,
    target?.track.videoId,
    nextTrack?.videoId,
    nextTrackStartSeconds,
    crossfade.preloadNextTrack,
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
          const isPrimary = activeDeck === deckId;
          const deckTrack =
            deckTracks[deckId] ?? (!active && isPrimary ? target?.track ?? null : null);
          const opacity = !active && isPrimary && !isFading ? 1 : deckOpacities[deckId];
          if (!deckTrack || opacity <= 0.005) return null;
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

      {/* Synchronized Kinetic Lyrics Presentation Mode */}
      {mediaView === 'lyrics' && target?.track && (
        <div className="absolute inset-0 z-30">
          <LyricsStageView
            track={deckTracks[activeDeck] ?? target.track}
            lyrics={lyricsData}
            loading={lyricsLoading}
            currentTime={playbackTime}
            duration={playbackDuration}
            isPlaying={isPlaying}
            compact={compactArtwork}
            pure={pureArtwork}
            onSeek={onSeek}
            onSwitchMediaView={onSwitchMediaView}
          />
        </div>
      )}

      {/* Default YouTube Caption / Lyric Overlay over Video or Picture */}
      {captionsEnabled &&
        mediaView !== 'lyrics' &&
        target?.track &&
        lyricsData &&
        lyricsData.lines.length > 0 && (
          <LyricsCaptionOverlay
            lyrics={lyricsData}
            currentTime={playbackTime}
            duration={playbackDuration || target.track.durationSeconds}
            compact={compactArtwork}
            pure={pureArtwork}
          />
        )}
    </div>
  );
}
