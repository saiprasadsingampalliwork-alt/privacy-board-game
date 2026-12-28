import { describe, expect, it } from 'vitest';
import { type Action, autoMoveCoin } from '../engine';
import { hiddenPrivacy, make } from '../engine/testUtils';
import type { GameState } from '../engine';
import { planDuration, planFrame } from './plan';
import { init, storeReducer, type Store } from './useGame';

const storeFrom = (state: GameState): Store => ({ ...init(2), state });
const act = (s: Store, action: Action, peeking = false) => storeReducer(s, { kind: 'act', action, peeking });

/** Hidden Red with one coin out (auto-move) vs. two coins out (a real choice). */
const single = () => make({ players: 2, coins: { 0: [10, 56, 56, 56], 2: [30] }, privacy: hiddenPrivacy(0) });
const choice = () => make({ players: 2, coins: { 0: [10, 20, 56, 56], 2: [30] }, privacy: hiddenPrivacy(0) });

describe('auto-move through the store', () => {
  it('the auto coin plays exactly like the same manual move', () => {
    let a = act(storeFrom(single()), { type: 'ROLL', value: 3 });
    const coin = autoMoveCoin(a.state)!;
    a = act(a, { type: 'MOVE', coin });
    let b = act(storeFrom(single()), { type: 'ROLL', value: 3 });
    b = act(b, { type: 'MOVE', coin: 0 });
    expect(a.state).toEqual(b.state);
    expect(a.frames.at(-1)!.events).toEqual(b.frames.at(-1)!.events);
  });
  it('a hidden auto-move looks the same to opponents as a hidden manual move', () => {
    const run = (st: GameState, coin: number) => {
      let s = act(storeFrom(st), { type: 'ROLL', value: 3 });
      s = act(s, { type: 'MOVE', coin }); // nobody peeking: observer-style events
      return s.frames.at(-1)!;
    };
    const auto = run(single(), 0);
    const manual = run(choice(), 1);
    const plan = (f: typeof auto) => planFrame(f.events.filter((e) => e.type === 'hiddenMove'), false);
    expect(auto.events).toContainEqual({ type: 'hiddenMove', seat: 0 });
    expect(plan(auto)).toEqual(plan(manual));
    expect(planDuration(plan(auto))).toBe(planDuration(plan(manual)));
    expect(auto.lines.map((l) => l.text)).toEqual(manual.lines.map((l) => l.text));
  });
  it('cancel between the roll and the auto-move keeps the move waiting', () => {
    let s = act(storeFrom(single()), { type: 'ROLL', value: 3 });
    expect(autoMoveCoin(s.state)).toBe(0);
    s = act(s, { type: 'CANCEL_PRIVACY' });
    expect(s.state.privacy).toBeNull();
    expect(autoMoveCoin(s.state)).toBe(0);
    s = act(s, { type: 'MOVE', coin: 0 });
    expect(s.state.players[0]!.coins[0]).toBe(13);
  });
  it('a six with one coin out and others in base is not auto-played', () => {
    const s = act(storeFrom(make({ players: 2, coins: { 0: [10, -1, -1, -1] } })), { type: 'ROLL', value: 6 });
    expect(autoMoveCoin(s.state)).toBeNull();
  });
});
