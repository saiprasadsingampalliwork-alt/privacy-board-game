import type { Seat, ViewEvent } from '../engine';

/**
 * Turns the (already filtered) events of one frame into animation steps.
 * Pure and free of raw game state, so the "hidden moves look identical" rule is testable.
 */

export const TIMING = {
  diceMs: 850,
  hopMs: 190,
  /** Every hidden move or hidden "no move" lasts exactly this long. */
  hiddenBeatMs: 700,
  burstMs: 650,
  smokeMs: 1000,
  noticeMs: 600,
  /** The whole undo, whatever is shown. Short, and fixed so its length says nothing about hidden pawns. */
  revertMs: 1400,
  settle: { privacy: 600, kill: 400, finish: 350 },
} as const;

export const REDUCED = {
  diceMs: 250,
  hopMs: 0,
  hiddenBeatMs: 300,
  burstMs: 150,
  smokeMs: 150,
  noticeMs: 300,
  revertMs: 150,
  settle: { privacy: 150, kill: 120, finish: 120 },
} as const;

export type Step =
  | { kind: 'dice'; value: number; ms: number; tumble: boolean }
  | { kind: 'hop'; seat: Seat; coin: number; path: number[]; msPerHop: number }
  | {
      kind: 'hiddenBeat';
      seat: Seat;
      ms: number;
      /** Only present for the owner's own filtered events; drawn only if their coin is on screen. */
      hop?: { coin: number; path: number[]; msPerHop: number };
    }
  | { kind: 'burst'; square: number; victim: Seat; ms: number; show: boolean }
  | { kind: 'notice'; text: string; ms: number; cue?: 'noMove' | 'void' }
  /**
   * The third six undoes the turn: the pawns the viewer may see retrace their routes backwards, newest
   * move first, one pawn after another. Always the same fixed total length, whatever is (or is not)
   * shown, and silent, so it says nothing about hidden coins.
   */
  | { kind: 'revert'; moves: { seat: Seat; coin: number; path: number[] }[]; msPerHop: number; ms: number }
  | { kind: 'token'; seat: Seat }
  /** Smoke rolls over a player's coins as they go private. Only used for the public activation. */
  | { kind: 'smoke'; seat: Seat; ms: number };

/** Sound cues. Chosen only from the step kind, never from coin, square or roll. */
export type StepCue = 'dice' | 'diceQuick' | 'hidden' | 'kill' | 'smoke' | 'token' | 'noMove' | 'void';

/**
 * The sound a step makes. A hidden move (yours, seen by others, or a hidden "no move") is always
 * the same fixed cue, so what an observer hears never depends on what happened under the smoke.
 * Hops are not listed here: visible hops tick inside the board, hidden ones are silent.
 */
export function cueOf(step: Step): StepCue | null {
  switch (step.kind) {
    case 'dice':
      return step.tumble ? 'dice' : 'diceQuick';
    case 'hiddenBeat':
      return 'hidden';
    case 'burst':
      return 'kill';
    case 'smoke':
      return 'smoke';
    case 'token':
      return 'token';
    case 'notice':
      return step.cue ?? null;
    case 'hop':
    case 'revert':
      return null;
  }
}

export interface FramePlan {
  steps: Step[];
  /** Time to wait after the frame is shown, for fades and glides. */
  settleMs: number;
}

/**
 * The squares a pawn passes going backwards from `from` to `to`, one per hop. On the track and into the
 * home column that is every step in reverse. A pawn brought out hops from its start square to its yard,
 * and a killed pawn hops from its yard to the square where it was captured.
 */
export function retrace(from: number, to: number): number[] {
  if (to < 0) return [to];
  if (from < 0) return [to];
  const path: number[] = [];
  for (let p = from - 1; p >= to; p--) path.push(p);
  return path;
}

export function planFrame(events: readonly ViewEvent[], reduced: boolean): FramePlan {
  const T = reduced ? REDUCED : TIMING;
  const steps: Step[] = [];
  let settle = 0;
  for (const e of events) {
    switch (e.type) {
      case 'rolled':
        steps.push({ kind: 'dice', value: e.value, ms: T.diceMs, tumble: !reduced });
        break;
      case 'moved':
        if (e.concealed) {
          // Same notice and same total duration as an observer's hiddenMove; the hop is squeezed
          // into that fixed time, so timing never depends on the roll or the coin.
          steps.push({
            kind: 'hiddenBeat',
            seat: e.seat,
            ms: T.hiddenBeatMs,
            hop: { coin: e.coin, path: e.path, msPerHop: reduced ? 0 : T.hiddenBeatMs / e.path.length },
          });
        } else {
          steps.push({ kind: 'hop', seat: e.seat, coin: e.coin, path: e.path, msPerHop: T.hopMs });
        }
        break;
      case 'hiddenMove':
        // No coin, no path, fixed duration: a hidden move and a hidden "no move" are the same.
        steps.push({ kind: 'hiddenBeat', seat: e.seat, ms: T.hiddenBeatMs });
        break;
      case 'noMoves':
        // A concealed "no legal move" must look exactly like a concealed move.
        if (e.concealed) steps.push({ kind: 'hiddenBeat', seat: e.seat, ms: T.hiddenBeatMs });
        else steps.push({ kind: 'notice', text: 'No legal move', ms: T.noticeMs, cue: 'noMove' });
        break;
      case 'sixVoided':
        steps.push({ kind: 'notice', text: 'Third six: turn undone', ms: T.noticeMs, cue: 'void' });
        break;
      case 'turnRolledBack':
        {
          const moves = e.restores.map((r) => ({ seat: r.seat, coin: r.coin, path: retrace(r.from, r.to) }));
          let hops = 0;
          for (const m of moves) hops += m.path.length;
          // Hops share the fixed time (leaving a short pause at the end); only visible pawns count.
          const msPerHop = reduced || hops === 0 ? 0 : Math.min(130, (T.revertMs - 150) / hops);
          steps.push({ kind: 'revert', moves, msPerHop, ms: T.revertMs });
        }
        break;
      case 'killed':
        steps.push({ kind: 'burst', square: e.square, victim: e.victim, ms: T.burstMs, show: !reduced });
        settle = Math.max(settle, T.settle.kill);
        break;
      case 'tokenEarned':
        steps.push({ kind: 'token', seat: e.seat });
        break;
      case 'finished':
        settle = Math.max(settle, T.settle.finish);
        break;
      case 'privacyActivated':
        steps.push({ kind: 'smoke', seat: e.seat, ms: T.smokeMs });
        settle = Math.max(settle, T.settle.privacy);
        break;
      case 'privacyEnded':
      case 'privacyExposed':
      case 'privacyRehidden':
      case 'privacyRestored':
        settle = Math.max(settle, T.settle.privacy);
        break;
      default:
        break;
    }
  }
  return { steps, settleMs: settle };
}

/** Total time a plan occupies, for comparing plans. */
export function planDuration(p: FramePlan): number {
  let t = p.settleMs;
  for (const s of p.steps) {
    if (s.kind === 'dice' || s.kind === 'hiddenBeat' || s.kind === 'burst' || s.kind === 'notice' || s.kind === 'revert') t += s.ms;
    if (s.kind === 'hop') t += s.msPerHop * s.path.length;
  }
  return t;
}
