import { describe, expect, it } from 'vitest';
import { getPlayer, reduce, removePlayer, visibleEventsFor, visibleStateFor } from './index';
import { activate, hiddenPrivacy, make, move, play, roll } from './testUtils';

const skip = { type: 'SKIP_TURN' } as const;

describe('SKIP_TURN', () => {
  it('ends the turn and starts the next player', () => {
    const { state, events } = play(make({ players: 3 }), skip);
    expect(state.current).toBe(1);
    expect(state.phase).toBe('awaitRoll');
    expect(events.map((e) => e.type)).toEqual(['turnSkipped', 'turnEnded', 'turnStarted']);
  });
  it('drops a pending roll and resets the turn counters', () => {
    const s0 = make({ players: 2, coins: { 0: [10] } });
    const { state: mid } = play(s0, roll(3));
    expect(mid.phase).toBe('awaitMove');
    const { state } = play(mid, skip);
    expect(state.roll).toBeNull();
    expect(state.current).toBe(1);
    expect(state.rollsThisTurn).toBe(0);
    expect(getPlayer(state, 0).coins[0]).toBe(10); // the roll was not played
  });
  it('also works after a six (extra roll pending) and resets consecutive sixes', () => {
    const { state: mid } = play(make({ players: 2, coins: { 0: [10] } }), roll(6), move(0));
    expect(mid.phase).toBe('awaitRoll');
    expect(mid.consecutiveSixes).toBe(1);
    const { state } = play(mid, skip);
    expect(state.current).toBe(1);
    expect(state.consecutiveSixes).toBe(0);
  });
  it('counts toward the 3-turn privacy clock', () => {
    // Red is hidden with 3 turns left. Skipped turns tick it exactly like played ones.
    let s = make({ players: 2, coins: { 0: [10] }, privacy: hiddenPrivacy(0, 3) });
    const turnsLeft = () => s.privacy?.turnsLeft;
    s = play(s, skip).state; // Red skipped -> 2
    expect(turnsLeft()).toBe(2);
    s = play(s, skip).state; // Green skipped (no tick)
    expect(turnsLeft()).toBe(2);
    s = play(s, skip).state; // Red -> 1
    s = play(s, skip).state;
    expect(turnsLeft()).toBe(1);
    const last = play(s, skip); // Red -> 0 -> expired
    expect(last.state.privacy).toBeNull();
    expect(last.events).toContainEqual({ type: 'privacyEnded', seat: 0, reason: 'expired' });
  });
  it('a skipped activation turn still counts: activate, then skip', () => {
    const s0 = make({ players: 2, coins: { 0: [10] }, tokens: [0] });
    const { state } = play(s0, activate, skip);
    expect(state.privacy?.turnsLeft).toBe(2);
  });
  it('re-hides an exposed hidden player when their turn comes round, like a normal turn change', () => {
    const s0 = make({ players: 2, coins: { 0: [10] }, privacy: hiddenPrivacy(0, 2, true) });
    const { state: s1 } = play(s0, skip); // Red's turn ends exposed, Green next
    const { state, events } = play(s1, skip); // Green skipped, Red next
    expect(state.privacy?.exposed).toBe(false);
    expect(events).toContainEqual({ type: 'privacyRehidden', seat: 0 });
  });
  it('is refused when the game is over, and its events are public', () => {
    const over = { ...make({ players: 2 }), phase: 'over' as const, winner: 0 as const };
    expect(reduce(over, skip).ok).toBe(false);
    const { events } = play(make({ players: 2 }), skip);
    expect(visibleEventsFor(events, 1)).toEqual(events);
  });
});

describe('removePlayer', () => {
  it('removes the coins and keeps the game going; the current turn is unchanged if someone else leaves', () => {
    const s0 = make({ players: 3, coins: { 1: [5], 2: [7] } });
    const r = removePlayer(s0, 2);
    if (!r.ok) throw new Error();
    expect(r.state.players.map((p) => p.seat)).toEqual([0, 1]);
    expect(r.state.current).toBe(0);
    expect(r.events).toEqual([{ type: 'playerLeft', seat: 2 }]);
  });
  it('keeps pointing at the same player when someone earlier in the order leaves', () => {
    const s0 = make({ players: 3, turn: 2 });
    const r = removePlayer(s0, 0);
    if (!r.ok) throw new Error();
    expect(r.state.players[r.state.current]!.seat).toBe(2);
  });
  it('passes the turn on when the current player leaves, with a fresh turn', () => {
    const { state: mid } = play(make({ players: 3, coins: { 0: [10] } }), roll(3));
    expect(mid.phase).toBe('awaitMove');
    const r = removePlayer(mid, 0);
    if (!r.ok) throw new Error();
    expect(r.state.players[r.state.current]!.seat).toBe(1);
    expect(r.state.phase).toBe('awaitRoll');
    expect(r.state.roll).toBeNull();
    expect(r.events).toContainEqual({ type: 'turnStarted', seat: 1 });
  });
  it('wraps to the first player when the last in the order leaves on their turn', () => {
    const r = removePlayer(make({ players: 3, turn: 2 }), 2);
    if (!r.ok) throw new Error();
    expect(r.state.players[r.state.current]!.seat).toBe(0);
  });
  it('ends privacy when the hidden player leaves, and nothing about their coins remains', () => {
    const s0 = make({ players: 3, coins: { 1: [5, 6] }, privacy: hiddenPrivacy(1, 2) });
    const r = removePlayer(s0, 1);
    if (!r.ok) throw new Error();
    expect(r.state.privacy).toBeNull();
    expect(r.events).toContainEqual({ type: 'privacyEnded', seat: 1, reason: 'left' });
    expect(JSON.stringify(visibleStateFor(r.state, 0))).not.toContain('hidden');
  });
  it('re-hides an exposed hidden player who becomes current because the previous player left', () => {
    const s0 = make({ players: 3, privacy: hiddenPrivacy(1, 2, true), turn: 0, coins: { 1: [5] } });
    const r = removePlayer(s0, 0);
    if (!r.ok) throw new Error();
    expect(r.state.privacy?.exposed).toBe(false);
  });
  it('the last player standing wins', () => {
    const r = removePlayer(make({ players: 2 }), 0);
    if (!r.ok) throw new Error();
    expect(r.state.phase).toBe('over');
    expect(r.state.winner).toBe(2); // two players sit in seats 0 and 2
    expect(r.events).toContainEqual({ type: 'won', seat: 2 });
  });
  it('refuses unknown seats and finished games', () => {
    expect(removePlayer(make({ players: 2 }), 3).ok).toBe(false);
    expect(removePlayer({ ...make({ players: 2 }), phase: 'over' }, 0).ok).toBe(false);
  });
  it('leaves a playable game: the remaining players can still roll and move', () => {
    const r = removePlayer(make({ players: 3, coins: { 1: [10] } }), 0);
    if (!r.ok) throw new Error();
    const { state } = play(r.state, roll(3), move(0));
    expect(getPlayer(state, 1).coins[0]).toBe(13);
    expect(state.players[state.current]!.seat).toBe(2);
  });
});
