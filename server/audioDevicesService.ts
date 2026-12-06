import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  parseWindowsAudioDevicesJson,
  type HostAudioDevicesResponse,
} from '../shared/audioDevices.js';

const execFileAsync = promisify(execFile);

const WINDOWS_AUDIO_QUERY_SCRIPT = [
  "$eps = @(Get-PnpDevice -Class AudioEndpoint -Status OK -ErrorAction SilentlyContinue | Select-Object FriendlyName, InstanceId);",
  "if ($eps.Count -gt 0) { $eps | ConvertTo-Json -Compress } else {",
  "  $devs = @(Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'OK' } | Select-Object Name);",
  "  if ($devs.Count -gt 0) { $devs | ConvertTo-Json -Compress } else { '[]' }",
  "}",
].join(' ');

/**
 * Detects playback audio devices attached to the host laptop when running locally on Windows.
 * On hosted Linux/serverless runtimes (e.g. Vercel), returns `canQueryHost: false` so the
 * browser's native MediaDevices API handles client-side audio device discovery cleanly.
 */
export async function detectHostLaptopAudioDevices(): Promise<HostAudioDevicesResponse> {
  if (process.platform !== 'win32' || process.env.VERCEL) {
    return {
      platform: process.platform,
      canQueryHost: false,
      hostDevices: [],
    };
  }

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_AUDIO_QUERY_SCRIPT],
      { timeout: 3500, windowsHide: true }
    );
    const hostDevices = parseWindowsAudioDevicesJson(stdout);
    return {
      platform: process.platform,
      canQueryHost: true,
      hostDevices,
    };
  } catch (err) {
    return {
      platform: process.platform,
      canQueryHost: true,
      hostDevices: [],
      error: err instanceof Error ? err.message : 'Unable to query Windows audio endpoints',
    };
  }
}
