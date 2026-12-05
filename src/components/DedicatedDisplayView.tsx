import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDuration } from '../../shared/url.js';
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
  const [localDuration, setLocalDuration] = useState<number>(snapshot?.duration ?? 0);
  const [localPlaying, setLocalPlaying] = useState<boolean>(snapshot?.isPlaying ?? false);
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(
    null
  );
  const [artworkVariant, setArtworkVariant] = useState<'cover' | 'video-still'>('cover');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHud, setShowHud] = useState(true);
  const [playerError, setPlayerError] = useState<string | null>(null);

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
        setPlayerError(null);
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
        if (next.duration > 0) setLocalDuration(next.duration);
      } else if (msg.type === 'MAIN_TIME_UPDATE') {
        if (latestRef.current.audioMode === 'keep-main') {
          setLocalTime(msg.currentTime);
          if (msg.duration > 0) setLocalDuration(msg.duration);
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

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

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

  const progressPct =
    localDuration > 0 ? Math.min(100, Math.max(0, (localTime / localDuration) * 100)) : 0;

  return (
    <div
      className="relative w-screen h-screen bg-[#050508] text-zinc-100 overflow-hidden select-none"
      onMouseMove={() => setShowHud(true)}
    >
      {/* Active media canvas */}
      {track ? (
        <div className="relative w-full h-full">
          {/* YouTube player (kept mounted for transfer playback or visual mirror) */}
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
              seekRequest={seekRequest}
              resumeTime={snapshot?.currentTime ?? 0}
              onTimeUpdate={(curr, dur) => {
                if (isTransferMode) {
                  setLocalTime(curr);
                  if (dur > 0) setLocalDuration(dur);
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
              onError={(msg) => setPlayerError(msg)}
            />
          </div>

          {/* Picture / Artwork Showcase */}
          {mediaView === 'picture' && (
            <div className="absolute inset-0 z-20">
              <ArtworkDisplay
                track={track}
                isPlaying={snapshot?.isPlaying ?? false}
                artworkVariant={artworkVariant}
                onToggleArtworkVariant={() =>
                  setArtworkVariant((v) => (v === 'cover' ? 'video-still' : 'cover'))
                }
              />
            </div>
          )}

          {playerError && mediaView === 'video' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 backdrop-blur-md p-6">
              <div className="max-w-md rounded-2xl border border-rose-500/30 bg-zinc-900/90 p-6 text-center">
                <p className="font-display text-lg font-semibold text-white">
                  Embedded Video Unavailable
                </p>
                <p className="text-sm text-zinc-400 mt-1">{playerError}</p>
                <button
                  type="button"
                  onClick={() =>
                    busRef.current?.post({
                      type: 'CMD_TOGGLE_MEDIA_VIEW',
                      senderId,
                      mode: 'picture',
                    })
                  }
                  className="mt-4 rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-sm font-medium text-white transition cursor-pointer"
                >
                  Switch to Picture Display
                </button>
              </div>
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
            Waiting for a track from your main Musique window. Add songs to your personal queue in the main app and playback will appear here.
          </p>
        </div>
      )}

      {/* Top Display Status Bar */}
      <div
        className={`absolute top-0 inset-x-0 z-40 flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent transition-opacity duration-300 ${
          showHud ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-400/30 px-2.5 py-1 text-xs font-medium text-rose-200 backdrop-blur-md">
            <Monitor className="w-3.5 h-3.5" />
            Dedicated Display
          </span>
          {track && (
            <div className="truncate text-xs text-zinc-300">
              <span className="font-semibold text-white">{track.title}</span>
              <span className="text-zinc-400"> — {track.artist}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Audio Routing Mode */}
          <button
            type="button"
            onClick={() =>
              busRef.current?.post({
                type: 'CMD_SET_AUDIO_MODE',
                senderId,
                mode: isTransferMode ? 'keep-main' : 'transfer',
              })
            }
            title="Switch whether audio plays from this display or stays on the main window"
            className="inline-flex items-center gap-1.5 rounded-lg bg-black/60 hover:bg-black/80 border border-white/15 px-2.5 py-1.5 text-xs text-zinc-200 backdrop-blur-md transition cursor-pointer"
          >
            {isTransferMode ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Audio Here</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                <span>Audio in Main App</span>
              </>
            )}
          </button>

          {/* Toggle Video / Picture */}
          <button
            type="button"
            onClick={() =>
              busRef.current?.post({
                type: 'CMD_TOGGLE_MEDIA_VIEW',
                senderId,
                mode: mediaView === 'video' ? 'picture' : 'video',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-black/60 hover:bg-black/80 border border-white/15 px-2.5 py-1.5 text-xs text-zinc-200 backdrop-blur-md transition cursor-pointer"
          >
            {mediaView === 'video' ? (
              <>
                <ImageIcon className="w-3.5 h-3.5 text-rose-400" />
                <span>Show Picture</span>
              </>
            ) : (
              <>
                <Film className="w-3.5 h-3.5 text-rose-400" />
                <span>Show Video</span>
              </>
            )}
          </button>

          {/* Hide HUD / Fullscreen */}
          <button
            type="button"
            onClick={() => setShowHud((s) => !s)}
            className="rounded-lg bg-black/60 hover:bg-black/80 border border-white/15 px-2.5 py-1.5 text-xs text-zinc-300 backdrop-blur-md transition cursor-pointer"
          >
            Hide UI
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="rounded-lg bg-black/60 hover:bg-black/80 border border-white/15 p-1.5 text-zinc-200 backdrop-blur-md transition cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Bottom Transport Controls */}
      {track && (
        <div
          className={`absolute bottom-0 inset-x-0 z-40 px-6 pb-5 pt-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-300 ${
            showHud ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Progress */}
          <div className="flex items-center gap-3 text-xs text-zinc-300 mb-3">
            <span className="tabular-nums w-10 text-right">
              {formatDuration(isTransferMode ? localTime : snapshot?.currentTime ?? 0)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(localDuration || snapshot?.duration || 100, 1)}
              value={isTransferMode ? localTime : snapshot?.currentTime ?? 0}
              onChange={(e) => {
                const sec = Number(e.target.value);
                setSeekRequest({ seconds: sec, nonce: Date.now() });
                setLocalTime(sec);
                busRef.current?.post({ type: 'CMD_SEEK', senderId, seconds: sec });
              }}
              aria-label="Seek track"
              className="flex-1 accent-rose-500 h-1.5 bg-white/20 rounded-full cursor-pointer"
              style={{
                background: `linear-gradient(to right, #f43f5e ${progressPct}%, rgba(255,255,255,0.18) ${progressPct}%)`,
              }}
            />
            <span className="tabular-nums w-10">
              {formatDuration(localDuration || snapshot?.duration || track.durationSeconds)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <div className="text-xs text-zinc-400">
              Queue position {(snapshot?.currentIndex ?? 0) + 1} of{' '}
              {snapshot?.queueLength ?? 1} (Personal Queue)
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => busRef.current?.post({ type: 'CMD_PREV', senderId })}
                aria-label="Previous track"
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => busRef.current?.post({ type: 'CMD_PLAY_PAUSE', senderId })}
                aria-label={snapshot?.isPlaying ? 'Pause' : 'Play'}
                className="p-3 rounded-full bg-rose-500 hover:bg-rose-400 text-white shadow-lg transition cursor-pointer"
              >
                {snapshot?.isPlaying ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 translate-x-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => busRef.current?.post({ type: 'CMD_NEXT', senderId })}
                aria-label="Next track"
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="w-32 hidden sm:block" />
          </div>
        </div>
      )}
    </div>
  );
}
