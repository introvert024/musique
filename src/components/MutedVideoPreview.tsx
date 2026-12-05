import { useEffect, useRef, useState } from 'react';
import { Loader2, VolumeX, X } from 'lucide-react';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../utils/ytApiLoader.js';

interface MutedVideoPreviewProps {
  videoId: string;
  title?: string;
  onClose: () => void;
}

export function MutedVideoPreview({ videoId, title, onClose }: MutedVideoPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError(null);

    const enforceMute = (player: YTPlayerInstance) => {
      try {
        if (!player.isMuted()) player.mute();
        player.setVolume(0);
      } catch {
        // Ignore transient API calls during mount/teardown
      }
    };

    let guardTimer: number | null = null;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !containerRef.current) return;
        const mountEl = document.createElement('div');
        mountEl.className = 'w-full h-full';
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(mountEl);

        const player = new YT.Player(mountEl, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: {
            autoplay: 1,
            mute: 1,
            controls: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              enforceMute(e.target);
              e.target.playVideo();
              setReady(true);
            },
            onStateChange: (e) => {
              enforceMute(e.target);
            },
            onError: () => {
              if (!cancelled) setError('Video preview unavailable.');
            },
          },
        });

        playerRef.current = player;
        // Keep preview permanently silent even if the embedded YouTube mute button is clicked
        guardTimer = window.setInterval(() => enforceMute(player), 400);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load YouTube preview player.');
      });

    return () => {
      cancelled = true;
      if (guardTimer) window.clearInterval(guardTimer);
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore teardown errors
      }
      playerRef.current = null;
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [videoId]);

  return (
    <div className="mt-1.5 rounded-xl border border-amber-400/30 bg-[#08080e] overflow-hidden shadow-xl">
      <div className="px-2.5 py-1.5 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-amber-200 font-medium">
          <VolumeX className="w-3.5 h-3.5 shrink-0 text-amber-300" />
          <span className="shrink-0">Silent Preview (Muted)</span>
          {title && <span className="text-zinc-400 truncate font-normal">• {title}</span>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close silent preview"
          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="relative w-full aspect-video bg-black">
        {!ready && !error && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
            <span>Loading silent preview...</span>
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-rose-300">
            {error}
          </div>
        )}
        <div ref={containerRef} className="w-full h-full" />
      </div>
    </div>
  );
}
