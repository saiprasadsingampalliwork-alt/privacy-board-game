import { describe, expect, it } from 'vitest';
import { currentPlayer, getPlayer, isHidden, visibleEventsFor, visibleStateFor, type GameEvent } from './index';
import { activate, cancel, has, hiddenPrivacy, make, move, play, roll } from './testUtils';

const coinsOf = (s: ReturnType<typeof make>, seat: 0 | 1 | 2 | 3) => getPlayer(s, seat).coins;
const rolledBack = (events: GameEvent[]) => events.find((e) => e.type === 'turnRolledBack') as Extract<GameEvent, { type: 'turnRolledBack' }>;

describe('three sixes undo the turn', () => {
  it('returns moved coins and brings coins back to base', () => {
    const s = make({ players: 2, coins: { 0: [10, -1], 2: [30] } });
    // 6: bring coin 1 out; 6: move coin 0 to 16; third 6
    const r = play(s, roll(6), move(1), roll(6), move(0), roll(6));
    expect(coinsOf(r.state, 0)).toEqual([10, -1, -1, -1]);
    expect(has(r.events, 'sixVoided')).toBe(true);
    expect(currentPlayer(r.state).seat).toBe(2);
    expect(r.state.phase).toBe('awaitRoll');
    expect(r.state.rollsThisTurn).toBe(0);
    expect(rolledBack(r.events).restores).toHaveLength(2);
  });

  it('brings killed coins back to the squares they were killed on, and takes back the token', () => {
    // Red coin at 4 rolls 6 → 10 which is square 10; Yellow coin progress 36 sits on square 10 (26+... check below)
    const s = make({ players: 2, coins: { 0: [4, 20], 2: [36] } });
    const r1 = play(s, roll(6), move(0)); // red 10 = square 10; yellow 36 → square (26+36)%52 = 10, killed
    expect(has(r1.events, 'killed')).toBe(true);
    expect(getPlayer(r1.state, 0).hasToken).toBe(true);
    const r2 = play(r1.state, roll(6), move(1), roll(6));
    expect(coinsOf(r2.state, 0)).toEqual([4, 20, -1, -1]);
    expect(coinsOf(r2.state, 2)).toEqual([36, -1, -1, -1]);
    expect(getPlayer(r2.state, 0).hasToken).toBe(false);
    expect(rolledBack(r2.events).tokenLost).toBe(true);
  });

  it('keeps a token the player already held before the turn', () => {
    const s = make({ players: 2, coins: { 0: [10, 20] }, tokens: [0] });
    const r = play(s, roll(6), move(0), roll(6), move(0), roll(6));
    expect(getPlayer(r.state, 0).hasToken).toBe(true);
    expect(rolledBack(r.events).tokenLost).toBe(false);
  });

  it('a token spent on privacy at the start of the turn stays spent, and privacy stays on', () => {
    const s = make({ players: 2, coins: { 0: [10] }, tokens: [0] });
    const r = play(s, activate, roll(6), move(0), roll(6), move(0), roll(6));
    expect(coinsOf(r.state, 0)).toEqual([10, -1, -1, -1]);
    expect(getPlayer(r.state, 0).hasToken).toBe(false);
    expect(r.state.privacy).toEqual({ seat: 0, turnsLeft: 2, exposed: false }); // the turn still counted
  });

  it('cancelling privacy before rolling stays cancelled', () => {
    const s = make({ players: 2, coins: { 0: [10] }, privacy: hiddenPrivacy(0) });
    const r = play(s, cancel, roll(6), move(0), roll(6), move(0), roll(6));
    expect(r.state.privacy).toBeNull();
    expect(coinsOf(r.state, 0)).toEqual([10, -1, -1, -1]);
  });

  it('the privacy clock ticks, and privacy ends if it was the last turn', () => {
    const s = make({ players: 2, coins: { 0: [10] }, privacy: hiddenPrivacy(0, 1) });
    const r = play(s, roll(6), move(0), roll(6), move(0), roll(6));
    expect(r.state.privacy).toBeNull();
    expect(r.events.some((e) => e.type === 'privacyEnded' && e.reason === 'expired')).toBe(true);
  });

  it('a hidden killer who is exposed gets the victim back and stays exposed until their next turn', () => {
    const s = make({ players: 2, coins: { 0: [4, 20], 2: [36] }, privacy: hiddenPrivacy(0) });
    const r = play(s, roll(6), move(0), roll(6), move(1), roll(6));
    expect(coinsOf(r.state, 2)).toEqual([36, -1, -1, -1]);
    expect(getPlayer(r.state, 0).hasToken).toBe(false); // no token earned while hidden
    expect(r.state.privacy).toEqual({ seat: 0, turnsLeft: 2, exposed: true });
  });

  it('a win on an earlier six stands: there is no third roll', () => {
    const s = make({ players: 2, coins: { 0: [56, 56, 56, 50] } });
    const r = play(s, roll(6), move(3));
    expect(r.state.phase).toBe('over');
    expect(r.state.winner).toBe(0);
    expect(has(r.events, 'turnRolledBack')).toBe(false);
  });

  it('the snapshot is per turn: an earlier turn never leaks into a later rollback', () => {
    let r = play(make({ players: 2, coins: { 0: [10], 2: [10] } }), roll(2), move(0)); // red 12
    r = play(r.state, roll(3), move(0)); // yellow 13
    r = play(r.state, roll(6), move(1), roll(6), move(0), roll(6));
    expect(coinsOf(r.state, 0)).toEqual([12, -1, -1, -1]); // back to the start of THIS red turn, not the game
  });

  it('restores the turn even when the opponent left the board mid-way (nothing to restore for them)', () => {
    const s = make({ players: 3, coins: { 0: [10], 1: [5], 2: [20] } });
    const r = play(s, roll(6), move(0), roll(6), move(0), roll(6));
    expect(coinsOf(r.state, 1)).toEqual([5, -1, -1, -1]);
    expect(coinsOf(r.state, 0)).toEqual([10, -1, -1, -1]);
  });
});

