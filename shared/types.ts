import type { AudioRoutingStatePayload } from './audioDevices.js';
import type { CrossfadeCurve, CrossfadeSettings } from './crossfade.js';

export type TrackSource = 'ytmusic' | 'youtube' | 'url';

export interface Track {
  videoId: string;
  title: string;
  artist: string;
  album?: string;
  durationSeconds: number;
  durationText: string;
  thumbnailUrl: string;
  artworkUrl: string;
  videoThumbUrl: string;
  source: TrackSource;
}

export interface QueueMixTransition {
  /** Target next queueItemId this transition bridges into (prevents stale triggers after reorder) */
  targetQueueItemId: string;
  /** Seconds into this track to begin crossfade (undefined = normal end of song) */
  mixOutAtSeconds?: number;
  /** Seconds into the next track to start playback at (undefined = 0:00) */
  nextStartAtSeconds?: number;
  /** Custom crossfade duration in seconds for this transition (undefined = global setting) */
  fadeDurationSeconds?: number;
  /** Custom crossfade blend curve for this transition (undefined = global curve setting) */
  fadeCurve?: CrossfadeCurve;
}

export interface QueueItem extends Track {
  queueItemId: string;
  addedAt: number;
  addedBy?: string;
  remoteRequestId?: string;
  mixTransition?: QueueMixTransition;
}

export type MediaViewMode = 'video' | 'picture' | 'lyrics';
export type DisplayTarget = 'stage' | 'popout' | 'pip' | 'dedicated';

export interface LyricLine {
  text: string;
  startMs: number | null;
  endMs: number | null;
}

export interface LyricsResponse {
  videoId: string;
  synced: boolean;
  source: 'ytmusic-timed' | 'ytmusic-static' | 'ytmusic-matched' | 'none';
  lines: LyricLine[];
}
export type DedicatedAudioMode = 'transfer' | 'keep-main';
export type RepeatMode = 'off' | 'all' | 'one';

export interface SavedQueue {
  id: string;
  name: string;
  items: QueueItem[];
  crossfade?: CrossfadeSettings;
  createdAt: number;
  updatedAt: number;
}

export interface SearchResponse {
  query: string;
  mode: 'music' | 'video';
  results: Track[];
  warnings?: string[];
}

export interface ResolveResponse {
  tracks: Track[];
  playlistTitle?: string;
  warnings?: string[];
}

export interface RecommendationsResponse {
  tracks: Track[];
  reason: 'account-likes' | 'account-activity' | 'discover';
}

