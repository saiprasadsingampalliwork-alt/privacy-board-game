import { useSyncExternalStore } from 'react';

/**
 * Sound effects, synthesised with Web Audio (nothing to download).
 *
 * Privacy rule: a cue is picked from the kind of step being played (see `cueOf` in plan.ts), never
 * from a coin, square or roll. Hidden moves, yours seen by others or "no legal move" under the smoke,
 * all use the one fixed `hidden` cue, so what an observer hears says nothing about the move.
 */
export type Cue = 'dice' | 'hop' | 'hidden' | 'kill' | 'smoke' | 'token' | 'noMove' | 'void' | 'win' | 'turn';

const KEY = 'ludo.muted';

type Listener = () => void;

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private listeners = new Set<Listener>();
  muted = (() => {
    try {
      return globalThis.localStorage?.getItem(KEY) === '1';
    } catch {
      return false;
    }
  })();

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getMuted = () => this.muted;

  setMuted(v: boolean) {
    this.muted = v;
    try {
      globalThis.localStorage?.setItem(KEY, v ? '1' : '0');
    } catch {
      /* storage unavailable: just not remembered */
    }
    this.listeners.forEach((l) => l());
  }

  /** Browsers only start audio after a user gesture; call from the first tap or key press. */
  unlock() {
    const c = this.context();
    if (c && c.state === 'suspended') void c.resume();
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  play(cue: Cue) {
    if (this.muted) return;
    const c = this.context();
    if (!c || !this.master) return;
    if (c.state === 'suspended') void c.resume();
    try {
      SOUNDS[cue](new Voice(c, this.master));
    } catch {
      /* audio is never worth breaking the game for */
    }
  }
}

class Voice {
  constructor(
    private c: AudioContext,
    private out: AudioNode,
  ) {}
  tone(type: OscillatorType, f0: number, f1: number | 0, t0: number, dur: number, vol: number) {
    const { c } = this;
    const o = c.createOscillator();
    const g = c.createGain();
    const t = c.currentTime + t0;
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  noise(t0: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number | 0, q = 1) {
    const { c } = this;
    const n = Math.max(1, Math.floor(c.sampleRate * dur));
    const b = c.createBuffer(1, n, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource();
    s.buffer = b;
    const f = c.createBiquadFilter();
    const g = c.createGain();
    const t = c.currentTime + t0;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
  }
}

/** Soft 8-bit voices: low-volume square and triangle waves, short, nothing sharp. */
const SOUNDS: Record<Cue, (v: Voice) => void> = {
  // a quick run of flat blips while the die flickers
  dice: (v) => {
    for (let i = 0; i < 5; i++) v.tone('square', 260 + ((i * 53) % 90), 0, i * 0.15, 0.05, 0.07);
  },
  hop: (v) => v.tone('square', 392, 0, 0, 0.06, 0.08),
  // Always exactly this: three even blips. No input, no variation.
  hidden: (v) => {
    for (const t of [0, 0.14, 0.28]) v.tone('triangle', 330, 0, t, 0.08, 0.2);
  },
  // a short falling run, gentle
  kill: (v) => {
    [392, 330, 262, 196].forEach((f, i) => v.tone('square', f, 0, i * 0.07, 0.09, 0.08));
  },
  // soft rising crumble
  smoke: (v) => {
    [196, 247, 294, 392].forEach((f, i) => v.tone('triangle', f, 0, i * 0.12, 0.14, 0.14));
    v.noise(0, 0.5, 0.05, 'lowpass', 900, 0);
  },
  token: (v) => {
    v.tone('square', 523, 0, 0, 0.08, 0.07);
    v.tone('square', 784, 0, 0.08, 0.14, 0.07);
  },
  noMove: (v) => v.tone('triangle', 247, 0, 0, 0.2, 0.18),
  void: (v) => {
    v.tone('triangle', 294, 0, 0, 0.12, 0.18);
    v.tone('triangle', 196, 0, 0.12, 0.2, 0.18);
  },
  win: (v) => {
    [392, 494, 587, 784].forEach((f, i) => v.tone('square', f, 0, i * 0.13, 0.2, 0.08));
  },
  turn: (v) => {
    v.tone('square', 523, 0, 0, 0.07, 0.07);
    v.tone('square', 659, 0, 0.08, 0.1, 0.07);
  },
};

export const sfx = new Sfx();

export function useMuted(): [boolean, (v: boolean) => void] {
  const muted = useSyncExternalStore(sfx.subscribe, sfx.getMuted, () => false);
  return [muted, (v) => sfx.setMuted(v)];
}
