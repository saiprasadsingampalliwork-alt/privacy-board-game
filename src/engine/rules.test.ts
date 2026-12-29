import { describe, expect, it } from 'vitest';
import { createGame, currentPlayer, legalMoves, reduce, getPlayer } from './game';
import { isSafeSquare, SAFE_SQUARES, trackSquare } from './board';
import { has, make, move, play, roll } from './testUtils';

describe('setup', () => {
  it('seats players by count', () => {
    expect(createGame(2).players.map((p) => p.seat)).toEqual([0, 2]);
    expect(createGame(3).players.map((p) => p.seat)).toEqual([0, 1, 2]);
    expect(createGame(4).players.map((p) => p.seat)).toEqual([0, 1, 2, 3]);
  });
  it('rejects bad player counts', () => {
    expect(() => createGame(1)).toThrow();
    expect(() => createGame(7)).toThrow();
    expect(() => createGame(2.5)).toThrow();
  });
  it('starts with 4 coins in base each', () => {
    for (const p of createGame(4).players) expect(p.coins).toEqual([-1, -1, -1, -1]);
  });
  it('has 8 safe squares: starts and stars', () => {
    expect(SAFE_SQUARES).toEqual([0, 8, 13, 21, 26, 34, 39, 47]);
    expect(isSafeSquare(6)).toBe(false);
  });
});

describe('rolling and leaving base', () => {
  it('passes the turn when a non-six cannot move anything', () => {
    const { state, events } = play(make(), roll(3));
    expect(has(events, 'noMoves')).toBe(true);
    expect(currentPlayer(state).seat).toBe(1);
  });
  it('a six brings a coin out to the start square and gives an extra roll', () => {
    const r1 = play(make(), roll(6));
    expect(legalMoves(r1.state)).toEqual([0, 1, 2, 3]);
    const r2 = play(r1.state, move(2));
    expect(getPlayer(r2.state, 0).coins).toEqual([-1, -1, 0, -1]);
    expect(currentPlayer(r2.state).seat).toBe(0);
    expect(r2.state.phase).toBe('awaitRoll');
  });
  it('a non-six move ends the turn', () => {
    const s = make({ coins: { 0: [5] } });
    const r = play(s, roll(3), move(0));
    expect(getPlayer(r.state, 0).coins[0]).toBe(8);
    expect(currentPlayer(r.state).seat).toBe(1);
  });
  it('a six with no legal move still gives an extra roll', () => {
    // coin at 53 cannot use a 6, and nothing is in base
    const s = make({ coins: { 0: [53, 56, 56, 56] } });
    const r = play(s, roll(6));
    expect(currentPlayer(r.state).seat).toBe(0);
    expect(r.state.phase).toBe('awaitRoll');
  });
  it('the third consecutive six cancels the turn and passes it on', () => {
    const s = make({ coins: { 0: [10] } });
    let r = play(s, roll(6), move(0)); // 16
    r = play(r.state, roll(6), move(0)); // 22
    expect(getPlayer(r.state, 0).coins[0]).toBe(22);
    r = play(r.state, roll(6));
    expect(has(r.events, 'sixVoided')).toBe(true);
    expect(getPlayer(r.state, 0).coins[0]).toBe(10); // back to where the turn began
    expect(currentPlayer(r.state).seat).toBe(1);
  });
  it('the six counter resets between turns', () => {
    let r = play(make({ coins: { 0: [10], 1: [10] } }), roll(6), move(0), roll(6), move(0), roll(2), move(0));
    expect(currentPlayer(r.state).seat).toBe(1);
    r = play(r.state, roll(6), move(0));
    expect(currentPlayer(r.state).seat).toBe(1); // extra roll, not voided
  });
});