export interface GoogleUserProfile {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

export type PlaylistProviderSource = 'google' | 'ytmusic' | 'youtube';

export interface YouTubePlaylistSummary {
  id: string;
  title: string;
  itemCount: number;
  thumbnailUrl?: string;
  author?: string;
  privacyStatus?: string;
  source?: PlaylistProviderSource;
  isLikedPlaylist?: boolean;
}

export interface PlaylistSearchResponse {
  query: string;
  mode: 'ytmusic' | 'youtube';
  playlists: YouTubePlaylistSummary[];
  warnings?: string[];
}

export interface SyncPlaybackSnapshot {
  currentTrack: QueueItem | null;
  nextTrack?: Track | null;
  currentIndex: number;
  queueLength: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  mediaView: MediaViewMode;
  captionsEnabled?: boolean;
  displayTarget: DisplayTarget;
  dedicatedAudioMode: DedicatedAudioMode;
  repeatMode: RepeatMode;
  queueEnded: boolean;
  crossfade?: CrossfadeSettings;
  crossfadeSessionPaused?: boolean;
  qrJoinUrl?: string;
  qrMode?: RemoteQrMode;
  qrOverlayVisible?: boolean;
  qrOverlayLayout?: QrOverlayLayout;
  qrAccountLabel?: string;
  queueOverlayVisible?: boolean;
  upcomingQueue?: RemoteQueuePreviewItem[];
  upcomingTotalCount?: number;
  remoteAddedCount?: number;
  remoteRecentItems?: Array<{
    requestId: string;
    title: string;
    addedBy?: string;
  }>;
  updatedAt: number;
  senderId: string;
}

export type SyncMessage =
  | { type: 'STATE_SNAPSHOT'; payload: SyncPlaybackSnapshot }
  | { type: 'REQUEST_STATE'; senderId: string }
  | { type: 'DEDICATED_READY'; senderId: string }
  | { type: 'DEDICATED_PLAYING'; senderId: string }
  | { type: 'DEDICATED_CLOSED'; senderId: string; lastTime: number; wasPlaying: boolean }
  | { type: 'DEDICATED_TIME_UPDATE'; senderId: string; currentTime: number; duration: number; isPlaying: boolean }
  | { type: 'MAIN_TIME_UPDATE'; senderId: string; currentTime: number; duration: number; isPlaying: boolean }
  | { type: 'CMD_PLAY_PAUSE'; senderId: string }
  | { type: 'CMD_NEXT'; senderId: string }
  | { type: 'CMD_PREV'; senderId: string }
  | { type: 'CMD_SEEK'; senderId: string; seconds: number }
  | { type: 'CMD_SET_VOLUME'; senderId: string; volume: number }
  | { type: 'CMD_SET_CUE_VOLUME'; senderId: string; volume: number; muted?: boolean }
  | { type: 'CMD_TOGGLE_MEDIA_VIEW'; senderId: string; mode?: MediaViewMode }
  | { type: 'CMD_SET_AUDIO_MODE'; senderId: string; mode: DedicatedAudioMode }
  | { type: 'CMD_TOGGLE_FULLSCREEN'; senderId: string }
  | { type: 'CMD_ENSURE_QR'; senderId: string }
  | { type: 'CMD_TOGGLE_QR'; senderId: string; visible?: boolean; layout?: QrOverlayLayout }
  | { type: 'CMD_TOGGLE_QUEUE_OVERLAY'; senderId: string; visible?: boolean }
  | {
      type: 'CMD_APPLY_MASHUP_FROM_CUE';
      senderId: string;
      outgoingQueueItemId: string;
      mix: QueueMixTransition;
    }
  | { type: 'CMD_TRACK_ENDED'; senderId: string }
  | { type: 'REQUEST_AUDIO_ROUTING'; senderId: string }
  | {
      type: 'STATE_AUDIO_ROUTING';
      senderId: string;
      payload: AudioRoutingStatePayload;
    }
  | {
      type: 'AUDIO_BRIDGE_STATUS';
      senderId: string;
      active: boolean;
      activeDeviceId: string;
      activeDeviceLabel: string;
      error?: string;
    }
  | {
      type: 'CMD_AUDIO_BRIDGE_PING';
      senderId: string;
      deviceId?: string;
      volumePct?: number;
    }
  | {
      type: 'QLC_AUDIO_TELEMETRY';
      senderId: string;
      bass: number;
      mid: number;
      high: number;
      rms: number;
      beat: boolean;
      drop: boolean;
      buildup: boolean;
      bpm: number;
      timestamp: number;
    };

export type RemoteQrMode = 'fixed' | 'variable';
export type QrOverlayLayout = 'corner' | 'fullscreen';

export interface RemoteSessionCredentials {
  sessionId: string;
  hostToken: string;
  guestToken: string;
  createdAt: number;
  expiresAt: number;
}

export interface RemoteQueuePreviewItem {
  queueItemId: string;
  videoId: string;
  title: string;
  artist: string;
  durationSeconds: number;
  durationText: string;
  thumbnailUrl: string;
  addedBy?: string;
  remoteRequestId?: string;
}

export interface RemoteNowPlayingPreview extends RemoteQueuePreviewItem {
  elapsedSeconds?: number;
  isPlaying?: boolean;
}

export interface RemoteSessionStatus {
  active: boolean;
  sessionId: string;
  nowPlayingTitle?: string;
  nowPlayingArtist?: string;
  nowPlaying?: RemoteNowPlayingPreview;
  queueLength?: number;
  repeatMode?: RepeatMode;
  upNext?: RemoteQueuePreviewItem[];
  updatedAt: number;
}

export interface RemoteQueueRequestItem {
  seq: number;
  requestId: string;
  track: Track;
  addedBy?: string;
  addedAt: number;
}

export interface RemoteInboxResponse {
  active: boolean;
  requests: RemoteQueueRequestItem[];
  totalAdded: number;
}

export interface RemoteEnqueueResponse {
  ok: true;
  seq: number;
  requestId: string;
  duplicate?: boolean;
}
