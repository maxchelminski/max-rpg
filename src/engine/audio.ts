import { assertNever } from '../types/game';

export type MusicTrack = 'title' | 'map' | 'battle' | 'boss' | 'victory' | 'none';
export type SfxKind = 'select' | 'hit' | 'weak' | 'heal' | 'buff' | 'ko' | 'victory';

interface Pattern {
  readonly bpm: number;
  readonly notes: readonly number[];
  readonly bass: readonly number[];
  readonly wave: OscillatorType;
}

const PATTERNS: Readonly<Record<Exclude<MusicTrack, 'none'>, Pattern>> = {
  title: {
    bpm: 112,
    wave: 'triangle',
    notes: [262, 330, 392, 523, 494, 392, 330, 392],
    bass: [131, 131, 98, 98, 110, 110, 131, 147],
  },
  map: {
    bpm: 120,
    wave: 'triangle',
    notes: [294, 330, 392, 440, 392, 330, 294, 330],
    bass: [147, 147, 110, 110, 131, 131, 147, 110],
  },
  battle: {
    bpm: 148,
    wave: 'sawtooth',
    notes: [220, 262, 330, 294, 349, 330, 262, 247],
    bass: [110, 110, 110, 110, 87, 87, 98, 98],
  },
  boss: {
    bpm: 162,
    wave: 'sawtooth',
    notes: [196, 233, 294, 277, 349, 330, 294, 233],
    bass: [98, 98, 73, 73, 82, 82, 98, 92],
  },
  victory: {
    bpm: 132,
    wave: 'triangle',
    notes: [392, 494, 587, 784, 659, 784, 0, 784],
    bass: [196, 196, 196, 196, 131, 147, 196, 196],
  },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private currentTrack: MusicTrack = 'none';
  private timer: number | null = null;
  private step = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) {
      return null;
    }
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlock(): void {
    this.ensureContext();
  }

  public setMuted(muted: boolean): void {
    const wasMuted = this.muted;
    this.muted = muted;
    if (muted) {
      this.stopTimer();
    } else if (this.currentTrack !== 'none' && (wasMuted || this.timer === null)) {
      this.startLoop(this.currentTrack);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public stopMusic(): void {
    this.currentTrack = 'none';
    this.stopTimer();
  }

  public playMusic(track: MusicTrack): void {
    if (track === 'none') {
      this.stopMusic();
      return;
    }
    if (track === this.currentTrack && this.timer !== null) {
      return;
    }
    this.currentTrack = track;
    this.stopTimer();
    if (this.muted) {
      return;
    }
    this.startLoop(track);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private startLoop(track: Exclude<MusicTrack, 'none'>): void {
    this.stopTimer();
    const pattern = PATTERNS[track];
    const stepMs = Math.round((60_000 / pattern.bpm) / 2);
    this.step = 0;
    this.timer = window.setInterval(() => {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') {
        return;
      }
      const note = pattern.notes[this.step % pattern.notes.length] ?? 0;
      const bass = pattern.bass[this.step % pattern.bass.length] ?? 0;
      if (note > 0) {
        this.tone(ctx, note, pattern.wave, 0.032, stepMs * 0.0008);
      }
      if (bass > 0 && this.step % 2 === 0) {
        this.tone(ctx, bass, 'triangle', 0.04, stepMs * 0.0014);
      }
      this.step += 1;
    }, stepMs);
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    wave: OscillatorType,
    volume: number,
    durationSec: number,
    endFreq?: number,
  ): void {
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Gracefully ignore audio scheduling errors
    }
  }

  public playSfx(kind: SfxKind): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    switch (kind) {
      case 'select':
        this.tone(ctx, 520, 'triangle', 0.07, 0.08, 660);
        break;
      case 'hit':
        this.tone(ctx, 180, 'sawtooth', 0.11, 0.12, 70);
        break;
      case 'weak':
        this.tone(ctx, 440, 'square', 0.08, 0.09, 660);
        this.tone(ctx, 660, 'triangle', 0.08, 0.14, 880);
        break;
      case 'heal':
        this.tone(ctx, 392, 'sine', 0.09, 0.16, 587);
        this.tone(ctx, 523, 'triangle', 0.06, 0.24, 784);
        break;
      case 'buff':
        this.tone(ctx, 330, 'triangle', 0.08, 0.22, 660);
        break;
      case 'ko':
        this.tone(ctx, 220, 'sawtooth', 0.11, 0.28, 65);
        break;
      case 'victory':
        this.tone(ctx, 523, 'triangle', 0.09, 0.14);
        window.setTimeout(() => {
          const c = this.ensureContext();
          if (c) {
            this.tone(c, 659, 'triangle', 0.09, 0.14);
          }
        }, 120);
        window.setTimeout(() => {
          const c = this.ensureContext();
          if (c) {
            this.tone(c, 784, 'triangle', 0.1, 0.28);
          }
        }, 240);
        break;
      default:
        assertNever(kind);
    }
  }

  public dispose(): void {
    this.stopTimer();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
