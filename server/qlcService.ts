import http from 'node:http';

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
  trackTitle?: string;
}

export interface QlcStatusSnapshot {
  canControlLocalQlc: boolean;
  enabled: boolean;
  connected: boolean;
  qlcConnected?: boolean;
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

export function clampSyncOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.max(-400, Math.min(400, Math.round(ms)));
}

function httpJson<T>(
  host: string,
  port: number,
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
  timeoutMs = 1300
): Promise<T> {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        host,
        port,
        path,
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : undefined,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`HTTP ${res.statusCode ?? 0}`));
            return;
          }
          try {
            resolve(JSON.parse(raw || '{}') as T);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/**
 * Bridges Musique's local server to QLC+ Auto-DJ Light Brain (`http://127.0.0.1:8888`)
 * so Auto-DJ Light Brain remains the sole master controller driving QLC+ 5.
 */
export class QlcLightService {
  private readonly canControlLocalQlc = !process.env.VERCEL;
  private pollTimer: NodeJS.Timeout | null = null;

  private enabled = false;
  private connected = false;
  private qlcConnected = false;
  private host = '127.0.0.1';
  private wsPort = 8888;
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
  private bpm = 120;
  private beatCount = 0;
  private lastError: string | null = null;

  getStatus(): QlcStatusSnapshot {
    return {
      canControlLocalQlc: this.canControlLocalQlc,
      enabled: this.enabled,
      connected: this.connected,
      qlcConnected: this.qlcConnected,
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
      this.lastError = 'Local QLC+ link is available via Browser-Direct mode.';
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

    if (input.manualMode) {
      if (this.lockFullAuto) {
        this.manualMode = 'AUTO';
        if (input.manualMode !== 'AUTO') this.activeMode = input.manualMode;
      } else {
        this.manualMode = input.manualMode;
        if (input.manualMode !== 'AUTO') this.activeMode = input.manualMode;
      }
    }
    if (input.parMode) this.activePar = input.parMode;
    if (input.moverMode) this.activeMover = input.moverMode;
    if (input.testPulse) {
      this.beatCount += 1;
    }

    const wasEnabled = this.enabled;
    if (typeof input.enabled === 'boolean') {
      this.enabled = input.enabled;
    }

    if (!this.enabled) {
      this.connected = false;
      this.qlcConnected = false;
      this.lastError = null;
      this.stopPolling();
      void httpJson(this.host, this.wsPort, '/api/musique/config', 'POST', { enabled: false }).catch(
        () => {}
      );
      return this.getStatus();
    }

    if (hostChanged || !wasEnabled) {
      this.lastError = null;
    }

    this.ensurePolling();
    void this.syncConfigToBrain({
      enabled: this.enabled,
      syncOffsetMs: this.syncOffsetMs,
      autoStrobe: this.autoStrobe,
      autoBlackout: this.autoBlackout,
      randomVariety: this.randomVariety,
      lockFullAuto: this.lockFullAuto,
      ...(input.shuffleNow ? { shuffleNow: true } : {}),
      ...(input.testPulse ? { testPulse: true } : {}),
    });

    return this.getStatus();
  }

  async autoDetect(): Promise<QlcStatusSnapshot> {
    if (!this.canControlLocalQlc) {
      return this.getStatus();
    }

    const candidates: Array<{ host: string; port: number }> = [
      { host: '127.0.0.1', port: 8888 },
      { host: 'localhost', port: 8888 },
      { host: '127.0.0.1', port: 8889 },
      { host: 'localhost', port: 8889 },
    ];

    const probeOne = async (
      host: string,
      port: number
    ): Promise<{ host: string; port: number } | null> => {
      try {
        const res = await httpJson<Partial<QlcStatusSnapshot>>(
          host,
          port,
          '/api/musique/status',
          'GET',
          undefined,
          1200
        );
        if (res && typeof res.wsPort === 'number') {
          return { host, port };
        }
        return null;
      } catch {
        return null;
      }
    };

    const results = await Promise.all(candidates.map((c) => probeOne(c.host, c.port)));
    const found = results.find((r): r is { host: string; port: number } => Boolean(r));
    if (found) {
      return this.configure({ host: found.host, wsPort: found.port, enabled: true });
    }

    this.connected = false;
    this.lastError =
      'Auto-Detect could not reach QLC+ Auto-DJ Light Brain at http://127.0.0.1:8888. Make sure Auto-DJ Light Brain is running.';
    return this.getStatus();
  }

  ingestTelemetry(frame: QlcTelemetryInput): void {
    if (!this.canControlLocalQlc || !this.enabled) return;
    if (frame.beat) {
      this.beatCount += 1;
    }
    void httpJson(
      this.host,
      this.wsPort,
      '/api/musique/telemetry',
      'POST',
      frame,
      1000
    ).catch(() => {});
  }

  private ensurePolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      if (!this.enabled) return;
      void this.pollBrainStatus();
    }, 1500);
    if (typeof this.pollTimer.unref === 'function') {
      this.pollTimer.unref();
    }
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollBrainStatus(): Promise<void> {
    try {
      const brain = await httpJson<Partial<QlcStatusSnapshot>>(
        this.host,
        this.wsPort,
        '/api/musique/status',
        'GET',
        undefined,
        1200
      );
      this.applyBrainSnapshot(brain);
    } catch {
      this.connected = false;
      this.qlcConnected = false;
      this.lastError =
        this.wsPort === 9999
          ? `Port 9999 is QLC+ directly — switch port to :8888 or click Auto-Detect so QLC+ Auto-DJ Light Brain stays in control.`
          : `Waiting for QLC+ Auto-DJ Light Brain at http://${this.host}:${this.wsPort}`;
    }
  }

  private async syncConfigToBrain(payload: Record<string, unknown>): Promise<void> {
    try {
      const brain = await httpJson<Partial<QlcStatusSnapshot>>(
        this.host,
        this.wsPort,
        '/api/musique/config',
        'POST',
        payload,
        1300
      );
      this.applyBrainSnapshot(brain);
    } catch {
      this.connected = false;
      this.qlcConnected = false;
      this.lastError =
        this.wsPort === 9999
          ? `Port 9999 is QLC+ directly — switch port to :8888 or click Auto-Detect so QLC+ Auto-DJ Light Brain stays in control.`
          : `Waiting for QLC+ Auto-DJ Light Brain at http://${this.host}:${this.wsPort}`;
    }
  }

  private applyBrainSnapshot(brain: Partial<QlcStatusSnapshot>): void {
    this.connected = true;
    this.qlcConnected = Boolean(brain.qlcConnected);
    if (brain.activeMode) this.activeMode = brain.activeMode;
    if (brain.activePar) this.activePar = brain.activePar;
    if (brain.activeMover) this.activeMover = brain.activeMover;
    if (typeof brain.bpm === 'number') this.bpm = brain.bpm;
    if (typeof brain.beatCount === 'number') this.beatCount = brain.beatCount;
    if (typeof brain.autoStrobe === 'boolean') this.autoStrobe = brain.autoStrobe;
    if (typeof brain.autoBlackout === 'boolean') this.autoBlackout = brain.autoBlackout;
    if (typeof brain.randomVariety === 'boolean') this.randomVariety = brain.randomVariety;
    if (typeof brain.lockFullAuto === 'boolean') this.lockFullAuto = brain.lockFullAuto;
    this.lastError = this.qlcConnected ? null : brain.lastError ?? null;
  }
}

export const qlcService = new QlcLightService();
