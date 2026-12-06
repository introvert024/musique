import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Monitor } from 'lucide-react';
import { DEFAULT_CROSSFADE_SETTINGS } from '../../shared/crossfade.js';
import type {
  DedicatedAudioMode,
  MediaViewMode,
  SyncPlaybackSnapshot,
} from '../../shared/types.js';
import {
  MusiqueSyncBus,
  createSyncSenderId,
  loadSyncSnapshot,
} from '../utils/sync.js';
import { useTrackLyrics } from '../hooks/useTrackLyrics.js';
import { DualDeckPlayer, type DualDeckTarget } from './DualDeckPlayer.js';
import { PublicQueueOverlay } from './PublicQueueOverlay.js';
import { QrCornerOverlay } from './QrCodeVisual.js';

export function DedicatedDisplayView() {
  const senderId = useMemo(() => createSyncSenderId(), []);
  const busRef = useRef<MusiqueSyncBus | null>(null);

  const [snapshot, setSnapshot] = useState<SyncPlaybackSnapshot | null>(() =>
    loadSyncSnapshot()
  );
  const [localTime, setLocalTime] = useState<number>(snapshot?.currentTime ?? 0);
  const [localPlaying, setLocalPlaying] = useState<boolean>(snapshot?.isPlaying ?? false);
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(
    null
  );
  const [trackNonce, setTrackNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nudgeFullscreenBtn, setNudgeFullscreenBtn] = useState(false);
  const resumeTimeRef = useRef<number>(snapshot?.currentTime ?? 0);

  const latestRef = useRef({
    currentTime: localTime,
    isPlaying: localPlaying,
    audioMode: snapshot?.dedicatedAudioMode ?? ('keep-main' as DedicatedAudioMode),
  });
  latestRef.current = {
    currentTime: localTime,
    isPlaying: localPlaying,
    audioMode: snapshot?.dedicatedAudioMode ?? 'keep-main',
  };

  useEffect(() => {
    document.title = snapshot?.currentTrack
      ? `${snapshot.currentTrack.title} — Musique Dedicated Display`
      : 'Musique Dedicated Display';
  }, [snapshot?.currentTrack]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser requires direct click inside this window; briefly reveal the corner fullscreen button
      setNudgeFullscreenBtn(true);
      window.setTimeout(() => setNudgeFullscreenBtn(false), 2500);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'f') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  useEffect(() => {
    const bus = new MusiqueSyncBus();
    busRef.current = bus;

    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'STATE_SNAPSHOT') {
        const next = msg.payload;
        setSnapshot((prev) => {
          const trackChanged =
            prev?.currentTrack?.queueItemId !== next.currentTrack?.queueItemId ||
            prev?.currentTrack?.videoId !== next.currentTrack?.videoId;
          const timeDrift = Math.abs(latestRef.current.currentTime - next.currentTime);
          if (trackChanged) {
            resumeTimeRef.current = next.currentTime;
            setLocalTime(next.currentTime);
            setTrackNonce((n) => n + 1);
          } else if (timeDrift > 1.8) {
            setSeekRequest({ seconds: next.currentTime, nonce: Date.now() });
            setLocalTime(next.currentTime);
          }
          return next;
        });
        setLocalPlaying(next.isPlaying);
      } else if (msg.type === 'MAIN_TIME_UPDATE') {
        if (latestRef.current.audioMode === 'keep-main') {
          setLocalTime(msg.currentTime);
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  currentTime: msg.currentTime,
                  duration: msg.duration > 0 ? msg.duration : prev.duration,
                  isPlaying: msg.isPlaying,
                }
              : prev
          );
          if (Math.abs(latestRef.current.currentTime - msg.currentTime) > 1.8) {
            setSeekRequest({ seconds: msg.currentTime, nonce: Date.now() });
          }
        }
      } else if (msg.type === 'CMD_SEEK') {
        setSeekRequest({ seconds: msg.seconds, nonce: Date.now() });
        setLocalTime(msg.seconds);
      } else if (msg.type === 'CMD_TOGGLE_FULLSCREEN') {
        void toggleFullscreen();
      }
    });

    bus.post({ type: 'DEDICATED_READY', senderId });
    bus.post({ type: 'REQUEST_STATE', senderId });

    const handleBeforeUnload = () => {
      bus.post({
        type: 'DEDICATED_CLOSED',
        senderId,
        lastTime: latestRef.current.currentTime,
        wasPlaying: latestRef.current.isPlaying,
      });
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      handleBeforeUnload();
      unsub();
      bus.close();
    };
  }, [senderId, toggleFullscreen]);

  const track = snapshot?.currentTrack ?? null;
  const mediaView: MediaViewMode = snapshot?.mediaView ?? 'video';
  const captionsEnabled = snapshot?.captionsEnabled ?? true;
  const audioMode: DedicatedAudioMode = snapshot?.dedicatedAudioMode ?? 'keep-main';
  const isTransferMode = audioMode === 'transfer';
  const { lyrics: lyricsData, loading: lyricsLoading } = useTrackLyrics(track);

  const deckTarget: DualDeckTarget | null = useMemo(() => {
    if (!track) return null;
    return {
      track,
      itemKey: `${track.queueItemId}-${trackNonce}`,
      trigger: 'manual',
      resumeTime: resumeTimeRef.current,
    };
  }, [track, trackNonce]);

  return (
    <div
      onDoubleClick={() => void toggleFullscreen()}
      className="group relative w-screen h-screen bg-[#050508] text-zinc-100 overflow-hidden select-none"
    >
      {deckTarget ? (
        <DualDeckPlayer
          target={deckTarget}
          nextTrack={snapshot?.nextTrack ?? null}
          active={isTransferMode || mediaView === 'video'}
          isPlaying={snapshot?.isPlaying ?? false}
          volume={snapshot?.volume ?? 85}
          muted={!isTransferMode || Boolean(snapshot?.muted)}
          mediaView={mediaView}
          captionsEnabled={captionsEnabled}
          lyricsData={lyricsData}
          lyricsLoading={lyricsLoading}
          playbackTime={localTime}
          playbackDuration={snapshot?.duration ?? track?.durationSeconds ?? 0}
          crossfade={snapshot?.crossfade ?? DEFAULT_CROSSFADE_SETTINGS}
          crossfadeSessionPaused={Boolean(snapshot?.crossfadeSessionPaused)}
          hideControls
          pureArtwork
          seekRequest={seekRequest}
          onTimeUpdate={(curr, dur) => {
            setLocalTime(curr);
            if (isTransferMode) {
              busRef.current?.post({
                type: 'DEDICATED_TIME_UPDATE',
                senderId,
                currentTime: curr,
                duration: dur,
                isPlaying: latestRef.current.isPlaying,
              });
            }
          }}
          onPlayStateChange={(playing) => {
            if (isTransferMode) {
              setLocalPlaying(playing);
              if (playing) {
                busRef.current?.post({ type: 'DEDICATED_PLAYING', senderId });
              }
            }
          }}
          onEnded={() => {
            if (isTransferMode) {
              busRef.current?.post({ type: 'CMD_TRACK_ENDED', senderId });
            }
          }}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center text-center p-8 bg-[radial-gradient(circle_at_top,#2a1020_0%,#050508_65%)]">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mb-4">
            <Monitor className="w-8 h-8 text-rose-400" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            Musique Dedicated Display
          </h1>
          <p className="text-sm text-zinc-400 mt-2 max-w-md">
            Waiting for a track from your main Musique window.
          </p>
        </div>
      )}

      {/* Synced Audience Overlays for Dedicated Display */}
      {snapshot?.qrOverlayVisible && snapshot.qrOverlayLayout === 'fullscreen' ? (
        <div className="absolute inset-0 z-40">
          <QrCornerOverlay
            joinUrl={snapshot.qrJoinUrl || ''}
            layout="fullscreen"
            addedCount={snapshot.remoteAddedCount ?? 0}
            onClose={() =>
              busRef.current?.post({
                type: 'CMD_TOGGLE_QR',
                senderId,
                visible: false,
              })
            }
          />
        </div>
      ) : (
        (snapshot?.qrOverlayVisible || snapshot?.queueOverlayVisible) && (
          <div className="absolute bottom-5 right-5 z-40 flex items-end justify-end gap-3">
            {snapshot?.qrOverlayVisible && (
              <QrCornerOverlay
                joinUrl={snapshot.qrJoinUrl || ''}
                layout="corner"
                addedCount={snapshot.remoteAddedCount ?? 0}
                onClose={() =>
                  busRef.current?.post({
                    type: 'CMD_TOGGLE_QR',
                    senderId,
                    visible: false,
                  })
                }
              />
            )}

            {snapshot?.queueOverlayVisible && (
              <PublicQueueOverlay
                items={snapshot.upcomingQueue ?? []}
                totalUpcoming={
                  snapshot.upcomingTotalCount ?? snapshot.upcomingQueue?.length ?? 0
                }
                repeatMode={snapshot.repeatMode}
                onClose={() =>
                  busRef.current?.post({
                    type: 'CMD_TOGGLE_QUEUE_OVERLAY',
                    senderId,
                    visible: false,
                  })
                }
              />
            )}
          </div>
        )
      )}

      {/* Top-right Dedicated Display controls: Fullscreen */}
      <div
        className={`absolute top-3 right-3 z-50 flex items-center gap-1.5 transition-opacity duration-200 ${
          nudgeFullscreenBtn
            ? 'opacity-100'
            : 'opacity-75 hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
          aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          className={`rounded-lg bg-black/60 hover:bg-black/80 border border-white/15 p-2 text-zinc-200 backdrop-blur-md transition cursor-pointer ${
            nudgeFullscreenBtn ? 'ring-2 ring-rose-400' : ''
          }`}
        >
          {isFullscreen ? (
            <Minimize2 className="w-4 h-4" />
          ) : (
            <Maximize2 className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
}
