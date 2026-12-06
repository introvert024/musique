export type CrossfadeCurve =
  | 'smooth-s-curve'
  | 'equal-power'
  | 'linear'
  | 'exponential';

export const MIN_CROSSFADE_SECONDS = 0.5;
export const MAX_CROSSFADE_SECONDS = 20;
export const CROSSFADE_DURATION_PRESETS = [1, 3, 5, 8, 12, 16] as const;

export interface MixTransitionSpec {
  targetQueueItemId?: string;
  mixOutAtSeconds?: number;
  nextStartAtSeconds?: number;
  fadeDurationSeconds?: number;
  fadeCurve?: CrossfadeCurve;
}

export interface CrossfadeSettings {
  enabled: boolean;
  curve: CrossfadeCurve;
  durationSeconds: number;
  onManualSkip: boolean;
  onAutoAdvance: boolean;
  sessionControlEnabled: boolean;
  preloadNextTrack: boolean;
  preloadFullSong: boolean;
}

export const DEFAULT_CROSSFADE_SETTINGS: CrossfadeSettings = {
  enabled: true,
  curve: 'smooth-s-curve',
  durationSeconds: 5,
  onManualSkip: true,
  onAutoAdvance: true,
  sessionControlEnabled: true,
  preloadNextTrack: true,
  preloadFullSong: false,
};

export function clampCrossfadeDuration(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_CROSSFADE_SETTINGS.durationSeconds;
  const clamped = Math.max(
    MIN_CROSSFADE_SECONDS,
    Math.min(MAX_CROSSFADE_SECONDS, seconds)
  );
  return Math.round(clamped * 2) / 2;
}

export const CROSSFADE_CURVE_LABELS: Record<CrossfadeCurve, string> = {
  'smooth-s-curve': 'Smooth S-curve',
  'equal-power': 'Equal power',
  linear: 'Linear',
  exponential: 'Exponential',
};

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(1, t));
}

/**
 * Returns normalized gains [0, 1] for outgoing and incoming tracks at progress t in [0, 1].
 */
export function evaluateCrossfadeGains(
  progress: number,
  curve: CrossfadeCurve
): { outgoing: number; incoming: number } {
  const t = clamp01(progress);

  switch (curve) {
    case 'smooth-s-curve': {
      const incoming = 0.5 * (1 - Math.cos(Math.PI * t));
      const outgoing = 0.5 * (1 + Math.cos(Math.PI * t));
      return { outgoing, incoming };
    }
    case 'equal-power': {
      const incoming = Math.sin(t * Math.PI * 0.5);
      const outgoing = Math.cos(t * Math.PI * 0.5);
      return { outgoing, incoming };
    }
    case 'exponential': {
      const incoming = t * t;
      const outgoing = (1 - t) * (1 - t);
      return { outgoing, incoming };
    }
    case 'linear':
    default:
      return { outgoing: 1 - t, incoming: t };
  }
}

export function shouldCrossfadeOnTrigger(
  settings: CrossfadeSettings,
  sessionPaused: boolean,
  trigger: 'manual' | 'auto',
  overrideDurationSeconds?: number
): boolean {
  const effectiveDuration = overrideDurationSeconds ?? settings.durationSeconds;
  if (!settings.enabled || sessionPaused || effectiveDuration <= 0) {
    return false;
  }
  return trigger === 'manual' ? settings.onManualSkip : settings.onAutoAdvance;
}

export function isMatchingMixTransition(
  mix: MixTransitionSpec | undefined | null,
  nextQueueItemId?: string
): boolean {
  if (!mix) return false;
  if (mix.targetQueueItemId && nextQueueItemId && mix.targetQueueItemId !== nextQueueItemId) {
    return false;
  }
  return (
    typeof mix.mixOutAtSeconds === 'number' ||
    typeof mix.nextStartAtSeconds === 'number' ||
    typeof mix.fadeDurationSeconds === 'number' ||
    typeof mix.fadeCurve === 'string'
  );
}

/**
 * Resolves whether the currently playing outgoing track should initiate
 * auto-crossfade into the next track, supporting custom mid-song mashup mix-out points,
 * custom incoming start offsets, per-transition crossfade durations, and blend curves.
 */
export function evaluateOutgoingCrossfadeTrigger(params: {
  currentTime: number;
  duration: number;
  settings: CrossfadeSettings;
  sessionPaused: boolean;
  mix?: MixTransitionSpec | null;
  nextQueueItemId?: string;
}): {
  shouldTrigger: boolean;
  fadeDurationSeconds: number;
  nextStartAtSeconds: number;
  fadeCurve: CrossfadeCurve;
} {
  const { currentTime, duration, settings, sessionPaused, mix, nextQueueItemId } = params;
  const activeMix = isMatchingMixTransition(mix, nextQueueItemId) ? mix! : null;

  const fadeDurationSeconds = clampCrossfadeDuration(
    typeof activeMix?.fadeDurationSeconds === 'number'
      ? activeMix.fadeDurationSeconds
      : settings.durationSeconds
  );
  const fadeCurve: CrossfadeCurve = activeMix?.fadeCurve ?? settings.curve;
  const nextStartAtSeconds =
    typeof activeMix?.nextStartAtSeconds === 'number' &&
    Number.isFinite(activeMix.nextStartAtSeconds) &&
    activeMix.nextStartAtSeconds > 0
      ? Math.floor(activeMix.nextStartAtSeconds)
      : 0;

  if (!settings.enabled || sessionPaused || !settings.onAutoAdvance || fadeDurationSeconds <= 0) {
    return { shouldTrigger: false, fadeDurationSeconds, nextStartAtSeconds, fadeCurve };
  }

  // Mid-song mashup trigger: crossfade starts directly at mixOutAtSeconds
  if (
    typeof activeMix?.mixOutAtSeconds === 'number' &&
    Number.isFinite(activeMix.mixOutAtSeconds) &&
    activeMix.mixOutAtSeconds >= 0.5
  ) {
    const safeOutPoint =
      duration > 2
        ? Math.min(activeMix.mixOutAtSeconds, Math.max(0.5, duration - 1))
        : activeMix.mixOutAtSeconds;
    return {
      shouldTrigger: currentTime >= safeOutPoint,
      fadeDurationSeconds,
      nextStartAtSeconds,
      fadeCurve,
    };
  }

  // Standard end-of-track crossfade trigger
  if (duration <= fadeDurationSeconds + 2 || currentTime < 1) {
    return { shouldTrigger: false, fadeDurationSeconds, nextStartAtSeconds, fadeCurve };
  }

  const remaining = duration - currentTime;
  return {
    shouldTrigger: remaining <= fadeDurationSeconds,
    fadeDurationSeconds,
    nextStartAtSeconds,
    fadeCurve,
  };
}
