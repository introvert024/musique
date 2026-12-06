import { useEffect, useRef } from 'react';
import {
  computeNextSeekSweepSeconds,
  evaluateBufferProgress,
  getPrebufferPriorityOrder,
  TARGET_PREBUFFER_SECONDS,
  type PrebufferMode,
} from '../../shared/queuePrebuffer.js';
import type { QueueItem } from '../../shared/types.js';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../utils/ytApiLoader.js';
import type { PreloadStatus } from './DualDeckPlayer.js';

export interface PrebufferTrackEntry {
  state: 'buffering' | 'ready' | 'error';
  bufferedSeconds: number;
  percent?: number;
  mode?: PrebufferMode;
}

export type PrebufferMap = Record<string, PrebufferTrackEntry>;

interface QueuePrebufferWorkerProps {
  enabled: boolean;
  mode?: PrebufferMode;
  items: QueueItem[];
  currentIndex: number;
  standbyPreloadStatus: PreloadStatus | null;
  onStatusMapChange: (map: PrebufferMap) => void;
}

export function QueuePrebufferWorker({
  enabled,
  mode = 'fast-10s',
  items,
  currentIndex,
  standbyPreloadStatus,
  onStatusMapChange,
}: QueuePrebufferWorkerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerReadyRef = useRef(false);

  const statusMapRef = useRef<PrebufferMap>({});
  const activeJobRef = useRef<{
    videoId: string;
    startedAt: number;
    lastSeekAtMs: number;
  } | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const startTimerRef = useRef<number | null>(null);

  const callbackRef = useRef(onStatusMapChange);
  callbackRef.current = onStatusMapChange;

  const latestPropsRef = useRef({
    enabled,
    mode,
    items,
    currentIndex,
    standbyPreloadStatus,
  });
  latestPropsRef.current = {
    enabled,
    mode,
    items,
    currentIndex,
    standbyPreloadStatus,
  };

  const emitMap = () => {
    callbackRef.current({ ...statusMapRef.current });
  };

  const clearPollTimer = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const scheduleNextRef = useRef<() => void>(() => {});

  const finishCurrentAndContinue = (
    videoId: string,
    entry: PrebufferTrackEntry
  ) => {
    clearPollTimer();
    try {
      playerRef.current?.mute();
      playerRef.current?.pauseVideo();
    } catch {
      // Ignore teardown/pause races
    }
    statusMapRef.current = {
      ...statusMapRef.current,
      [videoId]: entry,
    };
    activeJobRef.current = null;
    emitMap();

    if (startTimerRef.current !== null) {
      window.clearTimeout(startTimerRef.current);
    }
    startTimerRef.current = window.setTimeout(() => {
      scheduleNextRef.current();
    }, 220);
  };

  const startBufferingNext = () => {
    const {
      enabled: isEnabled,
      mode: activeMode,
      items: queueItems,
      currentIndex: currIdx,
      standbyPreloadStatus: standby,
    } = latestPropsRef.current;

    if (!isEnabled || !playerReadyRef.current || !playerRef.current) return;
    if (activeJobRef.current) return;

    const priorityIds = getPrebufferPriorityOrder(queueItems, currIdx);
    const nextVideoId = priorityIds.find((id) => {
      if (standby && standby.videoId === id && standby.state === 'buffering') {
        return false;
      }
      const existing = statusMapRef.current[id];
      if (!existing) return true;
      if (existing.state === 'error') return false;
      if (existing.state !== 'ready') return true;
      // Upgrade 10s-buffered entries to full-song when Full Song mode turns ON
      return activeMode === 'full-song' && existing.mode !== 'full-song';
    });

    if (!nextVideoId) return;

    const startedAt = Date.now();
    activeJobRef.current = { videoId: nextVideoId, startedAt, lastSeekAtMs: startedAt };
    statusMapRef.current = {
      ...statusMapRef.current,
      [nextVideoId]: {
        state: 'buffering',
        bufferedSeconds: 0,
        percent: 0,
        mode: activeMode,
      },
    };
    emitMap();

    const player = playerRef.current;
    try {
      player.mute();
      player.setVolume(0);
      player.loadVideoById({ videoId: nextVideoId, startSeconds: 0 });
    } catch {
      finishCurrentAndContinue(nextVideoId, {
        state: 'error',
        bufferedSeconds: 0,
        percent: 0,
        mode: activeMode,
      });
      return;
    }

    clearPollTimer();
    pollTimerRef.current = window.setInterval(() => {
      const job = activeJobRef.current;
      const p = playerRef.current;
      const runMode = latestPropsRef.current.mode;
      if (!job || job.videoId !== nextVideoId || !p || !playerReadyRef.current) {
        clearPollTimer();
        return;
      }

      try {
        p.mute();
        p.setVolume(0);
        const curr = p.getCurrentTime?.() ?? 0;
        const dur = p.getDuration?.() ?? 0;
        const frac = p.getVideoLoadedFraction?.() ?? 0;
        const nowMs = Date.now();
        const elapsedMs = nowMs - job.startedAt;

        const progress = evaluateBufferProgress({
          currentTime: curr,
          duration: dur,
          loadedFraction: frac,
          elapsedMs,
          mode: runMode,
          targetSeconds: TARGET_PREBUFFER_SECONDS,
        });

        // In full-song mashup buffer mode, sweep across unbuffered sections so mid-song ranges preload
        if (!progress.ready && runMode === 'full-song') {
          const hop = computeNextSeekSweepSeconds({
            currentTime: curr,
            duration: dur,
            loadedFraction: frac,
            elapsedSinceSeekMs: nowMs - job.lastSeekAtMs,
          });
          if (hop !== null) {
            job.lastSeekAtMs = nowMs;
            p.seekTo(hop, true);
          }
        }

        const prevEntry = statusMapRef.current[nextVideoId];
        if (
          !prevEntry ||
          prevEntry.bufferedSeconds !== progress.bufferedSeconds ||
          prevEntry.percent !== progress.percent
        ) {
          statusMapRef.current = {
            ...statusMapRef.current,
            [nextVideoId]: {
              state: progress.ready ? 'ready' : 'buffering',
              bufferedSeconds: progress.bufferedSeconds,
              percent: progress.percent,
              mode: runMode,
            },
          };
          emitMap();
        }

        if (progress.ready) {
          finishCurrentAndContinue(nextVideoId, {
            state: 'ready',
            bufferedSeconds: Math.max(progress.bufferedSeconds, 1),
            percent: progress.percent,
            mode: runMode,
          });
        }
      } catch {
        // Wait for next tick
      }
    }, 250);
  };

  scheduleNextRef.current = startBufferingNext;

  // Mount one dedicated offscreen muted pre-buffer player when enabled
  useEffect(() => {
    if (!enabled) {
      clearPollTimer();
      if (startTimerRef.current !== null) {
        window.clearTimeout(startTimerRef.current);
        startTimerRef.current = null;
      }
      activeJobRef.current = null;
      playerReadyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore
      }
      playerRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
      statusMapRef.current = {};
      emitMap();
      return;
    }

    let disposed = false;
    const host = hostRef.current;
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
          width: 240,
          height: 135,
          playerVars: {
            autoplay: 0,
            controls: 0,
            mute: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            iv_load_policy: 3,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (disposed) return;
              playerReadyRef.current = true;
              try {
                e.target.mute();
                e.target.setVolume(0);
              } catch {
                // Ignore
              }
              // Delay slightly so primary playback claims initial bandwidth first
              if (startTimerRef.current !== null) {
                window.clearTimeout(startTimerRef.current);
              }
              startTimerRef.current = window.setTimeout(() => {
                scheduleNextRef.current();
              }, 900);
            },
            onStateChange: (e) => {
              if (disposed) return;
              try {
                e.target.mute();
                e.target.setVolume(0);
              } catch {
                // Ignore
              }
            },
            onError: () => {
              if (disposed) return;
              const job = activeJobRef.current;
              if (job) {
                finishCurrentAndContinue(job.videoId, {
                  state: 'error',
                  bufferedSeconds: 0,
                });
              }
            },
          },
        });

        playerRef.current = player;
      })
      .catch(() => {
        // Non-fatal if YouTube IFrame API fails to load in restricted environment
      });

    return () => {
      disposed = true;
      clearPollTimer();
      if (startTimerRef.current !== null) {
        window.clearTimeout(startTimerRef.current);
        startTimerRef.current = null;
      }
      activeJobRef.current = null;
      playerReadyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore
      }
      playerRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
  }, [enabled]);

  // Prune removed queue tracks, incorporate standby-deck ready status, and advance queue worker
  useEffect(() => {
    if (!enabled) return;

    const validIds = new Set(items.map((item) => item.videoId));
    const nextMap: PrebufferMap = {};
    let changed = false;

    for (const [vid, entry] of Object.entries(statusMapRef.current)) {
      if (validIds.has(vid)) {
        nextMap[vid] = entry;
      } else {
        changed = true;
      }
    }

    if (
      standbyPreloadStatus &&
      validIds.has(standbyPreloadStatus.videoId) &&
      standbyPreloadStatus.state === 'ready'
    ) {
      const prev = nextMap[standbyPreloadStatus.videoId];
      if (!prev || prev.state !== 'ready' || (mode === 'full-song' && prev.mode !== 'full-song')) {
        nextMap[standbyPreloadStatus.videoId] = {
          state: 'ready',
          bufferedSeconds: TARGET_PREBUFFER_SECONDS,
          percent: mode === 'full-song' ? 100 : undefined,
          mode,
        };
        changed = true;
      }
    }

    if (changed) {
      statusMapRef.current = nextMap;
      emitMap();
    }

    if (
      activeJobRef.current &&
      !validIds.has(activeJobRef.current.videoId)
    ) {
      clearPollTimer();
      try {
        playerRef.current?.pauseVideo();
      } catch {
        // Ignore
      }
      activeJobRef.current = null;
    }

    if (playerReadyRef.current && !activeJobRef.current) {
      if (startTimerRef.current !== null) {
        window.clearTimeout(startTimerRef.current);
      }
      startTimerRef.current = window.setTimeout(() => {
        scheduleNextRef.current();
      }, 350);
    }
  }, [enabled, mode, items, currentIndex, standbyPreloadStatus]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="fixed -left-[9999px] top-0 w-60 h-36 opacity-0 pointer-events-none"
    />
  );
}
