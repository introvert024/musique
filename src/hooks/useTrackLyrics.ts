import { useEffect, useState } from 'react';
import type { LyricsResponse, Track } from '../../shared/types.js';
import { fetchTrackLyrics } from '../utils/api.js';

const clientLyricsCache = new Map<string, LyricsResponse>();

export function useTrackLyrics(
  track: Pick<Track, 'videoId' | 'title' | 'artist' | 'durationSeconds'> | null
): {
  lyrics: LyricsResponse | null;
  loading: boolean;
} {
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track?.videoId) {
      setLyrics(null);
      setLoading(false);
      return;
    }

    const cacheKey = `${track.videoId}:${track.title}`;
    const cached = clientLyricsCache.get(cacheKey);
    if (cached) {
      setLyrics(cached);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    setLyrics(null);

    void fetchTrackLyrics(track, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (clientLyricsCache.size > 100) {
          const oldest = clientLyricsCache.keys().next().value;
          if (oldest) clientLyricsCache.delete(oldest);
        }
        clientLyricsCache.set(cacheKey, res);
        setLyrics(res);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setLyrics({
            videoId: track.videoId,
            synced: false,
            source: 'none',
            lines: [],
          });
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => {
      ctrl.abort();
    };
  }, [track?.videoId, track?.title, track?.artist, track?.durationSeconds]);

  return { lyrics, loading };
}
