import { useEffect, useRef } from 'react';
import {
  describeYTError,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from '../utils/ytApiLoader.js';

interface YouTubeEmbedProps {
  videoId: string | null;
  active: boolean;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  hideControls?: boolean;
  seekRequest?: { seconds: number; nonce: number } | null;
  resumeTime?: number;
  className?: string;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export function YouTubeEmbed({
  videoId,
  active,
  isPlaying,
  volume,
  muted,
  hideControls = false,
  seekRequest,
  resumeTime = 0,
  className = '',
  onTimeUpdate,
  onPlayStateChange,
  onEnded,
  onError,
}: YouTubeEmbedProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const loadedVideoRef = useRef<string | null>(null);
  const lastSeekNonceRef = useRef<number>(-1);

  // Keep latest callbacks & props in refs so YT listeners never go stale
  const callbacksRef = useRef({
    onTimeUpdate,
    onPlayStateChange,
    onEnded,
    onError,
  });
  callbacksRef.current = { onTimeUpdate, onPlayStateChange, onEnded, onError };

  const stateRef = useRef({ videoId, active, isPlaying, volume, muted, resumeTime });
  stateRef.current = { videoId, active, isPlaying, volume, muted, resumeTime };

  // Initialize YT.Player once
  useEffect(() => {
    let disposed = false;
    const host = containerRef.current;
    if (!host) return;

    const mountTarget = document.createElement('div');
    mountTarget.style.width = '100%';
    mountTarget.style.height = '100%';
    host.innerHTML = '';
    host.appendChild(mountTarget);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (disposed) return;

        const initial = stateRef.current;
        const player = new YT.Player(mountTarget, {
          width: '100%',
          height: '100%',
          videoId: initial.active && initial.videoId ? initial.videoId : undefined,
          playerVars: {
            autoplay: initial.active && initial.isPlaying ? 1 : 0,
            controls: hideControls ? 0 : 1,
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
              readyRef.current = true;
              const s = stateRef.current;
              e.target.setVolume(s.volume);
              if (s.muted) e.target.mute();
              else e.target.unMute();

              if (s.active && s.videoId) {
                loadedVideoRef.current = s.videoId;
                if (s.isPlaying) {
                  e.target.loadVideoById({
                    videoId: s.videoId,
                    startSeconds: s.resumeTime || 0,
                  });
                } else {
                  e.target.cueVideoById({
                    videoId: s.videoId,
                    startSeconds: s.resumeTime || 0,
                  });
                }
              }
            },
            onStateChange: (e) => {
              if (disposed) return;
              // 0 = ENDED, 1 = PLAYING, 2 = PAUSED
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
              callbacksRef.current.onError?.(describeYTError(e.data));
            },
          },
        });

        playerRef.current = player;
      })
      .catch((err) => {
        if (!disposed) {
          callbacksRef.current.onError?.(
            err instanceof Error ? err.message : 'Unable to load YouTube player'
          );
        }
      });

    return () => {
      disposed = true;
      readyRef.current = false;
      loadedVideoRef.current = null;
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore cleanup errors
      }
      playerRef.current = null;
    };
  }, []);

  // Sync active + videoId changes
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;

    if (!active || !videoId) {
      try {
        player.pauseVideo();
      } catch {
        // Ignore
      }
      loadedVideoRef.current = null;
      return;
    }

    if (loadedVideoRef.current !== videoId) {
      loadedVideoRef.current = videoId;
      if (isPlaying) {
        player.loadVideoById({ videoId, startSeconds: resumeTime || 0 });
      } else {
        player.cueVideoById({ videoId, startSeconds: resumeTime || 0 });
      }
    }
  }, [active, videoId, isPlaying, resumeTime]);

  // Sync play/pause transitions when active and video already loaded
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current || !active || !videoId) return;
    if (loadedVideoRef.current !== videoId) return;

    try {
      const ytState = player.getPlayerState();
      if (isPlaying && ytState !== 1 && ytState !== 3) {
        player.playVideo();
      } else if (!isPlaying && ytState === 1) {
        player.pauseVideo();
      }
    } catch {
      // Ignore transient state errors
    }
  }, [active, videoId, isPlaying]);

  // Sync volume & mute
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    try {
      player.setVolume(volume);
      if (muted) player.mute();
      else player.unMute();
    } catch {
      // Ignore
    }
  }, [volume, muted]);

  // Handle explicit seek requests
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current || !active || !seekRequest) return;
    if (seekRequest.nonce === lastSeekNonceRef.current) return;
    lastSeekNonceRef.current = seekRequest.nonce;
    try {
      player.seekTo(seekRequest.seconds, true);
    } catch {
      // Ignore
    }
  }, [active, seekRequest]);

  // Poll progress cleanly while active
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || !readyRef.current) return;
      try {
        const current = player.getCurrentTime();
        const dur = player.getDuration();
        if (Number.isFinite(current) && Number.isFinite(dur)) {
          callbacksRef.current.onTimeUpdate?.(current, dur);
        }
      } catch {
        // Ignore
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [active]);

  return <div ref={containerRef} className={`w-full h-full ${className}`} />;
}