describe('what each viewer is told about the undo', () => {
  const setup = () => {
    // Red is hidden, moves twice with sixes, then rolls the third. Yellow watches.
    const s = make({ players: 2, coins: { 0: [10, 20], 2: [30] }, privacy: hiddenPrivacy(0) });
    return play(s, roll(6), move(0), roll(6), move(1), roll(6));
  };

  it('observers get no entries for the hidden coins, the owner gets all of them', () => {
    const { events, state } = setup();
    expect(isHidden(state, 0)).toBe(true);
    const obs = visibleEventsFor(events, 2).find((e) => e.type === 'turnRolledBack') as Extract<GameEvent, { type: 'turnRolledBack' }>;
    const own = visibleEventsFor(events, 0).find((e) => e.type === 'turnRolledBack') as Extract<GameEvent, { type: 'turnRolledBack' }>;
    expect(obs.restores).toEqual([]);
    expect(own.restores).toHaveLength(2);
    expect(JSON.stringify(visibleEventsFor(events, null))).not.toMatch(/"to":(10|20)\b/);
    expect(JSON.stringify(visibleEventsFor(events, 2))).not.toContain('"coin":');
  });

  it('the observer view after the undo still masks the hidden coins', () => {
    const { state } = setup();
    expect(visibleStateFor(state, 2).players[0]!.coins).toEqual(['hidden', 'hidden', -1, -1]);
    expect(visibleStateFor(state, 0).players[0]!.coins).toEqual([10, 20, -1, -1]);
  });

  it('a hidden coin that was killed comes back, but only its owner is told where', () => {
    // Yellow's first six lands on square 33 and kills Red's hidden coin; Yellow's third six undoes it.
    const s = make({ players: 2, coins: { 0: [33, 5], 2: [1, 40] }, privacy: hiddenPrivacy(0), turn: 2 });
    const r = play(s, roll(6), move(0), roll(6), move(1), roll(6));
    expect(r.events.some((e) => e.type === 'killed')).toBe(true);
    expect(coinsOf(r.state, 0)).toEqual([33, 5, -1, -1]);
    expect(coinsOf(r.state, 2)).toEqual([1, 40, -1, -1]);
    const obs = visibleEventsFor(r.events, 2).find((e) => e.type === 'turnRolledBack') as Extract<GameEvent, { type: 'turnRolledBack' }>;
    const own = visibleEventsFor(r.events, 0).find((e) => e.type === 'turnRolledBack') as Extract<GameEvent, { type: 'turnRolledBack' }>;
    expect(obs.restores.map((x) => x.seat)).not.toContain(0);
    expect(own.restores.find((x) => x.seat === 0 && x.coin === 0)?.to).toBe(33);
    expect(obs.restores.every((x) => x.seat === 2)).toBe(true);
  });

  it('every viewer sees the same length of undo: one fixed step', () => {
    const { events } = setup();
    for (const v of [0, 2, null] as const) {
      const n = visibleEventsFor(events, v).filter((e) => e.type === 'turnRolledBack').length;
      expect(n).toBe(1);
    }
  });
});

