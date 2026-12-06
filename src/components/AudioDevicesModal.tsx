import { useState } from 'react';
import {
  AudioWaveform,
  Bluetooth,
  Check,
  ExternalLink,
  Headphones,
  Laptop,
  Monitor,
  Radio,
  RefreshCw,
  Speaker,
  Unlock,
  Volume2,
  X,
} from 'lucide-react';
import {
  AUDIO_CATEGORY_LABELS,
  type AudioDeviceCategory,
  type AudioOutputDeviceInfo,
} from '../../shared/audioDevices.js';

interface AudioDevicesModalProps {
  open: boolean;
  devices: AudioOutputDeviceInfo[];
  routableBrowserDevices: AudioOutputDeviceInfo[];
  mainDeviceId: string;
  cueDeviceId: string;
  labelsHidden: boolean;
  canQueryHost: boolean;
  scanning: boolean;
  supportsPreferredSinkId: boolean;
  supportsSelectAudioOutput: boolean;
  audioBridgeActive?: boolean;
  audioBridgeDeviceLabel?: string;
  audioBridgeError?: string | null;
  onSelectMainDevice: (deviceId: string) => void;
  onSelectCueDevice: (deviceId: string) => void;
  onScanDevices: () => Promise<void>;
  onPickAudioOutputNative: (target: 'main' | 'cue') => Promise<void>;
  onUnlockLabels: () => Promise<boolean>;
  onPingDevice: (deviceId?: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenAudioBridge?: () => boolean | void;
  onClose: () => void;
}

function DeviceCategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: AudioDeviceCategory;
  className?: string;
}) {
  switch (category) {
    case 'bluetooth':
      return <Bluetooth className={`${className} text-sky-400`} />;
    case 'headphones':
      return <Headphones className={`${className} text-emerald-400`} />;
    case 'hdmi':
      return <Monitor className={`${className} text-violet-400`} />;
    case 'aux':
    case 'speaker':
      return <Speaker className={`${className} text-rose-400`} />;
    default:
      return <Laptop className={`${className} text-zinc-400`} />;
  }
}

