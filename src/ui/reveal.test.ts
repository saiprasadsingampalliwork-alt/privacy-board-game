import { describe, expect, it } from 'vitest';
import { hiddenPrivacy, make } from '../engine/testUtils';
import type { GameState, Seat } from '../engine';
import { screenReveals } from './reveal';
import { type Frame, init, storeReducer, type Store } from './useGame';

const base = { hiddenSeat: 0 as Seat | null, currentSeat: 0 as Seat };

describe('screenReveals', () => {
  it('auto-reveal ON: shows the hidden player their coins on their own turn, no peek needed', () => {
    expect(screenReveals({ ...base, autoReveal: true, manualPeek: false })).toBe(true);
  });
  it('auto-reveal ON: coins stay completely hidden on other players\' turns, even if peek is held', () => {
    for (const manualPeek of [false, true]) {
      expect(screenReveals({ autoReveal: true, manualPeek, hiddenSeat: 0, currentSeat: 2 })).toBe(false);
    }
  });
  it('auto-reveal OFF: only the manual peek reveals, on any turn', () => {
    expect(screenReveals({ ...base, autoReveal: false, manualPeek: false })).toBe(false);
    expect(screenReveals({ ...base, autoReveal: false, manualPeek: true })).toBe(true);
    expect(screenReveals({ autoReveal: false, manualPeek: true, hiddenSeat: 0, currentSeat: 2 })).toBe(true);
    expect(screenReveals({ autoReveal: false, manualPeek: false, hiddenSeat: 0, currentSeat: 2 })).toBe(false);
  });
  it('nothing to reveal when nobody is hidden', () => {
    for (const autoReveal of [true, false]) {
      expect(screenReveals({ autoReveal, manualPeek: true, hiddenSeat: null, currentSeat: 0 })).toBe(false);
    }
  });
});

function storeFrom(state: GameState): Store {
  return { ...init(2), state };
}
const hiddenState = () =>
  make({ players: 2, coins: { 0: [5, 20], 2: [10] }, privacy: hiddenPrivacy(0) });

/** Plays roll 3 + move coin 1 as the hidden player, with the given reveal flag at dispatch time. */
function hiddenTurn(revealed: boolean): Frame[] {
  let s = storeFrom(hiddenState());
  s = storeReducer(s, { kind: 'act', action: { type: 'ROLL', value: 3 }, peeking: revealed });
  s = storeReducer(s, { kind: 'act', action: { type: 'MOVE', coin: 1 }, peeking: revealed });
  return s.frames;
}

describe.each([
  ['auto-reveal on (screen shows the owner)', true],
  ['auto-reveal off (nobody peeking)', false],
])('store with %s', (_name, revealed) => {
  it('the public log never shows a hidden move\'s coin or squares', () => {
    const text = hiddenTurn(revealed).flatMap((f) => f.lines.map((l) => l.text)).join('\n');
    expect(text).toContain('Red made a hidden move');
    expect(text).not.toMatch(/moved coin/);
    expect(text).not.toMatch(/\b(20|23|5)\b/); // no positions
  });
  it('the board for other players always masks the hidden coins', () => {
    for (const f of hiddenTurn(revealed).slice(1)) {
      expect(f.plain.players[0]!.coins.filter((c) => c === 'hidden').length).toBeGreaterThan(0);
      expect(JSON.stringify(f.plain.players[0])).not.toMatch(/\b(20|23)\b/);
    }
  });
});

describe('auto-reveal vs manual: only the viewer differs', () => {
  it('log lines are identical in both settings', () => {
    const lines = (r: boolean) => hiddenTurn(r).map((f) => f.lines.map((l) => l.text));
    expect(lines(true)).toEqual(lines(false));
  });
  it('animation events are the owner\'s own when revealed, and a bare hiddenMove otherwise', () => {
    const last = (r: boolean) => hiddenTurn(r).at(-1)!.events;
    expect(last(true).some((e) => e.type === 'moved')).toBe(true);
    expect(last(false).some((e) => e.type === 'moved')).toBe(false);
    expect(last(false)).toContainEqual({ type: 'hiddenMove', seat: 0 });
  });
  it('own turn, auto-reveal: the revealed board shows the coins with normal move highlights', () => {
    let s = storeFrom(hiddenState());
    s = storeReducer(s, { kind: 'act', action: { type: 'ROLL', value: 3 }, peeking: true });
    const f = s.frames.at(-1)!;
    expect(f.peek.players[0]!.coins.slice(0, 2)).toEqual([5, 20]);
    expect(f.peek.legalMoves).toEqual([0, 1]);
    // and the board for everyone else stays masked with no highlights
    expect(f.plain.players[0]!.coins.slice(0, 2)).toEqual(['hidden', 'hidden']);
    expect(f.plain.legalMoves).toEqual([]);
  });
  it('opponent turn, auto-reveal: the screen falls back to the masked board but keeps their highlights', () => {
    const s0 = storeFrom(make({ players: 2, coins: { 0: [5], 2: [10] }, privacy: hiddenPrivacy(0), turn: 2 }));
    const s = storeReducer(s0, { kind: 'act', action: { type: 'ROLL', value: 3 }, peeking: false });
    const f = s.frames.at(-1)!;
    const revealed = screenReveals({ autoReveal: true, manualPeek: false, hiddenSeat: 0, currentSeat: 2 });
    const shown = revealed ? f.peek : f.plain;
    expect(shown.players[0]!.coins[0]).toBe('hidden');
    expect(shown.legalMoves).toEqual([0]);
  });
});
