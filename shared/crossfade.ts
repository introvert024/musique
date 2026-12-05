export type CrossfadeCurve =
  | 'smooth-s-curve'
  | 'equal-power'
  | 'linear'
  | 'exponential';

export interface CrossfadeSettings {
  enabled: boolean;
  curve: CrossfadeCurve;
  durationSeconds: number;
  onManualSkip: boolean;
  onAutoAdvance: boolean;
  sessionControlEnabled: boolean;
  preloadNextTrack: boolean;
}

export const DEFAULT_CROSSFADE_SETTINGS: CrossfadeSettings = {
  enabled: false,
  curve: 'smooth-s-curve',
  durationSeconds: 5,
  onManualSkip: true,
  onAutoAdvance: true,
  sessionControlEnabled: true,
  preloadNextTrack: true,
};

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
  trigger: 'manual' | 'auto'
): boolean {
  if (!settings.enabled || sessionPaused || settings.durationSeconds <= 0) {
    return false;
  }
  return trigger === 'manual' ? settings.onManualSkip : settings.onAutoAdvance;
}
