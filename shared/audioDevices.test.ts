import { describe, expect, it } from 'vitest';
import {
  classifyAudioDeviceCategory,
  parseWindowsAudioDevicesJson,
} from './audioDevices.js';

describe('audioDevices', () => {
  it('classifies Bluetooth, headphones, AUX, HDMI, and virtual devices cleanly', () => {
    expect(classifyAudioDeviceCategory('AirPods Pro Stereo')).toBe('bluetooth');
    expect(classifyAudioDeviceCategory('JBL Bluetooth Headset')).toBe('bluetooth');
    expect(classifyAudioDeviceCategory('HyperX USB Headphones')).toBe('headphones');
    expect(classifyAudioDeviceCategory('Speakers (Realtek(R) Audio)')).toBe('aux');
    expect(classifyAudioDeviceCategory('DELL U2720Q (NVIDIA High Definition Audio)')).toBe('hdmi');
    expect(classifyAudioDeviceCategory('Speakers (Steam Streaming Speakers)')).toBe('virtual');
    expect(classifyAudioDeviceCategory('', 'default')).toBe('default');
  });

  it('parses single or array PowerShell JSON while filtering microphone capture endpoints', () => {
    const raw = JSON.stringify([
      {
        FriendlyName: 'Microphone Array (Realtek(R) Audio)',
        InstanceId: 'SWD\\MMDEVAPI\\{0.0.1.00000000}.{ABC}',
      },
      {
        FriendlyName: 'Speakers (Realtek(R) Audio)',
        InstanceId: 'SWD\\MMDEVAPI\\{0.0.0.00000000}.{DEF}',
      },
      {
        FriendlyName: 'Headphones (WH-1000XM5 Bluetooth)',
        InstanceId: 'SWD\\MMDEVAPI\\{0.0.0.00000000}.{123}',
      },
      {
        FriendlyName: 'Headphones (WH-1000XM5 Bluetooth)',
        InstanceId: 'SWD\\MMDEVAPI\\{0.0.0.00000000}.{123}',
      },
    ]);

    const devices = parseWindowsAudioDevicesJson(raw);
    expect(devices).toHaveLength(2);
    expect(devices[0]).toMatchObject({
      label: 'Speakers (Realtek(R) Audio)',
      category: 'aux',
      source: 'laptop-os',
      canRouteSinkId: false,
    });
    expect(devices[1]).toMatchObject({
      label: 'Headphones (WH-1000XM5 Bluetooth)',
      category: 'bluetooth',
      source: 'laptop-os',
    });

    const single = parseWindowsAudioDevicesJson(
      JSON.stringify({ Name: 'Realtek High Definition Audio' })
    );
    expect(single).toHaveLength(1);
    expect(single[0].category).toBe('aux');
  });
});
