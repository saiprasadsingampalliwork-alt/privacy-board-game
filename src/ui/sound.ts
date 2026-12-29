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

const SOUNDS: Record<Cue, (v: Voice) => void> = {
  dice: (v) => {
    for (let i = 0; i < 8; i++) v.tone('square', 700 + ((i * 137) % 500), 0, i * 0.09, 0.04, 0.1);
  },
  hop: (v) => v.tone('triangle', 760, 520, 0, 0.08, 0.26),
  // Always exactly this: three soft blips. No input, no variation.
  hidden: (v) => {
    for (const t of [0, 0.14, 0.28]) v.tone('triangle', 400, 0, t, 0.05, 0.18);
  },
  kill: (v) => {
    v.tone('sawtooth', 520, 40, 0, 0.5, 0.3);
    v.tone('sine', 70, 30, 0, 0.6, 0.8);
    v.noise(0, 0.35, 0.45, 'highpass', 2500, 8000);
  },
  smoke: (v) => {
    v.noise(0, 1.2, 0.3, 'bandpass', 400, 2600, 6);
    v.tone('sawtooth', 90, 180, 0, 1.0, 0.08);
  },
  token: (v) => {
    v.tone('square', 988, 0, 0, 0.09, 0.1);
    v.tone('square', 1319, 0, 0.09, 0.18, 0.1);
  },
  noMove: (v) => v.tone('triangle', 300, 200, 0, 0.18, 0.2),
  void: (v) => {
    v.tone('sawtooth', 300, 90, 0, 0.35, 0.18);
  },
  win: (v) => {
    [660, 880, 1100, 1320, 1760].forEach((f, i) => v.tone('square', f, 0, i * 0.09, 0.22, 0.11));
  },
  turn: (v) => {
    v.tone('sine', 880, 0, 0, 0.12, 0.16);
    v.tone('sine', 1175, 0, 0.1, 0.16, 0.16);
  },
};

export const sfx = new Sfx();

export function useMuted(): [boolean, (v: boolean) => void] {
  const muted = useSyncExternalStore(sfx.subscribe, sfx.getMuted, () => false);
  return [muted, (v) => sfx.setMuted(v)];
}
