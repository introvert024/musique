import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  GripHorizontal,
  Image as ImageIcon,
  Layers,
  ListMusic,
  Lock,
  Maximize2,
  Music,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import {
  advanceTrack,
  appendTracks,
  insertAndPlayNow,
  insertPlayNext,
  previousTrack,
  removeQueueItem,
  reorderQueueItem,
  shufflePersonalQueue,
  type QueueState,
} from '../shared/queueEngine.js';
import type {
  DedicatedAudioMode,
  DisplayTarget,
  GoogleUserProfile,
  MediaViewMode,
  QueueItem,
  RepeatMode,
  SavedQueue,
  SyncPlaybackSnapshot,
  Track,
} from '../shared/types.js';
import { ArtworkDisplay } from './components/ArtworkDisplay.js';
import { GoogleAuthModal } from './components/GoogleAuthModal.js';
import { QueuePane } from './components/QueuePane.js';
import { SearchPane } from './components/SearchPane.js';
import { StagePane } from './components/StagePane.js';
import { YouTubeEmbed } from './components/YouTubeEmbed.js';
import {
  fetchRuntimeGoogleClientId,
  loadConfiguredClientId,
  loadSavedGoogleUser,
  signOutGoogle,
} from './utils/googleAuth.js';
import {
  loadActiveQueue,
  loadRecentSearches,
  loadSavedQueues,
  loadSettings,
  saveActiveQueue,
  saveRecentSearches,
  saveSavedQueues,
  saveSettings,
} from './utils/storage.js';
import { MusiqueSyncBus, createSyncSenderId } from './utils/sync.js';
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
  const pipWinRef = useRef<Window | null>(null);
  const pipPlayerRef = useRef<YTPlayerInstance | null>(null);

  const initialSettings = useMemo(() => loadSettings(), []);
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(() =>
    loadSavedGoogleUser()
  );
  const [googleClientId, setGoogleClientId] = useState<string>(() =>
    loadConfiguredClientId()
  );
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);

  const accountScope = googleUser ? `user:${googleUser.sub}` : 'guest';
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

  const [mediaView, setMediaView] = useState<MediaViewMode>(initialSettings.mediaView);
  const [artworkVariant, setArtworkVariant] = useState<'cover' | 'video-still'>('cover');
  const [displayTarget, setDisplayTarget] = useState<DisplayTarget>('stage');
  const [dedicatedAudioMode, setDedicatedAudioMode] = useState<DedicatedAudioMode>(
    initialSettings.dedicatedAudioMode
  );
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initialSettings.repeatMode);
  const [volume, setVolume] = useState<number>(initialSettings.volume);
  const [muted, setMuted] = useState<boolean>(initialSettings.muted);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [resumeTime, setResumeTime] = useState<number>(0);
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

  // Floating in-app popout geometry
  const [popoutRect, setPopoutRect] = useState<BoxRect>(() => ({
    left: typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 420) : 600,
    top: typeof window !== 'undefined' ? Math.max(76, window.innerHeight - 310) : 400,
    width: 390,
    height: 245,
  }));

  // Stage DOM measurement for zero-reload stage <-> popout transition
  const stageSlotRef = useRef<HTMLDivElement | null>(null);
  const [stageRect, setStageRect] = useState<BoxRect | null>(null);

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

  const supportsDocumentPip =
    typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  // Refs for synchronous access inside listeners
  const latestStateRef = useRef({
    queueState,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    mediaView,
    displayTarget,
    dedicatedAudioMode,
    repeatMode,
    queueEnded,
  });
  latestStateRef.current = {
    queueState,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    mediaView,
    displayTarget,
    dedicatedAudioMode,
    repeatMode,
    queueEnded,
  };

  // Fetch runtime Google Client ID from /api/config (for Vercel runtime env vars)
  useEffect(() => {
    void fetchRuntimeGoogleClientId().then((id) => {
      if (id) setGoogleClientId(id);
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
      repeatMode,
      volume,
      muted,
      dedicatedAudioMode,
      leftWidthPercent: leftWidthPct,
      rightWidthPercent: rightWidthPct,
    });
  }, [
    mediaView,
    repeatMode,
    volume,
    muted,
    dedicatedAudioMode,
    leftWidthPct,
    rightWidthPct,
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
        currentIndex: s.queueState.currentIndex,
        queueLength: s.queueState.items.length,
        isPlaying: s.isPlaying,
        currentTime: s.currentTime,
        duration: s.duration,
        volume: s.volume,
        muted: s.muted,
        mediaView: s.mediaView,
        displayTarget: s.displayTarget,
        dedicatedAudioMode: s.dedicatedAudioMode,
        repeatMode: s.repeatMode,
        queueEnded: s.queueEnded,
        updatedAt: Date.now(),
        senderId,
        ...override,
      };
      syncBusRef.current?.post({ type: 'STATE_SNAPSHOT', payload });
    },
    [senderId]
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
    setCurrentTime(0);
    setResumeTime(0);

    if (res.replaySame) {
      const seek = { seconds: 0, nonce: Date.now() };
      setSeekRequest(seek);
      setIsPlaying(true);
      broadcastSnapshot({ currentTime: 0, isPlaying: true, queueEnded: false });
      return;
    }

    setQueueState((prev) => ({ ...prev, currentIndex: res.nextIndex }));
    setIsPlaying(true);
  }, [broadcastSnapshot]);

  const handleNext = useCallback(() => {
    const s = latestStateRef.current;
    const { items, currentIndex } = s.queueState;
    if (items.length === 0) return;

    if (currentIndex + 1 < items.length) {
      setQueueEnded(false);
      setPlayerError(null);
      setCurrentTime(0);
      setResumeTime(0);
      setQueueState((prev) => ({ ...prev, currentIndex: prev.currentIndex + 1 }));
      setIsPlaying(true);
    } else if (s.repeatMode === 'all') {
      setQueueEnded(false);
      setPlayerError(null);
      setCurrentTime(0);
      setResumeTime(0);
      setQueueState((prev) => ({ ...prev, currentIndex: 0 }));
      setIsPlaying(true);
    }
  }, []);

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
      setResumeTime(0);
      setSeekRequest({ seconds: 0, nonce: Date.now() });
      setIsPlaying(true);
      if (s.displayTarget === 'dedicated') {
        syncBusRef.current?.post({ type: 'CMD_SEEK', senderId, seconds: 0 });
      }
      return;
    }

    setCurrentTime(0);
    setResumeTime(0);
    setQueueState((prev) => ({ ...prev, currentIndex: res.nextIndex }));
    setIsPlaying(true);
  }, [senderId]);

  const handleSeek = useCallback(
    (seconds: number) => {
      setCurrentTime(seconds);
      setResumeTime(seconds);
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
        case 'DEDICATED_TIME_UPDATE':
          if (
            latestStateRef.current.displayTarget === 'dedicated' &&
            latestStateRef.current.dedicatedAudioMode === 'transfer'
          ) {
            setCurrentTime(msg.currentTime);
            if (msg.duration > 0) setDuration(msg.duration);
          }
          break;
        case 'DEDICATED_CLOSED':
          if (latestStateRef.current.displayTarget === 'dedicated') {
            setResumeTime(msg.lastTime || 0);
            setCurrentTime(msg.lastTime || 0);
            setDisplayTarget('stage');
            setIsPlaying(msg.wasPlaying);
            showToast('Returned playback from Dedicated Display');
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
          setResumeTime(msg.seconds);
          setSeekRequest({ seconds: msg.seconds, nonce: Date.now() });
          break;
        case 'CMD_SET_VOLUME':
          setVolume(msg.volume);
          break;
        case 'CMD_TOGGLE_MEDIA_VIEW':
          setMediaView((curr) => msg.mode ?? (curr === 'video' ? 'picture' : 'video'));
          break;
        case 'CMD_SET_AUDIO_MODE':
          setDedicatedAudioMode(msg.mode);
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
  }, [broadcastSnapshot, handleNext, handlePrev, handleTrackEnded, senderId, showToast]);

  // Broadcast snapshot whenever core state changes while Dedicated Display is open
  useEffect(() => {
    broadcastSnapshot();
  }, [
    broadcastSnapshot,
    currentTrack?.videoId,
    currentTrack?.queueItemId,
    queueState.currentIndex,
    queueState.items.length,
    isPlaying,
    volume,
    muted,
    mediaView,
    displayTarget,
    dedicatedAudioMode,
    repeatMode,
    queueEnded,
  ]);

  // Monitor if Dedicated Display window was closed externally
  useEffect(() => {
    if (displayTarget !== 'dedicated') return;
    const timer = window.setInterval(() => {
      if (dedicatedWinRef.current && dedicatedWinRef.current.closed) {
        dedicatedWinRef.current = null;
        setResumeTime(latestStateRef.current.currentTime);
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
      setResumeTime(s.currentTime);
      setDisplayTarget('pip');

      pipWin.document.body.style.margin = '0';
      pipWin.document.body.style.background = '#07070b';
      pipWin.document.body.style.color = '#f4f4f5';
      pipWin.document.body.style.fontFamily = 'Inter, system-ui, sans-serif';
      pipWin.document.body.style.overflow = 'hidden';
      pipWin.document.body.innerHTML = `
        <div style="display:flex;flex-direction:column;width:100vw;height:100vh;background:#07070b;">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:#11111a;border-bottom:1px solid rgba(255,255,255,0.08);font-size:12px;">
            <span id="pip-title" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:75%;">${s.currentTrack.title.replace(/</g, '&lt;')}</span>
            <button id="pip-dock" style="background:#f43f5e;color:#fff;border:none;border-radius:6px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;">Dock</button>
          </div>
          <div id="pip-player-host" style="flex:1;width:100%;background:#000;"></div>
        </div>
      `;

      const dockBtn = pipWin.document.getElementById('pip-dock');
      dockBtn?.addEventListener('click', () => {
        pipWin.close();
      });

      const YT = await loadYouTubeIframeApi(pipWin);
      const host = pipWin.document.getElementById('pip-player-host');
      if (host) {
        const player = new YT.Player(host, {
          width: '100%',
          height: '100%',
          videoId: s.currentTrack.videoId,
          playerVars: {
            autoplay: s.isPlaying ? 1 : 0,
            start: Math.floor(s.currentTime),
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
          },
          events: {
            onReady: (e) => {
              e.target.setVolume(s.volume);
              if (s.muted) e.target.mute();
            },
            onStateChange: (e) => {
              if (e.data === 1) setIsPlaying(true);
              else if (e.data === 2) setIsPlaying(false);
              else if (e.data === 0) handleTrackEnded();
            },
          },
        });
        pipPlayerRef.current = player;
      }

      pipWin.addEventListener('pagehide', () => {
        let lastTime = latestStateRef.current.currentTime;
        try {
          if (pipPlayerRef.current) {
            lastTime = pipPlayerRef.current.getCurrentTime() || lastTime;
            pipPlayerRef.current.destroy();
          }
        } catch {
          // Ignore
        }
        pipPlayerRef.current = null;
        pipWinRef.current = null;
        setResumeTime(lastTime);
        setCurrentTime(lastTime);
        setDisplayTarget('stage');
      });
    } catch {
      setDisplayTarget('popout');
      showToast('Opened In-App Floating Pop-Out');
    }
  }, [handleTrackEnded, showToast]);

  const handleDisplayTargetChange = useCallback(
    (target: DisplayTarget) => {
      const prevTarget = displayTarget;
      if (target === prevTarget) return;

      // Close previous external windows cleanly
      if (prevTarget === 'pip' && pipWinRef.current && !pipWinRef.current.closed) {
        pipWinRef.current.close();
      }
      if (
        prevTarget === 'dedicated' &&
        dedicatedWinRef.current &&
        !dedicatedWinRef.current.closed
      ) {
        dedicatedWinRef.current.close();
        dedicatedWinRef.current = null;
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
        setResumeTime(latestStateRef.current.currentTime);
        setDisplayTarget('dedicated');
        showToast('Opened Dedicated Display window');
      }
    },
    [displayTarget, openDocumentPip, showToast]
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
  }, []);

  const handlePlayNow = useCallback(
    (track: Track) => {
      setQueueEnded(false);
      setPlayerError(null);
      setCurrentTime(0);
      setResumeTime(0);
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
      setResumeTime(0);
      setIsPlaying(true);
      showToast(`Created & loaded queue "${name}"`);
    },
    [showToast]
  );

  const handleSelectQueueTrack = useCallback((index: number) => {
    setQueueEnded(false);
    setPlayerError(null);
    setCurrentTime(0);
    setResumeTime(0);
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

  const handleSaveQueueAs = useCallback(
    (name: string) => {
      const nextSaved: SavedQueue = {
        id: `sq-${Date.now()}`,
        name,
        items: queueState.items,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setSavedQueues((prev) => [nextSaved, ...prev]);
      setActiveQueueName(name);
      showToast(`Saved queue "${name}"`);
    },
    [queueState.items, showToast]
  );

  const handleLoadSavedQueue = useCallback(
    (saved: SavedQueue, mode: 'replace' | 'append') => {
      if (mode === 'replace') {
        const cloned = appendTracks({ items: [], currentIndex: -1 }, saved.items);
        setQueueState(cloned);
        setActiveQueueName(saved.name);
        setQueueEnded(false);
        setCurrentTime(0);
        setResumeTime(0);
        setIsPlaying(cloned.items.length > 0);
        showToast(`Loaded "${saved.name}"`);
      } else {
        setQueueState((prev) => appendTracks(prev, saved.items));
        setQueueEnded(false);
        showToast(`Appended ${saved.items.length} tracks from "${saved.name}"`);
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
    (name: string, importedItems: QueueItem[]) => {
      const next = appendTracks({ items: [], currentIndex: -1 }, importedItems);
      setActiveQueueName(name);
      setQueueState(next);
      setQueueEnded(false);
      setCurrentTime(0);
      setResumeTime(0);
      setIsPlaying(next.items.length > 0);
      showToast(`Imported "${name}" (${next.items.length} tracks)`);
    },
    [showToast]
  );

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
        setMediaView((v) => (v === 'video' ? 'picture' : 'video'));
      } else if (e.code === 'ArrowRight' && latestStateRef.current.currentTrack) {
        handleSeek(latestStateRef.current.currentTime + 5);
      } else if (e.code === 'ArrowLeft' && latestStateRef.current.currentTrack) {
        handleSeek(Math.max(0, latestStateRef.current.currentTime - 5));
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

  // Pop-out drag & resize handlers
  const startPopoutDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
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

  // Compute whether local YouTubeEmbed is actively playing audio & where its host renders
  const isLocalAudioActive =
    Boolean(currentTrack) &&
    displayTarget !== 'pip' &&
    (displayTarget !== 'dedicated' || dedicatedAudioMode === 'keep-main');

  const stageVisibleOnScreen =
    displayTarget === 'stage' && (isDesktop || mobileTab === 'stage');

  const isPopoutVisible = displayTarget === 'popout';

  // Single persistent host geometry (keeps YT iframe alive with ZERO reload between Stage & Popout!)
  const hostStyle: React.CSSProperties = !currentTrack
    ? { display: 'none' }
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
            // Keep audio running offscreen in 1x1 box when user switches mobile tabs or Dedicated Display keep-main mode
            position: 'fixed',
            left: -9999,
            top: -9999,
            width: 2,
            height: 2,
            opacity: 0,
            pointerEvents: 'none',
            zIndex: -1,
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
                {mediaView === 'video' ? 'Video' : 'Picture'}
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
                displayTarget={displayTarget}
                dedicatedAudioMode={dedicatedAudioMode}
                repeatMode={repeatMode}
                queueEnded={queueEnded}
                playerError={playerError}
                supportsDocumentPip={supportsDocumentPip}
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
                onMediaViewChange={setMediaView}
                onDisplayTargetChange={handleDisplayTargetChange}
                onDedicatedAudioModeChange={setDedicatedAudioMode}
                onCycleRepeat={handleCycleRepeat}
                onReplayCurrent={() => {
                  setQueueEnded(false);
                  handleSeek(0);
                  setIsPlaying(true);
                }}
                onReplayQueue={() => {
                  if (queueState.items.length === 0) return;
                  setQueueEnded(false);
                  setCurrentTime(0);
                  setResumeTime(0);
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
                onSelectTrack={handleSelectQueueTrack}
                onRemoveItem={handleRemoveQueueItem}
                onReorderItem={handleReorderQueueItem}
                onClearQueue={handleClearQueue}
                onShuffleOwnQueue={handleShuffleOwnQueue}
                onCycleRepeat={handleCycleRepeat}
                onSaveQueueAs={handleSaveQueueAs}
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
                displayTarget={displayTarget}
                dedicatedAudioMode={dedicatedAudioMode}
                repeatMode={repeatMode}
                queueEnded={queueEnded}
                playerError={playerError}
                supportsDocumentPip={supportsDocumentPip}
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
                onMediaViewChange={setMediaView}
                onDisplayTargetChange={handleDisplayTargetChange}
                onDedicatedAudioModeChange={setDedicatedAudioMode}
                onCycleRepeat={handleCycleRepeat}
                onReplayCurrent={() => {
                  setQueueEnded(false);
                  handleSeek(0);
                  setIsPlaying(true);
                }}
                onReplayQueue={() => {
                  if (queueState.items.length === 0) return;
                  setQueueEnded(false);
                  setCurrentTime(0);
                  setResumeTime(0);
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
                onSelectTrack={(i) => {
                  handleSelectQueueTrack(i);
                  setMobileTab('stage');
                }}
                onRemoveItem={handleRemoveQueueItem}
                onReorderItem={handleReorderQueueItem}
                onClearQueue={handleClearQueue}
                onShuffleOwnQueue={handleShuffleOwnQueue}
                onCycleRepeat={handleCycleRepeat}
                onSaveQueueAs={handleSaveQueueAs}
                onLoadSavedQueue={handleLoadSavedQueue}
                onDeleteSavedQueue={handleDeleteSavedQueue}
                onStartEmptyQueue={handleStartEmptyQueue}
                onImportQueue={handleImportQueue}
              />
            )}
          </div>
        )}
      </main>

      {/* Single Persistent Player Host (Zero Reload across Stage <-> Pop-Out & Video <-> Picture) */}
      {currentTrack && (
        <div
          style={hostStyle}
          className={`flex flex-col overflow-hidden transition-[border-radius,box-shadow] duration-200 ${
            isPopoutVisible
              ? 'rounded-2xl border border-white/20 bg-[#0b0b12] shadow-[0_28px_80px_rgba(0,0,0,0.85)]'
              : 'rounded-2xl bg-black'
          }`}
        >
          {/* Floating Pop-Out Drag Header */}
          {isPopoutVisible && (
            <div
              onMouseDown={startPopoutDrag}
              className="h-9 px-3 bg-[#151521] border-b border-white/10 flex items-center justify-between gap-2 cursor-move select-none shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="text-xs font-semibold text-zinc-100 truncate">
                  {currentTrack.title}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setMediaView((v) => (v === 'video' ? 'picture' : 'video'))
                  }
                  title="Switch Video / Picture"
                  className="p-1 rounded bg-white/[0.07] hover:bg-white/[0.15] text-zinc-200 cursor-pointer"
                >
                  {mediaView === 'video' ? (
                    <ImageIcon className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <Film className="w-3.5 h-3.5 text-rose-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayTarget('stage')}
                  title="Dock back into Split-Screen Stage"
                  className="p-1 rounded bg-white/[0.07] hover:bg-white/[0.15] text-zinc-200 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayTarget('stage')}
                  title="Close Pop-Out"
                  className="p-1 rounded hover:bg-rose-500/25 text-zinc-400 hover:text-rose-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Video + Picture Area */}
          <div className="relative flex-1 min-h-0 w-full bg-black">
            <div
              className={`absolute inset-0 transition-opacity duration-200 ${
                mediaView === 'video'
                  ? 'opacity-100 z-10'
                  : 'opacity-0 pointer-events-none z-0'
              }`}
            >
              <YouTubeEmbed
                videoId={currentTrack.videoId}
                active={isLocalAudioActive}
                isPlaying={isPlaying}
                volume={volume}
                muted={muted}
                seekRequest={seekRequest}
                resumeTime={resumeTime}
                onTimeUpdate={(curr, dur) => {
                  setCurrentTime(curr);
                  if (dur > 0) setDuration(dur);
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
                }}
                onPlayStateChange={(playing) => {
                  if (isLocalAudioActive) {
                    setIsPlaying(playing);
                    if (playing) setQueueEnded(false);
                  }
                }}
                onEnded={handleTrackEnded}
                onError={(msg) => setPlayerError(msg)}
              />
            </div>

            {mediaView === 'picture' && (
              <div className="absolute inset-0 z-20">
                <ArtworkDisplay
                  track={currentTrack}
                  isPlaying={isPlaying}
                  compact={isPopoutVisible}
                  artworkVariant={artworkVariant}
                  onToggleArtworkVariant={() =>
                    setArtworkVariant((v) => (v === 'cover' ? 'video-still' : 'cover'))
                  }
                />
              </div>
            )}
          </div>

          {/* Floating Pop-Out Mini Transport Footer + Resize Handle */}
          {isPopoutVisible && (
            <div className="h-9 px-3 bg-[#12121c] border-t border-white/10 flex items-center justify-between gap-2 shrink-0 relative">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous"
                  className="p-1 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQueueEnded(false);
                    setIsPlaying((p) => !p);
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="p-1 rounded-full bg-rose-500 text-white cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5 translate-x-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next"
                  className="p-1 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              <span className="text-[11px] text-zinc-400 truncate">
                {currentTrack.artist}
              </span>

              <div
                onMouseDown={startPopoutResize}
                title="Drag to resize pop-out"
                className="w-4 h-4 cursor-nwse-resize flex items-end justify-end text-zinc-500 hover:text-zinc-200"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path
                    d="M9 1L1 9M9 5L5 9"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Google Sign-In & YouTube Library Modal */}
      <GoogleAuthModal
        open={showAuthModal}
        user={googleUser}
        clientId={googleClientId}
        onClose={() => setShowAuthModal(false)}
        onClientIdChange={(id) => setGoogleClientId(id)}
        onSignedIn={(user) => {
          const scope = `user:${user.sub}`;
          const existingAccountQueue = loadActiveQueue(scope);
          const existingSaved = loadSavedQueues(scope);
          setGoogleUser(user);
          if (existingAccountQueue.items.length > 0) {
            setQueueState(existingAccountQueue);
          }
          setSavedQueues(existingSaved);
          showToast(`Signed in as ${user.name}`);
        }}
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
