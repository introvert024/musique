import { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor } from 'lucide-react';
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
import { ArtworkDisplay } from './ArtworkDisplay.js';
import { YouTubeEmbed } from './YouTubeEmbed.js';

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

  const latestRef = useRef({
    currentTime: localTime,
    isPlaying: localPlaying,
    audioMode: snapshot?.dedicatedAudioMode ?? ('transfer' as DedicatedAudioMode),
  });
  latestRef.current = {
    currentTime: localTime,
    isPlaying: localPlaying,
    audioMode: snapshot?.dedicatedAudioMode ?? 'transfer',
  };

  useEffect(() => {
    document.title = snapshot?.currentTrack
      ? `${snapshot.currentTrack.title} — Musique Dedicated Display`
      : 'Musique Dedicated Display';
  }, [snapshot?.currentTrack]);

  useEffect(() => {
    const bus = new MusiqueSyncBus();
    busRef.current = bus;

    const unsub = bus.subscribe((msg) => {
      if (msg.type === 'STATE_SNAPSHOT') {
        const next = msg.payload;
        setSnapshot((prev) => {
          const trackChanged = prev?.currentTrack?.videoId !== next.currentTrack?.videoId;
          const timeDrift = Math.abs(latestRef.current.currentTime - next.currentTime);
          if (trackChanged || timeDrift > 1.8) {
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
  }, [senderId]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const track = snapshot?.currentTrack ?? null;
  const mediaView: MediaViewMode = snapshot?.mediaView ?? 'video';
  const audioMode: DedicatedAudioMode = snapshot?.dedicatedAudioMode ?? 'transfer';
  const isTransferMode = audioMode === 'transfer';

  return (
    <div
      onDoubleClick={() => void toggleFullscreen()}
      className="relative w-screen h-screen bg-[#050508] text-zinc-100 overflow-hidden select-none"
    >
      {track ? (
        <div className="relative w-full h-full">
          {/* Pure full-bleed YouTube video (controls hidden, zero app UI overlay) */}
          <div
            className={`absolute inset-0 transition-opacity duration-300 ${
              mediaView === 'video' ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
            }`}
          >
            <YouTubeEmbed
              videoId={track.videoId}
              active={isTransferMode || mediaView === 'video'}
              isPlaying={snapshot?.isPlaying ?? false}
              volume={snapshot?.volume ?? 85}
              muted={!isTransferMode || Boolean(snapshot?.muted)}
              hideControls
              seekRequest={seekRequest}
              resumeTime={snapshot?.currentTime ?? 0}
              onTimeUpdate={(curr, dur) => {
                if (isTransferMode) {
                  setLocalTime(curr);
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
                }
              }}
              onEnded={() => {
                if (isTransferMode) {
                  busRef.current?.post({ type: 'CMD_TRACK_ENDED', senderId });
                }
              }}
            />
          </div>

          {/* Pure full-bleed Picture / Artwork Showcase */}
          {mediaView === 'picture' && (
            <div className="absolute inset-0 z-20">
              <ArtworkDisplay
                track={track}
                isPlaying={snapshot?.isPlaying ?? false}
                pure
              />
            </div>
          )}
        </div>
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
    </div>
  );
}
