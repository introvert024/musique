const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export interface ParsedYouTubeInput {
  videoId?: string;
  playlistId?: string;
  isUrl: boolean;
}

export function isValidVideoId(value: string): boolean {
  return VIDEO_ID_REGEX.test(value.trim());
}

export function parseYouTubeInput(rawInput: string): ParsedYouTubeInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { isUrl: false };
  }

  if (isValidVideoId(trimmed)) {
    return { videoId: trimmed, isUrl: false };
  }

  // Try parsing as a URL (allow missing protocol like youtube.com/...)
  const normalized = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(trimmed)
      ? `https://${trimmed}`
      : null;

  if (!normalized) {
    return { isUrl: false };
  }

  try {
    const url = new URL(normalized);
    const host = url.hostname.toLowerCase();

    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const seg = url.pathname.split('/').filter(Boolean)[0];
      const list = url.searchParams.get('list') || undefined;
      return {
        videoId: seg && isValidVideoId(seg) ? seg : undefined,
        playlistId: list,
        isUrl: true,
      };
    }

    if (host.includes('youtube.com')) {
      const vParam = url.searchParams.get('v');
      const listParam = url.searchParams.get('list') || undefined;

      if (vParam && isValidVideoId(vParam)) {
        return { videoId: vParam, playlistId: listParam, isUrl: true };
      }

      const pathParts = url.pathname.split('/').filter(Boolean);
      // Support /embed/<id>, /shorts/<id>, /live/<id>, /v/<id>
      if (
        pathParts.length >= 2 &&
        ['embed', 'shorts', 'live', 'v'].includes(pathParts[0]) &&
        isValidVideoId(pathParts[1])
      ) {
        return { videoId: pathParts[1], playlistId: listParam, isUrl: true };
      }

      if (listParam) {
        return { playlistId: listParam, isUrl: true };
      }
    }
  } catch {
    return { isUrl: false };
  }

  return { isUrl: false };
}

export function getVideoThumbnailUrls(videoId: string) {
  return {
    maxres: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    sd: `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    hq: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    mq: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
  };
}

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0:00';
  }
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function parseIsoDurationSeconds(iso?: string): number {
  if (!iso) return 0;
  const match = iso.trim().match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  return hours * 3600 + mins * 60 + secs;
}
