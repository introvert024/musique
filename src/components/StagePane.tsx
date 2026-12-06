import type { RefObject } from 'react';
import {
  ArrowLeftRight,
  AudioWaveform,
  ExternalLink,
  Film,
  Headphones,
  Image as ImageIcon,
  Layers,
  ListMusic,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  QrCode,
  Repeat,
  Repeat1,
  RotateCcw,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CrossfadeSettings } from '../../shared/crossfade.js';
import { formatDuration } from '../../shared/url.js';
import type {
  DedicatedAudioMode,
  DisplayTarget,
  MediaViewMode,
  QrOverlayLayout,
  QueueItem,
  RemoteQueuePreviewItem,
  RepeatMode,
} from '../../shared/types.js';
import { PublicQueueOverlay } from './PublicQueueOverlay.js';
import { QrCornerOverlay } from './QrCodeVisual.js';

interface StagePaneProps {
  currentTrack: QueueItem | null;
  currentIndex: number;
  queueLength: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  mediaView: MediaViewMode;
  captionsEnabled: boolean;
  hasLyrics: boolean;
  lyricsSynced?: boolean;
  lyricsLoading?: boolean;
  displayTarget: DisplayTarget;
  dedicatedAudioMode: DedicatedAudioMode;
  repeatMode: RepeatMode;
  queueEnded: boolean;
  playerError: string | null;
  supportsDocumentPip: boolean;
  crossfade: CrossfadeSettings;
  crossfadeSessionPaused: boolean;
  isCrossfading: boolean;
  isExternalFullscreen?: boolean;
  qrOverlayVisible?: boolean;
  qrOverlayLayout?: QrOverlayLayout;
  qrJoinUrl?: string;
  remoteAddedCount?: number;
  queueOverlayVisible?: boolean;
  upcomingQueue?: RemoteQueuePreviewItem[];
  upcomingTotalCount?: number;
  stageSlotRef: RefObject<HTMLDivElement | null>;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  cueVolume?: number;
  cueMuted?: boolean;
  auxDeviceLabel?: string;
  cueDeviceLabel?: string;
  onCueVolumeChange?: (volume: number) => void;
  onToggleCueMute?: () => void;
  onMediaViewChange: (mode: MediaViewMode) => void;
  onToggleCaptions: () => void;
  onDisplayTargetChange: (target: DisplayTarget) => void;
  onDedicatedAudioModeChange: (mode: DedicatedAudioMode) => void;
  onCycleRepeat: () => void;
  onReplayQueue: () => void;
  onReplayCurrent: () => void;
  onOpenCrossfade: () => void;
  onToggleQrOverlay: () => void;
  onQrOverlayLayoutChange?: (layout: QrOverlayLayout) => void;
  onToggleQueueOverlay?: () => void;
  onOpenAudioDevices?: () => void;
  audioDevicesCount?: number;
  onOpenQrPopoutWindow: () => void;
  onToggleExternalFullscreen?: () => void;
}

