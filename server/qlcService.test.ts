import { describe, expect, it } from 'vitest';
import { clampSyncOffsetMs, QlcLightService } from './qlcService.js';

describe('qlcService', () => {
  it('clamps audio-to-light sync offset within [-400ms, +400ms]', () => {
    expect(clampSyncOffsetMs(-999)).toBe(-400);
    expect(clampSyncOffsetMs(125.6)).toBe(126);
    expect(clampSyncOffsetMs(850)).toBe(400);
    expect(clampSyncOffsetMs(Number.NaN)).toBe(0);
  });

  it('keeps Full Auto locked when lockFullAuto is true even if scene buttons fire live hits', () => {
    const svc = new QlcLightService();
    svc.configure({
      lockFullAuto: true,
      manualMode: 'WAVE',
      syncOffsetMs: 120,
      parMode: 'RAINBOW',
      moverMode: 'XCROSS',
    });

    const status = svc.getStatus();
    expect(status.lockFullAuto).toBe(true);
    expect(status.manualMode).toBe('AUTO');
    expect(status.activeMode).toBe('WAVE');
    expect(status.activePar).toBe('RAINBOW');
    expect(status.activeMover).toBe('XCROSS');
    expect(status.syncOffsetMs).toBe(120);

    // Unlocking allows sticky manual override
    svc.configure({ lockFullAuto: false, manualMode: 'FIRE' });
    expect(svc.getStatus().lockFullAuto).toBe(false);
    expect(svc.getStatus().manualMode).toBe('FIRE');

    // Re-locking restores AUTO immediately
    svc.configure({ lockFullAuto: true });
    expect(svc.getStatus().lockFullAuto).toBe(true);
    expect(svc.getStatus().manualMode).toBe('AUTO');
  });
});
