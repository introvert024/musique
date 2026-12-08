import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Headphones,
  Layers,
  Lightbulb,
  ListMusic,
  Lock,
  Maximize2,
  Minimize2,
  Music,
  QrCode,
  Search,
  Smartphone,
} from 'lucide-react';
import {
  resolveActiveAudioSinkId,
  resolveAudioDeviceLabel,
  type AudioRoutingStatePayload,
} from '../shared/audioDevices.js';
import {
  evaluateOutgoingCrossfadeTrigger,
  isMatchingMixTransition,
  shouldCrossfadeOnTrigger,
  type CrossfadeCurve,
  type CrossfadeSettings,
} from '../shared/crossfade.js';
import {
  advanceTrack,
  appendTracks,
  buildRemoteQueuePreview,
  cloneQueueItemsWithMashups,
  countQueueMashups,
  insertAndPlayNow,
  insertPlayNext,
  previousTrack,
  removeQueueItem,
  reorderQueueItem,
  shufflePersonalQueue,
  toRemoteQueuePreviewItem,
  type QueueState,
} from '../shared/queueEngine.js';
import type {
  DedicatedAudioMode,
  DisplayTarget,
  GoogleUserProfile,
  MediaViewMode,
  QrOverlayLayout,
  QueueItem,
  QueueMixTransition,
  RecommendationsResponse,
  RemoteQrMode,
  RemoteQueueRequestItem,
  RemoteSessionCredentials,
  RepeatMode,
  SavedQueue,
  SyncPlaybackSnapshot,
  Track,
} from '../shared/types.js';
import { AudioDevicesModal } from './components/AudioDevicesModal.js';
import { QlcLinkModal } from './components/QlcLinkModal.js';
import { CrossfadeModal } from './components/CrossfadeModal.js';
import {
  DualDeckPlayer,
  type DualDeckTarget,
  type PreloadStatus,
} from './components/DualDeckPlayer.js';
import { FloatingQrPopout } from './components/FloatingQrPopout.js';
import { GoogleAuthModal } from './components/GoogleAuthModal.js';
import { LinkPhoneModal } from './components/LinkPhoneModal.js';
import { MashupTransitionModal } from './components/MashupTransitionModal.js';
import { PublicQueueOverlay } from './components/PublicQueueOverlay.js';
import { QrCornerOverlay } from './components/QrCodeVisual.js';
import { QueuePane } from './components/QueuePane.js';
import {
  QueuePrebufferWorker,
  type PrebufferMap,
} from './components/QueuePrebufferWorker.js';
import { SearchPane } from './components/SearchPane.js';
import { StagePane } from './components/StagePane.js';
import {
  applyWindowPreferredAudioOutput,
  useAudioDevices,
} from './hooks/useAudioDevices.js';
import { useQlcLink } from './hooks/useQlcLink.js';
import { useTrackLyrics } from './hooks/useTrackLyrics.js';
import {
  ApiRequestError,
  createRemoteSession,
  ensureRemoteSession,
  fetchAccountRecommendations,
  fetchRemoteInbox,
  fetchRuntimeConfig,
  revokeRemoteSession,
  sendRemoteHeartbeat,
} from './utils/api.js';
import {
  fetchAccountYouTubeSeeds,
  loadConfiguredClientId,
  loadSavedGoogleUser,
  loadValidAccessToken,
  requestGoogleSignIn,
  signOutGoogle,
} from './utils/googleAuth.js';
import { buildRemoteJoinUrl } from './utils/remoteUrl.js';
import {
  loadAccountLikedSeeds,
  loadAccountSeedQueries,
  loadActiveQueue,
  loadFixedRemoteSession,
  loadPlayHistorySeeds,
  loadRecentSearches,
  loadRemoteQrMode,
  loadSavedQueues,
  loadSettings,
  recordPlayHistorySeed,
  saveAccountLikedSeeds,
  saveAccountSeedQueries,
  saveActiveQueue,
  saveFixedRemoteSession,
  saveRecentSearches,
  saveRemoteQrMode,
  saveSavedQueues,
  saveSettings,
} from './utils/storage.js';
import {
  MusiqueSyncBus,
  createSyncSenderId,
  saveAudioRoutingSnapshot,
} from './utils/sync.js';
import { loadYouTubeIframeApi, type YTPlayerInstance } from './utils/ytApiLoader.js';

interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function App() {
  const senderId = useMemo(() => createSyncSenderId(), []);
  const syncBusRef = useRef<MusiqueSyncBus | null>(null);
  const dedicatedWinRef = useRef<Window | null>(null);
  const qrWinRef = useRef<Window | null>(null);
  const pipWinRef = useRef<Window | null>(null);
  const pipPlayerRef = useRef<YTPlayerInstance | null>(null);

  const initialSettings = useMemo(() => loadSettings(), []);
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(() =>
    loadSavedGoogleUser()
  );
  const [googleClientId, setGoogleClientId] = useState<string>(() =>
    loadConfiguredClientId()
  );
  const [lanHost, setLanHost] = useState<string | undefined>(undefined);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);

  const accountScope = googleUser ? `user:${googleUser.sub}` : 'guest';
  const remoteAccountLabel = googleUser ? googleUser.name : 'Guest Profile';

  // Append-only phone guest linking session (Fixed per account by default, or Variable every time)
  const initialRemoteQrMode = useMemo(
    () => loadRemoteQrMode(googleUser ? `user:${googleUser.sub}` : 'guest'),
    []
  );
  const initialFixedRemote = useMemo(
    () =>
      initialRemoteQrMode === 'fixed'
        ? loadFixedRemoteSession(googleUser ? `user:${googleUser.sub}` : 'guest')
        : null,
    []
  );
  const [remoteQrMode, setRemoteQrMode] = useState<RemoteQrMode>(initialRemoteQrMode);
  const [remoteSession, setRemoteSession] = useState<RemoteSessionCredentials | null>(
    initialFixedRemote && !initialFixedRemote.paused
      ? initialFixedRemote.credentials
      : null
  );
  const [showLinkPhoneModal, setShowLinkPhoneModal] = useState<boolean>(false);
  const [qrOverlayVisible, setQrOverlayVisible] = useState<boolean>(false);
  const [qrOverlayLayout, setQrOverlayLayout] = useState<QrOverlayLayout>('corner');
  const [queueOverlayVisible, setQueueOverlayVisible] = useState<boolean>(false);
  const [showFloatingQr, setShowFloatingQr] = useState<boolean>(false);
  const [remoteLoading, setRemoteLoading] = useState<boolean>(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remoteAddedHistory, setRemoteAddedHistory] = useState<RemoteQueueRequestItem[]>([]);

  const qrJoinUrl = useMemo(
    () => buildRemoteJoinUrl(remoteSession, lanHost),
    [remoteSession, lanHost]
  );
  const remoteLastSeqRef = useRef<number>(
    initialFixedRemote && !initialFixedRemote.paused ? initialFixedRemote.lastSeq : 0
  );
  const seenRemoteRequestIdsRef = useRef<Set<string>>(new Set());
  const prevAccountScopeRef = useRef<string>(accountScope);
  const [queueState, setQueueState] = useState<QueueState>(() =>
    loadActiveQueue(googleUser ? `user:${googleUser.sub}` : 'guest')
  );
  const [savedQueues, setSavedQueues] = useState<SavedQueue[]>(() =>
    loadSavedQueues(googleUser ? `user:${googleUser.sub}` : 'guest')
  );
  const [activeQueueName, setActiveQueueName] = useState<string>('Personal Queue');
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentSearches()
  );
  const [recommendations, setRecommendations] = useState<Track[]>([]);
  const [recommendationReason, setRecommendationReason] = useState<
    RecommendationsResponse['reason'] | null
  >(null);
  const [recommendationsLoading, setRecommendationsLoading] = useState<boolean>(false);
  const [syncingYouTube, setSyncingYouTube] = useState<boolean>(false);
  const [recommendationsNonce, setRecommendationsNonce] = useState<number>(0);

  const [mediaView, setMediaView] = useState<MediaViewMode>(initialSettings.mediaView);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(
    initialSettings.captionsEnabled
  );
  const [artworkVariant, setArtworkVariant] = useState<'cover' | 'video-still'>('cover');
  const [displayTarget, setDisplayTarget] = useState<DisplayTarget>('stage');
  const [dedicatedAudioMode, setDedicatedAudioMode] = useState<DedicatedAudioMode>(
    initialSettings.dedicatedAudioMode
  );
  const [dedicatedAudioReady, setDedicatedAudioReady] = useState<boolean>(false);
  const [pipAudioReady, setPipAudioReady] = useState<boolean>(false);
  const pipAudioReadyRef = useRef<boolean>(false);
  pipAudioReadyRef.current = pipAudioReady;
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initialSettings.repeatMode);
  const [volume, setVolume] = useState<number>(initialSettings.volume);
  const [muted, setMuted] = useState<boolean>(initialSettings.muted);
  const [crossfade, setCrossfade] = useState<CrossfadeSettings>(
    initialSettings.crossfade
  );
  const [crossfadeSessionPaused, setCrossfadeSessionPaused] = useState<boolean>(false);
  const [showCrossfadeModal, setShowCrossfadeModal] = useState<boolean>(false);
  const [showAudioDevicesModal, setShowAudioDevicesModal] = useState<boolean>(false);
  const [showQlcModal, setShowQlcModal] = useState<boolean>(false);
  const [isInlineCuePlaying, setIsInlineCuePlaying] = useState<boolean>(false);
  const [editingMixIndex, setEditingMixIndex] = useState<number | null>(null);
  const audioDevices = useAudioDevices();
  const audioRoutingState = useMemo<AudioRoutingStatePayload>(() => {
    const resolved = resolveActiveAudioSinkId({
      isInlineCuePlaying,
      mainDeviceId: audioDevices.mainDeviceId,
      cueDeviceId: audioDevices.cueDeviceId,
    });
    const mainLabel = resolveAudioDeviceLabel(
      audioDevices.mergedDevices,
      audioDevices.mainDeviceId,
      'System Default (Current Speakers / AUX)'
    );
    const cueLabel = resolveAudioDeviceLabel(
      audioDevices.mergedDevices,
      audioDevices.cueDeviceId,
      audioDevices.cueDeviceId ? 'Selected Headphones' : 'Not selected'
    );
    return {
      mainDeviceId: audioDevices.mainDeviceId,
      mainDeviceLabel: mainLabel,
      cueDeviceId: audioDevices.cueDeviceId,
      cueDeviceLabel: cueLabel,
      activeMode: resolved.mode,
      activeDeviceId: resolved.deviceId,
      activeDeviceLabel: resolved.mode === 'cue' ? cueLabel : mainLabel,
      mainVolume: muted ? 0 : volume,
      cueVolume: audioDevices.cueMuted ? 0 : audioDevices.cueVolume,
      updatedAt: Date.now(),
    };
  }, [
    audioDevices.cueDeviceId,
    audioDevices.cueMuted,
    audioDevices.cueVolume,
    audioDevices.mainDeviceId,
    audioDevices.mergedDevices,
    isInlineCuePlaying,
    muted,
    volume,
  ]);
  const audioRoutingRef = useRef<AudioRoutingStatePayload>(audioRoutingState);
  audioRoutingRef.current = audioRoutingState;
  const [isCrossfading, setIsCrossfading] = useState<boolean>(false);
  const [preloadStatus, setPreloadStatus] = useState<PreloadStatus | null>(null);
  const [prebufferMap, setPrebufferMap] = useState<PrebufferMap>({});
  const preloadedArtworkUrlsRef = useRef<Set<string>>(new Set());

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const qlcLink = useQlcLink({
    isPlaying,
    currentTime,
    isCrossfading,
    audioBridgeActive: audioDevices.audioBridgeActive,
  });
  const resumeTimeRef = useRef<number>(0);
  const [transitionInfo, setTransitionInfo] = useState<{
    trigger: 'manual' | 'auto' | 'instant';
    nonce: number;
    fadeDurationSeconds?: number;
    fadeCurve?: CrossfadeCurve;
  }>({ trigger: 'instant', nonce: 0 });
  const autoCrossfadeItemRef = useRef<string | null>(null);
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(
    null
  );
  const [queueEnded, setQueueEnded] = useState<boolean>(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  // Split-screen pane sizes (desktop %)
  const [leftWidthPct, setLeftWidthPct] = useState<number>(
    initialSettings.leftWidthPercent
  );
  const [rightWidthPct, setRightWidthPct] = useState<number>(
    initialSettings.rightWidthPercent
  );
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [mobileTab, setMobileTab] = useState<'search' | 'stage' | 'queue'>('stage');

  // Floating in-app popout geometry (pure 16:9 video/picture without UI bars)
  const [popoutRect, setPopoutRect] = useState<BoxRect>(() => ({
    left: typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 420) : 600,
    top: typeof window !== 'undefined' ? Math.max(76, window.innerHeight - 280) : 400,
    width: 396,
    height: 224,
  }));

  // Stage DOM measurement for zero-reload stage <-> popout transition
  const stageSlotRef = useRef<HTMLDivElement | null>(null);
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const [stageRect, setStageRect] = useState<BoxRect | null>(null);
  const [isPopoutFullscreen, setIsPopoutFullscreen] = useState<boolean>(false);

  // Toast message
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const currentTrack: QueueItem | null =
    queueState.currentIndex >= 0 && queueState.currentIndex < queueState.items.length
      ? queueState.items[queueState.currentIndex]
      : null;

  const { lyrics: currentLyrics, loading: lyricsLoading } = useTrackLyrics(currentTrack);

  const nextUpTrack: QueueItem | null = useMemo(() => {
    const adv = advanceTrack(
      queueState.items.length,
      queueState.currentIndex,
      repeatMode
    );
    if (!adv.shouldPlay || adv.replaySame) return null;
    return queueState.items[adv.nextIndex] ?? null;
  }, [queueState.items, queueState.currentIndex, repeatMode]);

  const upcomingQueueAll = useMemo(
    () => buildRemoteQueuePreview(queueState, repeatMode, queueState.items.length),
    [queueState, repeatMode]
  );

  // Preload high-res artwork images for every song in the queue so Picture mode transitions never flash
  useEffect(() => {
    if (queueState.items.length === 0) return;
    for (const item of queueState.items) {
      for (const src of [item.artworkUrl, item.thumbnailUrl, item.videoThumbUrl]) {
        if (src && !preloadedArtworkUrlsRef.current.has(src)) {
          preloadedArtworkUrlsRef.current.add(src);
          const img = new Image();
          img.src = src;
        }
      }
    }
  }, [queueState.items]);

  // Preload artwork URLs for smooth picture switching without flicker
  const latestStateRef = useRef({
    queueState,
    currentTrack,
    nextUpTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    mediaView,
    captionsEnabled,
    displayTarget,
    dedicatedAudioMode,
    repeatMode,
    queueEnded,
    crossfade,
    crossfadeSessionPaused,
    isCrossfading,
    remoteSession,
    remoteQrMode,
    remoteAccountLabel,
    remoteAddedHistory,
    qrJoinUrl,
    qrOverlayVisible,
    qrOverlayLayout,
    queueOverlayVisible,
    upcomingQueueAll,
  });
  latestStateRef.current = {
    queueState,
    currentTrack,
    nextUpTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    mediaView,
    captionsEnabled,
    displayTarget,
    dedicatedAudioMode,
    repeatMode,
    queueEnded,
    crossfade,
    crossfadeSessionPaused,
    isCrossfading,
    remoteSession,
    remoteQrMode,
    remoteAccountLabel,
    remoteAddedHistory,
    qrJoinUrl,
    qrOverlayVisible,
    qrOverlayLayout,
    queueOverlayVisible,
    upcomingQueueAll,
  };

  const ensureQrSessionRef = useRef<() => void>(() => {});
  const toggleQrOverlayRef = useRef<(visible?: boolean) => void>(() => {});
  const toggleQueueOverlayRef = useRef<(visible?: boolean) => void>(() => {});
  const saveMixFromCueRef = useRef<
    (outgoingQueueItemId: string, mix: QueueMixTransition) => void
  >(() => {});
  const syncCueVolumeFromBusRef = useRef<
    (volume: number, muted?: boolean) => void
  >(() => {});

  const latestRecInputsRef = useRef({
    googleUser,
    savedQueues,
    recentSearches,
    recommendations,
    recommendationReason,
  });
  latestRecInputsRef.current = {
    googleUser,
    savedQueues,
    recentSearches,
    recommendations,
    recommendationReason,
  };

  // Track per-account listening history so recommendations adapt like YouTube
  useEffect(() => {
    if (!currentTrack?.videoId) return;
    const queryLabel =
      currentTrack.artist && currentTrack.artist !== 'YouTube'
        ? `${currentTrack.title} ${currentTrack.artist}`
        : currentTrack.title;
    recordPlayHistorySeed(
      { videoId: currentTrack.videoId, query: queryLabel },
      accountScope
    );
  }, [currentTrack?.videoId, currentTrack?.title, currentTrack?.artist, accountScope]);

  // Load account-seeded YouTube song recommendations below Recent Searches
  useEffect(() => {
    const ctrl = new AbortController();
    let cancelled = false;

    const loadRecommendations = async () => {
      setRecommendationsLoading(true);
      try {
        const inputs = latestRecInputsRef.current;
        const snap = latestStateRef.current;

        let likedSeeds = loadAccountLikedSeeds(accountScope);
        let accountQueries = loadAccountSeedQueries(accountScope);
        if (inputs.googleUser) {
          const token = loadValidAccessToken();
          if (token) {
            const live = await fetchAccountYouTubeSeeds(token);
            if (!cancelled) {
              if (live.videoIds.length > 0) {
                likedSeeds = live.videoIds;
                saveAccountLikedSeeds(live.videoIds, accountScope);
              }
              if (live.queries.length > 0) {
                accountQueries = live.queries;
                saveAccountSeedQueries(live.queries, accountScope);
              }
            }
          }
        }
        if (cancelled) return;

        const playHistory = loadPlayHistorySeeds(accountScope);
        const seedPool: string[] = [];
        const addSeed = (id?: string) => {
          const clean = id?.trim();
          if (!clean || seedPool.includes(clean)) return;
          seedPool.push(clean);
        };

        for (const id of likedSeeds) addSeed(id);
        addSeed(snap.currentTrack?.videoId);
        for (const h of playHistory) addSeed(h.videoId);
        for (const item of snap.queueState.items) addSeed(item.videoId);
        for (const sq of inputs.savedQueues) {
          for (const item of sq.items) addSeed(item.videoId);
        }

        const queryPool = Array.from(
          new Set([
            ...accountQueries,
            ...inputs.recentSearches,
            ...playHistory.map((h) => h.query),
          ])
        ).filter(Boolean);

        let selectedSeeds = seedPool.slice(0, 3);
        let selectedQueries = queryPool.slice(0, 4);
        if (recommendationsNonce > 0) {
          if (seedPool.length > 1) {
            const offset = (recommendationsNonce * 2) % seedPool.length;
            selectedSeeds = [
              ...seedPool.slice(offset),
              ...seedPool.slice(0, offset),
            ].slice(0, 3);
          }
          if (queryPool.length > 1) {
            const qOffset = recommendationsNonce % queryPool.length;
            selectedQueries = [
              ...queryPool.slice(qOffset),
              ...queryPool.slice(0, qOffset),
            ].slice(0, 4);
          }
        }

        const excludeVideoIds = Array.from(
          new Set([
            ...snap.queueState.items.map((item) => item.videoId),
            ...(recommendationsNonce > 0
              ? inputs.recommendations.map((item) => item.videoId)
              : []),
          ])
        );

        const data = await fetchAccountRecommendations(
          {
            seedVideoIds: selectedSeeds,
            seedQueries: selectedQueries,
            excludeVideoIds,
            hasAccountLikes: likedSeeds.length > 0 || accountQueries.length > 0,
          },
          ctrl.signal
        );
        if (cancelled) return;
        setRecommendations(data.tracks);
        setRecommendationReason(data.reason);
      } catch (err) {
        if ((err as Error).name === 'AbortError' || cancelled) return;
      } finally {
        if (!cancelled) setRecommendationsLoading(false);
      }
    };

    void loadRecommendations();
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [accountScope, recommendationsNonce]);

  // Fetch runtime Google Client ID & optional local LAN IP from /api/config
  useEffect(() => {
    void fetchRuntimeConfig().then((cfg) => {
      if (cfg.googleClientId) {
        setGoogleClientId((prev) => prev || cfg.googleClientId || '');
      }
      if (cfg.lanHost) {
        setLanHost(cfg.lanHost);
      }
    });
  }, []);

  // Persist active queue, saved queues, and settings scoped to signed-in Google account
  useEffect(() => {
    saveActiveQueue(queueState, accountScope);
  }, [queueState, accountScope]);

  useEffect(() => {
    saveSavedQueues(savedQueues, accountScope);
  }, [savedQueues, accountScope]);

  useEffect(() => {
    saveSettings({
      mediaView,
      captionsEnabled,
      repeatMode,
      volume,
      muted,
      dedicatedAudioMode,
      leftWidthPercent: leftWidthPct,
      rightWidthPercent: rightWidthPct,
      crossfade,
    });
  }, [
    mediaView,
    captionsEnabled,
    repeatMode,
    volume,
    muted,
    dedicatedAudioMode,
    leftWidthPct,
    rightWidthPct,
    crossfade,
  ]);

  useEffect(() => {
    document.title = currentTrack
      ? `${currentTrack.title} • Musique`
      : 'Musique — Personal Queue YouTube Music';
  }, [currentTrack]);

  // Responsive breakpoint listener
  useEffect(() => {
    const onResize = () => {
      setIsDesktop(window.innerWidth >= 1024);
      setPopoutRect((prev) => ({
        ...prev,
        left: Math.min(prev.left, Math.max(16, window.innerWidth - prev.width - 16)),
        top: Math.min(prev.top, Math.max(64, window.innerHeight - prev.height - 16)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Measure Stage Slot rect continuously so PlayerHost aligns pixel-perfectly
  useEffect(() => {
    const el = stageSlotRef.current;
    if (!el) return;

    const updateRect = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) {
        setStageRect({ left: r.left, top: r.top, width: r.width, height: r.height });
      }
    };

    updateRect();
    const ro = new ResizeObserver(updateRect);
    ro.observe(el);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [leftWidthPct, rightWidthPct, isDesktop, mobileTab, displayTarget]);

  // Helper to broadcast snapshot to Dedicated Display
  const broadcastSnapshot = useCallback(
    (override?: Partial<SyncPlaybackSnapshot>) => {
      const s = latestStateRef.current;
      const payload: SyncPlaybackSnapshot = {
        currentTrack: s.currentTrack,
        nextTrack: s.nextUpTrack,
        currentIndex: s.queueState.currentIndex,
        queueLength: s.queueState.items.length,
        isPlaying: s.isPlaying,
        currentTime: s.currentTime,
        duration: s.duration,
        volume: s.volume,
        muted: s.muted,
        mediaView: s.mediaView,
        captionsEnabled: s.captionsEnabled,
        displayTarget: s.displayTarget,
        dedicatedAudioMode: s.dedicatedAudioMode,
        repeatMode: s.repeatMode,
        queueEnded: s.queueEnded,
        crossfade: s.crossfade,
        crossfadeSessionPaused: s.crossfadeSessionPaused,
        qrJoinUrl: s.qrJoinUrl,
        qrMode: s.remoteQrMode,
        qrOverlayVisible: s.qrOverlayVisible,
        qrOverlayLayout: s.qrOverlayLayout,
        qrAccountLabel: s.remoteAccountLabel,
        queueOverlayVisible: s.queueOverlayVisible,
        upcomingQueue: s.upcomingQueueAll.slice(0, 6),
        upcomingTotalCount: s.upcomingQueueAll.length,
        remoteAddedCount: s.remoteAddedHistory.length,
        remoteRecentItems: s.remoteAddedHistory.slice(0, 6).map((item) => ({
          requestId: item.requestId,
          title: item.track.title,
          addedBy: item.addedBy,
        })),
        updatedAt: Date.now(),
        senderId,
        ...override,
      };
      syncBusRef.current?.post({ type: 'STATE_SNAPSHOT', payload });
    },
    [senderId]
  );

  const getPairMixTransition = useCallback(
    (outgoing: QueueItem | undefined, incoming: QueueItem | undefined) => {
      if (!outgoing || !incoming) {
        return {
          startSeconds: 0,
          fadeDurationSeconds: undefined,
          fadeCurve: undefined,
        };
      }
      if (!isMatchingMixTransition(outgoing.mixTransition, incoming.queueItemId)) {
        return {
          startSeconds: 0,
          fadeDurationSeconds: undefined,
          fadeCurve: undefined,
        };
      }
      return {
        startSeconds: Math.max(0, outgoing.mixTransition?.nextStartAtSeconds ?? 0),
        fadeDurationSeconds: outgoing.mixTransition?.fadeDurationSeconds,
        fadeCurve: outgoing.mixTransition?.fadeCurve,
      };
    },
    []
  );

  // Strictly manual track advancement (NEVER adds random songs)
  const handleTrackEnded = useCallback(() => {
    const s = latestStateRef.current;
    const res = advanceTrack(
      s.queueState.items.length,
      s.queueState.currentIndex,
      s.repeatMode
    );

    if (!res.shouldPlay) {
      setIsPlaying(false);
      setQueueEnded(true);
      broadcastSnapshot({ isPlaying: false, queueEnded: true });
      return;
    }

    setQueueEnded(false);
    setPlayerError(null);

    if (res.replaySame) {
      setCurrentTime(0);
      resumeTimeRef.current = 0;
      if (shouldCrossfadeOnTrigger(s.crossfade, s.crossfadeSessionPaused, 'auto')) {
        setTransitionInfo((t) => ({ trigger: 'auto', nonce: t.nonce + 1 }));
        setIsPlaying(true);
        return;
      }
      const seek = { seconds: 0, nonce: Date.now() };
      setSeekRequest(seek);
      setIsPlaying(true);
      broadcastSnapshot({ currentTime: 0, isPlaying: true, queueEnded: false });
      return;
    }

    const outgoing = s.queueState.items[s.queueState.currentIndex];
    const incoming = s.queueState.items[res.nextIndex];
    const pairMix = getPairMixTransition(outgoing, incoming);

    setCurrentTime(pairMix.startSeconds);
    resumeTimeRef.current = pairMix.startSeconds;
    setTransitionInfo((t) => ({
      trigger: 'auto',
      nonce: t.nonce + 1,
      fadeDurationSeconds: pairMix.fadeDurationSeconds,
      fadeCurve: pairMix.fadeCurve,
    }));
    setQueueState((prev) => ({ ...prev, currentIndex: res.nextIndex }));
    setIsPlaying(true);
  }, [broadcastSnapshot, getPairMixTransition]);

  // Trigger natural auto-advance crossfade (supports end-of-track and custom mid-song mashup points)
  const maybeTriggerAutoCrossfade = useCallback(
    (curr: number, dur: number) => {
      const s = latestStateRef.current;
      if (!s.currentTrack || !s.isPlaying || s.isCrossfading) return;

      const adv = advanceTrack(
        s.queueState.items.length,
        s.queueState.currentIndex,
        s.repeatMode
      );
      if (!adv.shouldPlay) return;

      const nextItem = adv.replaySame
        ? s.currentTrack
        : s.queueState.items[adv.nextIndex];
      const evalRes = evaluateOutgoingCrossfadeTrigger({
        currentTime: curr,
        duration: dur,
        settings: s.crossfade,
        sessionPaused: s.crossfadeSessionPaused,
        mix: adv.replaySame ? null : s.currentTrack.mixTransition,
        nextQueueItemId: nextItem?.queueItemId,
      });
      if (!evalRes.shouldTrigger) return;

      const itemKey = `${s.currentTrack.queueItemId}-${s.queueState.currentIndex}-${
        nextItem?.queueItemId ?? 'same'
      }`;
      if (autoCrossfadeItemRef.current === itemKey) return;

      autoCrossfadeItemRef.current = itemKey;
      setQueueEnded(false);
      setPlayerError(null);
      setCurrentTime(evalRes.nextStartAtSeconds);
      resumeTimeRef.current = evalRes.nextStartAtSeconds;
      setTransitionInfo((t) => ({
        trigger: 'auto',
        nonce: t.nonce + 1,
        fadeDurationSeconds: evalRes.fadeDurationSeconds,
        fadeCurve: evalRes.fadeCurve,
      }));
      if (!adv.replaySame) {
        setQueueState((prev) => ({ ...prev, currentIndex: adv.nextIndex }));
      }
      setIsPlaying(true);
    },
    []
  );

  const handleNext = useCallback(() => {
    const s = latestStateRef.current;
    const { items, currentIndex } = s.queueState;
    if (items.length === 0) return;

    const nextIdx =
      currentIndex + 1 < items.length
        ? currentIndex + 1
        : s.repeatMode === 'all'
          ? 0
          : -1;
    if (nextIdx < 0) return;

    const pairMix = getPairMixTransition(items[currentIndex], items[nextIdx]);
    setQueueEnded(false);
    setPlayerError(null);
    setCurrentTime(pairMix.startSeconds);
    resumeTimeRef.current = pairMix.startSeconds;
    setTransitionInfo((t) => ({
      trigger: 'manual',
      nonce: t.nonce + 1,
      fadeDurationSeconds: pairMix.fadeDurationSeconds,
      fadeCurve: pairMix.fadeCurve,
    }));
    setQueueState((prev) => ({ ...prev, currentIndex: nextIdx }));
    setIsPlaying(true);
  }, [getPairMixTransition]);

  const handlePrev = useCallback(() => {
    const s = latestStateRef.current;
    const res = previousTrack(
      s.queueState.items.length,
      s.queueState.currentIndex,
      s.currentTime,
      s.repeatMode
    );
    if (res.nextIndex < 0) return;
    setQueueEnded(false);
    setPlayerError(null);

    if (res.restartCurrent) {
      setCurrentTime(0);
      resumeTimeRef.current = 0;
      setSeekRequest({ seconds: 0, nonce: Date.now() });
      setIsPlaying(true);
      if (s.displayTarget === 'dedicated') {
        syncBusRef.current?.post({ type: 'CMD_SEEK', senderId, seconds: 0 });
      }
      return;
    }

    setCurrentTime(0);
    resumeTimeRef.current = 0;
    setTransitionInfo((t) => ({ trigger: 'manual', nonce: t.nonce + 1 }));
    setQueueState((prev) => ({ ...prev, currentIndex: res.nextIndex }));
    setIsPlaying(true);
  }, [senderId]);

  const handleSeek = useCallback(
    (seconds: number) => {
      setCurrentTime(seconds);
      resumeTimeRef.current = seconds;
      setQueueEnded(false);
      setSeekRequest({ seconds, nonce: Date.now() });
      if (latestStateRef.current.displayTarget === 'dedicated') {
        syncBusRef.current?.post({ type: 'CMD_SEEK', senderId, seconds });
      } else if (pipPlayerRef.current) {
        try {
          pipPlayerRef.current.seekTo(seconds, true);
        } catch {
          // Ignore
        }
      }
    },
    [senderId]
  );

  // Sync BroadcastChannel listener for Dedicated Display
  useEffect(() => {
    const bus = new MusiqueSyncBus();
    syncBusRef.current = bus;

    const unsub = bus.subscribe((msg) => {
      const msgSender = msg.type === 'STATE_SNAPSHOT' ? msg.payload.senderId : msg.senderId;
      if (msgSender === senderId) return;

      switch (msg.type) {
        case 'REQUEST_STATE':
        case 'DEDICATED_READY':
          broadcastSnapshot();
          break;
        case 'REQUEST_AUDIO_ROUTING':
          bus.post({
            type: 'STATE_AUDIO_ROUTING',
            senderId,
            payload: audioRoutingRef.current,
          });
          break;
        case 'DEDICATED_PLAYING':
          if (
            latestStateRef.current.displayTarget === 'dedicated' &&
            latestStateRef.current.dedicatedAudioMode === 'transfer'
          ) {
            setDedicatedAudioReady(true);
          }
          break;
        case 'DEDICATED_TIME_UPDATE':
          if (
            latestStateRef.current.displayTarget === 'dedicated' &&
            latestStateRef.current.dedicatedAudioMode === 'transfer'
          ) {
            setCurrentTime(msg.currentTime);
            if (msg.duration > 0) setDuration(msg.duration);
            maybeTriggerAutoCrossfade(msg.currentTime, msg.duration);
          }
          break;
        case 'DEDICATED_CLOSED':
          if (latestStateRef.current.displayTarget === 'dedicated') {
            const wasTransfer = latestStateRef.current.dedicatedAudioMode === 'transfer';
            setDedicatedAudioReady(false);
            if (wasTransfer) {
              resumeTimeRef.current = msg.lastTime || latestStateRef.current.currentTime;
              setCurrentTime(resumeTimeRef.current);
              setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
              setIsPlaying(msg.wasPlaying);
            }
            setDisplayTarget('stage');
            showToast('Returned to Split Stage');
          }
          break;
        case 'CMD_PLAY_PAUSE':
          setQueueEnded(false);
          setIsPlaying((p) => !p);
          break;
        case 'CMD_NEXT':
          handleNext();
          break;
        case 'CMD_PREV':
          handlePrev();
          break;
        case 'CMD_SEEK':
          setCurrentTime(msg.seconds);
          resumeTimeRef.current = msg.seconds;
          setSeekRequest({ seconds: msg.seconds, nonce: Date.now() });
          break;
        case 'CMD_SET_VOLUME':
          setVolume(msg.volume);
          break;
        case 'CMD_TOGGLE_MEDIA_VIEW':
          setMediaView(
            (curr) =>
              msg.mode ??
              (curr === 'video' ? 'picture' : curr === 'picture' ? 'lyrics' : 'video')
          );
          break;
        case 'CMD_SET_AUDIO_MODE':
          setDedicatedAudioMode(msg.mode);
          break;
        case 'CMD_ENSURE_QR':
          ensureQrSessionRef.current();
          break;
        case 'CMD_TOGGLE_QR':
          if (msg.layout) setQrOverlayLayout(msg.layout);
          toggleQrOverlayRef.current(msg.visible);
          break;
        case 'CMD_TOGGLE_QUEUE_OVERLAY':
          toggleQueueOverlayRef.current(msg.visible);
          break;
        case 'CMD_APPLY_MASHUP_FROM_CUE':
          saveMixFromCueRef.current(msg.outgoingQueueItemId, msg.mix);
          break;
        case 'CMD_SET_CUE_VOLUME':
          syncCueVolumeFromBusRef.current(msg.volume, msg.muted);
          break;
        case 'CMD_TRACK_ENDED':
          handleTrackEnded();
          break;
      }
    });

    return () => {
      unsub();
      bus.close();
    };
  }, [
    broadcastSnapshot,
    handleNext,
    handlePrev,
    handleTrackEnded,
    maybeTriggerAutoCrossfade,
    senderId,
    showToast,
  ]);

  // Broadcast snapshot whenever core state changes while Dedicated Display is open
  useEffect(() => {
    broadcastSnapshot();
  }, [
    broadcastSnapshot,
    currentTrack?.videoId,
    currentTrack?.queueItemId,
    nextUpTrack?.videoId,
    queueState.currentIndex,
    queueState.items.length,
    isPlaying,
    volume,
    muted,
    mediaView,
    captionsEnabled,
    displayTarget,
    dedicatedAudioMode,
    repeatMode,
    queueEnded,
    crossfade,
    crossfadeSessionPaused,
    qrJoinUrl,
    remoteQrMode,
    qrOverlayVisible,
    qrOverlayLayout,
    queueOverlayVisible,
    upcomingQueueAll,
    remoteAccountLabel,
    remoteAddedHistory.length,
  ]);

  // Monitor if Dedicated Display window was closed externally
  useEffect(() => {
    if (displayTarget !== 'dedicated') return;
    const timer = window.setInterval(() => {
      if (dedicatedWinRef.current && dedicatedWinRef.current.closed) {
        dedicatedWinRef.current = null;
        const wasTransfer = latestStateRef.current.dedicatedAudioMode === 'transfer';
        setDedicatedAudioReady(false);
        if (wasTransfer) {
          resumeTimeRef.current = latestStateRef.current.currentTime;
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
        }
        setDisplayTarget('stage');
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [displayTarget]);

  // Sync play/pause & video changes to OS Document PiP if active
  useEffect(() => {
    if (displayTarget !== 'pip' || !pipPlayerRef.current) return;
    try {
      if (isPlaying) pipPlayerRef.current.playVideo();
      else pipPlayerRef.current.pauseVideo();
    } catch {
      // Ignore
    }
  }, [displayTarget, isPlaying]);

  useEffect(() => {
    if (displayTarget !== 'pip' || !pipPlayerRef.current || !currentTrack) return;
    try {
      pipPlayerRef.current.loadVideoById({ videoId: currentTrack.videoId, startSeconds: 0 });
    } catch {
      // Ignore
    }
  }, [displayTarget, currentTrack?.videoId]);

  const openDocumentPip = useCallback(async () => {
    if (!window.documentPictureInPicture) {
      setDisplayTarget('popout');
      showToast('OS PiP unavailable in this browser — using Floating Pop-Out');
      return;
    }

    const s = latestStateRef.current;
    if (!s.currentTrack) {
      showToast('Add a song to your queue first');
      return;
    }

    try {
      const pipWin = await window.documentPictureInPicture.requestWindow({
        width: 480,
        height: 295,
      });
      pipWinRef.current = pipWin;
      setPipAudioReady(false);
      pipAudioReadyRef.current = false;
      resumeTimeRef.current = s.currentTime;
      setDisplayTarget('pip');

      pipWin.document.body.style.margin = '0';
      pipWin.document.body.style.background = '#000';
      pipWin.document.body.style.overflow = 'hidden';
      pipWin.document.body.innerHTML = `<div id="pip-player-host" style="width:100vw;height:100vh;background:#000;"></div>`;

      const YT = await loadYouTubeIframeApi(pipWin);
      const host = pipWin.document.getElementById('pip-player-host');
      if (host) {
        const player = new YT.Player(host, {
          width: '100%',
          height: '100%',
          videoId: s.currentTrack.videoId,
          playerVars: {
            autoplay: s.isPlaying ? 1 : 0,
            start: Math.floor(latestStateRef.current.currentTime),
            controls: 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
          },
          events: {
            onReady: (e) => {
              e.target.setVolume(latestStateRef.current.volume);
              if (latestStateRef.current.muted) e.target.mute();
              if (latestStateRef.current.isPlaying) {
                e.target.seekTo(latestStateRef.current.currentTime, true);
                e.target.playVideo();
              }
            },
            onStateChange: (e) => {
              if (e.data === 1) {
                if (!pipAudioReadyRef.current) {
                  pipAudioReadyRef.current = true;
                  setPipAudioReady(true);
                }
                setIsPlaying(true);
              } else if (e.data === 2 && pipAudioReadyRef.current) {
                setIsPlaying(false);
              } else if (e.data === 0) {
                handleTrackEnded();
              }
            },
          },
        });
        pipPlayerRef.current = player;
      }

      pipWin.addEventListener('pagehide', () => {
        const wasHostingAudio = pipAudioReadyRef.current;
        let lastTime = latestStateRef.current.currentTime;
        try {
          if (pipPlayerRef.current && wasHostingAudio) {
            lastTime = pipPlayerRef.current.getCurrentTime() || lastTime;
          }
          pipPlayerRef.current?.destroy();
        } catch {
          // Ignore
        }
        pipPlayerRef.current = null;
        pipWinRef.current = null;
        pipAudioReadyRef.current = false;
        setPipAudioReady(false);
        if (wasHostingAudio) {
          resumeTimeRef.current = lastTime;
          setCurrentTime(lastTime);
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
        }
        setDisplayTarget('stage');
      });
    } catch {
      setDisplayTarget('popout');
      showToast('Opened In-App Floating Pop-Out');
    }
  }, [handleTrackEnded, showToast]);

  const handleDedicatedAudioModeChange = useCallback(
    (mode: DedicatedAudioMode) => {
      if (mode === 'keep-main') {
        if (dedicatedAudioReady) {
          resumeTimeRef.current = latestStateRef.current.currentTime;
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
        }
        setDedicatedAudioReady(false);
      } else {
        setDedicatedAudioReady(false);
      }
      setDedicatedAudioMode(mode);
    },
    [dedicatedAudioReady]
  );

  const handleDisplayTargetChange = useCallback(
    (target: DisplayTarget) => {
      const prevTarget = displayTarget;
      if (target === prevTarget) return;

      // Capture live timestamp before tearing down external windows that hosted audio
      if (prevTarget === 'pip') {
        if (pipAudioReadyRef.current) {
          let lastTime = latestStateRef.current.currentTime;
          try {
            if (pipPlayerRef.current) {
              lastTime = pipPlayerRef.current.getCurrentTime() || lastTime;
            }
          } catch {
            // Ignore
          }
          resumeTimeRef.current = lastTime;
          setCurrentTime(lastTime);
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
        }
        pipAudioReadyRef.current = false;
        setPipAudioReady(false);
        if (pipWinRef.current && !pipWinRef.current.closed) {
          pipWinRef.current.close();
        }
      }

      if (prevTarget === 'dedicated') {
        const wasTransfer =
          latestStateRef.current.dedicatedAudioMode === 'transfer' && dedicatedAudioReady;
        if (wasTransfer) {
          const liveTime = latestStateRef.current.currentTime;
          resumeTimeRef.current = liveTime;
          setCurrentTime(liveTime);
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
        }
        setDedicatedAudioReady(false);
        if (dedicatedWinRef.current && !dedicatedWinRef.current.closed) {
          dedicatedWinRef.current.close();
          dedicatedWinRef.current = null;
        }
      }

      if (target === 'stage' || target === 'popout') {
        setDisplayTarget(target);
        return;
      }

      if (target === 'pip') {
        void openDocumentPip();
        return;
      }

      if (target === 'dedicated') {
        const win = window.open(
          '/display',
          'musique-dedicated-display',
          'width=1120,height=680,menubar=no,toolbar=no,location=no,status=no'
        );
        if (!win) {
          showToast('Popup blocked — allow popups to open Dedicated Display');
          return;
        }
        dedicatedWinRef.current = win;
        setDedicatedAudioReady(false);
        resumeTimeRef.current = latestStateRef.current.currentTime;
        setDisplayTarget('dedicated');
        showToast('Opened Dedicated Display window');
      }
    },
    [dedicatedAudioReady, displayTarget, openDocumentPip, showToast]
  );

  // Queue mutation handlers (strictly manual!)
  const handleRecordSearch = useCallback((q: string) => {
    setRecentSearches((prev) => {
      const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(
        0,
        8
      );
      saveRecentSearches(next);
      return next;
    });
    const curReason = latestRecInputsRef.current.recommendationReason;
    if (curReason !== 'account-likes') {
      setRecommendationsNonce((n) => n + 1);
    }
  }, []);

  const handlePlayNow = useCallback(
    (track: Track) => {
      setQueueEnded(false);
      setPlayerError(null);
      setCurrentTime(0);
      resumeTimeRef.current = 0;
      setTransitionInfo((t) => ({ trigger: 'manual', nonce: t.nonce + 1 }));
      setQueueState((prev) => insertAndPlayNow(prev, track));
      setIsPlaying(true);
      showToast(`Playing "${track.title}"`);
    },
    [showToast]
  );

  const handlePlayNext = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;
      setQueueEnded(false);
      setQueueState((prev) => {
        const wasEmpty = prev.items.length === 0;
        const next = insertPlayNext(prev, tracks);
        if (wasEmpty) {
          resumeTimeRef.current = 0;
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
          setIsPlaying(true);
        }
        return next;
      });
      showToast(
        tracks.length === 1
          ? `Playing next: "${tracks[0].title}"`
          : `Inserted ${tracks.length} tracks to play next`
      );
    },
    [showToast]
  );

  const handleAddToQueue = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;
      setQueueEnded(false);
      setQueueState((prev) => {
        const wasEmpty = prev.items.length === 0;
        const next = appendTracks(prev, tracks);
        if (wasEmpty) {
          resumeTimeRef.current = 0;
          setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
          setIsPlaying(true);
        }
        return next;
      });
      showToast(
        tracks.length === 1
          ? `Added "${tracks[0].title}" to personal queue`
          : `Added ${tracks.length} tracks to personal queue`
      );
    },
    [showToast]
  );

  const handleCreateQueueFromTracks = useCallback(
    (name: string, tracks: Track[]) => {
      if (tracks.length === 0) return;
      const nextQueue = appendTracks({ items: [], currentIndex: -1 }, tracks);
      const saved: SavedQueue = {
        id: `q-${Date.now()}`,
        name,
        items: nextQueue.items,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setSavedQueues((prev) => [saved, ...prev]);
      setActiveQueueName(name);
      setQueueState(nextQueue);
      setQueueEnded(false);
      setCurrentTime(0);
      resumeTimeRef.current = 0;
      setTransitionInfo((t) => ({ trigger: 'manual', nonce: t.nonce + 1 }));
      setIsPlaying(true);
      showToast(`Created & loaded queue "${name}"`);
    },
    [showToast]
  );

  const handleGoogleSignedIn = useCallback(
    (user: GoogleUserProfile) => {
      const scope = `user:${user.sub}`;
      const existingAccountQueue = loadActiveQueue(scope);
      const existingSaved = loadSavedQueues(scope);
      setGoogleUser(user);
      if (existingAccountQueue.items.length > 0) {
        setQueueState(existingAccountQueue);
      }
      setSavedQueues(existingSaved);
      setRecommendationsNonce((n) => n + 1);
      showToast(`Signed in as ${user.name}`);
    },
    [showToast]
  );

  const handleSyncYouTubeRecommendations = useCallback(async () => {
    if (!googleClientId) {
      setShowAuthModal(true);
      return;
    }
    setSyncingYouTube(true);
    try {
      let token = loadValidAccessToken();
      let signedUser = googleUser;
      if (!token) {
        const res = await requestGoogleSignIn(googleClientId, {
          includeYouTubeScope: true,
        });
        token = res.accessToken;
        signedUser = res.user;
        handleGoogleSignedIn(res.user);
      }
      let seeds = await fetchAccountYouTubeSeeds(token);
      if (seeds.videoIds.length === 0 && seeds.queries.length === 0) {
        const res = await requestGoogleSignIn(googleClientId, {
          includeYouTubeScope: true,
        });
        signedUser = res.user;
        handleGoogleSignedIn(res.user);
        seeds = await fetchAccountYouTubeSeeds(res.accessToken);
      }
      if (seeds.videoIds.length === 0 && seeds.queries.length === 0) {
        setShowAuthModal(true);
        showToast('Enable YouTube Data API v3 or import a YouTube playlist to sync likes');
        return;
      }
      const targetScope = signedUser ? `user:${signedUser.sub}` : accountScope;
      if (seeds.videoIds.length > 0) {
        saveAccountLikedSeeds(seeds.videoIds, targetScope);
      }
      if (seeds.queries.length > 0) {
        saveAccountSeedQueries(seeds.queries, targetScope);
      }
      setRecommendationsNonce((n) => n + 1);
      showToast('Synced YouTube likes & playlists for recommendations');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not sync YouTube account');
    } finally {
      setSyncingYouTube(false);
    }
  }, [accountScope, googleClientId, googleUser, handleGoogleSignedIn, showToast]);

  const handleSelectQueueTrack = useCallback((index: number) => {
    setQueueEnded(false);
    setPlayerError(null);
    setCurrentTime(0);
    resumeTimeRef.current = 0;
    setTransitionInfo((t) => ({ trigger: 'manual', nonce: t.nonce + 1 }));
    setQueueState((prev) => ({ ...prev, currentIndex: index }));
    setIsPlaying(true);
  }, []);

  const handleRemoveQueueItem = useCallback((queueItemId: string) => {
    setQueueState((prev) => {
      const next = removeQueueItem(prev, queueItemId);
      if (next.items.length === 0) {
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
      }
      return next;
    });
  }, []);

  const handleReorderQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    setQueueState((prev) => reorderQueueItem(prev, fromIndex, toIndex));
  }, []);

  const handleClearQueue = useCallback(() => {
    setQueueState({ items: [], currentIndex: -1 });
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setQueueEnded(false);
    showToast('Cleared personal queue');
  }, [showToast]);

  const handleShuffleOwnQueue = useCallback(() => {
    setQueueState((prev) => shufflePersonalQueue(prev));
    showToast('Shuffled your personal queue');
  }, [showToast]);

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) =>
      prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'
    );
  }, []);

  const handleSaveMixTransition = useCallback(
    (outgoingQueueItemId: string, mix: QueueMixTransition | undefined) => {
      autoCrossfadeItemRef.current = null;
      setQueueState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.queueItemId === outgoingQueueItemId
            ? { ...item, mixTransition: mix }
            : item
        ),
      }));
      showToast(
        mix ? 'Saved custom mashup transition' : 'Reset transition to default'
      );
    },
    [showToast]
  );

  const handleSaveAndTestMixTransition = useCallback(
    (outgoingQueueItemId: string, mix: QueueMixTransition) => {
      autoCrossfadeItemRef.current = null;
      setQueueState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.queueItemId === outgoingQueueItemId
            ? { ...item, mixTransition: mix }
            : item
        ),
      }));
      const targetOut = mix.mixOutAtSeconds ?? 10;
      const previewSeek = Math.max(0, targetOut - 4);
      setQueueEnded(false);
      handleSeek(previewSeek);
      setIsPlaying(true);
      showToast(`Testing mashup live — crossfade starts in 4s`);
    },
    [handleSeek, showToast]
  );

  saveMixFromCueRef.current = handleSaveMixTransition;
  syncCueVolumeFromBusRef.current = (vol, isCueMuted) => {
    audioDevices.setCueVolume(vol);
    if (typeof isCueMuted === 'boolean') {
      audioDevices.setCueMuted(isCueMuted);
    }
  };

  const handleCueVolumeChange = useCallback(
    (nextVolume: number) => {
      audioDevices.setCueVolume(nextVolume);
      const nextMuted = nextVolume > 0 && audioDevices.cueMuted ? false : audioDevices.cueMuted;
      if (nextVolume > 0 && audioDevices.cueMuted) {
        audioDevices.setCueMuted(false);
      }
      syncBusRef.current?.post({
        type: 'CMD_SET_CUE_VOLUME',
        senderId,
        volume: nextVolume,
        muted: nextMuted,
      });
    },
    [audioDevices, senderId]
  );

  const handleToggleCueMute = useCallback(() => {
    const nextMuted = !audioDevices.cueMuted;
    audioDevices.setCueMuted(nextMuted);
    syncBusRef.current?.post({
      type: 'CMD_SET_CUE_VOLUME',
      senderId,
      volume: audioDevices.cueVolume,
      muted: nextMuted,
    });
  }, [audioDevices, senderId]);

  // Switch active audio output between Main AUX and Headphones across both the Audio Output Bridge and native setPreferredSinkId()
  useEffect(() => {
    saveAudioRoutingSnapshot(audioRoutingState);
    syncBusRef.current?.post({
      type: 'STATE_AUDIO_ROUTING',
      senderId,
      payload: audioRoutingState,
    });
    if (audioDevices.capabilities.supportsPreferredSinkId) {
      void applyWindowPreferredAudioOutput(window, audioRoutingState.activeDeviceId);
    }
  }, [
    audioRoutingState,
    audioDevices.capabilities.supportsPreferredSinkId,
    senderId,
  ]);

  const handleSaveQueueAs = useCallback(
    (name: string) => {
      const clonedItems = cloneQueueItemsWithMashups(queueState.items);
      const mashupCount = countQueueMashups(clonedItems);
      const nextSaved: SavedQueue = {
        id: `sq-${Date.now()}`,
        name,
        items: clonedItems,
        crossfade: { ...crossfade },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setSavedQueues((prev) => [nextSaved, ...prev]);
      setActiveQueueName(name);
      showToast(
        mashupCount > 0
          ? `Saved "${name}" (${clonedItems.length} tracks, ${mashupCount} mashup${mashupCount === 1 ? '' : 's'})`
          : `Saved queue "${name}"`
      );
    },
    [crossfade, queueState.items, showToast]
  );

  const handleUpdateSavedQueue = useCallback(
    (id: string) => {
      if (queueState.items.length === 0) return;
      const clonedItems = cloneQueueItemsWithMashups(queueState.items);
      const mashupCount = countQueueMashups(clonedItems);
      let updatedName = '';
      setSavedQueues((prev) =>
        prev.map((sq) => {
          if (sq.id !== id) return sq;
          updatedName = sq.name;
          return {
            ...sq,
            items: clonedItems,
            crossfade: { ...crossfade },
            updatedAt: Date.now(),
          };
        })
      );
      if (updatedName) {
        setActiveQueueName(updatedName);
        showToast(
          mashupCount > 0
            ? `Updated "${updatedName}" (${clonedItems.length} tracks, ${mashupCount} mashup${mashupCount === 1 ? '' : 's'})`
            : `Updated "${updatedName}" (${clonedItems.length} tracks)`
        );
      }
    },
    [crossfade, queueState.items, showToast]
  );

  const handleLoadSavedQueue = useCallback(
    (saved: SavedQueue, mode: 'replace' | 'append') => {
      if (mode === 'replace') {
        const cloned = appendTracks({ items: [], currentIndex: -1 }, saved.items);
        const mashupCount = countQueueMashups(cloned.items);
        setQueueState(cloned);
        if (saved.crossfade) {
          setCrossfade(saved.crossfade);
        }
        setActiveQueueName(saved.name);
        setQueueEnded(false);
        setCurrentTime(0);
        resumeTimeRef.current = 0;
        setTransitionInfo((t) => ({ trigger: 'manual', nonce: t.nonce + 1 }));
        setIsPlaying(cloned.items.length > 0);
        showToast(
          mashupCount > 0
            ? `Loaded "${saved.name}" (${cloned.items.length} tracks, ${mashupCount} mashup${mashupCount === 1 ? '' : 's'})`
            : `Loaded "${saved.name}"`
        );
      } else {
        const added = appendTracks({ items: [], currentIndex: -1 }, saved.items);
        const mashupCount = countQueueMashups(added.items);
        setQueueState((prev) => appendTracks(prev, saved.items));
        setQueueEnded(false);
        showToast(
          mashupCount > 0
            ? `Appended ${saved.items.length} tracks (${mashupCount} mashup${mashupCount === 1 ? '' : 's'}) from "${saved.name}"`
            : `Appended ${saved.items.length} tracks from "${saved.name}"`
        );
      }
    },
    [showToast]
  );

  const handleDeleteSavedQueue = useCallback((id: string) => {
    setSavedQueues((prev) => prev.filter((q) => q.id !== id));
  }, []);

  const handleStartEmptyQueue = useCallback(() => {
    setActiveQueueName('New Personal Queue');
    setQueueState({ items: [], currentIndex: -1 });
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setQueueEnded(false);
    showToast('Started fresh empty personal queue');
  }, [showToast]);

  const handleImportQueue = useCallback(
    (
      name: string,
      importedItems: QueueItem[],
      importedCrossfade?: CrossfadeSettings
    ) => {
      const next = appendTracks({ items: [], currentIndex: -1 }, importedItems);
      const mashupCount = countQueueMashups(next.items);
      setActiveQueueName(name);
      setQueueState(next);
      if (importedCrossfade) {
        setCrossfade(importedCrossfade);
      }
      setQueueEnded(false);
      setCurrentTime(0);
      resumeTimeRef.current = 0;
      setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
      setIsPlaying(next.items.length > 0);
      showToast(
        mashupCount > 0
          ? `Imported "${name}" (${next.items.length} tracks, ${mashupCount} mashup${mashupCount === 1 ? '' : 's'})`
          : `Imported "${name}" (${next.items.length} tracks)`
      );
    },
    [showToast]
  );

  const handleToggleCrossfadeSessionPaused = useCallback(() => {
    setCrossfadeSessionPaused((prev) => {
      const next = !prev;
      showToast(
        next ? 'Crossfade paused for this session' : 'Crossfade resumed for this session'
      );
      return next;
    });
  }, [showToast]);

  const handleToggleFullSongBuffer = useCallback(() => {
    setCrossfade((prev) => {
      const nextFull = !prev.preloadFullSong;
      showToast(
        nextFull
          ? 'Buffering entire queued songs for mid-song mashups'
          : 'Switched back to fast 10s intro pre-buffering'
      );
      return {
        ...prev,
        preloadFullSong: nextFull,
        preloadNextTrack: nextFull ? true : prev.preloadNextTrack,
      };
    });
  }, [showToast]);

  // --- Link Phone (Append-Only QR Guest Queue: Fixed per Account default or Variable) ---

  const buildRemoteSnapshotPayload = useCallback(() => {
    const snap = latestStateRef.current;
    return {
      nowPlayingTitle: snap.currentTrack?.title,
      nowPlayingArtist: snap.currentTrack?.artist,
      nowPlaying: snap.currentTrack
        ? {
            ...toRemoteQueuePreviewItem(snap.currentTrack),
            elapsedSeconds: Math.max(0, Math.floor(snap.currentTime)),
            isPlaying: snap.isPlaying,
          }
        : null,
      queueLength: snap.queueState.items.length,
      repeatMode: snap.repeatMode,
      upNext: buildRemoteQueuePreview(snap.queueState, snap.repeatMode, 50),
    };
  }, []);

  const ensureAndActivateFixed = useCallback(
    async (
      creds: RemoteSessionCredentials,
      targetScope: string,
      lastSeq: number
    ) => {
      const ensured = await ensureRemoteSession({
        sessionId: creds.sessionId,
        hostToken: creds.hostToken,
        guestToken: creds.guestToken,
        ...buildRemoteSnapshotPayload(),
      });
      remoteLastSeqRef.current = lastSeq;
      setRemoteSession(ensured);
      saveFixedRemoteSession(
        { credentials: ensured, lastSeq, paused: false },
        targetScope
      );
      return ensured;
    },
    [buildRemoteSnapshotPayload]
  );

  const handleCreateRemoteSession = useCallback(
    async (modeOverride?: RemoteQrMode, scopeOverride?: string) => {
      const activeMode = modeOverride ?? remoteQrMode;
      const targetScope = scopeOverride ?? accountScope;
      setRemoteLoading(true);
      setRemoteError(null);
      try {
        if (remoteSession) {
          await revokeRemoteSession(
            remoteSession.sessionId,
            remoteSession.hostToken
          ).catch(() => {});
        }
        const next = await createRemoteSession();
        remoteLastSeqRef.current = 0;
        seenRemoteRequestIdsRef.current.clear();
        setRemoteAddedHistory([]);
        setRemoteSession(next);
        if (activeMode === 'fixed') {
          saveFixedRemoteSession(
            { credentials: next, lastSeq: 0, paused: false },
            targetScope
          );
        }
        void sendRemoteHeartbeat(
          next.sessionId,
          next.hostToken,
          buildRemoteSnapshotPayload()
        ).catch(() => {});
      } catch (err) {
        setRemoteError(
          err instanceof Error ? err.message : 'Could not create QR phone session'
        );
      } finally {
        setRemoteLoading(false);
      }
    },
    [remoteQrMode, accountScope, remoteSession, buildRemoteSnapshotPayload]
  );

  const handleChangeRemoteQrMode = useCallback(
    async (nextMode: RemoteQrMode) => {
      if (nextMode === remoteQrMode) return;
      saveRemoteQrMode(nextMode, accountScope);
      setRemoteQrMode(nextMode);
      setRemoteError(null);

      if (nextMode === 'fixed') {
        const existingFixed = loadFixedRemoteSession(accountScope);
        if (existingFixed) {
          setRemoteLoading(true);
          try {
            if (
              remoteSession &&
              remoteSession.sessionId !== existingFixed.credentials.sessionId
            ) {
              await revokeRemoteSession(
                remoteSession.sessionId,
                remoteSession.hostToken
              ).catch(() => {});
            }
            seenRemoteRequestIdsRef.current.clear();
            setRemoteAddedHistory([]);
            await ensureAndActivateFixed(
              existingFixed.credentials,
              accountScope,
              existingFixed.lastSeq
            );
            showToast(`Restored fixed QR for ${remoteAccountLabel}`);
          } catch {
            await handleCreateRemoteSession('fixed', accountScope);
          } finally {
            setRemoteLoading(false);
          }
          return;
        }

        if (remoteSession) {
          // Promote current live session as the permanent fixed QR for this account
          saveFixedRemoteSession(
            {
              credentials: remoteSession,
              lastSeq: remoteLastSeqRef.current,
              paused: false,
            },
            accountScope
          );
          showToast(`Fixed current QR code to ${remoteAccountLabel}`);
          return;
        }

        await handleCreateRemoteSession('fixed', accountScope);
        return;
      }

      // Variable mode: rotate immediately into a fresh one-time session
      await handleCreateRemoteSession('variable', accountScope);
      showToast('Switched to variable QR (new code every session)');
    },
    [
      remoteQrMode,
      accountScope,
      remoteSession,
      remoteAccountLabel,
      ensureAndActivateFixed,
      handleCreateRemoteSession,
      showToast,
    ]
  );

  const handleStopRemoteSession = useCallback(async () => {
    const active = remoteSession;
    setRemoteSession(null);
    setQrOverlayVisible(false);
    setShowFloatingQr(false);
    if (remoteQrMode === 'fixed') {
      const existing = loadFixedRemoteSession(accountScope);
      if (existing) {
        saveFixedRemoteSession({ ...existing, paused: true }, accountScope);
      }
    }
    setShowLinkPhoneModal(false);
    if (active) {
      await revokeRemoteSession(active.sessionId, active.hostToken).catch(() => {});
    }
    showToast('Disconnected linked phones');
  }, [remoteSession, remoteQrMode, accountScope, showToast]);

  const ensureQrSessionActive = useCallback(() => {
    if (remoteSession) {
      if (remoteQrMode === 'fixed') {
        void ensureAndActivateFixed(
          remoteSession,
          accountScope,
          remoteLastSeqRef.current
        ).catch(() => {
          void handleCreateRemoteSession('fixed', accountScope);
        });
      } else {
        void sendRemoteHeartbeat(
          remoteSession.sessionId,
          remoteSession.hostToken,
          buildRemoteSnapshotPayload()
        ).catch((err) => {
          if (err instanceof ApiRequestError && (err.status === 404 || err.status === 410)) {
            void handleCreateRemoteSession('variable', accountScope);
          }
        });
      }
      return;
    }

    if (remoteQrMode === 'fixed') {
      const existingFixed = loadFixedRemoteSession(accountScope);
      if (existingFixed) {
        setRemoteLoading(true);
        void ensureAndActivateFixed(
          existingFixed.credentials,
          accountScope,
          existingFixed.lastSeq
        )
          .catch(() => handleCreateRemoteSession('fixed', accountScope))
          .finally(() => setRemoteLoading(false));
        return;
      }
    }

    void handleCreateRemoteSession(remoteQrMode, accountScope);
  }, [
    remoteSession,
    remoteQrMode,
    accountScope,
    ensureAndActivateFixed,
    handleCreateRemoteSession,
    buildRemoteSnapshotPayload,
  ]);

  const handleToggleQrOverlay = useCallback(
    (forcedVisible?: boolean) => {
      const next =
        typeof forcedVisible === 'boolean'
          ? forcedVisible
          : !latestStateRef.current.qrOverlayVisible;
      if (next && !latestStateRef.current.remoteSession) {
        ensureQrSessionActive();
      }
      setQrOverlayVisible(next);
    },
    [ensureQrSessionActive]
  );

  const handleChangeQrOverlayLayout = useCallback(
    (layout: QrOverlayLayout) => {
      setQrOverlayLayout(layout);
      if (!latestStateRef.current.qrOverlayVisible) {
        if (!latestStateRef.current.remoteSession) {
          ensureQrSessionActive();
        }
        setQrOverlayVisible(true);
      }
    },
    [ensureQrSessionActive]
  );

  const handleToggleQueueOverlay = useCallback((forcedVisible?: boolean) => {
    setQueueOverlayVisible((prev) =>
      typeof forcedVisible === 'boolean' ? forcedVisible : !prev
    );
  }, []);

  ensureQrSessionRef.current = ensureQrSessionActive;
  toggleQrOverlayRef.current = handleToggleQrOverlay;
  toggleQueueOverlayRef.current = handleToggleQueueOverlay;

  const handleOpenFloatingQr = useCallback(() => {
    setShowFloatingQr(true);
    ensureQrSessionActive();
  }, [ensureQrSessionActive]);

  const handleOpenQrPopoutWindow = useCallback(() => {
    ensureQrSessionActive();
    if (qrWinRef.current && !qrWinRef.current.closed) {
      qrWinRef.current.focus();
      broadcastSnapshot();
      return;
    }
    const win = window.open(
      '/qr',
      'musique-qr-popout',
      'width=460,height=660,menubar=no,toolbar=no,location=no,status=no'
    );
    if (!win) {
      setShowFloatingQr(true);
      showToast('Popup blocked — opened Floating QR Pop-Out instead');
      return;
    }
    qrWinRef.current = win;
    window.setTimeout(() => broadcastSnapshot(), 250);
    showToast('Opened QR Pop-Out window for another display');
  }, [ensureQrSessionActive, broadcastSnapshot, showToast]);

  const handleOpenLinkPhoneModal = useCallback(() => {
    setShowLinkPhoneModal(true);
    setRemoteError(null);
    ensureQrSessionActive();
  }, [ensureQrSessionActive]);

  // Sync account-scoped Fixed vs Variable QR on initial mount & when switching accounts
  useEffect(() => {
    let cancelled = false;
    const scopeChanged = prevAccountScopeRef.current !== accountScope;
    prevAccountScopeRef.current = accountScope;

    const mode = loadRemoteQrMode(accountScope);
    setRemoteQrMode(mode);
    setRemoteError(null);

    if (scopeChanged) {
      setRemoteAddedHistory([]);
      seenRemoteRequestIdsRef.current.clear();
    }

    if (mode === 'fixed') {
      const savedFixed = loadFixedRemoteSession(accountScope);
      if (savedFixed && !savedFixed.paused) {
        remoteLastSeqRef.current = savedFixed.lastSeq;
        setRemoteSession(savedFixed.credentials);
        void ensureRemoteSession({
          sessionId: savedFixed.credentials.sessionId,
          hostToken: savedFixed.credentials.hostToken,
          guestToken: savedFixed.credentials.guestToken,
          ...buildRemoteSnapshotPayload(),
        })
          .then((ensured) => {
            if (cancelled) return;
            setRemoteSession(ensured);
            saveFixedRemoteSession(
              { credentials: ensured, lastSeq: remoteLastSeqRef.current, paused: false },
              accountScope
            );
          })
          .catch(() => {});
      } else if (scopeChanged) {
        remoteLastSeqRef.current = 0;
        setRemoteSession(null);
        if (showLinkPhoneModal && !savedFixed) {
          void handleCreateRemoteSession('fixed', accountScope);
        }
      }
    } else if (scopeChanged) {
      remoteLastSeqRef.current = 0;
      setRemoteSession(null);
      if (showLinkPhoneModal) {
        void handleCreateRemoteSession('variable', accountScope);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [accountScope]);

  // Poll incoming append-only track additions from linked phones
  useEffect(() => {
    if (!remoteSession) return;

    let cancelled = false;
    const pollInbox = async () => {
      try {
        const res = await fetchRemoteInbox(
          remoteSession.sessionId,
          remoteSession.hostToken,
          remoteLastSeqRef.current
        );
        if (cancelled) return;

        if (!res.active) {
          setRemoteSession(null);
          return;
        }

        const fresh = res.requests.filter(
          (item) => !seenRemoteRequestIdsRef.current.has(item.requestId)
        );
        if (fresh.length === 0) return;

        let maxSeq = remoteLastSeqRef.current;
        for (const item of fresh) {
          seenRemoteRequestIdsRef.current.add(item.requestId);
          if (item.seq > maxSeq) maxSeq = item.seq;
        }
        remoteLastSeqRef.current = maxSeq;
        if (remoteQrMode === 'fixed') {
          saveFixedRemoteSession(
            { credentials: remoteSession, lastSeq: maxSeq, paused: false },
            accountScope
          );
        }

        const tracksToAppend = fresh.map((item) => ({
          ...item.track,
          addedBy: item.addedBy,
          remoteRequestId: item.requestId,
        }));
        setQueueEnded(false);
        setQueueState((prev) => {
          const wasEmpty = prev.items.length === 0;
          const next = appendTracks(prev, tracksToAppend);
          if (wasEmpty) {
            resumeTimeRef.current = 0;
            setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
            setIsPlaying(true);
          }
          return next;
        });

        setRemoteAddedHistory((prev) => [...[...fresh].reverse(), ...prev].slice(0, 50));

        const first = fresh[0];
        const senderLabel = first.addedBy || 'Phone';
        showToast(
          fresh.length === 1
            ? `${senderLabel} added "${first.track.title}" to queue`
            : `Added ${fresh.length} songs from linked phone`
        );
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiRequestError && (err.status === 404 || err.status === 410)) {
          if (remoteQrMode === 'fixed') {
            // Silently restore fixed session on cache eviction while tab stayed open
            void ensureAndActivateFixed(
              remoteSession,
              accountScope,
              remoteLastSeqRef.current
            ).catch(() => setRemoteSession(null));
          } else {
            setRemoteSession(null);
          }
        } else if (err instanceof ApiRequestError && err.status === 403) {
          setRemoteSession(null);
        }
      }
    };

    void pollInbox();
    const timer = window.setInterval(() => void pollInbox(), 2200);
    const onFocus = () => void pollInbox();
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [
    remoteSession,
    remoteQrMode,
    accountScope,
    ensureAndActivateFixed,
    showToast,
  ]);

  // Keep linked phones updated with read-only Now Playing + Up Next queue
  useEffect(() => {
    if (!remoteSession) return;
    const sync = () => {
      void sendRemoteHeartbeat(
        remoteSession.sessionId,
        remoteSession.hostToken,
        buildRemoteSnapshotPayload()
      ).catch(() => {});
    };
    sync();
    if (!isPlaying) return;
    const timer = window.setInterval(sync, 8000);
    return () => window.clearInterval(timer);
  }, [
    remoteSession,
    buildRemoteSnapshotPayload,
    queueState.items,
    queueState.currentIndex,
    repeatMode,
    isPlaying,
    currentTrack?.queueItemId,
  ]);

  // Keyboard shortcuts outside text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        if (latestStateRef.current.currentTrack) {
          e.preventDefault();
          setQueueEnded(false);
          setIsPlaying((p) => !p);
        }
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'v') {
        setMediaView((v) =>
          v === 'video' ? 'picture' : v === 'picture' ? 'lyrics' : 'video'
        );
      } else if (e.key.toLowerCase() === 'c') {
        setCaptionsEnabled((c) => !c);
      } else if (e.code === 'ArrowRight' && latestStateRef.current.currentTrack) {
        handleSeek(latestStateRef.current.currentTime + 5);
      } else if (e.code === 'ArrowLeft' && latestStateRef.current.currentTrack) {
        handleSeek(Math.max(0, latestStateRef.current.currentTime - 5));
      } else if (
        e.code === 'Escape' &&
        latestStateRef.current.displayTarget === 'popout' &&
        !document.fullscreenElement
      ) {
        setDisplayTarget('stage');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSeek]);

  // Split pane dragging handlers
  const startSplitDrag = (side: 'left' | 'right', startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const startX = startEvent.clientX;
    const initLeft = leftWidthPct;
    const initRight = rightWidthPct;
    const vw = window.innerWidth;

    const onMove = (ev: MouseEvent) => {
      const deltaPct = ((ev.clientX - startX) / vw) * 100;
      if (side === 'left') {
        const nextLeft = Math.min(44, Math.max(20, initLeft + deltaPct));
        if (100 - nextLeft - initRight >= 26) {
          setLeftWidthPct(nextLeft);
        }
      } else {
        const nextRight = Math.min(42, Math.max(20, initRight - deltaPct));
        if (100 - initLeft - nextRight >= 26) {
          setRightWidthPct(nextRight);
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsPopoutFullscreen(
        Boolean(
          document.fullscreenElement &&
            document.fullscreenElement === playerHostRef.current
        )
      );
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleExternalFullscreen = useCallback(async () => {
    if (latestStateRef.current.displayTarget === 'popout') {
      const host = playerHostRef.current;
      if (!host) return;
      try {
        if (!document.fullscreenElement) {
          await host.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        showToast('Fullscreen permission was blocked by browser');
      }
      return;
    }

    if (latestStateRef.current.displayTarget === 'dedicated') {
      dedicatedWinRef.current?.focus();
      syncBusRef.current?.post({ type: 'CMD_TOGGLE_FULLSCREEN', senderId });
      showToast('Focused Dedicated Display — press F or click top-right icon for fullscreen');
    }
  }, [senderId, showToast]);

  // Pop-out drag & resize handlers
  const startPopoutDrag = (e: React.MouseEvent) => {
    if (document.fullscreenElement || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initLeft = popoutRect.left;
    const initTop = popoutRect.top;

    const onMove = (ev: MouseEvent) => {
      const nextLeft = Math.min(
        window.innerWidth - popoutRect.width - 8,
        Math.max(8, initLeft + (ev.clientX - startX))
      );
      const nextTop = Math.min(
        window.innerHeight - popoutRect.height - 8,
        Math.max(56, initTop + (ev.clientY - startY))
      );
      setPopoutRect((prev) => ({ ...prev, left: nextLeft, top: nextTop }));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startPopoutResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const initW = popoutRect.width;
    const initH = popoutRect.height;

    const onMove = (ev: MouseEvent) => {
      const nextW = Math.min(720, Math.max(280, initW + (ev.clientX - startX)));
      const nextH = Math.min(480, Math.max(180, initH + (ev.clientY - startY)));
      setPopoutRect((prev) => ({ ...prev, width: nextW, height: nextH }));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Compute whether local DualDeckPlayer is actively playing audio & where its host renders.
  // Music keeps playing seamlessly on the main host during Pop-Out, during Dedicated Display
  // in default keep-main mode, and until an external audio-hosting window signals it is playing.
  const isLocalAudioActive =
    Boolean(currentTrack) &&
    !(displayTarget === 'pip' && pipAudioReady) &&
    !(
      displayTarget === 'dedicated' &&
      dedicatedAudioMode === 'transfer' &&
      dedicatedAudioReady
    );

  const stageVisibleOnScreen =
    displayTarget === 'stage' && (isDesktop || mobileTab === 'stage');

  const isPopoutVisible = displayTarget === 'popout';

  const dualDeckTarget: DualDeckTarget | null = useMemo(() => {
    if (!currentTrack) return null;
    return {
      track: currentTrack,
      itemKey: `${currentTrack.queueItemId}-${transitionInfo.nonce}`,
      trigger: transitionInfo.trigger,
      resumeTime: resumeTimeRef.current,
      fadeDurationSeconds: transitionInfo.fadeDurationSeconds,
      fadeCurve: transitionInfo.fadeCurve,
    };
  }, [currentTrack, transitionInfo]);

  const nextTrackStartSeconds = useMemo(() => {
    if (!currentTrack || !nextUpTrack) return 0;
    if (!isMatchingMixTransition(currentTrack.mixTransition, nextUpTrack.queueItemId)) {
      return 0;
    }
    return Math.max(0, currentTrack.mixTransition?.nextStartAtSeconds ?? 0);
  }, [currentTrack, nextUpTrack]);

  // Single persistent host geometry (keeps YT iframe alive with ZERO reload between Stage & Popout!)
  // Drop behind modal backdrops when any modal is open so native/composited iframes never occlude modals.
  const anyModalOpen =
    showCrossfadeModal ||
    showAudioDevicesModal ||
    showQlcModal ||
    showLinkPhoneModal ||
    showAuthModal ||
    editingMixIndex !== null;
  const hostStyle: React.CSSProperties = !currentTrack
    ? { display: 'none' }
    : anyModalOpen
      ? {
          position: 'fixed',
          left: -9999,
          top: -9999,
          width: stageRect?.width ?? 320,
          height: stageRect?.height ?? 180,
          opacity: 0,
          pointerEvents: 'none',
          zIndex: -1,
        }
      : isPopoutVisible
        ? {
            position: 'fixed',
            left: popoutRect.left,
            top: popoutRect.top,
            width: popoutRect.width,
            height: popoutRect.height,
            zIndex: 50,
          }
        : stageVisibleOnScreen && stageRect
          ? {
              position: 'fixed',
              left: stageRect.left,
              top: stageRect.top,
              width: stageRect.width,
              height: stageRect.height,
              zIndex: 20,
            }
          : {
              // Keep player in-viewport & full-sized behind the opaque stage card so Chrome never throttles or pauses audio
              position: 'fixed',
              left: stageRect?.left ?? 0,
              top: stageRect?.top ?? 52,
              width: stageRect?.width ?? 320,
              height: stageRect?.height ?? 180,
              opacity: 0.001,
              pointerEvents: 'none',
              zIndex: 0,
            };

  const centerWidthPct = Math.max(24, 100 - leftWidthPct - rightWidthPct);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#07070b] text-zinc-100">
      {/* Top App Bar */}
      <header className="h-13 px-4 border-b border-white/[0.08] bg-[#0b0b12]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 z-30">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center shadow-[0_0_20px_rgba(244,63,94,0.35)]">
            <Music className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-lg font-bold tracking-tight text-white">
              musique
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/[0.05] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
              <Lock className="w-2.5 h-2.5 text-emerald-400" />
              Personal Queue
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowAudioDevicesModal(true)}
            title={
              audioDevices.audioBridgeActive
                ? `Live Audio Bridge Routed: ${audioDevices.audioBridgeDeviceLabel || audioRoutingState.activeDeviceLabel}`
                : 'Detect laptop audio devices & route Main AUX vs Headphones'
            }
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ml-1 ${
              audioDevices.audioBridgeActive
                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/45 text-emerald-100'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-zinc-200'
            }`}
          >
            <Headphones
              className={`w-3.5 h-3.5 shrink-0 ${
                audioDevices.audioBridgeActive ? 'text-emerald-300' : 'text-emerald-400'
              }`}
            />
            <span>
              {audioDevices.audioBridgeActive
                ? isInlineCuePlaying
                  ? 'Audio • HP Cue'
                  : 'Audio • AUX Live'
                : `Audio${audioDevices.mergedDevices.length > 0 ? ` (${audioDevices.mergedDevices.length})` : ''}`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowQlcModal(true)}
            title="Link Musique directly to QLC+ 5 lights with zero-delay beat & sync offset"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
              qlcLink.status.enabled
                ? qlcLink.status.connected
                  ? 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/45 text-sky-100'
                  : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/45 text-amber-100'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-zinc-200'
            }`}
          >
            <Lightbulb
              className={`w-3.5 h-3.5 shrink-0 ${
                qlcLink.status.enabled
                  ? qlcLink.status.connected
                    ? 'text-sky-300'
                    : 'text-amber-300'
                  : 'text-zinc-400'
              }`}
            />
            <span>
              {qlcLink.status.enabled
                ? qlcLink.status.connected
                  ? 'Lights • Live'
                  : 'Lights • Linking'
                : 'Lights'}
            </span>
          </button>
        </div>

        {/* Mobile Tab Switcher */}
        {!isDesktop && (
          <div className="flex items-center gap-1 rounded-xl bg-white/[0.05] p-1 border border-white/10">
            <button
              type="button"
              onClick={() => setMobileTab('search')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                mobileTab === 'search' ? 'bg-rose-500 text-white' : 'text-zinc-400'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('stage')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                mobileTab === 'stage' ? 'bg-rose-500 text-white' : 'text-zinc-400'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Player</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('queue')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                mobileTab === 'queue' ? 'bg-rose-500 text-white' : 'text-zinc-400'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" />
              <span>Queue ({queueState.items.length})</span>
            </button>
          </div>
        )}

        {/* Quick Status + Google Account Sign-In */}
        <div className="flex items-center gap-2.5 text-xs text-zinc-400">
          <div className="hidden lg:flex items-center gap-2">
            <span>
              Display:{' '}
              <strong className="text-zinc-200 capitalize">
                {displayTarget === 'stage'
                  ? 'Split Screen'
                  : displayTarget === 'popout'
                    ? 'Floating Pop-Out'
                    : displayTarget === 'pip'
                      ? 'OS Window'
                      : 'Dedicated Display'}
              </strong>
            </span>
            <span className="text-zinc-700">•</span>
            <span>
              Mode:{' '}
              <strong className="text-zinc-200">
                {mediaView === 'video'
                  ? 'Video'
                  : mediaView === 'lyrics'
                    ? 'Lyrics'
                    : 'Picture'}
              </strong>
            </span>
            {(leftWidthPct !== 30 || rightWidthPct !== 28) && (
              <button
                type="button"
                onClick={() => {
                  setLeftWidthPct(30);
                  setRightWidthPct(28);
                }}
                className="ml-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] px-2 py-0.5 text-[11px] text-zinc-300 cursor-pointer"
              >
                Reset Split
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleOpenLinkPhoneModal}
              title="Link a phone via QR code (search & add to queue only)"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                remoteSession
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-200'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-zinc-200'
              }`}
            >
              {remoteSession && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              )}
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Link Phone</span>
              {remoteAddedHistory.length > 0 && (
                <span className="rounded-full bg-emerald-500/25 px-1.5 py-0.2 text-[10px] tabular-nums text-emerald-100">
                  {remoteAddedHistory.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                showFloatingQr ? setShowFloatingQr(false) : handleOpenFloatingQr()
              }
              title="Pop out QR code (float inside app or send to another display)"
              aria-label="Pop out QR code"
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium transition cursor-pointer ${
                showFloatingQr
                  ? 'bg-rose-500/20 border-rose-400/45 text-rose-100'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-zinc-300'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <ExternalLink className="w-3 h-3 shrink-0 hidden md:inline" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAuthModal(true)}
            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
              googleUser
                ? 'bg-white/[0.07] hover:bg-white/[0.12] border-white/15 text-zinc-100'
                : 'bg-white hover:bg-zinc-100 border-white text-zinc-900 font-semibold shadow-sm'
            }`}
          >
            {googleUser ? (
              <>
                {googleUser.picture ? (
                  <img
                    src={googleUser.picture}
                    alt={googleUser.name}
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 rounded-full object-cover"
                  />
                ) : (
                  <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {googleUser.name[0]?.toUpperCase() || 'G'}
                  </span>
                )}
                <span className="max-w-[110px] truncate">{googleUser.name}</span>
              </>
            ) : (
              <>
                <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  G
                </span>
                <span className="hidden sm:inline">Sign in with Google</span>
                <span className="sm:hidden">Sign in</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        {isDesktop ? (
          <>
            {/* Left Pane: Song Search */}
            <div style={{ width: `${leftWidthPct}%` }} className="h-full min-h-0 shrink-0">
              <SearchPane
                recentSearches={recentSearches}
                googleUser={googleUser}
                googleClientId={googleClientId}
                recommendations={recommendations}
                recommendationReason={recommendationReason}
                recommendationsLoading={recommendationsLoading}
                syncingYouTube={syncingYouTube}
                onRefreshRecommendations={() =>
                  setRecommendationsNonce((n) => n + 1)
                }
                onSyncYouTubeRecommendations={() =>
                  void handleSyncYouTubeRecommendations()
                }
                onOpenGoogleAuth={() => setShowAuthModal(true)}
                onGoogleSignedIn={handleGoogleSignedIn}
                onRecordSearch={handleRecordSearch}
                onPlayNow={handlePlayNow}
                onPlayNext={handlePlayNext}
                onAddToQueue={handleAddToQueue}
                onCreateQueueFromTracks={handleCreateQueueFromTracks}
              />
            </div>

            {/* Resizer 1 */}
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={(e) => startSplitDrag('left', e)}
              onDoubleClick={() => setLeftWidthPct(30)}
              title="Drag to resize Search pane (double-click to reset)"
              className="w-1.5 h-full cursor-col-resize bg-transparent hover:bg-rose-500/40 active:bg-rose-500 transition-colors shrink-0 z-20"
            />

            {/* Center Pane: Now Playing Stage */}
            <div style={{ width: `${centerWidthPct}%` }} className="h-full min-h-0 min-w-0 flex-1">
              <StagePane
                currentTrack={currentTrack}
                currentIndex={queueState.currentIndex}
                queueLength={queueState.items.length}
                isPlaying={isPlaying}
                currentTime={currentTime}
                duration={duration}
                volume={volume}
                muted={muted}
                mediaView={mediaView}
                captionsEnabled={captionsEnabled}
                hasLyrics={Boolean(currentLyrics?.lines.length)}
                lyricsSynced={Boolean(currentLyrics?.synced)}
                lyricsLoading={lyricsLoading}
                displayTarget={displayTarget}
                dedicatedAudioMode={dedicatedAudioMode}
                repeatMode={repeatMode}
                queueEnded={queueEnded}
                playerError={playerError}
                crossfade={crossfade}
                crossfadeSessionPaused={crossfadeSessionPaused}
                isCrossfading={isCrossfading}
                isExternalFullscreen={isPopoutFullscreen}
                qrOverlayVisible={qrOverlayVisible}
                qrOverlayLayout={qrOverlayLayout}
                qrJoinUrl={qrJoinUrl}
                remoteAddedCount={remoteAddedHistory.length}
                queueOverlayVisible={queueOverlayVisible}
                upcomingQueue={upcomingQueueAll}
                upcomingTotalCount={upcomingQueueAll.length}
                stageSlotRef={stageSlotRef}
                onTogglePlay={() => {
                  setQueueEnded(false);
                  setIsPlaying((p) => !p);
                }}
                onPrev={handlePrev}
                onNext={handleNext}
                onSeek={handleSeek}
                onVolumeChange={(v) => {
                  setVolume(v);
                  if (v > 0 && muted) setMuted(false);
                }}
                onToggleMute={() => setMuted((m) => !m)}
                cueVolume={audioDevices.cueVolume}
                cueMuted={audioDevices.cueMuted}
                auxDeviceLabel={audioDevices.selectedMainDevice?.label}
                cueDeviceLabel={audioDevices.selectedCueDevice?.label}
                onCueVolumeChange={handleCueVolumeChange}
                onToggleCueMute={handleToggleCueMute}
                onMediaViewChange={setMediaView}
                onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
                onDisplayTargetChange={handleDisplayTargetChange}
                onDedicatedAudioModeChange={handleDedicatedAudioModeChange}
                onCycleRepeat={handleCycleRepeat}
                onOpenCrossfade={() => setShowCrossfadeModal(true)}
                onToggleQrOverlay={() => handleToggleQrOverlay()}
                onQrOverlayLayoutChange={handleChangeQrOverlayLayout}
                onToggleQueueOverlay={() => handleToggleQueueOverlay()}
                onOpenQrPopoutWindow={handleOpenQrPopoutWindow}
                onToggleExternalFullscreen={() => void toggleExternalFullscreen()}
                onReplayCurrent={() => {
                  setQueueEnded(false);
                  handleSeek(0);
                  setIsPlaying(true);
                }}
                onReplayQueue={() => {
                  if (queueState.items.length === 0) return;
                  setQueueEnded(false);
                  setCurrentTime(0);
                  resumeTimeRef.current = 0;
                  setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
                  setQueueState((prev) => ({ ...prev, currentIndex: 0 }));
                  setIsPlaying(true);
                }}
              />
            </div>

            {/* Resizer 2 */}
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={(e) => startSplitDrag('right', e)}
              onDoubleClick={() => setRightWidthPct(28)}
              title="Drag to resize Queue pane (double-click to reset)"
              className="w-1.5 h-full cursor-col-resize bg-transparent hover:bg-rose-500/40 active:bg-rose-500 transition-colors shrink-0 z-20"
            />

            {/* Right Pane: Personal Music Queue */}
            <div style={{ width: `${rightWidthPct}%` }} className="h-full min-h-0 shrink-0">
              <QueuePane
                items={queueState.items}
                currentIndex={queueState.currentIndex}
                repeatMode={repeatMode}
                savedQueues={savedQueues}
                activeQueueName={activeQueueName}
                crossfadeEnabled={crossfade.enabled}
                crossfadeDurationSeconds={crossfade.durationSeconds}
                crossfadeSettings={crossfade}
                crossfadeSessionControlEnabled={crossfade.sessionControlEnabled}
                crossfadeSessionPaused={crossfadeSessionPaused}
                preloadFullSong={Boolean(crossfade.preloadFullSong)}
                preloadStatus={preloadStatus}
                prebufferMap={prebufferMap}
                onSelectTrack={handleSelectQueueTrack}
                onRemoveItem={handleRemoveQueueItem}
                onReorderItem={handleReorderQueueItem}
                onClearQueue={handleClearQueue}
                onShuffleOwnQueue={handleShuffleOwnQueue}
                onToggleCrossfadeSessionPaused={handleToggleCrossfadeSessionPaused}
                onOpenCrossfade={() => setShowCrossfadeModal(true)}
                onToggleFullSongBuffer={handleToggleFullSongBuffer}
                onEditMixTransition={(idx) => setEditingMixIndex(idx)}
                onClearMixTransition={(id) => handleSaveMixTransition(id, undefined)}
                onCycleRepeat={handleCycleRepeat}
                onSaveQueueAs={handleSaveQueueAs}
                onUpdateSavedQueue={handleUpdateSavedQueue}
                onLoadSavedQueue={handleLoadSavedQueue}
                onDeleteSavedQueue={handleDeleteSavedQueue}
                onStartEmptyQueue={handleStartEmptyQueue}
                onImportQueue={handleImportQueue}
              />
            </div>
          </>
        ) : (
          /* Mobile / Compact View */
          <div className="w-full h-full min-h-0">
            {mobileTab === 'search' && (
              <SearchPane
                recentSearches={recentSearches}
                googleUser={googleUser}
                googleClientId={googleClientId}
                recommendations={recommendations}
                recommendationReason={recommendationReason}
                recommendationsLoading={recommendationsLoading}
                syncingYouTube={syncingYouTube}
                onRefreshRecommendations={() =>
                  setRecommendationsNonce((n) => n + 1)
                }
                onSyncYouTubeRecommendations={() =>
                  void handleSyncYouTubeRecommendations()
                }
                onOpenGoogleAuth={() => setShowAuthModal(true)}
                onGoogleSignedIn={handleGoogleSignedIn}
                onRecordSearch={handleRecordSearch}
                onPlayNow={(t) => {
                  handlePlayNow(t);
                  setMobileTab('stage');
                }}
                onPlayNext={handlePlayNext}
                onAddToQueue={handleAddToQueue}
                onCreateQueueFromTracks={handleCreateQueueFromTracks}
              />
            )}
            {mobileTab === 'stage' && (
              <StagePane
                currentTrack={currentTrack}
                currentIndex={queueState.currentIndex}
                queueLength={queueState.items.length}
                isPlaying={isPlaying}
                currentTime={currentTime}
                duration={duration}
                volume={volume}
                muted={muted}
                mediaView={mediaView}
                captionsEnabled={captionsEnabled}
                hasLyrics={Boolean(currentLyrics?.lines.length)}
                lyricsSynced={Boolean(currentLyrics?.synced)}
                lyricsLoading={lyricsLoading}
                displayTarget={displayTarget}
                dedicatedAudioMode={dedicatedAudioMode}
                repeatMode={repeatMode}
                queueEnded={queueEnded}
                playerError={playerError}
                crossfade={crossfade}
                crossfadeSessionPaused={crossfadeSessionPaused}
                isCrossfading={isCrossfading}
                isExternalFullscreen={isPopoutFullscreen}
                qrOverlayVisible={qrOverlayVisible}
                qrOverlayLayout={qrOverlayLayout}
                qrJoinUrl={qrJoinUrl}
                remoteAddedCount={remoteAddedHistory.length}
                queueOverlayVisible={queueOverlayVisible}
                upcomingQueue={upcomingQueueAll}
                upcomingTotalCount={upcomingQueueAll.length}
                stageSlotRef={stageSlotRef}
                onTogglePlay={() => {
                  setQueueEnded(false);
                  setIsPlaying((p) => !p);
                }}
                onPrev={handlePrev}
                onNext={handleNext}
                onSeek={handleSeek}
                onVolumeChange={(v) => {
                  setVolume(v);
                  if (v > 0 && muted) setMuted(false);
                }}
                onToggleMute={() => setMuted((m) => !m)}
                cueVolume={audioDevices.cueVolume}
                cueMuted={audioDevices.cueMuted}
                auxDeviceLabel={audioDevices.selectedMainDevice?.label}
                cueDeviceLabel={audioDevices.selectedCueDevice?.label}
                onCueVolumeChange={handleCueVolumeChange}
                onToggleCueMute={handleToggleCueMute}
                onMediaViewChange={setMediaView}
                onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
                onDisplayTargetChange={handleDisplayTargetChange}
                onDedicatedAudioModeChange={handleDedicatedAudioModeChange}
                onCycleRepeat={handleCycleRepeat}
                onOpenCrossfade={() => setShowCrossfadeModal(true)}
                onToggleQrOverlay={() => handleToggleQrOverlay()}
                onQrOverlayLayoutChange={handleChangeQrOverlayLayout}
                onToggleQueueOverlay={() => handleToggleQueueOverlay()}
                onOpenQrPopoutWindow={handleOpenQrPopoutWindow}
                onToggleExternalFullscreen={() => void toggleExternalFullscreen()}
                onReplayCurrent={() => {
                  setQueueEnded(false);
                  handleSeek(0);
                  setIsPlaying(true);
                }}
                onReplayQueue={() => {
                  if (queueState.items.length === 0) return;
                  setQueueEnded(false);
                  setCurrentTime(0);
                  resumeTimeRef.current = 0;
                  setTransitionInfo((t) => ({ trigger: 'instant', nonce: t.nonce + 1 }));
                  setQueueState((prev) => ({ ...prev, currentIndex: 0 }));
                  setIsPlaying(true);
                }}
              />
            )}
            {mobileTab === 'queue' && (
              <QueuePane
                items={queueState.items}
                currentIndex={queueState.currentIndex}
                repeatMode={repeatMode}
                savedQueues={savedQueues}
                activeQueueName={activeQueueName}
                crossfadeEnabled={crossfade.enabled}
                crossfadeDurationSeconds={crossfade.durationSeconds}
                crossfadeSettings={crossfade}
                crossfadeSessionControlEnabled={crossfade.sessionControlEnabled}
                crossfadeSessionPaused={crossfadeSessionPaused}
                preloadFullSong={Boolean(crossfade.preloadFullSong)}
                preloadStatus={preloadStatus}
                prebufferMap={prebufferMap}
                onSelectTrack={(i) => {
                  handleSelectQueueTrack(i);
                  setMobileTab('stage');
                }}
                onRemoveItem={handleRemoveQueueItem}
                onReorderItem={handleReorderQueueItem}
                onClearQueue={handleClearQueue}
                onShuffleOwnQueue={handleShuffleOwnQueue}
                onToggleCrossfadeSessionPaused={handleToggleCrossfadeSessionPaused}
                onOpenCrossfade={() => setShowCrossfadeModal(true)}
                onToggleFullSongBuffer={handleToggleFullSongBuffer}
                onEditMixTransition={(idx) => setEditingMixIndex(idx)}
                onClearMixTransition={(id) => handleSaveMixTransition(id, undefined)}
                onCycleRepeat={handleCycleRepeat}
                onSaveQueueAs={handleSaveQueueAs}
                onUpdateSavedQueue={handleUpdateSavedQueue}
                onLoadSavedQueue={handleLoadSavedQueue}
                onDeleteSavedQueue={handleDeleteSavedQueue}
                onStartEmptyQueue={handleStartEmptyQueue}
                onImportQueue={handleImportQueue}
              />
            )}
          </div>
        )}
      </main>

      {/* Single Persistent Dual-Deck Player Host (Zero Reload across Stage <-> Pop-Out & Video <-> Picture) */}
      {dualDeckTarget && (
        <div
          ref={playerHostRef}
          style={
            isPopoutFullscreen && !anyModalOpen
              ? { position: 'fixed', inset: 0, width: '100vw', height: '100vh', zIndex: 50 }
              : hostStyle
          }
          onMouseDown={isPopoutVisible && !isPopoutFullscreen ? startPopoutDrag : undefined}
          onDoubleClick={
            isPopoutVisible ? () => void toggleExternalFullscreen() : undefined
          }
          className={`group flex flex-col overflow-hidden transition-[border-radius,box-shadow] duration-200 ${
            isPopoutFullscreen
              ? 'bg-black'
              : isPopoutVisible
                ? 'rounded-2xl p-[5px] bg-black/95 border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.85)] cursor-move'
                : 'rounded-2xl bg-black'
          }`}
        >
          {/* Pure edge-to-edge Video + Picture Dual-Deck Area (Zero Pop-Out UI bars) */}
          <div
            className={`relative flex-1 min-h-0 w-full bg-black overflow-hidden ${
              isPopoutFullscreen ? '' : 'rounded-xl'
            }`}
          >
            <DualDeckPlayer
              target={dualDeckTarget}
              nextTrack={nextUpTrack}
              nextTrackStartSeconds={nextTrackStartSeconds}
              active={isLocalAudioActive}
              isPlaying={isPlaying}
              volume={volume}
              muted={muted || isInlineCuePlaying}
              mediaView={mediaView}
              captionsEnabled={captionsEnabled}
              lyricsData={currentLyrics}
              lyricsLoading={lyricsLoading}
              playbackTime={currentTime}
              playbackDuration={duration}
              onSeek={handleSeek}
              onSwitchMediaView={setMediaView}
              crossfade={crossfade}
              crossfadeSessionPaused={crossfadeSessionPaused}
              compactArtwork={isPopoutVisible && !isPopoutFullscreen}
              pureArtwork={isPopoutVisible}
              artworkVariant={artworkVariant}
              onToggleArtworkVariant={() =>
                setArtworkVariant((v) => (v === 'cover' ? 'video-still' : 'cover'))
              }
              seekRequest={seekRequest}
              onTimeUpdate={(curr, dur) => {
                setCurrentTime(curr);
                if (dur > 0) setDuration(dur);
                maybeTriggerAutoCrossfade(curr, dur);
                if (
                  latestStateRef.current.displayTarget === 'dedicated' &&
                  latestStateRef.current.dedicatedAudioMode === 'keep-main'
                ) {
                  syncBusRef.current?.post({
                    type: 'MAIN_TIME_UPDATE',
                    senderId,
                    currentTime: curr,
                    duration: dur,
                    isPlaying: latestStateRef.current.isPlaying,
                  });
                }
                if (
                  latestStateRef.current.displayTarget === 'dedicated' &&
                  latestStateRef.current.dedicatedAudioMode === 'transfer' &&
                  !dedicatedAudioReady
                ) {
                  // Keep syncing timestamp until Dedicated Display finishes loading & takes over
                  resumeTimeRef.current = curr;
                }
              }}
              onPlayStateChange={(playing) => {
                if (isLocalAudioActive) {
                  setIsPlaying(playing);
                  if (playing) setQueueEnded(false);
                }
              }}
              onEnded={handleTrackEnded}
              onError={(msg) => setPlayerError(msg)}
              onCrossfadeStateChange={setIsCrossfading}
              onPreloadStatusChange={setPreloadStatus}
            />

            {/* Synced Audience Overlays (QR & Upcoming Queue) on Stage (Normal) and Floating Pop-Out */}
            {(stageVisibleOnScreen || isPopoutVisible) &&
              (qrOverlayVisible && qrOverlayLayout === 'fullscreen' ? (
                <div className="absolute inset-0 z-40">
                  <QrCornerOverlay
                    joinUrl={qrJoinUrl}
                    layout="fullscreen"
                    compact={isPopoutVisible && !isPopoutFullscreen}
                    addedCount={remoteAddedHistory.length}
                    onClose={() => handleToggleQrOverlay(false)}
                    onPopoutWindow={handleOpenQrPopoutWindow}
                  />
                </div>
              ) : isPopoutVisible ? (
                <>
                  {qrOverlayVisible && (
                    <div className="absolute bottom-3 left-3 z-40">
                      <QrCornerOverlay
                        joinUrl={qrJoinUrl}
                        layout="corner"
                        compact={!isPopoutFullscreen}
                        addedCount={remoteAddedHistory.length}
                        onClose={() => handleToggleQrOverlay(false)}
                        onPopoutWindow={handleOpenQrPopoutWindow}
                      />
                    </div>
                  )}
                  {queueOverlayVisible && (
                    <div className="absolute bottom-3 right-3 z-40">
                      <PublicQueueOverlay
                        items={upcomingQueueAll}
                        totalUpcoming={upcomingQueueAll.length}
                        repeatMode={repeatMode}
                        compact={!isPopoutFullscreen}
                        onClose={() => handleToggleQueueOverlay(false)}
                      />
                    </div>
                  )}
                </>
              ) : (
                (qrOverlayVisible || queueOverlayVisible) && (
                  <div className="absolute bottom-3 right-3 z-40 flex items-end justify-end gap-2.5">
                    {qrOverlayVisible && (
                      <QrCornerOverlay
                        joinUrl={qrJoinUrl}
                        layout="corner"
                        addedCount={remoteAddedHistory.length}
                        onClose={() => handleToggleQrOverlay(false)}
                        onPopoutWindow={handleOpenQrPopoutWindow}
                      />
                    )}
                    {queueOverlayVisible && (
                      <PublicQueueOverlay
                        items={upcomingQueueAll}
                        totalUpcoming={upcomingQueueAll.length}
                        repeatMode={repeatMode}
                        onClose={() => handleToggleQueueOverlay(false)}
                      />
                    )}
                  </div>
                )
              ))}

            {/* Floating Pop-Out Top-Right Controls: Fullscreen */}
            {isPopoutVisible && (
              <div className="absolute top-2.5 right-2.5 z-50 flex items-center gap-1.5 opacity-80 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleExternalFullscreen();
                  }}
                  title={isPopoutFullscreen ? 'Exit Fullscreen' : 'Fullscreen Pop-Out'}
                  aria-label={isPopoutFullscreen ? 'Exit Fullscreen' : 'Fullscreen Pop-Out'}
                  className="rounded-lg bg-black/65 hover:bg-black/85 border border-white/15 p-1.5 text-zinc-200 backdrop-blur-md cursor-pointer"
                >
                  {isPopoutFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Invisible bottom-right resize corner for Floating Pop-Out */}
          {isPopoutVisible && !isPopoutFullscreen && (
            <div
              onMouseDown={startPopoutResize}
              aria-label="Resize pop-out"
              className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize z-30"
            />
          )}
        </div>
      )}

      {/* Sequential background pre-bufferer (10s intro or entire song for mashups) */}
      <QueuePrebufferWorker
        enabled={crossfade.preloadNextTrack}
        mode={crossfade.preloadFullSong ? 'full-song' : 'fast-10s'}
        items={queueState.items}
        currentIndex={queueState.currentIndex}
        standbyPreloadStatus={preloadStatus}
        onStatusMapChange={setPrebufferMap}
      />

      {/* Crossfade Settings Modal */}
      <CrossfadeModal
        open={showCrossfadeModal}
        settings={crossfade}
        sessionPaused={crossfadeSessionPaused}
        onChange={(next) => {
          setCrossfade(next);
          if (!next.enabled) setCrossfadeSessionPaused(false);
        }}
        onToggleSessionPaused={handleToggleCrossfadeSessionPaused}
        onClose={() => setShowCrossfadeModal(false)}
      />

      {/* Per-Transition Mashup Editor Modal */}
      <MashupTransitionModal
        open={editingMixIndex !== null}
        queueItems={queueState.items}
        editingMixIndex={editingMixIndex}
        outgoing={
          editingMixIndex !== null ? (queueState.items[editingMixIndex] ?? null) : null
        }
        incoming={
          editingMixIndex !== null
            ? (queueState.items[editingMixIndex + 1] ?? null)
            : null
        }
        followingTrack={
          editingMixIndex !== null
            ? (queueState.items[editingMixIndex + 2] ?? null)
            : null
        }
        onSelectTransitionIndex={(idx) => setEditingMixIndex(idx)}
        defaultFadeDurationSeconds={crossfade.durationSeconds}
        crossfadeCurve={crossfade.curve}
        crossfadeEnabled={crossfade.enabled && !crossfadeSessionPaused}
        preloadFullSong={Boolean(crossfade.preloadFullSong)}
        isOutgoingCurrent={editingMixIndex !== null && editingMixIndex === queueState.currentIndex}
        currentPlaybackTime={currentTime}
        liveOutgoingDuration={duration}
        audioDevices={audioDevices.mergedDevices}
        routableBrowserDevices={audioDevices.routableBrowserDevices}
        cueDeviceId={audioDevices.cueDeviceId}
        cueVolume={audioDevices.cueVolume}
        cueMuted={audioDevices.cueMuted}
        labelsHidden={audioDevices.labelsHidden}
        scanningAudio={audioDevices.scanning}
        supportsSelectAudioOutput={audioDevices.capabilities.supportsSelectAudioOutput}
        supportsPreferredSinkId={audioDevices.capabilities.supportsPreferredSinkId}
        audioBridgeActive={audioDevices.audioBridgeActive}
        onOpenAudioBridge={() => audioDevices.openAudioBridgeWindow(audioRoutingState)}
        onSelectCueDevice={audioDevices.setCueDeviceId}
        onCueVolumeChange={handleCueVolumeChange}
        onToggleCueMute={handleToggleCueMute}
        onScanAudioDevices={audioDevices.scanDevices}
        onPickCueDeviceNative={async () => {
          const picked = await audioDevices.pickAudioOutputNative();
          if (picked) {
            audioDevices.setCueDeviceId(picked.id);
            showToast(`Cue output set to ${picked.label}`);
          }
        }}
        onUnlockAudioLabels={audioDevices.unlockAudioLabels}
        onPingCueDevice={(id) =>
          audioDevices.pingAudioDevice(
            id,
            audioDevices.cueMuted ? 0 : audioDevices.cueVolume
          )
        }
        onOpenAudioDevicesModal={() => setShowAudioDevicesModal(true)}
        onInlineCueStateChange={setIsInlineCuePlaying}
        onToggleFullSongBuffer={handleToggleFullSongBuffer}
        onSave={handleSaveMixTransition}
        onSaveAndTest={handleSaveAndTestMixTransition}
        onClose={() => setEditingMixIndex(null)}
      />

      {/* Laptop Audio Devices & Main AUX vs Headphone Cue Modal */}
      <AudioDevicesModal
        open={showAudioDevicesModal}
        devices={audioDevices.mergedDevices}
        routableBrowserDevices={audioDevices.routableBrowserDevices}
        mainDeviceId={audioDevices.mainDeviceId}
        cueDeviceId={audioDevices.cueDeviceId}
        labelsHidden={audioDevices.labelsHidden}
        canQueryHost={audioDevices.canQueryHost}
        scanning={audioDevices.scanning}
        supportsPreferredSinkId={audioDevices.capabilities.supportsPreferredSinkId}
        supportsSelectAudioOutput={audioDevices.capabilities.supportsSelectAudioOutput}
        audioBridgeActive={audioDevices.audioBridgeActive}
        audioBridgeDeviceLabel={audioDevices.audioBridgeDeviceLabel}
        audioBridgeError={audioDevices.audioBridgeError}
        onSelectMainDevice={(id) => audioDevices.setMainDeviceId(id)}
        onSelectCueDevice={audioDevices.setCueDeviceId}
        onScanDevices={audioDevices.scanDevices}
        onPickAudioOutputNative={async (target) => {
          const picked = await audioDevices.pickAudioOutputNative();
          if (!picked) return;
          if (target === 'main') {
            audioDevices.setMainDeviceId(picked.id);
          } else {
            audioDevices.setCueDeviceId(picked.id);
          }
          showToast(
            `${target === 'main' ? 'Main AUX' : 'Headphone Cue'} set to ${picked.label}`
          );
        }}
        onUnlockLabels={audioDevices.unlockAudioLabels}
        onPingDevice={(id) =>
          audioDevices.pingAudioDevice(
            id,
            id && id === audioDevices.mainDeviceId
              ? muted
                ? 0
                : volume
              : audioDevices.cueMuted
                ? 0
                : audioDevices.cueVolume
          )
        }
        onOpenAudioBridge={() => audioDevices.openAudioBridgeWindow(audioRoutingState)}
        onClose={() => setShowAudioDevicesModal(false)}
      />

      {/* QLC+ 5 Direct Light Link & Beat Sync Modal */}
      <QlcLinkModal
        open={showQlcModal}
        status={qlcLink.status}
        manualBpm={qlcLink.manualBpm}
        usingFftTelemetry={qlcLink.usingFftTelemetry}
        audioBridgeActive={audioDevices.audioBridgeActive}
        isDirectBrowserWs={qlcLink.isDirectBrowserWs}
        detectingQlc={qlcLink.detectingQlc}
        onUpdateConfig={qlcLink.updateConfig}
        onAutoDetect={qlcLink.autoDetectQlc}
        onTapBpm={qlcLink.tapBpm}
        onChangeManualBpm={qlcLink.setTempoBpm}
        onOpenAudioDevices={() => setShowAudioDevicesModal(true)}
        onClose={() => setShowQlcModal(false)}
      />

      {/* Link Phone QR Modal (Append-only guest queue) */}
      <LinkPhoneModal
        open={showLinkPhoneModal}
        loading={remoteLoading}
        error={remoteError}
        session={remoteSession}
        qrMode={remoteQrMode}
        accountLabel={remoteAccountLabel}
        lanHost={lanHost}
        addedHistory={remoteAddedHistory}
        onClose={() => setShowLinkPhoneModal(false)}
        onQrModeChange={(mode) => void handleChangeRemoteQrMode(mode)}
        onStartOrRotateSession={() => void handleCreateRemoteSession(remoteQrMode, accountScope)}
        onStopSession={() => void handleStopRemoteSession()}
        onPopoutFloatingQr={handleOpenFloatingQr}
        onOpenQrDisplayWindow={handleOpenQrPopoutWindow}
      />

      {/* Draggable In-App Floating QR Pop-Out */}
      <FloatingQrPopout
        open={showFloatingQr}
        joinUrl={qrJoinUrl}
        qrMode={remoteQrMode}
        accountLabel={remoteAccountLabel}
        addedCount={remoteAddedHistory.length}
        onOpenWindow={handleOpenQrPopoutWindow}
        onClose={() => setShowFloatingQr(false)}
      />

      {/* Google Sign-In & YouTube Library Modal */}
      <GoogleAuthModal
        open={showAuthModal}
        user={googleUser}
        clientId={googleClientId}
        onClose={() => setShowAuthModal(false)}
        onClientIdChange={(id) => setGoogleClientId(id)}
        onSignedIn={handleGoogleSignedIn}
        onSignOut={() => {
          signOutGoogle();
          setGoogleUser(null);
          setQueueState(loadActiveQueue('guest'));
          setSavedQueues(loadSavedQueues('guest'));
          setIsPlaying(false);
          showToast('Signed out to Guest Mode');
        }}
        onImportPlaylistTracks={(playlistTitle, tracks) => {
          handleCreateQueueFromTracks(playlistTitle, tracks);
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] rounded-full bg-[#1a1a26]/95 border border-white/15 px-4 py-2 text-xs font-medium text-zinc-100 shadow-2xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