describe('privacy that ended for lack of coins comes back', () => {
  // Red is hidden with one coin at 50. A six moves it into the home column (56 needs exact 6 → finished), so no coin is on the track.
  const base = (turnsLeft = 3) => make({ players: 2, coins: { 0: [50], 2: [30] }, privacy: hiddenPrivacy(0, turnsLeft) });

  it('ends by noCoins, then the undo restores it', () => {
    // coin 0 at 50 finishes on a 6; no other coin on the track ends privacy; then 6,6 more are rolled.
    let r = play(base(), roll(6), move(0));
    expect(r.state.privacy).toBeNull();
    r = play(r.state, roll(6), move(1), roll(6)); // bring a coin out, then third six
    expect(coinsOf(r.state, 0)).toEqual([50, -1, -1, -1]);
    expect(r.state.privacy).toEqual({ seat: 0, turnsLeft: 2, exposed: false });
    expect(r.events.some((e) => e.type === 'privacyRestored')).toBe(true);
    expect(isHidden(r.state, 0)).toBe(true);
    expect(currentPlayer(r.state).seat).toBe(2);
  });

  it('expires as usual if it was the last privacy turn', () => {
    let r = play(base(1), roll(6), move(0));
    r = play(r.state, roll(6), move(1), roll(6));
    expect(r.state.privacy).toBeNull();
    expect(r.events.some((e) => e.type === 'privacyRestored')).toBe(true);
    expect(r.events.some((e) => e.type === 'privacyEnded' && e.reason === 'expired')).toBe(true);
  });

  it('a manual cancel stays cancelled', () => {
    const s = make({ players: 2, coins: { 0: [50, 10], 2: [30] }, privacy: hiddenPrivacy(0) });
    const r = play(s, cancel, roll(6), move(0), roll(6), move(1), roll(6));
    expect(r.state.privacy).toBeNull();
    expect(r.events.some((e) => e.type === 'privacyRestored')).toBe(false);
  });

  it("the restored coins are hidden from observers' events and view", () => {
    let r = play(base(), roll(6), move(0));
    r = play(r.state, roll(6), move(1), roll(6));
    const obs = visibleEventsFor(r.events, 2).find((e) => e.type === 'turnRolledBack') as Extract<GameEvent, { type: 'turnRolledBack' }>;
    expect(obs.restores.every((x) => x.seat !== 0)).toBe(true);
    expect(visibleStateFor(r.state, 2).players[0]!.coins).toEqual(['hidden', -1, -1, -1]);
  });

  it('a hidden victim whose privacy ended is restored too', () => {
    // Yellow kills Red's only (hidden) coin, ending Red's privacy; Yellow's third six undoes it.
    const s = make({ players: 2, coins: { 0: [33], 2: [1, 40] }, privacy: hiddenPrivacy(0), turn: 2 });
    let r = play(s, roll(6), move(0));
    expect(r.state.privacy).toBeNull();
    r = play(r.state, roll(6), move(1), roll(6));
    expect(coinsOf(r.state, 0)).toEqual([33, -1, -1, -1]);
    expect(r.state.privacy?.seat).toBe(0);
    expect(visibleStateFor(r.state, 2).players[0]!.coins[0]).toBe('hidden');
  });
});
