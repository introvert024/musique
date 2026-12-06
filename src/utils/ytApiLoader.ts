export interface YTPlayerOptions {
  width?: string | number;
  height?: string | number;
  videoId?: string;
  playerVars?: Record<string, string | number | undefined>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
    onError?: (event: { target: YTPlayerInstance; data: number }) => void;
  };
}

export interface YTPlayerInstance {
  loadVideoById: (options: { videoId: string; startSeconds?: number } | string) => void;
  cueVideoById: (options: { videoId: string; startSeconds?: number } | string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getVideoLoadedFraction?: () => number;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

export interface YTNamespace {
  Player: new (elementOrId: HTMLElement | string, options: YTPlayerOptions) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
    documentPictureInPicture?: {
      requestWindow: (options?: {
        width?: number;
        height?: number;
        disallowReturnToOpener?: boolean;
      }) => Promise<Window>;
      window?: Window | null;
    };
    getScreens?: () => Promise<{
      screens: Array<{
        availLeft: number;
        availTop: number;
        availWidth: number;
        availHeight: number;
        left: number;
        top: number;
        width: number;
        height: number;
        isPrimary: boolean;
        isInternal: boolean;
        label: string;
      }>;
      currentScreen: unknown;
    }>;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeIframeApi(targetWindow: Window = window): Promise<YTNamespace> {
  if (targetWindow === window && apiPromise && targetWindow.YT?.Player) {
    return apiPromise;
  }

  const createLoader = () =>
    new Promise<YTNamespace>((resolve, reject) => {
      if (targetWindow.YT && typeof targetWindow.YT.Player === 'function') {
        resolve(targetWindow.YT);
        return;
      }

      const prevReady = targetWindow.onYouTubeIframeAPIReady;
      targetWindow.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        if (targetWindow.YT) {
          resolve(targetWindow.YT);
        } else {
          reject(new Error('YouTube IFrame API failed to initialize'));
        }
      };

      const existingScript = targetWindow.document.querySelector(
        'script[src*="youtube.com/iframe_api"]'
      );
      if (!existingScript) {
        const script = targetWindow.document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => reject(new Error('Failed to load YouTube IFrame API script'));
        targetWindow.document.head.appendChild(script);
      }
    });

  if (targetWindow === window) {
    if (!apiPromise) {
      apiPromise = createLoader().catch((err) => {
        apiPromise = null;
        throw err;
      });
    }
    return apiPromise;
  }

  return createLoader();
}

export function describeYTError(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid video ID parameter.';
    case 5:
      return 'HTML5 player error for this track.';
    case 100:
      return 'This video was removed or marked private.';
    case 101:
    case 150:
      return 'The video owner disabled embedded playback for this track.';
    default:
      return `Playback error (code ${code}).`;
  }
}
