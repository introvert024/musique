import { useEffect, useState } from 'react';
import { Music2 } from 'lucide-react';
import { getVideoThumbnailUrls } from '../../shared/url.js';

interface TrackThumbnailProps {
  videoId: string;
  src?: string;
  alt: string;
  className?: string;
  iconClassName?: string;
}

/**
 * Renders track artwork cleanly: disables referer sending for external CDNs,
 * falls back to YouTube i.ytimg.com hqdefault on load error, and displays
 * an icon badge instead of broken image alt text if still unreachable.
 */
export function TrackThumbnail({
  videoId,
  src,
  alt,
  className = 'w-full h-full object-cover',
  iconClassName = 'w-4 h-4 text-zinc-500',
}: TrackThumbnailProps) {
  const fallbackUrl = getVideoThumbnailUrls(videoId).hq;
  const initialSrc = src || fallbackUrl;
  const [currentSrc, setCurrentSrc] = useState<string>(initialSrc);
  const [exhausted, setExhausted] = useState<boolean>(false);

  useEffect(() => {
    setCurrentSrc(src || fallbackUrl);
    setExhausted(false);
  }, [src, fallbackUrl]);

  if (exhausted || !currentSrc) {
    return (
      <div
        aria-label={alt}
        className="w-full h-full flex items-center justify-center bg-zinc-900"
      >
        <Music2 className={iconClassName} />
      </div>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => {
        if (currentSrc !== fallbackUrl) {
          setCurrentSrc(fallbackUrl);
        } else {
          setExhausted(true);
        }
      }}
      className={className}
    />
  );
}
