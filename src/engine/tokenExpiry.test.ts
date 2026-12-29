import { describe, expect, it } from 'vitest';
import { getPlayer, visibleStateFor } from './index';
import { activate, hiddenPrivacy, make, move, play, roll } from './testUtils';
import { reduce } from './game';
import type { GameState } from './types';

const tok = (s: GameState, seat: 0 | 1 | 2 | 3) => ({ has: getPlayer(s, seat).hasToken, turns: getPlayer(s, seat).tokenTurns });
// Red (seat 0) and Yellow (seat 2). Each plain turn: a 1 moves the lone coin one step.
const redTurn = (s: GameState) => play(s, roll(1), move(0)).state;
const yellowTurn = (s: GameState) => play(s, roll(1), move(0)).state;
const skip = (s: GameState) => {
  const r = reduce(s, { type: 'SKIP_TURN' });
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('privacy token expiry', () => {
  it('is earned with 3 turns, and the earning turn does not count', () => {
    // Red kills Yellow's coin: red 10, yellow progress 36 is square (26+36)%52 = 10
    const s = make({ players: 2, coins: { 0: [4, 40], 2: [36] } });
    const r = play(s, roll(6), move(0));
    expect(tok(r.state, 0)).toEqual({ has: true, turns: 3 });
    const end = play(r.state, roll(2), move(1)); // finish the turn with a non-six
    expect(tok(end.state, 0)).toEqual({ has: true, turns: 3 });
  });

  it('extra rolls from sixes are part of one turn, not new turns', () => {
    const s = make({ players: 2, coins: { 0: [5, 20], 2: [30] }, tokens: [0] });
    const r = play(s, roll(6), move(0), roll(6), move(0), roll(2), move(0));
    expect(tok(r.state, 0).turns).toBe(2); // three rolls, one turn
  });

  it('counts down on each own turn and expires after the third', () => {
    let s = make({ players: 2, coins: { 0: [20], 2: [30] }, tokens: [0] });
    s = yellowTurn(redTurn(s)); // red turn 1 over
    expect(tok(s, 0).turns).toBe(2);
    s = yellowTurn(redTurn(s));
    expect(tok(s, 0).turns).toBe(1);
    const r = play(s, roll(1), move(0));
    expect(tok(r.state, 0)).toEqual({ has: false, turns: 0 });
    expect(r.events.some((e) => e.type === 'tokenExpired' && e.seat === 0)).toBe(true);
  });

  it('can still be activated on the third turn', () => {
    let s = make({ players: 2, coins: { 0: [20], 2: [30] }, tokens: [0] });
    s = yellowTurn(redTurn(s));
    s = yellowTurn(redTurn(s));
    const r = play(s, activate, roll(1), move(0));
    expect(r.state.privacy?.seat).toBe(0);
    expect(tok(r.state, 0)).toEqual({ has: false, turns: 0 });
  });

  it('a new kill resets it to 3 and never gives a second token', () => {
    let s = make({ players: 2, coins: { 0: [5, 33], 2: [1, 30] }, tokens: [0] });
    s = yellowTurn(redTurn(s)); // 2 left
    // Red 33 + 6 ... instead: Red coin at 5 rolls 6 → 11 ... use a direct kill: yellow progress 33 sits on square 7; red 1→7 needs 6.
    s = make({ players: 2, coins: { 0: [1, 33], 2: [33, 30] }, tokens: [0] });
    s.players[0]!.tokenTurns = 1;
    const r = play(s, roll(6), move(0)); // red 7 = square 7; yellow progress 33 → square (26+33)%52 = 7: killed
    expect(r.events.some((e) => e.type === 'killed')).toBe(true);
    expect(r.events.filter((e) => e.type === 'tokenEarned')).toHaveLength(0);
    expect(tok(r.state, 0)).toEqual({ has: true, turns: 3 });
  });

  it('pauses while another player is hidden', () => {
    let s = make({ players: 2, coins: { 0: [20], 2: [30] }, tokens: [0], privacy: hiddenPrivacy(2, 3), turn: 0 });
    s = redTurn(s);
    expect(tok(s, 0).turns).toBe(3); // yellow hidden: red could not activate, turn does not count
    s = yellowTurn(s);
    s = redTurn(s);
    expect(tok(s, 0).turns).toBe(3);
    s = yellowTurn(s); // yellow's privacy expires after its third turn: 3 → ... see below
    expect(s.privacy?.turnsLeft ?? 0).toBeLessThanOrEqual(1);
  });

  it('counts again once the other player is no longer hidden', () => {
    let s = make({ players: 2, coins: { 0: [20], 2: [30] }, tokens: [0], privacy: hiddenPrivacy(2, 1), turn: 2 });
    s = yellowTurn(s); // yellow's last privacy turn: privacy ends
    expect(s.privacy).toBeNull();
    s = redTurn(s);
    expect(tok(s, 0).turns).toBe(2);
  });

  it('skipped turns count', () => {
    let s = make({ players: 2, coins: { 0: [20], 2: [30] }, tokens: [0] });
    s = skip(s).state;
    s = yellowTurn(s);
    expect(tok(s, 0).turns).toBe(2);
  });

  it('visible to everyone in the view', () => {
    const s = make({ players: 2, coins: { 0: [20], 2: [30] }, tokens: [0] });
    for (const v of [0, 2, null] as const) expect(visibleStateFor(s, v).players[0]!.tokenTurns).toBe(3);
  });
});

describe('third-six undo and the token', () => {
  it('restores the countdown from the start of the turn, but the turn still counts', () => {
    let s = make({ players: 2, coins: { 0: [10, 20], 2: [30] }, tokens: [0] });
    s = yellowTurn(redTurn(s)); // 2 left
    const r = play(s, roll(6), move(0), roll(6), move(1), roll(6));
    expect(tok(r.state, 0)).toEqual({ has: true, turns: 1 }); // 2 at the start, this turn counted
  });

  it('a token earned that turn is gone, with no countdown', () => {
    // red kills with the first six (earning), then the third six undoes it
    const s = make({ players: 2, coins: { 0: [1, 20], 2: [33, 30] } });
    const r = play(s, roll(6), move(0), roll(6), move(1), roll(6));
    expect(tok(r.state, 0)).toEqual({ has: false, turns: 0 });
  });

  it('a renewal is undone: the old countdown comes back, then the turn counts', () => {
    const s = make({ players: 2, coins: { 0: [1, 20], 2: [33, 30] }, tokens: [0] });
    s.players[0]!.tokenTurns = 2;
    const r = play(s, roll(6), move(0), roll(6), move(1), roll(6));
    expect(tok(r.state, 0)).toEqual({ has: true, turns: 1 });
  });

  it('expires as usual if the undone turn was its last', () => {
    const s = make({ players: 2, coins: { 0: [10, 20], 2: [30] }, tokens: [0] });
    s.players[0]!.tokenTurns = 1;
    const r = play(s, roll(6), move(0), roll(6), move(1), roll(6));
    expect(tok(r.state, 0)).toEqual({ has: false, turns: 0 });
    expect(r.events.some((e) => e.type === 'tokenExpired')).toBe(true);
  });
});
