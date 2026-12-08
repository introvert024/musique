import type {
  QlcEnergyMode,
  QlcFlashType,
  QlcMoverMode,
  QlcParMode,
  QlcStatusSnapshot,
} from '../hooks/useQlcLink.js';

const WIDGETS = {
  speedDial: 201,
  modeChill: 210,
  modeGroove: 211,
  modeWave: 212,
  modeFire: 213,
  modeDrop: 214,
  modeSpeech: 215,
  parCyber: 220,
  parFire: 221,
  parRainbow: 222,
  parBounce: 223,
  parWave: 224,
  parChill: 225,
  parOff: 226,
  moverFig8: 230,
  moverCircle: 231,
  moverXcross: 232,
  moverSlow: 233,
  moverSnap: 234,
  moverColor: 235,
  flashKick: 240,
  flashStrobe: 241,
  flashBlinder: 242,
  stopAll: 243,
  masterPars: 250,
  masterMovers: 251,
  masterSpots: 252,
} as const;

const MODE_WIDGET: Record<Exclude<QlcEnergyMode, 'AUTO'>, number> = {
  CHILL: WIDGETS.modeChill,
  GROOVE: WIDGETS.modeGroove,
  WAVE: WIDGETS.modeWave,
  FIRE: WIDGETS.modeFire,
  DROP: WIDGETS.modeDrop,
  SPEECH: WIDGETS.modeSpeech,
};

const PAR_WIDGET: Record<QlcParMode, number> = {
  CYBER: WIDGETS.parCyber,
  FIRE: WIDGETS.parFire,
  RAINBOW: WIDGETS.parRainbow,
  BOUNCE: WIDGETS.parBounce,
  WAVE: WIDGETS.parWave,
  CHILL: WIDGETS.parChill,
  OFF: WIDGETS.parOff,
};

const MOVER_WIDGET: Record<QlcMoverMode, number> = {
  FIG8: WIDGETS.moverFig8,
  CIRCLE: WIDGETS.moverCircle,
  XCROSS: WIDGETS.moverXcross,
  SLOW: WIDGETS.moverSlow,
  SNAP: WIDGETS.moverSnap,
  COLOR: WIDGETS.moverColor,
};

const PAR_ACTIVE_KEYS: QlcParMode[] = ['CYBER', 'FIRE', 'RAINBOW', 'BOUNCE', 'WAVE', 'CHILL'];
const MOVER_HIGH_KEYS: QlcMoverMode[] = ['FIG8', 'CIRCLE', 'XCROSS', 'SNAP', 'COLOR'];
const MOVER_ALL_KEYS: QlcMoverMode[] = ['FIG8', 'CIRCLE', 'XCROSS', 'SLOW', 'SNAP', 'COLOR'];
const GROOVE_ROTATION: Array<Exclude<QlcEnergyMode, 'AUTO'>> = [
  'GROOVE',
  'WAVE',
  'FIRE',
  'DROP',
  'CHILL',
];

function pickDifferent<T>(list: T[], current: T): T {
  const pool = list.filter((x) => x !== current);
  return pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : current;
}

/**
 * Connects directly from the user's browser (including https://musique-zeta.vercel.app)
 * to QLC+ 5's local WebSocket (`ws://127.0.0.1:9999/qlcplusWS`) on the same laptop.
 */
