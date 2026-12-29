import { useSyncExternalStore } from 'react';

/**
 * Sound effects, synthesised with Web Audio (nothing to download).
 *
 * Privacy rule: a cue is picked from the kind of step being played (see `cueOf` in plan.ts), never
 * from a coin, square or roll. Hidden moves, yours seen by others or "no legal move" under the smoke,
 * all use the one fixed `hidden` cue, so what an observer hears says nothing about the move.
 */
export type Cue = 'dice' | 'diceQuick' | 'blip' | 'hop' | 'hidden' | 'kill' | 'smoke' | 'token' | 'noMove' | 'void' | 'win' | 'turn' | 'emoji';

const KEY = 'ludo.muted';
/** Overall loudness: handheld speakers are small, and this game should stay quiet. */
const LEVEL = 0.45;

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
    // Cut anything already playing, not just what starts later.
    if (this.master && this.ctx) this.master.gain.setValueAtTime(v ? 0 : LEVEL, this.ctx.currentTime);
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
    this.master.gain.value = this.muted ? 0 : LEVEL;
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

/** Classic handheld voices: square and triangle waves, short, quiet. */
const seq = (v: Voice, notes: [number, number][], type: OscillatorType, vol: number, t0 = 0) => {
  let t = t0;
  for (const [f, d] of notes) {
    if (f) v.tone(type, f, 0, t, d * 0.9, vol);
    t += d;
  }
};

const rattle = (v: Voice, count: number, span: number) => {
  // clicks that start close together and slow down, like a die running out of energy
  let t = 0;
  for (let i = 0; i < count; i++) {
    const gap = 0.03 + (0.085 * i) / count;
    v.tone('square', 170 + ((i * 41) % 110), 0, t, 0.02, 0.05);
    v.noise(t, 0.015, 0.05, 'bandpass', 2600, 0, 2);
    t += gap;
  }
  // the final clack
  const end = Math.max(t, span);
  v.tone('square', 120, 90, end, 0.06, 0.09);
  v.noise(end, 0.05, 0.08, 'bandpass', 1100, 0, 1.5);
};

const SOUNDS: Record<Cue, (v: Voice) => void> = {
  dice: (v) => rattle(v, 12, 0.8),
  diceQuick: (v) => rattle(v, 5, 0.22),
  blip: (v) => v.tone('square', 740, 0, 0, 0.04, 0.045),
  // one tiny tick for every square a pawn crosses
  hop: (v) => v.tone('square', 1040, 0, 0, 0.022, 0.045),
  // Always exactly this: three even soft blips. No input, no variation.
  hidden: (v) => {
    for (const t of [0, 0.14, 0.28]) v.tone('triangle', 330, 0, t, 0.08, 0.16);
  },
  // short capture jingle
  kill: (v) => seq(v, [[784, 0.07], [659, 0.07], [523, 0.07], [262, 0.2]], 'square', 0.06),
  // pixel dissolve: a falling tune over a soft fading hiss
  smoke: (v) => {
    // falling tune, one note per few rows of the crumble, about a second in all
    seq(v, [[988, 0.13], [784, 0.13], [659, 0.13], [523, 0.13], [392, 0.13], [330, 0.13], [262, 0.2]], 'triangle', 0.13);
    v.noise(0, 0.95, 0.035, 'lowpass', 1800, 200);
  },
  token: (v) => seq(v, [[523, 0.07], [784, 0.14]], 'square', 0.055),
  noMove: (v) => seq(v, [[330, 0.1], [247, 0.16]], 'triangle', 0.14),
  void: (v) => seq(v, [[392, 0.1], [294, 0.1], [196, 0.2]], 'triangle', 0.14),
  // victory fanfare
  win: (v) => {
    const notes: [number, number][] = [[523, 0.11], [523, 0.11], [523, 0.11], [523, 0.3], [415, 0.3], [466, 0.3], [523, 0.13], [466, 0.1], [523, 0.55]];
    seq(v, notes, 'square', 0.06);
    seq(v, notes.map(([f, d]) => [f / 2, d] as [number, number]), 'triangle', 0.08);
  },
  turn: (v) => seq(v, [[659, 0.07], [880, 0.12]], 'square', 0.05),
  // a tiny soft pop for a reaction
  emoji: (v) => v.tone('triangle', 520, 880, 0, 0.07, 0.08),
};

export const sfx = new Sfx();

export function useMuted(): [boolean, (v: boolean) => void] {
  const muted = useSyncExternalStore(sfx.subscribe, sfx.getMuted, () => false);
  return [muted, (v) => sfx.setMuted(v)];
}