describe('finishing', () => {
  it('needs the exact roll', () => {
    const s = make({ coins: { 0: [54, 56, 56, 56] } });
    const r = play(s, roll(3)); // overshoots: no move
    expect(currentPlayer(r.state).seat).toBe(1);
    const r2 = play(s, roll(2), move(0));
    expect(getPlayer(r2.state, 0).coins[0]).toBe(56);
    expect(has(r2.events, 'finished')).toBe(true);
  });
  it('a coin enters the home column after 50 track steps', () => {
    const r = play(make({ coins: { 0: [49] } }), roll(3), move(0));
    expect(getPlayer(r.state, 0).coins[0]).toBe(52);
    expect(trackSquare(0, 52)).toBeNull();
  });
  it('first player with all four home wins and the game stops', () => {
    const s = make({ coins: { 0: [55, 56, 56, 56] } });
    const r = play(s, roll(1), move(0));
    expect(r.state.winner).toBe(0);
    expect(r.state.phase).toBe('over');
    expect(has(r.events, 'won')).toBe(true);
    expect(reduce(r.state, roll(2)).ok).toBe(false);
  });
});

describe('kills', () => {
  // seat0 progress 4 = square 4; seat1 progress 45 = square (13+45)%52 = 6
  it('landing on an opponent sends it home', () => {
    const s = make({ coins: { 0: [4], 1: [45] } });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 1).coins[0]).toBe(-1);
    expect(getPlayer(r.state, 0).coins[0]).toBe(6);
    expect(has(r.events, 'killed')).toBe(true);
  });
  it('does not kill on a safe square', () => {
    // square 8 is a star square; seat1 progress 47 = (13+47)%52 = 8
    const s = make({ coins: { 0: [6], 1: [47] } });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 1).coins[0]).toBe(47);
    expect(has(r.events, 'killed')).toBe(false);
  });
  it('does not kill on an opponent start square', () => {
    const s = make({ coins: { 0: [11], 1: [0] } });
    const r = play(s, roll(2), move(0)); // square 13 = seat1 start
    expect(getPlayer(r.state, 1).coins[0]).toBe(0);
  });
  it('kills a whole stack', () => {
    const s = make({ coins: { 0: [4], 1: [45, 45, 20] } });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 1).coins).toEqual([-1, -1, 20, -1]);
    expect(r.events.filter((e) => e.type === 'killed')).toHaveLength(2);
  });
  it('kills coins of several opponents on one square', () => {
    const s = make({ coins: { 0: [4], 1: [45], 2: [32] } }); // seat2: (26+32)%52 = 6
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 1).coins[0]).toBe(-1);
    expect(getPlayer(r.state, 2).coins[0]).toBe(-1);
  });
  it('never kills own coins', () => {
    const s = make({ coins: { 0: [4, 6] } });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 0).coins.slice(0, 2)).toEqual([6, 6]);
  });
  it('cannot kill a coin in a home column', () => {
    const s = make({ coins: { 0: [49], 1: [51] } });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 1).coins[0]).toBe(51);
  });
  it('a kill with a non-six does not give an extra roll', () => {
    const s = make({ coins: { 0: [4], 1: [45] } });
    expect(currentPlayer(play(s, roll(2), move(0)).state).seat).toBe(1);
  });
  it('a six that kills still gives the extra roll', () => {
    // seat0 progress 0 + 6 = 6; seat1 progress 45 = square 6
    const s = make({ coins: { 0: [0], 1: [45] } });
    const r = play(s, roll(6), move(0));
    expect(currentPlayer(r.state).seat).toBe(0);
  });
});

describe('validation and purity', () => {
  it('rejects bad dice values and wrong-phase actions', () => {
    const s = make();
    expect(reduce(s, roll(0)).ok).toBe(false);
    expect(reduce(s, roll(7)).ok).toBe(false);
    expect(reduce(s, roll(2.5)).ok).toBe(false);
    expect(reduce(s, move(0)).ok).toBe(false);
  });
  it('rejects illegal coin choices', () => {
    const s = play(make({ coins: { 0: [5] } }), roll(3)).state;
    expect(reduce(s, move(1)).ok).toBe(false);
    expect(reduce(s, roll(3)).ok).toBe(false);
  });
  it('never mutates the previous state', () => {
    const s = make({ coins: { 0: [4], 1: [45] } });
    const snapshot = JSON.stringify(s);
    play(s, roll(2), move(0));
    expect(JSON.stringify(s)).toBe(snapshot);
  });
  it('emits hop paths square by square', () => {
    const r = play(make({ coins: { 0: [4] } }), roll(3), move(0));
    const m = r.events.find((e) => e.type === 'moved');
    expect(m && m.type === 'moved' && m.path).toEqual([5, 6, 7]);
  });
});
