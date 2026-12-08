import type { QlcStatusSnapshot } from '../hooks/useQlcLink.js';

/**
 * Connects directly from the browser (Vercel HTTPS or local HTTP)
 * to QLC+ Auto-DJ Light Brain (`http://127.0.0.1:8888`) so Auto-DJ Light Brain
 * stays the single master controller driving QLC+ 5.
 */
export class QlcBrowserDirectClient {
  private pollTimer: number | null = null;
  private inflightConfig = false;
  private onStatusChange: (s: QlcStatusSnapshot) => void;

  private status: QlcStatusSnapshot = {
    canControlLocalQlc: true,
    enabled: false,
    connected: false,
    qlcConnected: false,
    host: '127.0.0.1',
    wsPort: 8888,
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
    bpm: 120,
    beatCount: 0,
    lastError: null,
  };

  constructor(onStatusChange: (s: QlcStatusSnapshot) => void) {
    this.onStatusChange = onStatusChange;
  }

  private getBaseUrl(host = this.status.host, port = this.status.wsPort): string {
    return `http://${host}:${port}`;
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
    if (patch.testPulse) {
      this.status.beatCount += 1;
    }

    const wasEnabled = this.status.enabled;
    if (typeof patch.enabled === 'boolean') {
      this.status.enabled = patch.enabled;
    }

    if (hostChanged || (!wasEnabled && this.status.enabled)) {
      this.status.lastError = null;
    }

    if (this.status.enabled) {
      this.ensurePolling();
      void this.pushConfigToBrain({
        enabled: this.status.enabled,
        syncOffsetMs: this.status.syncOffsetMs,
        autoStrobe: this.status.autoStrobe,
        autoBlackout: this.status.autoBlackout,
        randomVariety: this.status.randomVariety,
        lockFullAuto: this.status.lockFullAuto,
        ...(patch.shuffleNow ? { shuffleNow: true } : {}),
        ...(patch.testPulse ? { testPulse: true } : {}),
      });
    } else {
      this.stopPolling();
      this.status.connected = false;
      this.status.qlcConnected = false;
      this.status.lastError = null;
      void this.pushConfigToBrain({ enabled: false }, true);
    }

    this.emitStatus();
    return this.getStatus();
  }

  async autoDetect(): Promise<QlcStatusSnapshot> {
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
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 1400);
      try {
        const res = await fetch(`http://${host}:${port}/api/musique/status`, {
          signal: ctrl.signal,
        });
        if (!res.ok) return null;
        const json = (await res.json()) as Partial<QlcStatusSnapshot> & { brainName?: string };
        if (json && typeof json.wsPort === 'number') {
          return { host, port };
        }
        return null;
      } catch {
        return null;
      } finally {
        window.clearTimeout(timer);
      }
    };

    const results = await Promise.all(candidates.map((c) => probeOne(c.host, c.port)));
    const found = results.find((r): r is { host: string; port: number } => Boolean(r));
    if (found) {
      return this.configure({ host: found.host, wsPort: found.port, enabled: true });
    }

    this.status.connected = false;
    this.status.lastError =
      'Auto-Detect could not reach QLC+ Auto-DJ Light Brain at http://127.0.0.1:8888. Start Start Auto-DJ.bat on your laptop and click Allow if your browser asks for Local Network permission.';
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
    source?: string;
    trackTitle?: string;
  }): void {
    if (!this.status.enabled) return;
    if (frame.beat) {
      this.status.beatCount += 1;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1200);
    void fetch(`${this.getBaseUrl()}/api/musique/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(frame),
      signal: ctrl.signal,
    })
      .then((res) => {
        if (res.ok && !this.status.connected) {
          this.status.connected = true;
          this.status.lastError = null;
          this.emitStatus();
        }
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timer));
  }

  dispose(): void {
    this.stopPolling();
  }

  private ensurePolling(): void {
    if (this.pollTimer !== null) return;
    this.pollTimer = window.setInterval(() => {
      if (this.status.enabled && !this.inflightConfig) {
        void this.pollStatus();
      }
    }, 1500);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollStatus(): Promise<void> {
    const base = this.getBaseUrl();
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1400);
    try {
      const res = await fetch(`${base}/api/musique/status`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const brain = (await res.json()) as Partial<QlcStatusSnapshot>;
      this.applyBrainSnapshot(brain);
    } catch {
      this.status.connected = false;
      this.status.qlcConnected = false;
      this.status.lastError = this.buildConnectionError(base);
      this.emitStatus();
    } finally {
      window.clearTimeout(timer);
    }
  }

  private async pushConfigToBrain(
    payload: Record<string, unknown>,
    silentOnError = false
  ): Promise<void> {
    const base = this.getBaseUrl();
    this.inflightConfig = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1500);
    try {
      const res = await fetch(`${base}/api/musique/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const brain = (await res.json()) as Partial<QlcStatusSnapshot>;
      if (!silentOnError) {
        this.applyBrainSnapshot(brain);
      }
    } catch {
      if (!silentOnError) {
        this.status.connected = false;
        this.status.qlcConnected = false;
        this.status.lastError = this.buildConnectionError(base);
        this.emitStatus();
      }
    } finally {
      window.clearTimeout(timer);
      this.inflightConfig = false;
    }
  }

  private applyBrainSnapshot(brain: Partial<QlcStatusSnapshot>): void {
    const nextQlcConnected = Boolean(brain.qlcConnected);
    this.status = {
      ...this.status,
      connected: true,
      qlcConnected: nextQlcConnected,
      activeMode: brain.activeMode ?? this.status.activeMode,
      activePar: brain.activePar ?? this.status.activePar,
      activeMover: brain.activeMover ?? this.status.activeMover,
      bpm: typeof brain.bpm === 'number' ? brain.bpm : this.status.bpm,
      beatCount: typeof brain.beatCount === 'number' ? brain.beatCount : this.status.beatCount,
      autoStrobe: typeof brain.autoStrobe === 'boolean' ? brain.autoStrobe : this.status.autoStrobe,
      autoBlackout:
        typeof brain.autoBlackout === 'boolean' ? brain.autoBlackout : this.status.autoBlackout,
      randomVariety:
        typeof brain.randomVariety === 'boolean' ? brain.randomVariety : this.status.randomVariety,
      lockFullAuto:
        typeof brain.lockFullAuto === 'boolean' ? brain.lockFullAuto : this.status.lockFullAuto,
      lastError: nextQlcConnected ? null : brain.lastError ?? null,
    };
    this.emitStatus();
  }

  private buildConnectionError(base: string): string {
    if (this.status.wsPort === 9999) {
      return `Port 9999 is QLC+ directly — to let QLC+ Auto-DJ Light Brain control the lights, switch port to :8888 or click Auto-Detect.`;
    }
    return `Could not reach QLC+ Auto-DJ Light Brain at ${base} — make sure Auto-DJ Light Brain is running on your laptop and click Allow if Chrome/Edge asks for Local Network permission.`;
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatus());
  }
}