export function AudioDevicesModal({
  open,
  devices,
  routableBrowserDevices,
  mainDeviceId,
  cueDeviceId,
  labelsHidden,
  canQueryHost,
  scanning,
  supportsPreferredSinkId,
  supportsSelectAudioOutput,
  audioBridgeActive = false,
  audioBridgeDeviceLabel = '',
  audioBridgeError = null,
  onSelectMainDevice,
  onSelectCueDevice,
  onScanDevices,
  onPickAudioOutputNative,
  onUnlockLabels,
  onPingDevice,
  onOpenAudioBridge,
  onClose,
}: AudioDevicesModalProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) return null;

  const handlePing = async (label: string, id?: string) => {
    const res = await onPingDevice(id);
    if (res.ok) {
      setStatusMessage(`Sent headphone test chime to ${label}.`);
    } else {
      setStatusMessage(res.error || 'Could not send test chime to that device.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[96] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0c0e17] shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 flex items-center justify-center">
              <Headphones className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Laptop Audio Devices &amp; Headphone Cue
              </h2>
              <p className="text-[11px] text-zinc-400">
                Detect wired AUX, speakers, headphones &amp; Bluetooth audio outputs separately
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Audio Devices modal"
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Toolbar Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onScanDevices()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>{scanning ? 'Detecting...' : 'Detect All Laptop Devices'}</span>
            </button>

            {supportsSelectAudioOutput && (
              <button
                type="button"
                onClick={() => void onPickAudioOutputNative('cue')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-3 py-1.5 text-xs font-semibold text-emerald-200 cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                <span>Pick Bluetooth / Headphone (OS)</span>
              </button>
            )}

            {labelsHidden && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await onUnlockLabels();
                  setStatusMessage(
                    ok
                      ? 'Audio device names unlocked in browser.'
                      : 'Microphone permission declined — device names remain hidden by browser.'
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Unlock Device Names</span>
              </button>
            )}
          </div>

          {statusMessage && (
            <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              {statusMessage}
            </div>
          )}

          {/* Main AUX vs Headphone Cue Output Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-rose-500/25 bg-rose-950/15 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-rose-200 flex items-center gap-1.5">
                  <Speaker className="w-3.5 h-3.5 text-rose-400" />
                  <span>Main Room / AUX Output</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handlePing('Main AUX Output', mainDeviceId)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2 py-1 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Test Ping</span>
                </button>
              </div>
              <select
                value={mainDeviceId}
                onChange={(e) => onSelectMainDevice(e.target.value)}
                aria-label="Main room or AUX audio output device"
                className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-rose-400"
              >
                <option value="default">System Default (Current Speakers / AUX)</option>
                {routableBrowserDevices
                  .filter((d) => d.id !== 'default')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({AUDIO_CATEGORY_LABELS[d.category]})
                    </option>
                  ))}
              </select>
              <p className="text-[10px] text-zinc-400">
                Main stage music keeps playing here uninterrupted while you cue-test in headphones.
              </p>
            </div>

            <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                  <Headphones className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Headphones / Mashup Cue</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handlePing('Headphone Cue Output', cueDeviceId)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 px-2 py-1 text-[11px] text-emerald-200 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Test Ping</span>
                </button>
              </div>
              <select
                value={cueDeviceId}
                onChange={(e) => onSelectCueDevice(e.target.value)}
                aria-label="Headphones or Bluetooth cue audio output device"
                className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
              >
                <option value="">System Default (Ask or select headphones)</option>
                {routableBrowserDevices
                  .filter((d) => d.id !== 'default')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({AUDIO_CATEGORY_LABELS[d.category]})
                    </option>
                  ))}
              </select>
              <p className="text-[10px] text-zinc-400">
                Used by “Test in Headphones” inside the DJ Mashup Console.
              </p>
            </div>
          </div>

          {/* All Detected Devices on Laptop */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-white">
                Detected Audio Devices on Laptop ({devices.length})
              </div>
              {canQueryHost && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-zinc-300">
                  Browser + Laptop OS Hardware Scan
                </span>
              )}
            </div>

            {devices.length === 0 ? (
              <p className="text-xs text-zinc-400 py-2">
                No audio output devices reported yet. Click “Detect All Laptop Devices” or plug in headphones / pair Bluetooth.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {devices.map((dev) => {
                  const isMain = dev.canRouteSinkId && mainDeviceId === dev.id;
                  const isCue = dev.canRouteSinkId && cueDeviceId === dev.id;
                  return (
                    <li
                      key={`${dev.source}-${dev.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <DeviceCategoryIcon category={dev.category} className="w-4 h-4 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">
                            {dev.label}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                            <span>{AUDIO_CATEGORY_LABELS[dev.category]}</span>
                            <span>•</span>
                            <span>
                              {dev.source === 'browser' ? 'Browser Audio API' : 'Laptop Hardware'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {dev.canRouteSinkId ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handlePing(dev.label, dev.id)}
                              title="Send test ping sound to this device"
                              className="rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 p-1.5 text-zinc-300 cursor-pointer"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectMainDevice(dev.id)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium border transition cursor-pointer ${
                                isMain
                                  ? 'bg-rose-500/25 border-rose-400/50 text-rose-100'
                                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-zinc-300'
                              }`}
                            >
                              {isMain && <Check className="w-3 h-3" />}
                              <span>Main AUX</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectCueDevice(dev.id)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium border transition cursor-pointer ${
                                isCue
                                  ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-zinc-300'
                              }`}
                            >
                              {isCue && <Check className="w-3 h-3" />}
                              <span>Headphones</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              if (supportsSelectAudioOutput) {
                                await onPickAudioOutputNative('cue');
                              } else {
                                await onUnlockLabels();
                              }
                            }}
                            className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 px-2.5 py-1 text-[11px] font-medium text-amber-200 cursor-pointer"
                          >
                            Authorize in Browser
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Live YouTube Audio Output Routing Card */}
          {audioBridgeActive ? (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/25 px-3.5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                  <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                  <span>Live YouTube Audio Bridge Active</span>
                </div>
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  YouTube playback is isolated from Windows Default and routed to{' '}
                  <strong className="text-white">
                    {audioBridgeDeviceLabel || 'your selected output'}
                  </strong>
                  . Switching Main AUX or clicking &ldquo;Test in Headphones&rdquo; updates live hardware output immediately.
                </p>
              </div>
              {onOpenAudioBridge && (
                <button
                  type="button"
                  onClick={() => onOpenAudioBridge()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 px-3 py-1.5 text-xs font-semibold text-emerald-100 cursor-pointer shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Bridge Window</span>
                </button>
              )}
            </div>
          ) : supportsPreferredSinkId ? (
            <div className="rounded-xl border border-emerald-400/25 bg-black/40 px-3.5 py-2.5 text-[11px] text-zinc-300 leading-relaxed">
              <strong className="text-emerald-300">Native Per-Window Audio Routing Ready:</strong> This browser supports <code className="text-zinc-200">setPreferredSinkId()</code>, routing YouTube audio directly to your Main AUX vs Headphone Cue selection.
            </div>
          ) : (
            <div className="rounded-xl border border-amber-400/35 bg-gradient-to-r from-amber-950/35 via-[#0e121e] to-sky-950/35 px-3.5 py-3 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1 text-[11px] text-zinc-300 leading-relaxed">
                  <div className="font-bold text-amber-200 flex items-center gap-1.5 text-xs">
                    <AudioWaveform className="w-3.5 h-3.5 text-amber-400" />
                    <span>Break YouTube Audio Out of Windows Default</span>
                  </div>
                  <p>
                    <strong className="text-white">Test Ping</strong> uses Web Audio <code className="text-zinc-200">sinkId</code>, but Edge/Chrome sends YouTube iframes to <strong className="text-white">Windows Default</strong> unless you enable the Audio Output Bridge below.
                  </p>
                  <p className="text-zinc-400">
                    1. Click <strong className="text-emerald-300">Start Audio Output Bridge</strong> {'->'} 2. Pick the <strong className="text-white">musique</strong> tab (keep <em>Also share tab audio</em> ON) {'->'} 3. Minimize that small window.
                  </p>
                </div>

                {onOpenAudioBridge && (
                  <button
                    type="button"
                    onClick={() => onOpenAudioBridge()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg cursor-pointer shrink-0"
                  >
                    <AudioWaveform className="w-3.5 h-3.5" />
                    <span>Start Audio Output Bridge</span>
                  </button>
                )}
              </div>
              {audioBridgeError && (
                <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                  {audioBridgeError}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
