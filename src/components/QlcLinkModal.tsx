import { useEffect, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Clock,
  HelpCircle,
  Lightbulb,
  Link2,
  Lock,
  Radio,
  Search,
  Shuffle,
  Sparkles,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import type {
  QlcEnergyMode,
  QlcFlashType,
  QlcMoverMode,
  QlcParMode,
  QlcStatusSnapshot,
} from '../hooks/useQlcLink.js';

interface QlcLinkModalProps {
  open: boolean;
  status: QlcStatusSnapshot;
  manualBpm: number;
  usingFftTelemetry: boolean;
  audioBridgeActive: boolean;
  isDirectBrowserWs?: boolean;
  detectingQlc?: boolean;
  onUpdateConfig: (patch: Record<string, unknown>) => Promise<QlcStatusSnapshot>;
  onAutoDetect: () => Promise<QlcStatusSnapshot>;
  onTapBpm: () => void;
  onChangeManualBpm: (bpm: number) => void;
  onOpenAudioDevices: () => void;
  onClose: () => void;
}

const SYNC_PRESETS: Array<{ label: string; ms: number; hint: string }> = [
  { label: '0ms Instant', ms: 0, hint: 'Direct wired speakers / AUX' },
  { label: '+45ms Bridge', ms: 45, hint: 'Audio Bridge output buffer' },
  { label: '+135ms Bluetooth', ms: 135, hint: 'Delays lights to match BT earbuds' },
  { label: '-60ms DMX Ahead', ms: -60, hint: 'Fires lights slightly early for movers' },
];

const ENERGY_MODES: Array<{ id: QlcEnergyMode; label: string }> = [
  { id: 'CHILL', label: 'Chill' },
  { id: 'GROOVE', label: 'Groove' },
  { id: 'WAVE', label: 'Wave' },
  { id: 'FIRE', label: 'Fire' },
  { id: 'DROP', label: 'Drop' },
  { id: 'SPEECH', label: 'Speech' },
];

const PAR_MODES: Array<{ id: QlcParMode; label: string }> = [
  { id: 'CYBER', label: 'Cyber' },
  { id: 'FIRE', label: 'Fire' },
  { id: 'RAINBOW', label: 'Rainbow' },
  { id: 'BOUNCE', label: 'Bounce' },
  { id: 'WAVE', label: 'Wave' },
  { id: 'CHILL', label: 'Chill' },
  { id: 'OFF', label: 'Off' },
];

const MOVER_MODES: Array<{ id: QlcMoverMode; label: string }> = [
  { id: 'FIG8', label: 'Figure-8' },
  { id: 'CIRCLE', label: 'Circle' },
  { id: 'XCROSS', label: 'X-Cross' },
  { id: 'SLOW', label: 'Slow' },
  { id: 'SNAP', label: 'Snap' },
  { id: 'COLOR', label: 'Color Spin' },
];

const FLASH_PADS: Array<{ id: QlcFlashType; label: string; tone: string }> = [
  { id: 'kick', label: 'Kick Flash', tone: 'bg-sky-500/20 border-sky-400/45 text-sky-100' },
  { id: 'strobe', label: 'White Strobe', tone: 'bg-rose-500/20 border-rose-400/45 text-rose-100' },
  { id: 'blinder', label: 'Stage Blinder', tone: 'bg-amber-500/20 border-amber-400/45 text-amber-100' },
  { id: 'double-strobe', label: 'Double Strobe', tone: 'bg-violet-500/20 border-violet-400/45 text-violet-100' },
  { id: 'stopall', label: 'Blackout', tone: 'bg-red-500/20 border-red-400/45 text-red-200' },
];

export function QlcLinkModal({
  open,
  status,
  manualBpm,
  usingFftTelemetry,
  audioBridgeActive,
  isDirectBrowserWs = false,
  detectingQlc = false,
  onUpdateConfig,
  onAutoDetect,
  onTapBpm,
  onChangeManualBpm,
  onOpenAudioDevices,
  onClose,
}: QlcLinkModalProps) {
  const [hostInput, setHostInput] = useState(status.host);
  const [portInput, setPortInput] = useState(String(status.wsPort));
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    setHostInput(status.host);
  }, [status.host]);

  useEffect(() => {
    setPortInput(String(status.wsPort));
  }, [status.wsPort]);

  if (!open) return null;

  const applyConnectionTarget = (overridePort?: number) => {
    let nextHost = hostInput.trim() || '127.0.0.1';
    let nextPort = overridePort ?? Number(portInput.trim());

    // Allow pasting a full ws:// or http:// URL (e.g. ws://127.0.0.1:9998/qlcplusWS)
    const urlMatch = nextHost.match(/^(?:wss?|https?):\/\/([^:/\s]+)(?::(\d+))?/i);
    if (urlMatch) {
      nextHost = urlMatch[1];
      if (!overridePort && urlMatch[2]) {
        nextPort = Number(urlMatch[2]);
      }
    } else if (nextHost.includes(':') && !nextHost.startsWith('[')) {
      const [h, p] = nextHost.split(':');
      if (h) nextHost = h.trim();
      if (!overridePort && p && /^\d+$/.test(p.trim())) {
        nextPort = Number(p.trim());
      }
    }

    const validPort =
      Number.isFinite(nextPort) && nextPort >= 1 && nextPort <= 65535
        ? Math.round(nextPort)
        : status.wsPort;

    setHostInput(nextHost);
    setPortInput(String(validPort));
    void onUpdateConfig({
      host: nextHost,
      wsPort: validPort,
      enabled: true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[96] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0b0d16] shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 bg-gradient-to-r from-sky-950/35 via-[#0e111b] to-emerald-950/35 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                status.enabled && status.connected
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300'
                  : 'bg-sky-500/20 border-sky-400/40 text-sky-300'
              }`}
            >
              <Lightbulb className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                QLC+ 5 Light Link &amp; Beat Sync
              </h2>
              <p className="text-[11px] text-zinc-400">
                Direct zero-delay DMX/OSC sync straight from Musique playback &amp; audio FFT
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close QLC+ Light Link"
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {isDirectBrowserWs ? (
            <div className="rounded-xl border border-sky-400/35 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100 leading-relaxed">
              <strong className="text-white">Browser-Direct QLC+ Mode (Vercel → Laptop):</strong>{' '}
              Musique connects straight from your browser to{' '}
              <code className="text-sky-200">
                ws://{status.host}:{status.wsPort}/qlcplusWS
              </code>{' '}
              on your laptop. Keep QLC+ 5 Web VC open locally, and click{' '}
              <strong className="text-white">Allow</strong> if Chrome/Edge asks for Local Network
              access.
            </div>
          ) : (
            !status.canControlLocalQlc && (
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                QLC+ WebSocket/OSC runs locally on your laptop. Open Musique on{' '}
                <code className="text-white">http://localhost:3001</code> to link directly with QLC+ 5.
              </div>
            )
          )}

          {/* Master Link Toggle & Connection Status */}
          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white">Link Musique → QLC+ 5</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                    !status.enabled
                      ? 'bg-white/5 border-white/15 text-zinc-400'
                      : status.connected
                        ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                        : 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                  }`}
                >
                  <Radio className={`w-2.5 h-2.5 ${status.enabled && status.connected ? 'animate-pulse' : ''}`} />
                  <span>
                    {!status.enabled
                      ? 'Unlinked'
                      : status.connected
                        ? `Connected (${status.host}:${status.wsPort})`
                        : `Waiting QLC+ (${status.host}:${status.wsPort})`}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                {usingFftTelemetry || audioBridgeActive
                  ? 'Live Audio Bridge FFT active — real-time bass, beat & drop tracking.'
                  : 'Playback-clock sync active. Start Audio Output Bridge for live song FFT beats.'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {!audioBridgeActive && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAudioDevices();
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 px-2.5 py-1.5 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <AudioWaveform className="w-3.5 h-3.5 text-sky-400" />
                  <span>Audio Bridge</span>
                </button>
              )}

              <button
                type="button"
                disabled={!status.canControlLocalQlc}
                onClick={() => void onUpdateConfig({ enabled: !status.enabled })}
                className={`rounded-xl px-4 py-2 text-xs font-bold border transition cursor-pointer disabled:opacity-50 ${
                  status.enabled
                    ? 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950 shadow-lg'
                    : 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/45 text-sky-100'
                }`}
              >
                {status.enabled ? 'Linked ON' : 'Enable Link'}
              </button>
            </div>
          </div>

          {/* Custom QLC+ Host / Port Linker (handles custom or changing WebSocket ports) */}
          <div className="rounded-xl border border-white/12 bg-black/45 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Link2 className="w-3.5 h-3.5 text-sky-400" />
                <span>QLC+ WebSocket Address &amp; Port</span>
              </div>
              <span className="font-mono text-[10px] text-zinc-400">
                ws://{status.host}:{status.wsPort}/qlcplusWS
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={hostInput}
                onChange={(e) => setHostInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyConnectionTarget();
                }}
                placeholder="127.0.0.1 or ws://127.0.0.1:9999"
                aria-label="QLC+ host or WebSocket URL"
                className="flex-1 min-w-[160px] rounded-lg bg-white/[0.05] border border-white/15 px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
              />
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-zinc-400">Port:</span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={portInput}
                  onChange={(e) => setPortInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyConnectionTarget();
                  }}
                  aria-label="QLC+ WebSocket port"
                  className="w-20 rounded-lg bg-white/[0.05] border border-white/15 px-2 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-sky-400"
                />
              </div>
              <button
                type="button"
                onClick={() => applyConnectionTarget()}
                className="rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/45 px-3 py-1.5 text-xs font-bold text-sky-100 cursor-pointer"
              >
                Apply &amp; Link
              </button>
              <button
                type="button"
                disabled={detectingQlc}
                onClick={() => void onAutoDetect()}
                title="Scan 127.0.0.1 and localhost (9999, 9998, 8080, 999) for running QLC+ 5 Web VC"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-2.5 py-1.5 text-xs font-bold text-emerald-100 cursor-pointer disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{detectingQlc ? 'Scanning...' : 'Auto-Detect'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-zinc-500">Quick ports:</span>
                {[9999, 9998, 8080, 999].map((presetPort) => (
                  <button
                    key={presetPort}
                    type="button"
                    onClick={() => applyConnectionTarget(presetPort)}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] cursor-pointer transition ${
                      status.wsPort === presetPort
                        ? 'bg-sky-500/25 border-sky-400 text-white'
                        : 'bg-white/[0.04] hover:bg-white/10 border-white/10 text-zinc-300'
                    }`}
                  >
                    :{presetPort}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{showGuide ? 'Hide Guide' : 'How it Works & Setup'}</span>
              </button>
            </div>

            {status.lastError && (
              <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200 flex flex-wrap items-center justify-between gap-2">
                <span className="flex-1 min-w-[200px]">{status.lastError}</span>
                <button
                  type="button"
                  disabled={detectingQlc}
                  onClick={() => void onAutoDetect()}
                  className="rounded-md bg-white/10 hover:bg-white/20 border border-white/20 px-2 py-1 text-[10px] font-bold text-white cursor-pointer shrink-0"
                >
                  {detectingQlc ? 'Scanning...' : 'Find QLC+ Port'}
                </button>
              </div>
            )}

            {showGuide && (
              <div className="rounded-lg border border-sky-400/25 bg-sky-950/20 p-3 text-[11px] text-zinc-300 space-y-1.5 leading-relaxed">
                <div className="font-bold text-white">How QLC+ Light Link Works</div>
                <p>
                  Musique reads real-time bass, kick beats, drops, and BPM from your playing track
                  (via <strong>Audio Bridge FFT</strong> for exact waveform beats, or the built-in{' '}
                  <strong>Playback Clock</strong>) and sends widget triggers directly to QLC+ over{' '}
                  <code className="text-sky-200">ws://host:port/qlcplusWS</code>.
                </p>
                <div className="font-bold text-white pt-1">How to Use &amp; Fix Changing Ports</div>
                <ol className="list-decimal list-inside space-y-1 text-zinc-300">
                  <li>
                    Start <strong>QLC+</strong> with Web Access enabled (default is port{' '}
                    <code className="text-sky-200">9999</code>, or lock it with{' '}
                    <code className="text-sky-200">--web --web-port 9999</code>).
                  </li>
                  <li>
                    If QLC+ opens on a different port, enter that port (or paste the{' '}
                    <code className="text-sky-200">ws://...</code> / <code className="text-sky-200">http://127.0.0.1:PORT</code>{' '}
                    address) above and click <strong>Apply &amp; Link</strong>.
                  </li>
                  <li>
                    If Chrome/Edge on Vercel prompts for <strong>Local Network Access</strong>, click{' '}
                    <strong>Allow</strong>.
                  </li>
                  <li>
                    Adjust <strong>Sync Delay Compensation</strong> (<code className="text-sky-200">-400ms</code> to{' '}
                    <code className="text-sky-200">+400ms</code>) if Bluetooth/speakers lag behind or ahead of DMX lights.
                  </li>
                </ol>
              </div>
            )}
          </div>

          {/* Audio <-> Light Zero-Delay & Offset Compensation */}
          <div className="rounded-xl border border-sky-500/25 bg-sky-950/15 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-200">
                <Clock className="w-3.5 h-3.5 text-sky-400" />
                <span>Audio ↔ Light Sync Delay Compensation</span>
              </div>
              <span className="font-mono text-xs font-bold text-white bg-black/60 border border-white/15 rounded-md px-2 py-0.5">
                {status.syncOffsetMs === 0
                  ? '0 ms (Instant)'
                  : status.syncOffsetMs > 0
                    ? `+${status.syncOffsetMs} ms (Delay lights)`
                    : `${status.syncOffsetMs} ms (DMX ahead)`}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-[10px] font-mono text-zinc-400">-400ms</span>
              <input
                type="range"
                min={-400}
                max={400}
                step={5}
                value={status.syncOffsetMs}
                onChange={(e) =>
                  void onUpdateConfig({ syncOffsetMs: Number(e.target.value) })
                }
                aria-label="Audio to light sync offset milliseconds"
                className="flex-1 h-1.5 accent-sky-400 cursor-pointer"
              />
              <span className="text-[10px] font-mono text-zinc-400">+400ms</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {SYNC_PRESETS.map((preset) => {
                const active = status.syncOffsetMs === preset.ms;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    title={preset.hint}
                    onClick={() => void onUpdateConfig({ syncOffsetMs: preset.ms })}
                    className={`rounded-lg border px-2 py-1.5 text-left transition cursor-pointer ${
                      active
                        ? 'bg-sky-500/25 border-sky-400 text-white'
                        : 'bg-black/45 hover:bg-white/10 border-white/10 text-zinc-300'
                    }`}
                  >
                    <div className="text-[11px] font-bold">{preset.label}</div>
                    <div className="text-[9px] text-zinc-400 truncate">{preset.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Automation Flags + BPM Tap */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() =>
                void onUpdateConfig({ lockFullAuto: !status.lockFullAuto })
              }
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer transition ${
                status.lockFullAuto
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
              }`}
            >
              {status.lockFullAuto ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
              <span>{status.lockFullAuto ? 'Auto Locked' : 'Manual Open'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void onUpdateConfig({ autoStrobe: !status.autoStrobe })
              }
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer transition ${
                status.autoStrobe
                  ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                  : 'bg-white/[0.04] border-white/10 text-zinc-400'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Auto Strobe: {status.autoStrobe ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void onUpdateConfig({ autoBlackout: !status.autoBlackout })
              }
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer transition ${
                status.autoBlackout
                  ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                  : 'bg-white/[0.04] border-white/10 text-zinc-400'
              }`}
            >
              <span>Blackout Pause: {status.autoBlackout ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void onUpdateConfig({ randomVariety: !status.randomVariety })
              }
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer transition ${
                status.randomVariety
                  ? 'bg-violet-500/20 border-violet-400/45 text-violet-200'
                  : 'bg-white/[0.04] border-white/10 text-zinc-400'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Random FX: {status.randomVariety ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          {/* Tempo Tap + Shuffle */}
          <div className="rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-xs font-semibold text-zinc-200">
                Tempo: <strong className="font-mono text-white">{usingFftTelemetry ? status.bpm : manualBpm} BPM</strong>
              </span>
              {!usingFftTelemetry && (
                <>
                  <input
                    type="range"
                    min={70}
                    max={175}
                    value={manualBpm}
                    onChange={(e) => onChangeManualBpm(Number(e.target.value))}
                    aria-label="Manual playback clock BPM"
                    className="w-24 h-1 accent-emerald-400 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={onTapBpm}
                    className="rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Tap BPM
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-white/[0.05] border border-white/10 px-2 py-1 font-mono text-[10px] text-zinc-300">
                Beats: <strong className="text-emerald-300">{status.beatCount}</strong>
              </span>
              <button
                type="button"
                onClick={() => void onUpdateConfig({ enabled: true, testPulse: true })}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 px-2.5 py-1 text-xs font-semibold text-emerald-100 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Test Lights</span>
              </button>
              <button
                type="button"
                onClick={() => void onUpdateConfig({ shuffleNow: true })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/45 px-3 py-1 text-xs font-semibold text-violet-100 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Shuffle Colors &amp; Movers</span>
              </button>
            </div>
          </div>

          {/* Live Color, Mover Rotation & Flash Controls */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3">
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Scenes ({status.activeMode})
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {ENERGY_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void onUpdateConfig({ manualMode: m.id })}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold cursor-pointer transition ${
                      status.activeMode === m.id
                        ? 'bg-sky-500/25 border-sky-400 text-white'
                        : 'bg-black/45 hover:bg-white/10 border-white/10 text-zinc-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Par Colors ({status.activePar})
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {PAR_MODES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void onUpdateConfig({ parMode: p.id })}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold cursor-pointer transition ${
                      status.activePar === p.id
                        ? 'bg-rose-500/25 border-rose-400 text-white'
                        : 'bg-black/45 hover:bg-white/10 border-white/10 text-zinc-300'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Mover Rotations ({status.activeMover})
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {MOVER_MODES.map((mv) => (
                  <button
                    key={mv.id}
                    type="button"
                    onClick={() => void onUpdateConfig({ moverMode: mv.id })}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold cursor-pointer transition ${
                      status.activeMover === mv.id
                        ? 'bg-emerald-500/25 border-emerald-400 text-white'
                        : 'bg-black/45 hover:bg-white/10 border-white/10 text-zinc-300'
                    }`}
                  >
                    {mv.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Live Flash / Strobe Pads
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {FLASH_PADS.map((fx) => (
                  <button
                    key={fx.id}
                    type="button"
                    onClick={() => void onUpdateConfig({ flash: fx.id })}
                    className={`rounded-lg border py-1.5 px-2 text-[11px] font-bold cursor-pointer transition hover:brightness-125 ${fx.tone}`}
                  >
                    {fx.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
