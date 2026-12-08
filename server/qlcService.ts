import crypto from 'node:crypto';
import dgram from 'node:dgram';
import http from 'node:http';
import type { Socket } from 'node:net';

export type QlcEnergyMode = 'AUTO' | 'CHILL' | 'GROOVE' | 'WAVE' | 'FIRE' | 'DROP' | 'SPEECH';
export type QlcParMode = 'CYBER' | 'FIRE' | 'RAINBOW' | 'BOUNCE' | 'WAVE' | 'CHILL' | 'OFF';
export type QlcMoverMode = 'FIG8' | 'CIRCLE' | 'XCROSS' | 'SLOW' | 'SNAP' | 'COLOR';
export type QlcFlashType = 'kick' | 'strobe' | 'blinder' | 'double-strobe' | 'drop-impact' | 'stopall';

export interface QlcConfigInput {
  enabled?: boolean;
  host?: string;
  wsPort?: number;
  oscPort?: number;
  syncOffsetMs?: number;
  autoStrobe?: boolean;
  autoBlackout?: boolean;
  randomVariety?: boolean;
  lockFullAuto?: boolean;
  manualMode?: QlcEnergyMode;
  parMode?: QlcParMode;
  moverMode?: QlcMoverMode;
  shuffleNow?: boolean;
  testPulse?: boolean;
  flash?: QlcFlashType;
}

export interface QlcTelemetryInput {
  isPlaying: boolean;
  bass?: number;
  mid?: number;
  high?: number;
  rms?: number;
  beat?: boolean;
  drop?: boolean;
  buildup?: boolean;
  bpm?: number;
  isCrossfading?: boolean;
  source?: 'bridge-fft' | 'playback-clock';
}

export interface QlcStatusSnapshot {
  canControlLocalQlc: boolean;
  enabled: boolean;
  connected: boolean;
  host: string;
  wsPort: number;
  oscPort: number;
  syncOffsetMs: number;
  autoStrobe: boolean;
  autoBlackout: boolean;
  randomVariety: boolean;
  lockFullAuto: boolean;
  manualMode: QlcEnergyMode;
  activeMode: Exclude<QlcEnergyMode, 'AUTO'>;
  activePar: QlcParMode;
  activeMover: QlcMoverMode;
  bpm: number;
  beatCount: number;
  lastError: string | null;
}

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

const MODE_INFO: Record<Exclude<QlcEnergyMode, 'AUTO'>, { widgetId: number; osc: string }> = {
  CHILL: { widgetId: WIDGETS.modeChill, osc: '/dj/mode/chill' },
  GROOVE: { widgetId: WIDGETS.modeGroove, osc: '/dj/mode/groove' },
  WAVE: { widgetId: WIDGETS.modeWave, osc: '/dj/mode/wave' },
  FIRE: { widgetId: WIDGETS.modeFire, osc: '/dj/mode/fire' },
  DROP: { widgetId: WIDGETS.modeDrop, osc: '/dj/mode/drop' },
  SPEECH: { widgetId: WIDGETS.modeSpeech, osc: '/dj/mode/speech' },
};

const PAR_INFO: Record<QlcParMode, { widgetId: number; osc: string }> = {
  CYBER: { widgetId: WIDGETS.parCyber, osc: '/dj/par/cyber' },
  FIRE: { widgetId: WIDGETS.parFire, osc: '/dj/par/fire' },
  RAINBOW: { widgetId: WIDGETS.parRainbow, osc: '/dj/par/rainbow' },
  BOUNCE: { widgetId: WIDGETS.parBounce, osc: '/dj/par/bounce' },
  WAVE: { widgetId: WIDGETS.parWave, osc: '/dj/par/wave' },
  CHILL: { widgetId: WIDGETS.parChill, osc: '/dj/par/chill' },
  OFF: { widgetId: WIDGETS.parOff, osc: '/dj/par/off' },
};