export function StagePane({
  currentTrack,
  currentIndex,
  queueLength,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  mediaView,
  captionsEnabled,
  hasLyrics,
  lyricsSynced = false,
  lyricsLoading = false,
  displayTarget,
  dedicatedAudioMode,
  repeatMode,
  queueEnded,
  playerError,
  supportsDocumentPip,
  crossfade,
  crossfadeSessionPaused,
  isCrossfading,
  isExternalFullscreen = false,
  qrOverlayVisible = false,
  qrOverlayLayout = 'corner',
  qrJoinUrl = '',
  remoteAddedCount = 0,
  queueOverlayVisible = false,
  upcomingQueue = [],
  upcomingTotalCount = upcomingQueue.length,
  stageSlotRef,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  cueVolume = 85,
  cueMuted = false,
  auxDeviceLabel,
  cueDeviceLabel,
  onCueVolumeChange,
  onToggleCueMute,
  onMediaViewChange,
  onToggleCaptions,
  onDisplayTargetChange,
  onDedicatedAudioModeChange,
  onCycleRepeat,
  onReplayQueue,
  onReplayCurrent,
  onOpenCrossfade,
  onToggleQrOverlay,
  onQrOverlayLayoutChange,
  onToggleQueueOverlay,
  onOpenAudioDevices,
  audioDevicesCount = 0,
  onOpenQrPopoutWindow,
  onToggleExternalFullscreen,
}: StagePaneProps) {
  const effectiveDuration = duration || currentTrack?.durationSeconds || 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  const isExternalDisplay = displayTarget !== 'stage';

  return (
    <section className="flex flex-col h-full min-h-0 bg-[#08080e] relative overflow-hidden">
      {/* Subtle Ambient Aura from Active Track */}
      {currentTrack && (
        <div
          className="pointer-events-none absolute inset-0 opacity-20 blur-3xl transition-all duration-1000"
          style={{
            backgroundImage: `radial-gradient(circle at 50% 35%, rgba(244,63,94,0.35), transparent 65%), url(${currentTrack.thumbnailUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}

      {/* Top Stage Controls: Media Mode (Video vs Picture) & Display Targets */}
      <div className="relative z-10 px-4 pt-3.5 pb-3 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2.5 shrink-0 bg-black/25 backdrop-blur-md">
        {/* 3 Stage Views: Video / Picture / Lyrics Presentation + Default Caption Overlay */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => onMediaViewChange('video')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                mediaView === 'video'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Video</span>
            </button>
            <button
              type="button"
              onClick={() => onMediaViewChange('picture')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                mediaView === 'picture'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Picture</span>
            </button>
            <button
              type="button"
              onClick={() => onMediaViewChange('lyrics')}
              title="Full stage lyric presentation"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                mediaView === 'lyrics'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Subtitles className="w-3.5 h-3.5" />
              <span>Lyrics</span>
              {hasLyrics && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    mediaView === 'lyrics'
                      ? 'bg-white'
                      : lyricsSynced
                        ? 'bg-emerald-400'
                        : 'bg-rose-300'
                  }`}
                />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleCaptions}
            title={
              captionsEnabled
                ? lyricsLoading
                  ? 'Checking YouTube for captions/lyrics...'
                  : hasLyrics
                    ? 'Caption / lyric overlay ON (click to hide over Video/Picture)'
                    : 'Captions ON — will appear automatically when a track has YouTube lyrics'
                : 'Turn ON automatic YouTube caption/lyric overlay'
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium border transition cursor-pointer ${
              captionsEnabled
                ? hasLyrics
                  ? 'bg-rose-500/20 border-rose-400/45 text-rose-100'
                  : 'bg-white/[0.08] border-white/20 text-zinc-200'
                : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/10 text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Subtitles
              className={`w-3.5 h-3.5 ${
                captionsEnabled
                  ? hasLyrics
                    ? 'text-rose-400'
                    : 'text-zinc-300'
                  : 'text-zinc-500'
              }`}
            />
            <span className="hidden sm:inline">Captions</span>
            {captionsEnabled && (
              <span
                className={`text-[10px] font-bold uppercase ${
                  hasLyrics ? 'text-emerald-300' : 'text-zinc-400'
                }`}
              >
                On
              </span>
            )}
          </button>
        </div>

        {/* Display Modes: Split-Screen Stage, Floating Pop-Out, OS PiP, Dedicated Display */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onDisplayTargetChange('stage')}
            title="Show inside main split-screen stage"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
              displayTarget === 'stage'
                ? 'bg-white/15 border-white/25 text-white'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-rose-400" />
            <span>Split Stage</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onDisplayTargetChange(displayTarget === 'popout' ? 'stage' : 'popout')
            }
            title="Pop out video/picture into a floating draggable mini-player (no reload)"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
              displayTarget === 'popout'
                ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5 text-rose-400" />
            <span>Pop Out</span>
          </button>

          {supportsDocumentPip && (
            <button
              type="button"
              onClick={() =>
                onDisplayTargetChange(displayTarget === 'pip' ? 'stage' : 'pip')
              }
              title="Pop out into an always-on-top OS Picture-in-Picture window"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
                displayTarget === 'pip'
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
              <span>OS Window</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onDisplayTargetChange(
                displayTarget === 'dedicated' ? 'stage' : 'dedicated'
              )
            }
            title="Open a Dedicated Display window for a second screen or detached view"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
              displayTarget === 'dedicated'
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
            }`}
          >
            <Monitor className="w-3.5 h-3.5 text-emerald-400" />
            <span>Dedicated Display</span>
          </button>

          <button
            type="button"
            onClick={onOpenCrossfade}
            title="Configure Crossfade curve, duration, and triggers"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
              crossfade.enabled && !crossfadeSessionPaused
                ? isCrossfading
                  ? 'bg-sky-500/30 border-sky-400 text-sky-100 animate-pulse'
                  : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                : crossfade.enabled && crossfadeSessionPaused
                  ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
            }`}
          >
            <AudioWaveform className="w-3.5 h-3.5 text-sky-400" />
            <span>
              {crossfade.enabled
                ? crossfadeSessionPaused
                  ? 'Crossfade Paused'
                  : `Crossfade ${crossfade.durationSeconds}s`
                : 'Crossfade'}
            </span>
          </button>

          <div className="inline-flex items-center rounded-lg border border-white/10 bg-white/[0.03] p-0.5 gap-0.5">
            <button
              type="button"
              onClick={onToggleQrOverlay}
              title={
                qrOverlayVisible
                  ? 'Hide QR code from display'
                  : 'Show QR code on display so phones can scan and add songs'
              }
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
                qrOverlayVisible
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100'
                  : 'bg-transparent border-transparent hover:bg-white/[0.06] text-zinc-300'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-400" />
              <span>{qrOverlayVisible ? 'Hide QR' : 'Show QR'}</span>
            </button>

            {onQrOverlayLayoutChange && (
              <>
                <button
                  type="button"
                  onClick={() => onQrOverlayLayoutChange('corner')}
                  title="Small QR overlay in bottom corner"
                  aria-label="Small QR overlay in bottom corner"
                  aria-pressed={qrOverlayLayout === 'corner'}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                    qrOverlayLayout === 'corner'
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  Bottom
                </button>
                <button
                  type="button"
                  onClick={() => onQrOverlayLayoutChange('fullscreen')}
                  title="Overlay QR code across the whole screen"
                  aria-label="Full screen QR overlay"
                  aria-pressed={qrOverlayLayout === 'fullscreen'}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                    qrOverlayLayout === 'fullscreen'
                      ? 'bg-emerald-500/25 text-emerald-100'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  Full Screen
                </button>
              </>
            )}
          </div>

          {onToggleQueueOverlay && (
            <button
              type="button"
              onClick={onToggleQueueOverlay}
              title={
                queueOverlayVisible
                  ? 'Hide upcoming queue from display'
                  : 'Show upcoming songs in bottom-right of display'
              }
              aria-pressed={queueOverlayVisible}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
                queueOverlayVisible
                  ? 'bg-rose-500/20 border-rose-400/45 text-rose-100'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5 text-rose-400" />
              <span>{queueOverlayVisible ? 'Hide Queue' : 'Show Queue'}</span>
            </button>
          )}

          {onOpenAudioDevices && (
            <button
              type="button"
              onClick={onOpenAudioDevices}
              title="Detect laptop audio devices & route Main AUX vs Headphone Cue"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 transition cursor-pointer"
            >
              <Headphones className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                Audio{audioDevicesCount > 0 ? ` (${audioDevicesCount})` : ''}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Main Stage Slot */}
      <div className="relative z-10 flex-1 min-h-0 p-4 flex flex-col items-center justify-center">
        <div
          ref={stageSlotRef}
          className="relative w-full h-full max-h-[540px] rounded-2xl overflow-hidden border border-white/[0.09] bg-black/55 shadow-[0_24px_80px_rgba(0,0,0,0.65)] flex items-center justify-center"
        >
          {!currentTrack ? (
            <div className="text-center px-6 py-10 max-w-md space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-500/25 to-amber-500/15 border border-rose-400/30 flex items-center justify-center">
                <Film className="w-7 h-7 text-rose-300" />
              </div>
              <h3 className="font-display text-xl font-bold text-white">
                Ready for Your Personal Queue
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Search for songs or music videos on the left, or paste YouTube / YouTube Music links. Switch seamlessly between <strong>Video</strong> and <strong>Picture</strong>, or send playback to a <strong>Pop-Out</strong> or <strong>Dedicated Display</strong>.
              </p>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-400/25 px-3 py-1 text-[11px] text-emerald-300">
                <Lock className="w-3 h-3" />
                <span>Only songs you add will ever play</span>
              </div>
            </div>
          ) : isExternalDisplay ? (
            /* When popped out or on Dedicated Display, show opaque Remote Control view in Center Stage */
            <div className="relative z-20 w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0d0d16]">
              <img
                src={currentTrack.thumbnailUrl}
                alt={currentTrack.title}
                className="w-28 h-28 rounded-2xl object-cover shadow-2xl ring-1 ring-white/15 mb-4"
              />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 border border-rose-400/30 px-3 py-1 text-xs font-medium text-rose-200 mb-2">
                {displayTarget === 'dedicated' ? (
                  <>
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Active on Dedicated Display</span>
                  </>
                ) : displayTarget === 'pip' ? (
                  <>
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Active in OS Floating Window</span>
                  </>
                ) : (
                  <>
                    <PictureInPicture2 className="w-3.5 h-3.5" />
                    <span>Popped Out in Floating Mini-Player</span>
                  </>
                )}
              </span>

              <h3 className="font-display text-lg font-bold text-white max-w-md truncate">
                {currentTrack.title}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">{currentTrack.artist}</p>

              {displayTarget === 'dedicated' && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onDedicatedAudioModeChange(
                        dedicatedAudioMode === 'transfer' ? 'keep-main' : 'transfer'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 px-3 py-1.5 text-xs text-zinc-200 transition cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      {dedicatedAudioMode === 'transfer'
                        ? 'Audio: On Dedicated Display'
                        : 'Audio: Here in Main App'}
                    </span>
                  </button>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {(displayTarget === 'popout' || displayTarget === 'dedicated') &&
                  onToggleExternalFullscreen && (
                    <button
                      type="button"
                      onClick={onToggleExternalFullscreen}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
                    >
                      {isExternalFullscreen ? (
                        <>
                          <Minimize2 className="w-3.5 h-3.5" />
                          <span>Exit Fullscreen</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span>Fullscreen</span>
                        </>
                      )}
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => onDisplayTargetChange('stage')}
                  className="rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-semibold text-white shadow-lg transition cursor-pointer"
                >
                  Dock Back to Split Stage
                </button>
              </div>
            </div>
          ) : null}

          {/* Queue Ended Overlay — masks YouTube suggested videos cleanly */}
          {currentTrack && queueEnded && !isPlaying && displayTarget === 'stage' && (
            <div className="absolute inset-0 z-30 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-xs text-emerald-200 mb-3">
                <Lock className="w-3.5 h-3.5" />
                <span>End of Personal Queue</span>
              </div>
              <h3 className="font-display text-lg font-bold text-white">
                Playback Stopped Cleanly
              </h3>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm">
                All {queueLength} {queueLength === 1 ? 'track' : 'tracks'} in your personal queue have finished. No random songs were added.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={onReplayCurrent}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 px-3.5 py-2 text-xs font-medium text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay Last Song</span>
                </button>
                <button
                  type="button"
                  onClick={onReplayQueue}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Replay Queue from Start</span>
                </button>
              </div>
            </div>
          )}

          {/* Player Error Overlay */}
          {playerError && mediaView === 'video' && displayTarget === 'stage' && (
            <div className="absolute inset-0 z-30 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
              <p className="font-display text-base font-semibold text-white">
                Video Embed Restricted
              </p>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm">{playerError}</p>
              <div className="flex gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => onMediaViewChange('picture')}
                  className="rounded-xl bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs text-white cursor-pointer"
                >
                  Switch to Picture
                </button>
                {currentIndex + 1 < queueLength && (
                  <button
                    type="button"
                    onClick={onNext}
                    className="rounded-xl bg-rose-500 hover:bg-rose-400 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Skip to Next in Queue
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Public QR & Upcoming Queue Overlays on Stage when player host is absent or externalized */}
          {(!currentTrack || isExternalDisplay) &&
            (qrOverlayVisible || queueOverlayVisible) &&
            (!isExternalDisplay && qrOverlayVisible && qrOverlayLayout === 'fullscreen' ? (
              <div className="absolute inset-0 z-40">
                <QrCornerOverlay
                  joinUrl={qrJoinUrl}
                  layout="fullscreen"
                  addedCount={remoteAddedCount}
                  onClose={onToggleQrOverlay}
                  onPopoutWindow={onOpenQrPopoutWindow}
                />
              </div>
            ) : (
              <div className="absolute bottom-3 right-3 z-40 flex items-end justify-end gap-2.5">
                {qrOverlayVisible && (
                  <QrCornerOverlay
                    joinUrl={qrJoinUrl}
                    layout="corner"
                    addedCount={remoteAddedCount}
                    onClose={onToggleQrOverlay}
                    onPopoutWindow={onOpenQrPopoutWindow}
                  />
                )}
                {queueOverlayVisible && !isExternalDisplay && (
                  <PublicQueueOverlay
                    items={upcomingQueue}
                    totalUpcoming={upcomingTotalCount}
                    repeatMode={repeatMode}
                    onClose={onToggleQueueOverlay}
                  />
                )}
              </div>
            ))}
        </div>
      </div>

      {/* Bottom Now Playing & Transport Bar */}
      <div className="relative z-10 px-4 py-3 border-t border-white/[0.07] bg-black/45 backdrop-blur-md shrink-0 space-y-2.5">
        {/* Progress Scrubber */}
        <div className="flex items-center gap-3 text-[11px] text-zinc-400">
          <span className="tabular-nums w-9 text-right">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(effectiveDuration, 1)}
            value={Math.min(currentTime, Math.max(effectiveDuration, 1))}
            disabled={!currentTrack}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Seek playback position"
            className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer accent-rose-500 disabled:opacity-40"
            style={{
              background: `linear-gradient(to right, #f43f5e ${progressPct}%, rgba(255,255,255,0.16) ${progressPct}%)`,
            }}
          />
          <span className="tabular-nums w-9">
            {formatDuration(effectiveDuration)}
          </span>
        </div>

        {/* Track Info + Controls + Volume */}
        <div className="flex items-center justify-between gap-3">
          {/* Active Track Summary */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {currentTrack ? (
              <>
                <img
                  src={currentTrack.thumbnailUrl}
                  alt={currentTrack.title}
                  className="w-10 h-10 rounded-lg object-cover bg-zinc-900 shrink-0 ring-1 ring-white/10"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">
                    {currentTrack.title}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {currentTrack.artist}
                    {queueLength > 0
                      ? ` • Track ${currentIndex + 1}/${queueLength}`
                      : ''}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-xs text-zinc-500">No track playing</div>
            )}
          </div>

          {/* Transport Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="p-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 text-zinc-200 transition cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="p-2.5 rounded-full bg-rose-500 hover:bg-rose-400 disabled:opacity-35 text-white shadow-[0_0_24px_rgba(244,63,94,0.4)] transition cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 translate-x-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack || (currentIndex + 1 >= queueLength && repeatMode !== 'all')}
              aria-label="Next track"
              className="p-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 text-zinc-200 transition cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              title={`Repeat mode: ${repeatMode}`}
              className={`p-2 rounded-full border transition cursor-pointer ${
                repeatMode !== 'off'
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.1] border-transparent text-zinc-400'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-3.5 h-3.5" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Dual AUX + Headphone Volume Controls */}
          <div className="flex flex-col gap-1 shrink-0 w-[144px] sm:w-[164px]">
            <div
              className="flex items-center gap-1.5"
              title={`Main / AUX Volume (${auxDeviceLabel || 'Default Output'})`}
            >
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute AUX volume' : 'Mute AUX volume'}
                className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider w-10 shrink-0 transition cursor-pointer ${
                  muted || volume === 0
                    ? 'text-zinc-500 hover:text-zinc-300'
                    : 'text-rose-300 hover:text-rose-200'
                }`}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>AUX</span>
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="AUX main volume"
                className="flex-1 min-w-0 h-1 accent-rose-500 bg-white/20 rounded-full cursor-pointer"
              />
              <span className="w-7 text-right text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
                {muted ? 0 : volume}%
              </span>
            </div>

            {onCueVolumeChange && (
              <div
                className="flex items-center gap-1.5"
                title={`Headphones Volume (${cueDeviceLabel || 'Default Headphones'})`}
              >
                <button
                  type="button"
                  onClick={onToggleCueMute}
                  aria-label={cueMuted ? 'Unmute headphone volume' : 'Mute headphone volume'}
                  className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider w-10 shrink-0 transition cursor-pointer ${
                    cueMuted || cueVolume === 0
                      ? 'text-zinc-500 hover:text-zinc-300'
                      : 'text-emerald-300 hover:text-emerald-200'
                  }`}
                >
                  {cueMuted || cueVolume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Headphones className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>HP</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cueMuted ? 0 : cueVolume}
                  onChange={(e) => onCueVolumeChange(Number(e.target.value))}
                  aria-label="Headphones cue volume"
                  className="flex-1 min-w-0 h-1 accent-emerald-400 bg-white/20 rounded-full cursor-pointer"
                />
                <span className="w-7 text-right text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
                  {cueMuted ? 0 : cueVolume}%
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
