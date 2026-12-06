import type { CrossfadeCurve } from './crossfade.js';
import type { QueueItem, QueueMixTransition } from './types.js';

export type AudioDeviceCategory =
  | 'default'
  | 'bluetooth'
  | 'headphones'
  | 'aux'
  | 'hdmi'
  | 'speaker'
  | 'virtual'
  | 'other';

export interface AudioOutputDeviceInfo {
  id: string;
  label: string;
  category: AudioDeviceCategory;
  source: 'browser' | 'laptop-os';
  isDefault?: boolean;
  canRouteSinkId: boolean;
}

export interface HostAudioDevicesResponse {
  platform: string;
  canQueryHost: boolean;
  hostDevices: AudioOutputDeviceInfo[];
  error?: string;
}

export interface HeadphoneCuePreviewPayload {
  outgoing: QueueItem;
  incoming: QueueItem;
  mix: QueueMixTransition;
  curve: CrossfadeCurve;
  cueDeviceId?: string;
  cueDeviceLabel?: string;
  cueVolume?: number;
  cueMuted?: boolean;
  updatedAt: number;
}

export type AudioRoutingMode = 'main' | 'cue';

export interface AudioRoutingStatePayload {
  mainDeviceId: string;
  mainDeviceLabel: string;
  cueDeviceId: string;
  cueDeviceLabel: string;
  activeMode: AudioRoutingMode;
  activeDeviceId: string;
  activeDeviceLabel: string;
  mainVolume: number;
  cueVolume: number;
  updatedAt: number;
}

/**
 * Resolves which physical output device should currently receive live YouTube audio:
 * uses Headphone Cue only when inline headphone preview is actively running and a
 * cue device is selected; otherwise falls back to Main Room / AUX Output.
 */
export function resolveActiveAudioSinkId(opts: {
  isInlineCuePlaying: boolean;
  mainDeviceId: string;
  cueDeviceId: string;
}): { mode: AudioRoutingMode; deviceId: string } {
  if (opts.isInlineCuePlaying && opts.cueDeviceId) {
    return { mode: 'cue', deviceId: opts.cueDeviceId };
  }
  return { mode: 'main', deviceId: opts.mainDeviceId || 'default' };
}

/**
 * Converts a stored device ID ('default', '', or hardware ID) into the exact string
 * expected by `HTMLMediaElement.setSinkId()` and `setPreferredSinkId()`.
 */
export function toSinkIdArgument(deviceId?: string): string {
  if (!deviceId || deviceId === 'default') return '';
  return deviceId;
}

/**
 * Resolves a human-readable device label from discovered audio devices.
 */
export function resolveAudioDeviceLabel(
  devices: AudioOutputDeviceInfo[],
  deviceId: string,
  fallbackLabel: string
): string {
  if (!deviceId || deviceId === 'default') {
    const def = devices.find((d) => d.id === 'default');
    return def?.label || fallbackLabel;
  }
  const match = devices.find((d) => d.id === deviceId);
  return match?.label || fallbackLabel;
}

export const AUDIO_CATEGORY_LABELS: Record<AudioDeviceCategory, string> = {
  default: 'System Default',
  bluetooth: 'Bluetooth',
  headphones: 'Headphones',
  aux: 'AUX / Analog',
  hdmi: 'HDMI / Display',
  speaker: 'Built-in Speaker',
  virtual: 'Virtual',
  other: 'Audio Output',
};

export function classifyAudioDeviceCategory(
  label: string,
  deviceId = ''
): AudioDeviceCategory {
  if (deviceId === 'default' && !label) return 'default';
  const text = `${label} ${deviceId}`.toLowerCase();

  if (
    /\b(bluetooth|bt|airpods|earbuds|galaxy buds|bose|wh-\d|wf-\d|beats|soundcore|jabra|sony.*stereo|hands-free|a2dp)\b/.test(
      text
    )
  ) {
    return 'bluetooth';
  }
  if (
    /\b(headphone|headphones|headset|earphone|earphones|iem|dac|usb audio)\b/.test(
      text
    )
  ) {
    return 'headphones';
  }
  if (
    /\b(steam streaming|nahimic|voicemeeter|vb-audio|virtual|blackhole|obs)\b/.test(
      text
    )
  ) {
    return 'virtual';
  }
  if (/\b(hdmi|displayport|nvidia|amd high definition|monitor|tv)\b/.test(text)) {
    return 'hdmi';
  }
  if (/\b(aux|line out|line-out|realtek|analog|3\.5mm|jack|rear panel|front panel)\b/.test(text)) {
    return 'aux';
  }
  if (/\b(speaker|speakers|built-in|internal|laptop)\b/.test(text)) {
    return 'speaker';
  }
  if (deviceId === 'default') return 'default';
  return 'other';
}

interface RawWindowsEndpoint {
  FriendlyName?: unknown;
  Name?: unknown;
  InstanceId?: unknown;
}

/**
 * Parses JSON output from Windows PowerShell `Get-PnpDevice` / `Get-CimInstance` audio queries.
 * Handles either a single JSON object (when PowerShell emits 1 result) or an array,
 * filtering out microphone capture endpoints ({0.0.1.00000000}).
 */
export function parseWindowsAudioDevicesJson(rawJson: string): AudioOutputDeviceInfo[] {
  const trimmed = rawJson.trim();
  if (!trimmed) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }

  const list: RawWindowsEndpoint[] = Array.isArray(parsed) ? parsed : [parsed];
  const seen = new Set<string>();
  const results: AudioOutputDeviceInfo[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rawName =
      typeof entry.FriendlyName === 'string'
        ? entry.FriendlyName
        : typeof entry.Name === 'string'
          ? entry.Name
          : '';
    const label = rawName.trim();
    if (!label) continue;

    const instanceId = typeof entry.InstanceId === 'string' ? entry.InstanceId : '';
    // Skip capture/recording MMDEVAPI endpoints ({0.0.1.00000000}) and obvious mic endpoints
    if (instanceId.includes('{0.0.1.00000000}')) continue;
    if (/^\s*microphone\b/i.test(label)) continue;

    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      id: `host:${instanceId || label}`,
      label,
      category: classifyAudioDeviceCategory(label, instanceId),
      source: 'laptop-os',
      canRouteSinkId: false,
    });
  }

  return results;
}
