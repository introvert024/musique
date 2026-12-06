import { useMemo, useState } from 'react';
import { AudioWaveform, Info, Pause, Play, X } from 'lucide-react';
import {
  clampCrossfadeDuration,
  CROSSFADE_CURVE_LABELS,
  CROSSFADE_DURATION_PRESETS,
  evaluateCrossfadeGains,
  MAX_CROSSFADE_SECONDS,
  MIN_CROSSFADE_SECONDS,
  type CrossfadeCurve,
  type CrossfadeSettings,
} from '../../shared/crossfade.js';

interface CrossfadeModalProps {
  open: boolean;
  settings: CrossfadeSettings;
  sessionPaused: boolean;
  onChange: (next: CrossfadeSettings) => void;
  onToggleSessionPaused: () => void;
  onClose: () => void;
}

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  ariaLabel: string;
}

function ToggleSwitch({
  checked,
  disabled = false,
  onToggle,
  ariaLabel,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
        checked ? 'bg-sky-500' : 'bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

const CURVE_OPTIONS: CrossfadeCurve[] = [
  'smooth-s-curve',
  'equal-power',
  'linear',
  'exponential',
];

export function CrossfadeModal({
  open,
  settings,
  sessionPaused,
  onChange,
  onToggleSessionPaused,
  onClose,
}: CrossfadeModalProps) {
  const [showInfo, setShowInfo] = useState(false);

  const { outgoingPath, incomingPath } = useMemo(() => {
    const left = 44;
    const right = 348;
    const top = 16;
    const bottom = 132;
    const width = right - left;
    const height = bottom - top;
    const steps = 60;

    const outPts: string[] = [];
    const inPts: string[] = [];

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const { outgoing, incoming } = evaluateCrossfadeGains(t, settings.curve);
      const x = (left + t * width).toFixed(1);
      const yOut = (bottom - outgoing * height).toFixed(1);
      const yIn = (bottom - incoming * height).toFixed(1);
      outPts.push(`${i === 0 ? 'M' : 'L'}${x} ${yOut}`);
      inPts.push(`${i === 0 ? 'M' : 'L'}${x} ${yIn}`);
    }

    return {
      outgoingPath: outPts.join(' '),
      incomingPath: inPts.join(' '),
    };
  }, [settings.curve]);

  if (!open) return null;

  const totalMs = Math.round(settings.durationSeconds * 1000);
  const timeTicks = [
    '0ms',
    `${Math.round(totalMs * 0.25)}ms`,
    `${Math.round(totalMs * 0.5)}ms`,
    `${Math.round(totalMs * 0.75)}ms`,
    `${settings.durationSeconds}s`,
  ];

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0b0b10] shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AudioWaveform className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-lg font-bold text-white">Crossfade</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              title="About dual-deck crossfade"
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close crossfade settings"
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {showInfo && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-100 leading-relaxed">
              Musique runs dual YouTube playback decks so the outgoing song fades out smoothly while the next song in your personal queue starts and fades in simultaneously.
            </div>
          )}

          {/* Enable Crossfade */}
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium text-white">Enable crossfade</span>
            <ToggleSwitch
              checked={settings.enabled}
              ariaLabel="Enable crossfade"
              onToggle={() =>
                onChange({ ...settings, enabled: !settings.enabled })
              }
            />
          </div>

          {/* Fade Curve Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-white">Fade curve</div>
                <div className="text-xs text-zinc-400">
                  {CROSSFADE_CURVE_LABELS[settings.curve]}
                </div>
              </div>
              <select
                value={settings.curve}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    curve: e.target.value as CrossfadeCurve,
                  })
                }
                aria-label="Fade curve"
                className="rounded-xl bg-[#161622] border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-100 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {CURVE_OPTIONS.map((curve) => (
                  <option key={curve} value={curve}>
                    {CROSSFADE_CURVE_LABELS[curve]}
                  </option>
                ))}
              </select>
            </div>

            {/* Live Curve Visualization Graph */}
            <div className="rounded-2xl border border-white/[0.08] bg-[#121218] p-3">
              <div className="flex items-center justify-between text-[11px] px-1 mb-1">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 text-zinc-300">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    Outgoing
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-zinc-300">
                    <span className="w-2 h-2 rounded-full bg-teal-400" />
                    Incoming
                  </span>
                </div>
                <span className="text-zinc-400">
                  {CROSSFADE_CURVE_LABELS[settings.curve]}
                </span>
              </div>

              <svg
                viewBox="0 0 364 156"
                className="w-full h-36 overflow-visible"
                role="img"
                aria-label={`${CROSSFADE_CURVE_LABELS[settings.curve]} crossfade graph`}
              >
                {/* Horizontal percentage gridlines */}
                {[
                  { pct: '100%', y: 16 },
                  { pct: '75%', y: 45 },
                  { pct: '50%', y: 74 },
                  { pct: '25%', y: 103 },
                  { pct: '0%', y: 132 },
                ].map((row) => (
                  <g key={row.pct}>
                    <text
                      x="34"
                      y={row.y + 3}
                      textAnchor="end"
                      className="fill-zinc-500 text-[10px]"
                    >
                      {row.pct}
                    </text>
                    <line
                      x1="44"
                      y1={row.y}
                      x2="348"
                      y2={row.y}
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="1"
                    />
                  </g>
                ))}

                {/* Outgoing & Incoming Curves */}
                <path
                  d={outgoingPath}
                  fill="none"
                  stroke="#fb7185"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d={incomingPath}
                  fill="none"
                  stroke="#2dd4bf"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                {/* Time Ticks */}
                {timeTicks.map((label, idx) => {
                  const x = 44 + (idx / 4) * (348 - 44);
                  return (
                    <text
                      key={`${label}-${idx}`}
                      x={x}
                      y="150"
                      textAnchor={idx === 0 ? 'start' : idx === 4 ? 'end' : 'middle'}
                      className="fill-zinc-500 text-[10px]"
                    >
                      {label}
                    </text>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Crossfade Duration */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-white">
                  Crossfade duration
                </div>
                <div className="text-xs text-zinc-400">
                  {settings.durationSeconds}{' '}
                  {settings.durationSeconds === 1 ? 'second' : 'seconds'} ({MIN_CROSSFADE_SECONDS}s – {MAX_CROSSFADE_SECONDS}s)
                </div>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={MIN_CROSSFADE_SECONDS}
                  max={MAX_CROSSFADE_SECONDS}
                  step={0.5}
                  value={settings.durationSeconds}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (Number.isFinite(next)) {
                      onChange({
                        ...settings,
                        durationSeconds: clampCrossfadeDuration(next),
                      });
                    }
                  }}
                  aria-label="Crossfade duration exact seconds"
                  className="w-16 rounded-lg bg-[#161622] border border-white/15 px-2 py-1 text-xs text-right font-semibold tabular-nums text-sky-300 focus:outline-none focus:border-sky-400"
                />
                <span className="text-xs text-zinc-400">s</span>
              </div>
            </div>
            <input
              type="range"
              min={MIN_CROSSFADE_SECONDS}
              max={MAX_CROSSFADE_SECONDS}
              step={0.5}
              value={settings.durationSeconds}
              onChange={(e) =>
                onChange({
                  ...settings,
                  durationSeconds: clampCrossfadeDuration(Number(e.target.value)),
                })
              }
              aria-label="Crossfade duration seconds"
              className="w-full h-1.5 rounded-full accent-sky-500 bg-white/15 cursor-pointer"
            />
            <div className="flex flex-wrap gap-1.5">
              {CROSSFADE_DURATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChange({ ...settings, durationSeconds: preset })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border transition cursor-pointer ${
                    settings.durationSeconds === preset
                      ? 'bg-sky-500 text-white border-sky-400'
                      : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-zinc-300'
                  }`}
                >
                  {preset}s
                </button>
              ))}
            </div>
          </div>

          {/* Crossfade on Manual Skip */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-white">
                Crossfade on manual skip
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Applies the crossfade effect when you manually skip to the next track
              </p>
            </div>
            <ToggleSwitch
              checked={settings.onManualSkip}
              disabled={!settings.enabled}
              ariaLabel="Crossfade on manual skip"
              onToggle={() =>
                onChange({ ...settings, onManualSkip: !settings.onManualSkip })
              }
            />
          </div>

          {/* Crossfade on Auto-Advance */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-white">
                Crossfade on auto-advance
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Applies the crossfade effect when a track ends naturally
              </p>
            </div>
            <ToggleSwitch
              checked={settings.onAutoAdvance}
              disabled={!settings.enabled}
              ariaLabel="Crossfade on auto-advance"
              onToggle={() =>
                onChange({ ...settings, onAutoAdvance: !settings.onAutoAdvance })
              }
            />
          </div>

          {/* Preload / Pre-Buffer Queue Songs */}
          <div className="space-y-3.5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-white">
                  Pre-buffer queue songs
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Silently pre-buffers upcoming queue songs ({settings.preloadFullSong ? 'entire track' : 'first 10 seconds'}) for stutter-free playback &amp; crossfades
                </p>
              </div>
              <ToggleSwitch
                checked={settings.preloadNextTrack}
                ariaLabel="Pre-buffer all queue songs"
                onToggle={() =>
                  onChange({
                    ...settings,
                    preloadNextTrack: !settings.preloadNextTrack,
                  })
                }
              />
            </div>

            <div className="flex items-start justify-between gap-4 pl-3 border-l-2 border-white/10">
              <div>
                <div className="text-xs font-semibold text-zinc-100">
                  Buffer entire song (for Mashups)
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Sweeps and preloads entire tracks (~100%) instead of only 10s so mid-song mashups and jumps play immediately
                </p>
              </div>
              <ToggleSwitch
                checked={Boolean(settings.preloadFullSong)}
                ariaLabel="Buffer entire song for mashups"
                onToggle={() => {
                  const nextFull = !settings.preloadFullSong;
                  onChange({
                    ...settings,
                    preloadFullSong: nextFull,
                    preloadNextTrack: nextFull ? true : settings.preloadNextTrack,
                  });
                }}
              />
            </div>
          </div>

          {/* Session Control */}
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-white">
                  Session control
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Long-press the shuffle button to pause or resume crossfade
                </p>
              </div>
              <ToggleSwitch
                checked={settings.sessionControlEnabled}
                ariaLabel="Session control"
                onToggle={() =>
                  onChange({
                    ...settings,
                    sessionControlEnabled: !settings.sessionControlEnabled,
                  })
                }
              />
            </div>

            {settings.enabled && settings.sessionControlEnabled && (
              <button
                type="button"
                onClick={onToggleSessionPaused}
                className={`w-full inline-flex items-center justify-center gap-2 rounded-xl border py-2 text-xs font-semibold transition cursor-pointer ${
                  sessionPaused
                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/35 text-emerald-200'
                    : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/35 text-amber-200'
                }`}
              >
                {sessionPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume Crossfade for This Session</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause Crossfade for This Session</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