const MOVER_INFO: Record<QlcMoverMode, { widgetId: number; osc: string }> = {
  FIG8: { widgetId: WIDGETS.moverFig8, osc: '/dj/mover/fig8' },
  CIRCLE: { widgetId: WIDGETS.moverCircle, osc: '/dj/mover/circle' },
  XCROSS: { widgetId: WIDGETS.moverXcross, osc: '/dj/mover/xcross' },
  SLOW: { widgetId: WIDGETS.moverSlow, osc: '/dj/mover/slow' },
  SNAP: { widgetId: WIDGETS.moverSnap, osc: '/dj/mover/snap' },
  COLOR: { widgetId: WIDGETS.moverColor, osc: '/dj/mover/color' },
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

function padOscString(str: string): Buffer {
  const buf = Buffer.from(str + '\0', 'utf8');
  const pad = (4 - (buf.length % 4)) % 4;
  return pad === 0 ? buf : Buffer.concat([buf, Buffer.alloc(pad)]);
}

function buildOscFloatPacket(oscPath: string, value: number): Buffer {
  const addr = padOscString(oscPath);
  const typeTag = padOscString(',f');
  const valBuf = Buffer.alloc(4);
  valBuf.writeFloatBE(Number(value) || 0, 0);
  return Buffer.concat([addr, typeTag, valBuf]);
}

function pickDifferent<T>(list: T[], current: T): T {
  const pool = list.filter((item) => item !== current);
  if (pool.length === 0) return current;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function clampSyncOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.max(-400, Math.min(400, Math.round(ms)));
}

export class QlcLightService {
  private readonly canControlLocalQlc = !process.env.VERCEL;
  private oscSock: dgram.Socket | null = null;
  private wsSocket: Socket | null = null;
  private wsBuffer: Buffer = Buffer.alloc(0);
  private reconnectTimer: NodeJS.Timeout | null = null;

  private enabled = false;
  private connected = false;
  private host = '127.0.0.1';
  private wsPort = 9999;
  private oscPort = 7701;
  private syncOffsetMs = 0;
  private autoStrobe = true;
  private autoBlackout = true;
  private randomVariety = true;
  private lockFullAuto = true;
  private manualMode: QlcEnergyMode = 'AUTO';
  private activeMode: Exclude<QlcEnergyMode, 'AUTO'> = 'GROOVE';
  private activePar: QlcParMode = 'CYBER';
  private activeMover: QlcMoverMode = 'FIG8';
  private bpm = 124;
  private beatCount = 0;
  private lastError: string | null = null;

  private lastSentBpm = 124;
  private lastModeChangeMs = 0;
  private lastSliderSendMs = 0;
  private lastKickMs = 0;
  private lastStrobeMs = 0;
  private lastBlinderMs = 0;
  private groovePaletteIdx = 0;
  private wasPlaying = false;
  private wasCrossfading = false;

  getStatus(): QlcStatusSnapshot {
    return {
      canControlLocalQlc: this.canControlLocalQlc,
      enabled: this.enabled,
      connected: this.connected,
      host: this.host,
      wsPort: this.wsPort,
      oscPort: this.oscPort,
      syncOffsetMs: this.syncOffsetMs,
      autoStrobe: this.autoStrobe,
      autoBlackout: this.autoBlackout,
      randomVariety: this.randomVariety,
      lockFullAuto: this.lockFullAuto,
      manualMode: this.manualMode,
      activeMode: this.activeMode,
      activePar: this.activePar,
      activeMover: this.activeMover,
      bpm: Math.round(this.bpm),
      beatCount: this.beatCount,
      lastError: this.lastError,
    };
  }

  configure(input: QlcConfigInput): QlcStatusSnapshot {
    if (!this.canControlLocalQlc) {
      this.lastError = 'Local QLC+ link is available when running Musique locally.';
      return this.getStatus();
    }

    const hostChanged =
      (typeof input.host === 'string' && input.host.trim() && input.host.trim() !== this.host) ||
      (typeof input.wsPort === 'number' && input.wsPort !== this.wsPort);

    if (typeof input.host === 'string' && input.host.trim()) {
      this.host = input.host.trim();
    }
    if (typeof input.wsPort === 'number' && input.wsPort > 0 && input.wsPort <= 65535) {
      this.wsPort = Math.round(input.wsPort);
    }
    if (typeof input.oscPort === 'number' && input.oscPort > 0 && input.oscPort <= 65535) {
      this.oscPort = Math.round(input.oscPort);
    }
    if (typeof input.syncOffsetMs === 'number') {
      this.syncOffsetMs = clampSyncOffsetMs(input.syncOffsetMs);
    }
    if (typeof input.autoStrobe === 'boolean') this.autoStrobe = input.autoStrobe;
    if (typeof input.autoBlackout === 'boolean') this.autoBlackout = input.autoBlackout;
    if (typeof input.randomVariety === 'boolean') this.randomVariety = input.randomVariety;
    if (typeof input.lockFullAuto === 'boolean') {
      this.lockFullAuto = input.lockFullAuto;
      if (this.lockFullAuto) this.manualMode = 'AUTO';
    }

    const wasEnabled = this.enabled;
    if (typeof input.enabled === 'boolean') {
      this.enabled = input.enabled;
    }

    if (!this.enabled) {
      this.lastError = null;
      this.disconnect();
    } else if (hostChanged && (wasEnabled || this.wsSocket)) {
      this.lastError = null;
      this.disconnect();
      this.ensureConnected();
    } else {
      if (!wasEnabled) {
        this.lastError = null;
      }
      this.ensureConnected();
    }

    if (input.manualMode) {
      if (this.lockFullAuto) {
        this.manualMode = 'AUTO';
        if (input.manualMode !== 'AUTO') {
          this.activateMode(input.manualMode);
        }
      } else {
        this.manualMode = input.manualMode;
        if (input.manualMode !== 'AUTO') {
          this.activateMode(input.manualMode);
        }
      }
    }

    if (input.parMode && PAR_INFO[input.parMode]) {
      this.activateParMode(input.parMode);
    }
    if (input.moverMode && MOVER_INFO[input.moverMode]) {
      this.activateMoverMode(input.moverMode);
    }
    if (input.shuffleNow) {
      this.triggerRandomCombo('GROOVE');
    }
    if (input.testPulse) {
      this.beatCount += 1;
      this.triggerRandomCombo('GROOVE');
      this.setSlider(WIDGETS.masterPars, '/dj/master/pars', 255);
      this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', 255);
      this.pulseFlash(WIDGETS.flashKick, '/dj/flash/kick', 180);
    }
    if (input.flash) {
      this.triggerFlash(input.flash);
    }

    return this.getStatus();
  }

  async autoDetect(): Promise<QlcStatusSnapshot> {
    if (!this.canControlLocalQlc) {
      return this.getStatus();
    }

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
        const req = http.request({
          host,
          port,
          path: '/qlcplusWS',
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
            'Sec-WebSocket-Version': '13',
          },
        });
        const timer = setTimeout(() => {
          req.destroy();
          finish(false);
        }, 1200);
        req.on('upgrade', (res, socket) => {
          clearTimeout(timer);
          const serverHeader = String(res.headers.server || '');
          const looksLikeQlc = serverHeader.toLowerCase().includes('qlc');
          socket.destroy();
          finish(looksLikeQlc || port !== 8888);
        });
        req.on('response', () => {
          clearTimeout(timer);
          finish(false);
        });
        req.on('error', () => {
          clearTimeout(timer);
          finish(false);
        });
        req.end();
      });

    const results = await Promise.all(candidates.map((c) => probeOne(c.host, c.port)));
    const found = results.find((r): r is { host: string; port: number } => Boolean(r));
    if (found) {
      return this.configure({ host: found.host, wsPort: found.port, enabled: true });
    }

    this.lastError =
      'Auto-Detect could not find QLC+ 5 WebSocket on ports 9999, 9998, 8080, or 999. Start QLC+ 5 with Web Access (-w).';
    return this.getStatus();
  }

  ingestTelemetry(frame: QlcTelemetryInput): void {
    if (!this.canControlLocalQlc || !this.enabled) return;

    const delayMs = this.syncOffsetMs > 0 ? this.syncOffsetMs : 0;
    const execute = () => this.applyTelemetryNow(frame);

    if (delayMs > 0) {
      setTimeout(execute, delayMs);
    } else {
      execute();
    }
  }

  private applyTelemetryNow(frame: QlcTelemetryInput): void {
    if (!this.enabled) return;
    const now = Date.now();
    const isPlaying = Boolean(frame.isPlaying);
    const bass = Math.max(0, Math.min(1, Number(frame.bass) || 0));
    const mid = Math.max(0, Math.min(1, Number(frame.mid) || 0));
    const high = Math.max(0, Math.min(1, Number(frame.high) || 0));
    const rms = Math.max(0, Math.min(1, Number(frame.rms) || 0));
    const bpm = Math.max(60, Math.min(180, Math.round(Number(frame.bpm) || this.bpm)));
    this.bpm = bpm;

    // Handle immediate pause -> blackout & resume -> wake
    if (!isPlaying) {
      if (this.wasPlaying && this.autoBlackout) {
        this.setSlider(WIDGETS.masterPars, '/dj/master/pars', 0);
        this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', 0);
        this.setSlider(WIDGETS.masterSpots, '/dj/master/spots', 0);
      }
      this.wasPlaying = false;
      this.wasCrossfading = false;
      return;
    }

    if (!this.wasPlaying) {
      this.wasPlaying = true;
      this.activateMode(this.manualMode === 'AUTO' ? this.activeMode : this.manualMode);
      this.setSlider(WIDGETS.masterPars, '/dj/master/pars', 220);
      this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', 220);
    }

    // Mashup crossfade transition burst
    if (frame.isCrossfading && !this.wasCrossfading) {
      this.wasCrossfading = true;
      if (this.randomVariety && this.manualMode === 'AUTO') {
        this.triggerRandomCombo('DROP');
      }
      if (this.autoStrobe && now - this.lastBlinderMs > 2500) {
        this.lastBlinderMs = now;
        this.pulseFlash(WIDGETS.flashBlinder, '/dj/flash/blinder', 210);
      }
    } else if (!frame.isCrossfading) {
      this.wasCrossfading = false;
    }

    if (frame.beat) {
      this.beatCount += 1;
      this.sendOsc('/dj/beat', 1.0);
      setTimeout(() => this.sendOsc('/dj/beat', 0.0), 35);

      if (Math.abs(bpm - this.lastSentBpm) >= 2) {
        this.lastSentBpm = bpm;
        this.sendWs(`${WIDGETS.speedDial}|SPEED_TIME|${Math.round(60000 / bpm)}`);
      }
    }

    // Scene / Color / Rotation progression
    const timeInMode = now - this.lastModeChangeMs;
    if (this.manualMode !== 'AUTO') {
      if (this.activeMode !== this.manualMode) {
        this.activateMode(this.manualMode);
      }
    } else if (frame.drop) {
      this.activateMode('DROP');
      if (this.autoStrobe && now - this.lastBlinderMs > 2500) {
        this.lastBlinderMs = now;
        this.pulseFlash(WIDGETS.flashBlinder, '/dj/flash/blinder', 220);
      }
      if (this.autoStrobe && now - this.lastStrobeMs > 1200) {
        this.lastStrobeMs = now;
        this.pulseFlash(WIDGETS.flashStrobe, '/dj/flash/strobe', 150);
        setTimeout(() => this.pulseFlash(WIDGETS.flashStrobe, '/dj/flash/strobe', 150), 200);
      }
    } else if (frame.buildup && timeInMode > 1200) {
      this.activateMode('WAVE');
    } else if (frame.beat && this.beatCount % 8 === 0 && timeInMode > 1400) {
      if (this.randomVariety) {
        this.triggerRandomCombo(frame.isCrossfading ? 'DROP' : 'GROOVE');
      } else {
        this.groovePaletteIdx = (this.groovePaletteIdx + 1) % GROOVE_ROTATION.length;
        this.activateMode(GROOVE_ROTATION[this.groovePaletteIdx]);
      }
    }

    // Smooth bass-reactive DMX pump (~24Hz cap)
    if (now - this.lastSliderSendMs >= 42) {
      this.lastSliderSendMs = now;
      if (frame.buildup) {
        this.setSlider(WIDGETS.masterPars, '/dj/master/pars', 110 + high * 145);
        this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', 150 + high * 105);
      } else {
        const parLevel = 140 + Math.max(bass, rms * 0.8) * 115;
        const moverLevel = 170 + Math.max(bass, mid) * 85;
        this.setSlider(WIDGETS.masterPars, '/dj/master/pars', parLevel);
        this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', moverLevel);
      }
    }

    // Beat-synced flashes & auto-strobes
    if (frame.beat && bass > 0.5 && now - this.lastKickMs > 340) {
      this.lastKickMs = now;
      this.pulseFlash(WIDGETS.flashKick, '/dj/flash/kick', 110);
    }
    if (this.autoStrobe) {
      const peakStrobe =
        frame.beat && (high > 0.52 || bass > 0.72 || frame.isCrossfading) && now - this.lastStrobeMs > 1600;
      if (peakStrobe) {
        this.lastStrobeMs = now;
        this.pulseFlash(WIDGETS.flashStrobe, '/dj/flash/strobe', 150);
      }
    }
  }

  private activateMode(mode: Exclude<QlcEnergyMode, 'AUTO'>): void {
    const info = MODE_INFO[mode];
    if (!info) return;
    this.activeMode = mode;
    this.lastModeChangeMs = Date.now();
    this.triggerWidget(info.widgetId, info.osc, 255);
  }

  private activateParMode(parKey: QlcParMode): void {
    const info = PAR_INFO[parKey];
    if (!info) return;
    this.activePar = parKey;
    this.triggerWidget(info.widgetId, info.osc, 255);
  }

  private activateMoverMode(moverKey: QlcMoverMode): void {
    const info = MOVER_INFO[moverKey];
    if (!info) return;
    this.activeMover = moverKey;
    this.triggerWidget(info.widgetId, info.osc, 255);
  }

  private triggerRandomCombo(energy: 'CHILL' | 'GROOVE' | 'DROP'): void {
    const nextPar = pickDifferent(PAR_ACTIVE_KEYS, this.activePar);
    const pool =
      energy === 'CHILL'
        ? (['SLOW', 'CIRCLE', 'COLOR'] as QlcMoverMode[])
        : energy === 'DROP'
          ? MOVER_HIGH_KEYS
          : MOVER_ALL_KEYS;
    const nextMover = pickDifferent(pool, this.activeMover);
    this.activateParMode(nextPar);
    this.activateMoverMode(nextMover);
    this.lastModeChangeMs = Date.now();
  }

  private triggerFlash(type: QlcFlashType): void {
    if (type === 'kick') this.pulseFlash(WIDGETS.flashKick, '/dj/flash/kick', 150);
    else if (type === 'strobe') this.pulseFlash(WIDGETS.flashStrobe, '/dj/flash/strobe', 260);
    else if (type === 'blinder') this.pulseFlash(WIDGETS.flashBlinder, '/dj/flash/blinder', 300);
    else if (type === 'double-strobe') {
      this.pulseFlash(WIDGETS.flashStrobe, '/dj/flash/strobe', 125);
      setTimeout(() => this.pulseFlash(WIDGETS.flashStrobe, '/dj/flash/strobe', 140), 195);
    } else if (type === 'drop-impact') {
      this.activateMode('DROP');
      this.setSlider(WIDGETS.masterPars, '/dj/master/pars', 255);
      this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', 255);
      this.pulseFlash(WIDGETS.flashKick, '/dj/flash/kick', 170);
    } else if (type === 'stopall') {
      this.triggerWidget(WIDGETS.stopAll, '/dj/stopall', 255);
      this.setSlider(WIDGETS.masterPars, '/dj/master/pars', 0);
      this.setSlider(WIDGETS.masterMovers, '/dj/master/movers', 0);
      this.setSlider(WIDGETS.masterSpots, '/dj/master/spots', 0);
    }
  }

  private pulseFlash(widgetId: number, oscPath: string, durationMs = 150): void {
    this.triggerWidget(widgetId, oscPath, 255);
    setTimeout(() => this.triggerWidget(widgetId, oscPath, 0), durationMs);
  }

  private triggerWidget(widgetId: number, oscPath: string, val = 255): void {
    this.sendWs(`${widgetId}|${val}`);
    if (oscPath) this.sendOsc(oscPath, val > 0 ? 1.0 : 0.0);
  }

  private setSlider(widgetId: number, oscPath: string, val0to255: number): void {
    const clamped = Math.max(0, Math.min(255, Math.round(val0to255)));
    this.sendWs(`${widgetId}|${clamped}`);
    if (oscPath) this.sendOsc(oscPath, clamped / 255.0);
  }

  private sendOsc(oscPath: string, value: number): void {
    if (!this.enabled) return;
    try {
      if (!this.oscSock) {
        this.oscSock = dgram.createSocket('udp4');
        this.oscSock.on('error', () => {});
      }
      const pkt = buildOscFloatPacket(oscPath, value);
      this.oscSock.send(pkt, this.oscPort, this.host);
    } catch {
      // Ignore transient UDP socket issues
    }
  }

  private ensureConnected(): void {
    if (!this.enabled || !this.canControlLocalQlc) return;
    if (!this.reconnectTimer) {
      this.reconnectTimer = setInterval(() => {
        if (this.enabled && !this.connected && !this.wsSocket) {
          this.tryConnectWs();
        }
      }, 2500);
    }
    if (!this.connected && !this.wsSocket) {
      this.tryConnectWs();
    }
  }

  private disconnect(): void {
    this.connected = false;
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.wsSocket) {
      try {
        this.wsSocket.destroy();
      } catch {
        // Ignore cleanup errors
      }
      this.wsSocket = null;
    }
  }

  private tryConnectWs(): void {
    if (this.wsSocket || !this.enabled) return;
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: this.host,
      port: this.wsPort,
      path: '/qlcplusWS',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
      },
    });

    req.on('upgrade', (_res, socket) => {
      this.wsSocket = socket;
      this.connected = true;
      this.lastError = null;
      this.wsBuffer = Buffer.alloc(0);

      // Push initial active mode & tempo once linked
      this.sendWs('QLC+API|getWidgetsNumber');
      this.activateMode(this.manualMode === 'AUTO' ? this.activeMode : this.manualMode);
      this.sendWs(`${WIDGETS.speedDial}|SPEED_TIME|${Math.round(60000 / this.bpm)}`);

      socket.on('data', (chunk: Buffer | string) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        this.wsBuffer = Buffer.concat([this.wsBuffer, buf]);
        this.drainWsFrames();
      });
      socket.on('close', () => {
        this.connected = false;
        this.wsSocket = null;
      });
      socket.on('error', () => {
        this.connected = false;
        if (this.wsSocket) {
          try {
            this.wsSocket.destroy();
          } catch {}
          this.wsSocket = null;
        }
      });
    });

    req.on('error', (err) => {
      this.connected = false;
      this.wsSocket = null;
      this.lastError =
        this.wsPort === 8888
          ? `Port 8888 is AutoDJ's web port, not QLC+ 5. Click :9999 or Auto-Detect Port above.`
          : `Waiting for QLC+ 5 WebSocket on ws://${this.host}:${this.wsPort}/qlcplusWS (${err.message})`;
    });
    req.setTimeout(1500, () => {
      req.destroy();
      this.connected = false;
      this.wsSocket = null;
    });
    req.end();
  }

  private drainWsFrames(): void {
    while (this.wsBuffer.length >= 2) {
      const b0 = this.wsBuffer[0];
      const b1 = this.wsBuffer[1];
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.wsBuffer.length < 4) return;
        len = this.wsBuffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.wsBuffer.length < 10) return;
        len = Number(this.wsBuffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (this.wsBuffer.length < offset + len) return;
      const opcode = b0 & 0x0f;
      const payload = this.wsBuffer.slice(offset, offset + len);
      this.wsBuffer = this.wsBuffer.slice(offset + len);
      if (opcode === 0x08) {
        this.connected = false;
        this.wsSocket?.destroy();
        this.wsSocket = null;
        return;
      }
      if (opcode === 0x09) {
        this.sendRawWsFrame(0x0a, payload);
      }
    }
  }

  private sendWs(msg: string): void {
    if (!this.wsSocket || !this.connected) return;
    this.sendRawWsFrame(0x01, Buffer.from(msg, 'utf8'));
  }

  private sendRawWsFrame(opcode: number, payloadBuf: Buffer): void {
    if (!this.wsSocket || !this.connected) return;
    const mask = crypto.randomBytes(4);
    const len = payloadBuf.length;
    let header: Buffer;
    if (len < 126) {
      header = Buffer.alloc(6);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
      mask.copy(header, 2);
    } else if (len < 65536) {
      header = Buffer.alloc(8);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
      mask.copy(header, 4);
    } else {
      return;
    }
    const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i += 1) {
      masked[i] = payloadBuf[i] ^ mask[i % 4];
    }
    try {
      this.wsSocket.write(Buffer.concat([header, masked]));
    } catch {
      this.connected = false;
      this.wsSocket = null;
    }
  }
}

export const qlcService = new QlcLightService();
