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

/** Soft, toy-like timbres: sines and triangles, short, nothing harsh. */
const SOUNDS: Record<Cue, (v: Voice) => void> = {
  // wooden "tok tok tok" of a die tumbling
  dice: (v) => {
    for (let i = 0; i < 6; i++) {
      v.tone('sine', 300 + ((i * 97) % 140), 180, i * 0.1, 0.07, 0.3);
      v.noise(i * 0.1, 0.04, 0.12, 'lowpass', 1800, 0);
    }
  },
  // little bouncy "pip" when a pawn lands
  hop: (v) => v.tone('sine', 520, 780, 0, 0.09, 0.28),
  // Always exactly this: three soft bloops. No input, no variation.
  hidden: (v) => {
    for (const t of [0, 0.14, 0.28]) v.tone('sine', 420, 520, t, 0.08, 0.2);
  },
  // a cartoon "pop" with a boing
  kill: (v) => {
    v.tone('sine', 900, 200, 0, 0.18, 0.4);
    v.tone('triangle', 240, 420, 0.1, 0.25, 0.22);
    v.noise(0, 0.08, 0.25, 'bandpass', 2400, 0, 2);
  },
  // soft airy "poof"
  smoke: (v) => {
    v.noise(0, 0.7, 0.28, 'bandpass', 500, 1800, 1.5);
    v.tone('sine', 200, 330, 0, 0.5, 0.1);
  },
  token: (v) => {
    v.tone('sine', 784, 0, 0, 0.1, 0.22);
    v.tone('sine', 1175, 0, 0.09, 0.2, 0.22);
  },
  noMove: (v) => v.tone('sine', 330, 230, 0, 0.2, 0.22),
  void: (v) => {
    v.tone('triangle', 400, 160, 0, 0.35, 0.22);
  },
  win: (v) => {
    [523, 659, 784, 1047, 1319].forEach((f, i) => v.tone('triangle', f, 0, i * 0.11, 0.3, 0.2));
  },
  turn: (v) => {
    v.tone('sine', 660, 0, 0, 0.12, 0.2);
    v.tone('sine', 880, 0, 0.1, 0.18, 0.2);
  },
};

export const sfx = new Sfx();

export function useMuted(): [boolean, (v: boolean) => void] {
  const muted = useSyncExternalStore(sfx.subscribe, sfx.getMuted, () => false);
  return [muted, (v) => sfx.setMuted(v)];
}
