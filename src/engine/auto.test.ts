import { describe, expect, it } from 'vitest';
import { autoMoveCoin, distinctMoves, getPlayer } from './game';
import { has, hiddenPrivacy, make, move, play, roll } from './testUtils';

const afterRoll = (opts: Parameters<typeof make>[0], value: number) => play(make(opts), roll(value)).state;

describe('distinct moves / auto-move', () => {
  it('a six with all coins in base is one move (base coins are interchangeable)', () => {
    const s = afterRoll({}, 6);
    expect(distinctMoves(s)).toEqual([0]);
    expect(autoMoveCoin(s)).toBe(0);
  });
  it('a six with one coin out and others in base is NOT auto-moved', () => {
    const s = afterRoll({ coins: { 0: [10, -1, -1, -1] } }, 6);
    expect(distinctMoves(s)).toEqual([0, 1]); // advance the coin, or bring one out
    expect(autoMoveCoin(s)).toBeNull();
  });
  it('a non-six with exactly one coin out is auto-moved', () => {
    const s = afterRoll({ coins: { 0: [10, -1, -1, -1] } }, 3);
    expect(autoMoveCoin(s)).toBe(0);
  });
  it('stacked coins on one square count as one move', () => {
    const s = afterRoll({ coins: { 0: [10, 10, -1, -1] } }, 3);
    expect(distinctMoves(s)).toEqual([0]);
    expect(autoMoveCoin(s)).toBe(0);
  });
  it('a stack plus another coin is two moves', () => {
    const s = afterRoll({ coins: { 0: [10, 10, 20, -1] } }, 3);
    expect(distinctMoves(s)).toEqual([0, 2]);
    expect(autoMoveCoin(s)).toBeNull();
  });
  it('two coins on different squares need a choice', () => {
    expect(autoMoveCoin(afterRoll({ coins: { 0: [10, 20, -1, -1] } }, 3))).toBeNull();
  });
  it('only legal coins count: a coin that would overshoot home is not a choice', () => {
    // coin at 54 cannot use a 4; coin at 10 can
    const s = afterRoll({ coins: { 0: [54, 10, 56, 56] } }, 4);
    expect(autoMoveCoin(s)).toBe(1);
  });
  it('no legal move and awaiting a roll are not auto-moves', () => {
    expect(autoMoveCoin(make())).toBeNull(); // awaitRoll
    expect(autoMoveCoin(make({ coins: { 0: [53, 56, 56, 56] } }))).toBeNull();
  });
  it('playing the auto coin matches a manual move: extra roll on a six', () => {
    const s = afterRoll({ coins: { 0: [10, 56, 56, 56] } }, 6);
    expect(autoMoveCoin(s)).toBe(0);
    const r = play(s, move(autoMoveCoin(s)!));
    expect(r.state.phase).toBe('awaitRoll');
    expect(r.state.players[0]!.coins[0]).toBe(16);
  });
  it('playing the auto coin kills and earns a token like a manual move', () => {
    const s = afterRoll({ players: 2, coins: { 0: [4, 56, 56, 56], 2: [32] } }, 2);
    const coin = autoMoveCoin(s)!;
    const r = play(s, move(coin));
    expect(has(r.events, 'killed')).toBe(true);
    expect(getPlayer(r.state, 0).hasToken).toBe(true);
  });
  it('works for a hidden player, and cancel stays possible between roll and move', () => {
    const s = afterRoll({ players: 2, coins: { 0: [10, 56, 56, 56] }, privacy: hiddenPrivacy(0) }, 3);
    expect(autoMoveCoin(s)).toBe(0);
    const cancelled = play(s, { type: 'CANCEL_PRIVACY' }).state;
    expect(cancelled.privacy).toBeNull();
    expect(autoMoveCoin(cancelled)).toBe(0); // the move is still waiting
  });
});