export class QlcBrowserDirectClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private onStatusChange: (s: QlcStatusSnapshot) => void;

  private status: QlcStatusSnapshot = {
    canControlLocalQlc: true,
    enabled: false,
    connected: false,
    host: '127.0.0.1',
    wsPort: 9999,
    oscPort: 7701,
    syncOffsetMs: 0,
    autoStrobe: true,
    autoBlackout: true,
    randomVariety: true,
    lockFullAuto: true,
    manualMode: 'AUTO',
    activeMode: 'GROOVE',
    activePar: 'CYBER',
    activeMover: 'FIG8',
    bpm: 124,
    beatCount: 0,
    lastError: null,
  };

  private lastSentBpm = 124;
  private lastModeChangeMs = 0;
  private lastSliderSendMs = 0;
  private lastKickMs = 0;
  private lastStrobeMs = 0;
  private lastBlinderMs = 0;
  private groovePaletteIdx = 0;
  private wasPlaying = false;
  private wasCrossfading = false;

  constructor(onStatusChange: (s: QlcStatusSnapshot) => void) {
    this.onStatusChange = onStatusChange;
  }

  getStatus(): QlcStatusSnapshot {
    return { ...this.status };
  }

  configure(patch: Record<string, unknown>): QlcStatusSnapshot {
    const hostChanged =
      (typeof patch.host === 'string' && patch.host.trim() && patch.host.trim() !== this.status.host) ||
      (typeof patch.wsPort === 'number' && patch.wsPort !== this.status.wsPort);

    if (typeof patch.host === 'string' && patch.host.trim()) {
      this.status.host = patch.host.trim();
    }
    if (typeof patch.wsPort === 'number' && patch.wsPort > 0 && patch.wsPort <= 65535) {
      this.status.wsPort = Math.round(patch.wsPort);
    }
    if (typeof patch.syncOffsetMs === 'number' && Number.isFinite(patch.syncOffsetMs)) {
      this.status.syncOffsetMs = Math.max(-400, Math.min(400, Math.round(patch.syncOffsetMs)));
    }
    if (typeof patch.autoStrobe === 'boolean') this.status.autoStrobe = patch.autoStrobe;
    if (typeof patch.autoBlackout === 'boolean') this.status.autoBlackout = patch.autoBlackout;
    if (typeof patch.randomVariety === 'boolean') this.status.randomVariety = patch.randomVariety;
    if (typeof patch.lockFullAuto === 'boolean') {
      this.status.lockFullAuto = patch.lockFullAuto;
      if (this.status.lockFullAuto) this.status.manualMode = 'AUTO';
    }

    const wasEnabled = this.status.enabled;
    if (typeof patch.enabled === 'boolean') {
      this.status.enabled = patch.enabled;
    }

    if (!this.status.enabled) {
      this.status.lastError = null;
      this.disconnect();
    } else if (hostChanged && (wasEnabled || this.ws)) {
      this.status.lastError = null;
      this.disconnect();
      this.ensureConnected();
    } else {
      if (!wasEnabled) {
        this.status.lastError = null;
      }
      this.ensureConnected();
    }

    if (typeof patch.manualMode === 'string') {
      const mode = patch.manualMode as QlcEnergyMode;
      if (this.status.lockFullAuto) {
        this.status.manualMode = 'AUTO';
        if (mode !== 'AUTO') this.activateMode(mode);
      } else {
        this.status.manualMode = mode;
        if (mode !== 'AUTO') this.activateMode(mode);
      }
    }

    if (typeof patch.parMode === 'string' && patch.parMode in PAR_WIDGET) {
      this.activateParMode(patch.parMode as QlcParMode);
    }
    if (typeof patch.moverMode === 'string' && patch.moverMode in MOVER_WIDGET) {
      this.activateMoverMode(patch.moverMode as QlcMoverMode);
    }
    if (patch.shuffleNow) {
      this.triggerRandomCombo('GROOVE');
    }
    if (patch.testPulse) {
      this.triggerTestPulse();
    }
    if (typeof patch.flash === 'string') {
      this.triggerFlash(patch.flash as QlcFlashType);
    }

    this.emitStatus();
    return this.getStatus();
  }

  async autoDetect(): Promise<QlcStatusSnapshot> {
    const candidates: Array<{ host: string; port: number }> = [
      { host: '127.0.0.1', port: 9999 },
      { host: 'localhost', port: 9999 },
      { host: '127.0.0.1', port: 9998 },
      { host: 'localhost', port: 9998 },
      { host: '127.0.0.1', port: 8080 },
      { host: '127.0.0.1', port: 999 },
    ];

    const probeOne = (host: string, port: number): Promise<{ host: string; port: number } | null> =>
      new Promise((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok ? { host, port } : null);
        };
        try {
          const probeWs = new WebSocket(`ws://${host}:${port}/qlcplusWS`);
          const timer = window.setTimeout(() => {
            try {
              probeWs.close();
            } catch {}
            finish(false);
          }, 1400);

          probeWs.onopen = () => {
            try {
              probeWs.send('QLC+API|getWidgetsNumber');
            } catch {}
          };
          probeWs.onmessage = (ev) => {
            if (typeof ev.data === 'string' && ev.data.includes('QLC+API')) {
              window.clearTimeout(timer);
              try {
                probeWs.close();
              } catch {}
              finish(true);
            }
          };
          probeWs.onerror = () => {
            window.clearTimeout(timer);
            finish(false);
          };
          probeWs.onclose = () => {
            window.clearTimeout(timer);
            finish(false);
          };
        } catch {
          finish(false);
        }
      });

    const results = await Promise.all(candidates.map((c) => probeOne(c.host, c.port)));
    const found = results.find((r): r is { host: string; port: number } => Boolean(r));
    if (found) {
      return this.configure({ host: found.host, wsPort: found.port, enabled: true });
    }

    this.status.lastError =
      'Auto-Detect could not find QLC+ 5 Web VC on 127.0.0.1/localhost (ports 9999, 9998, 8080, 999). Start QLC+ 5 with Web Access (-w) and allow Local Network permission in your browser.';
    this.emitStatus();
    return this.getStatus();
  }

  ingestTelemetry(frame: {
    isPlaying?: boolean;
    bass?: number;
    mid?: number;
    high?: number;
    rms?: number;
    beat?: boolean;
    drop?: boolean;
    buildup?: boolean;
    bpm?: number;
    isCrossfading?: boolean;
  }): void {
    if (!this.status.enabled) return;
    const delayMs = this.status.syncOffsetMs > 0 ? this.status.syncOffsetMs : 0;
    const run = () => this.applyTelemetry(frame);
    if (delayMs > 0) window.setTimeout(run, delayMs);
    else run();
  }

  dispose(): void {
    this.disconnect();
  }

  private applyTelemetry(frame: {
    isPlaying?: boolean;
    bass?: number;
    mid?: number;
    high?: number;
    rms?: number;
    beat?: boolean;
    drop?: boolean;
    buildup?: boolean;
    bpm?: number;
    isCrossfading?: boolean;
  }): void {
    if (!this.status.enabled) return;
    const now = Date.now();
    const isPlaying = Boolean(frame.isPlaying);
    const bass = Math.max(0, Math.min(1, Number(frame.bass) || 0));
    const mid = Math.max(0, Math.min(1, Number(frame.mid) || 0));
    const high = Math.max(0, Math.min(1, Number(frame.high) || 0));
    const rms = Math.max(0, Math.min(1, Number(frame.rms) || 0));
    const bpm = Math.max(60, Math.min(180, Math.round(Number(frame.bpm) || this.status.bpm)));
    this.status.bpm = bpm;

    if (!isPlaying) {
      if (this.wasPlaying && this.status.autoBlackout) {
        this.sendWs(`${WIDGETS.masterPars}|0`);
        this.sendWs(`${WIDGETS.masterMovers}|0`);
        this.sendWs(`${WIDGETS.masterSpots}|0`);
      }
      this.wasPlaying = false;
      this.wasCrossfading = false;
      return;
    }

    if (!this.wasPlaying) {
      this.wasPlaying = true;
      this.activateMode(
        this.status.manualMode === 'AUTO' ? this.status.activeMode : this.status.manualMode
      );
      this.sendWs(`${WIDGETS.masterPars}|220`);
      this.sendWs(`${WIDGETS.masterMovers}|220`);
    }

    if (frame.isCrossfading && !this.wasCrossfading) {
      this.wasCrossfading = true;
      if (this.status.randomVariety && this.status.manualMode === 'AUTO') {
        this.triggerRandomCombo('DROP');
      }
      if (this.status.autoStrobe && now - this.lastBlinderMs > 2500) {
        this.lastBlinderMs = now;
        this.pulseFlash(WIDGETS.flashBlinder, 210);
      }
    } else if (!frame.isCrossfading) {
      this.wasCrossfading = false;
    }

    if (frame.beat) {
      this.status.beatCount += 1;
      if (Math.abs(bpm - this.lastSentBpm) >= 2) {
        this.lastSentBpm = bpm;
        this.sendWs(`${WIDGETS.speedDial}|SPEED_TIME|${Math.round(60000 / bpm)}`);
      }
    }

    const timeInMode = now - this.lastModeChangeMs;
    if (this.status.manualMode !== 'AUTO') {
      if (this.status.activeMode !== this.status.manualMode) {
        this.activateMode(this.status.manualMode);
      }
    } else if (frame.drop) {
      this.activateMode('DROP');
      if (this.status.autoStrobe && now - this.lastBlinderMs > 2500) {
        this.lastBlinderMs = now;
        this.pulseFlash(WIDGETS.flashBlinder, 220);
      }
      if (this.status.autoStrobe && now - this.lastStrobeMs > 1200) {
        this.lastStrobeMs = now;
        this.pulseFlash(WIDGETS.flashStrobe, 150);
        window.setTimeout(() => this.pulseFlash(WIDGETS.flashStrobe, 150), 200);
      }
    } else if (frame.buildup && timeInMode > 1200) {
      this.activateMode('WAVE');
    } else if (frame.beat && this.status.beatCount % 8 === 0 && timeInMode > 1400) {
      if (this.status.randomVariety) {
        this.triggerRandomCombo(frame.isCrossfading ? 'DROP' : 'GROOVE');
      } else {
        this.groovePaletteIdx = (this.groovePaletteIdx + 1) % GROOVE_ROTATION.length;
        this.activateMode(GROOVE_ROTATION[this.groovePaletteIdx]);
      }
    }

    if (now - this.lastSliderSendMs >= 42) {
      this.lastSliderSendMs = now;
      if (frame.buildup) {
        this.sendWs(`${WIDGETS.masterPars}|${Math.round(110 + high * 145)}`);
        this.sendWs(`${WIDGETS.masterMovers}|${Math.round(150 + high * 105)}`);
      } else {
        const parLevel = Math.round(140 + Math.max(bass, rms * 0.8) * 115);
        const moverLevel = Math.round(170 + Math.max(bass, mid) * 85);
        this.sendWs(`${WIDGETS.masterPars}|${Math.min(255, parLevel)}`);
        this.sendWs(`${WIDGETS.masterMovers}|${Math.min(255, moverLevel)}`);
      }
    }

    if (frame.beat && bass > 0.5 && now - this.lastKickMs > 340) {
      this.lastKickMs = now;
      this.pulseFlash(WIDGETS.flashKick, 110);
    }
    if (
      this.status.autoStrobe &&
      frame.beat &&
      (high > 0.52 || bass > 0.72 || frame.isCrossfading) &&
      now - this.lastStrobeMs > 1600
    ) {
      this.lastStrobeMs = now;
      this.pulseFlash(WIDGETS.flashStrobe, 150);
    }
  }

  private activateMode(mode: Exclude<QlcEnergyMode, 'AUTO'>): void {
    const id = MODE_WIDGET[mode];
    if (!id) return;
    this.status.activeMode = mode;
    this.lastModeChangeMs = Date.now();
    this.sendWs(`${id}|255`);
  }

  private activateParMode(par: QlcParMode): void {
    const id = PAR_WIDGET[par];
    if (!id) return;
    this.status.activePar = par;
    this.sendWs(`${id}|255`);
  }

  private activateMoverMode(mover: QlcMoverMode): void {
    const id = MOVER_WIDGET[mover];
    if (!id) return;
    this.status.activeMover = mover;
    this.sendWs(`${id}|255`);
  }

  private triggerRandomCombo(energy: 'CHILL' | 'GROOVE' | 'DROP'): void {
    const nextPar = pickDifferent(PAR_ACTIVE_KEYS, this.status.activePar);
    const pool =
      energy === 'CHILL'
        ? (['SLOW', 'CIRCLE', 'COLOR'] as QlcMoverMode[])
        : energy === 'DROP'
          ? MOVER_HIGH_KEYS
          : MOVER_ALL_KEYS;
    const nextMover = pickDifferent(pool, this.status.activeMover);
    this.activateParMode(nextPar);
    this.activateMoverMode(nextMover);
    this.lastModeChangeMs = Date.now();
  }

  private triggerFlash(type: QlcFlashType): void {
    if (type === 'kick') this.pulseFlash(WIDGETS.flashKick, 150);
    else if (type === 'strobe') this.pulseFlash(WIDGETS.flashStrobe, 260);
    else if (type === 'blinder') this.pulseFlash(WIDGETS.flashBlinder, 300);
    else if (type === 'double-strobe') {
      this.pulseFlash(WIDGETS.flashStrobe, 125);
      window.setTimeout(() => this.pulseFlash(WIDGETS.flashStrobe, 140), 195);
    } else if (type === 'drop-impact') {
      this.activateMode('DROP');
      this.sendWs(`${WIDGETS.masterPars}|255`);
      this.sendWs(`${WIDGETS.masterMovers}|255`);
      this.pulseFlash(WIDGETS.flashKick, 170);
    } else if (type === 'stopall') {
      this.sendWs(`${WIDGETS.stopAll}|255`);
      this.sendWs(`${WIDGETS.masterPars}|0`);
      this.sendWs(`${WIDGETS.masterMovers}|0`);
      this.sendWs(`${WIDGETS.masterSpots}|0`);
    }
  }

  private triggerTestPulse(): void {
    this.status.beatCount += 1;
    this.triggerRandomCombo('GROOVE');
    this.sendWs(`${WIDGETS.masterPars}|255`);
    this.sendWs(`${WIDGETS.masterMovers}|255`);
    this.pulseFlash(WIDGETS.flashKick, 180);
  }

  private pulseFlash(widgetId: number, durationMs: number): void {
    this.sendWs(`${widgetId}|255`);
    window.setTimeout(() => this.sendWs(`${widgetId}|0`), durationMs);
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeoutTimer !== null) {
      window.clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private ensureConnected(): void {
    if (!this.status.enabled) return;
    if (this.reconnectTimer === null) {
      this.reconnectTimer = window.setInterval(() => {
        if (this.status.enabled && !this.status.connected && !this.ws) {
          this.openWs();
        }
      }, 2500);
    }
    if (!this.ws && !this.status.connected) {
      this.openWs();
    }
  }

  private disconnect(): void {
    this.clearConnectTimeout();
    if (this.reconnectTimer !== null) {
      window.clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const stale = this.ws;
      this.ws = null;
      try {
        stale.onopen = null;
        stale.onclose = null;
        stale.onerror = null;
        stale.close();
      } catch {}
    }
    this.status.connected = false;
    this.emitStatus();
  }

  private openWs(): void {
    if (this.ws || !this.status.enabled) return;
    const url = `ws://${this.status.host}:${this.status.wsPort}/qlcplusWS`;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      this.clearConnectTimeout();
      this.connectTimeoutTimer = window.setTimeout(() => {
        if (this.ws === ws && ws.readyState !== WebSocket.OPEN) {
          this.ws = null;
          try {
            ws.onopen = null;
            ws.onclose = null;
            ws.onerror = null;
            ws.close();
          } catch {}
          this.status.connected = false;
          this.status.lastError = this.buildConnectionError(url);
          this.emitStatus();
        }
      }, 2500);

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.clearConnectTimeout();
        this.status.connected = true;
        this.status.lastError = null;
        this.sendWs('QLC+API|getWidgetsNumber');
        this.activateMode(
          this.status.manualMode === 'AUTO' ? this.status.activeMode : this.status.manualMode
        );
        this.sendWs(`${WIDGETS.speedDial}|SPEED_TIME|${Math.round(60000 / this.status.bpm)}`);
        this.emitStatus();
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.clearConnectTimeout();
        this.ws = null;
        this.status.connected = false;
        this.emitStatus();
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.clearConnectTimeout();
        this.ws = null;
        try {
          ws.onopen = null;
          ws.onclose = null;
          ws.onerror = null;
          ws.close();
        } catch {}
        this.status.connected = false;
        this.status.lastError = this.buildConnectionError(url);
        this.emitStatus();
      };
    } catch (err) {
      this.clearConnectTimeout();
      this.ws = null;
      this.status.connected = false;
      this.status.lastError =
        err instanceof Error ? err.message : `Could not reach ${url}`;
      this.emitStatus();
    }
  }

  private buildConnectionError(url: string): string {
    if (this.status.wsPort === 8888) {
      return `Could not reach ${url} — port 8888 is AutoDJ's web port, not QLC+ 5. Click :9999 or Auto-Detect Port above.`;
    }
    return `Could not reach ${url} — make sure QLC+ 5 Web VC is running on this laptop and click Allow if your browser asks for Local Network permission.`;
  }

  private sendWs(msg: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(msg);
      } catch {}
    }
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatus());
  }
}
