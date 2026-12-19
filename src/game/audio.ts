// Lightweight procedural Web Audio synthesizer with voice limiting & node cleanup

const MAX_ACTIVE_VOICES = 8;
const DEFAULT_COOLDOWN_MS = 45;

class SoundEffects {
  private ctx: AudioContext | null = null;
  private muted = false;
  private activeVoices = 0;
  private lastPlayed = new Map<string, number>();

  public setMuted(m: boolean) {
    this.muted = m;
    if (m) {
      this.suspend();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  public suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public dispose() {
    this.lastPlayed.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.activeVoices = 0;
  }

  private canPlay(cue: string, cooldownMs = DEFAULT_COOLDOWN_MS): boolean {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return false;
    const now = performance.now();
    const prev = this.lastPlayed.get(cue) ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastPlayed.set(cue, now);
    return true;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
  ) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;
    const safeFreq = Math.max(40, freq);
    const safeEnd = Math.max(40, endFreq);
    const safeDur = Math.max(0.02, duration);
    const now = this.ctx.currentTime + delay;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(safeFreq, now);
    if (safeEnd !== safeFreq) {
      osc.frequency.exponentialRampToValueAtTime(safeEnd, now + safeDur);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.min(0.22, gainPeak), now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + safeDur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);

    this.activeVoices += 1;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    };

    try {
      osc.start(now);
      osc.stop(now + safeDur + 0.02);
    } catch {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }
  }

  public chop() {
    if (!this.canPlay('chop', 55)) return;
    this.tone(175, 78, 0.09, 'triangle', 0.14);
    this.tone(95, 55, 0.07, 'square', 0.04, 0.01);
  }

  public mine() {
    if (!this.canPlay('mine', 55)) return;
    this.tone(920, 620, 0.07, 'square', 0.045);
    this.tone(1480, 1100, 0.09, 'triangle', 0.06, 0.015);
  }

  public forage() {
    if (!this.canPlay('forage', 60)) return;
    this.tone(420, 680, 0.09, 'sine', 0.09);
  }

  public build() {
    if (!this.canPlay('build', 70)) return;
    this.tone(180, 120, 0.1, 'triangle', 0.16);
    this.tone(360, 480, 0.14, 'triangle', 0.11, 0.05);
  }

  public coin() {
    if (!this.canPlay('coin', 70)) return;
    this.tone(988, 988, 0.08, 'sine', 0.08);
    this.tone(1319, 1319, 0.18, 'sine', 0.07, 0.06);
  }

  public bubble() {
    if (!this.canPlay('bubble', 120)) return;
    this.tone(340, 520, 0.055, 'sine', 0.028);
  }

  public eventChime(positive: boolean) {
    if (!this.canPlay('chime', 220)) return;
    if (positive) {
      this.tone(392, 392, 0.25, 'triangle', 0.08, 0);
      this.tone(494, 494, 0.25, 'triangle', 0.08, 0.08);
      this.tone(587, 587, 0.35, 'triangle', 0.09, 0.16);
    } else {
      this.tone(311, 293, 0.3, 'sawtooth', 0.035, 0);
      this.tone(246, 220, 0.4, 'triangle', 0.06, 0.12);
    }
  }

  public error() {
    if (!this.canPlay('error', 90)) return;
    this.tone(180, 140, 0.12, 'sawtooth', 0.04);
  }

  public click() {
    if (!this.canPlay('click', 40)) return;
    this.tone(560, 420, 0.04, 'sine', 0.05);
  }
}

export const sfx = new SoundEffects();
