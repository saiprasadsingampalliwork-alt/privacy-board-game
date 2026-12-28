import { describe, expect, it } from 'vitest';
import { currentPlayer, getPlayer, isHidden, reduce } from './game';
import { visibleEventsFor, visibleStateFor } from './visibility';
import { activate, cancel, has, hiddenPrivacy, make, move, play, roll } from './testUtils';

// 2-player games: seat 0 (start 0) vs seat 2 (start 26).
// seat0 progress p -> square p ; seat2 progress p -> square (26+p)%52.
// seat2 progress 32 = square 6, progress 36 = square 10, progress 30 = square 4.

describe('earning the token', () => {
  it('killing an opponent earns a token', () => {
    const r = play(make({ players: 2, coins: { 0: [4], 2: [32] } }), roll(2), move(0));
    expect(getPlayer(r.state, 0).hasToken).toBe(true);
    expect(has(r.events, 'tokenEarned')).toBe(true);
  });
  it('holds at most one token', () => {
    const r = play(make({ players: 2, coins: { 0: [4], 2: [32] }, tokens: [0] }), roll(2), move(0));
    expect(getPlayer(r.state, 0).hasToken).toBe(true);
    expect(has(r.events, 'tokenEarned')).toBe(false);
  });
  it('no token without a kill', () => {
    const r = play(make({ players: 2, coins: { 0: [4] } }), roll(2), move(0));
    expect(getPlayer(r.state, 0).hasToken).toBe(false);
  });
  it('killing a hidden coin earns a token', () => {
    const s = make({ players: 2, coins: { 0: [4], 2: [32] }, privacy: hiddenPrivacy(2) });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 0).hasToken).toBe(true);
  });
  it('kills made while hidden earn no token', () => {
    const s = make({ players: 2, coins: { 0: [4], 2: [32] }, privacy: hiddenPrivacy(0) });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 0).hasToken).toBe(false);
    expect(has(r.events, 'tokenEarned')).toBe(false);
  });
});

describe('activation', () => {
  const ready = () => make({ players: 2, coins: { 0: [5] }, tokens: [0] });
  it('activates at turn start, consumes the token, runs 3 turns', () => {
    const r = play(ready(), activate);
    expect(r.state.privacy).toEqual({ seat: 0, turnsLeft: 3, exposed: false });
    expect(getPlayer(r.state, 0).hasToken).toBe(false);
    expect(has(r.events, 'privacyActivated')).toBe(true);
  });
  it('needs a token', () => {
    expect(reduce(make({ players: 2, coins: { 0: [5] } }), activate).ok).toBe(false);
  });
  it('needs at least one coin out', () => {
    expect(reduce(make({ players: 2, tokens: [0] }), activate).ok).toBe(false);
  });
  it('coins already home or in base do not count as out', () => {
    const s = make({ players: 2, coins: { 0: [56, -1, -1, -1] }, tokens: [0] });
    expect(reduce(s, activate).ok).toBe(false);
  });
  it('a coin in the home column counts as out', () => {
    expect(reduce(make({ players: 2, coins: { 0: [53] }, tokens: [0] }), activate).ok).toBe(true);
  });
  it('is not allowed after rolling (even on an extra roll)', () => {
    const s = make({ players: 2, coins: { 0: [5] }, tokens: [0] });
    const afterSix = play(s, roll(6), move(0)).state; // extra roll, rollsThisTurn = 1
    expect(reduce(afterSix, activate).ok).toBe(false);
    expect(reduce(play(s, roll(3)).state, activate).ok).toBe(false);
  });
  it('only one player may be hidden at a time; the token is kept', () => {
    const s = make({
      players: 2,
      coins: { 0: [5], 2: [5] },
      tokens: [0],
      privacy: hiddenPrivacy(2),
    });
    expect(reduce(s, activate).ok).toBe(false);
    expect(getPlayer(s, 0).hasToken).toBe(true);
  });
  it('cannot activate twice', () => {
    const s = play(make({ players: 2, coins: { 0: [5] }, tokens: [0] }), activate).state;
    expect(reduce(s, activate).ok).toBe(false);
  });
});

describe('duration', () => {
  it('lasts 3 of the hidden player\'s own turns, including the activation turn', () => {
    let s = make({ players: 2, coins: { 0: [5] }, tokens: [0] });
    s = play(s, activate, roll(1), move(0)).state; // turn 1 ends
    expect(s.privacy?.turnsLeft).toBe(2);
    s = play(s, roll(1)).state; // seat 2 passes
    s = play(s, roll(1), move(0)).state; // turn 2 ends
    expect(s.privacy?.turnsLeft).toBe(1);
    s = play(s, roll(1)).state;
    expect(isHidden(s, 0)).toBe(true);
    const last = play(s, roll(1), move(0)); // turn 3 ends
    expect(last.state.privacy).toBeNull();
    expect(last.events).toContainEqual({ type: 'privacyEnded', seat: 0, reason: 'expired' });
  });
  it('extra rolls from sixes belong to the same turn', () => {
    let s = make({ players: 2, coins: { 0: [5] }, tokens: [0] });
    s = play(s, activate, roll(6), move(0), roll(6), move(0), roll(1), move(0)).state;
    expect(s.privacy?.turnsLeft).toBe(2);
  });
  it('is still hidden during other players\' turns', () => {
    const s = play(make({ players: 2, coins: { 0: [5] }, tokens: [0] }), activate, roll(1), move(0)).state;
    expect(currentPlayer(s).seat).toBe(2);
    expect(isHidden(s, 0)).toBe(true);
  });
});

describe('cancel', () => {
  const hidden = () => make({ players: 2, coins: { 0: [5] }, privacy: hiddenPrivacy(0) });
  it('ends privacy and does not refund the token', () => {
    const r = play(hidden(), cancel);
    expect(r.state.privacy).toBeNull();
    expect(getPlayer(r.state, 0).hasToken).toBe(false);
    expect(r.events).toContainEqual({ type: 'privacyEnded', seat: 0, reason: 'cancelled' });
  });
  it('is available between the roll and the move', () => {
    const r = play(hidden(), roll(3), cancel, move(0));
    expect(getPlayer(r.state, 0).coins[0]).toBe(8);
    expect(r.state.privacy).toBeNull();
  });
  it('is available while exposed after a kill', () => {
    const s = make({ players: 2, coins: { 0: [5] }, privacy: hiddenPrivacy(0, 2, true) });
    expect(reduce(s, cancel).ok).toBe(true);
  });
  it('nothing to cancel for a player who is not hidden', () => {
    expect(reduce(make({ players: 2, coins: { 0: [5] } }), cancel).ok).toBe(false);
    const other = make({ players: 2, coins: { 2: [5] }, privacy: hiddenPrivacy(0), turn: 2 });
    expect(reduce(other, cancel).ok).toBe(false);
  });
});

describe('opponents landing on hidden coins', () => {
  it('kills the hidden coin; privacy continues if coins remain on the track', () => {
    const s = make({
      players: 2,
      coins: { 0: [10, 20], 2: [34] }, // seat2 progress 34 = square 8; roll 2 -> square 10
      privacy: hiddenPrivacy(0),
      turn: 2,
    });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 0).coins).toEqual([-1, 20, -1, -1]);
    expect(r.state.privacy?.seat).toBe(0);
    expect(getPlayer(r.state, 2).hasToken).toBe(true);
  });
  it('kills both coins of a hidden stack', () => {
    const s = make({
      players: 2,
      coins: { 0: [10, 10, 20], 2: [34] },
      privacy: hiddenPrivacy(0),
      turn: 2,
    });
    const r = play(s, roll(2), move(0));
    expect(getPlayer(r.state, 0).coins).toEqual([-1, -1, 20, -1]);
    expect(r.events.filter((e) => e.type === 'killed')).toHaveLength(2);
  });
  it('ends privacy when the last coin on the track dies', () => {
    const s = make({
      players: 2,
      coins: { 0: [10], 2: [34] },
      privacy: hiddenPrivacy(0),
      turn: 2,
    });
    const r = play(s, roll(2), move(0));
    expect(r.state.privacy).toBeNull();
    expect(r.events).toContainEqual({ type: 'privacyEnded', seat: 0, reason: 'noCoins' });
  });
  it('a hidden coin on a safe square stays hidden and unharmed', () => {
    // seat0 at square 8 (safe). seat2 progress 30 = square 4, roll 4 -> square 8.
    const s = make({
      players: 2,
      coins: { 0: [8], 2: [30] },
      privacy: hiddenPrivacy(0),
      turn: 2,
    });
    const r = play(s, roll(4), move(0));
    expect(getPlayer(r.state, 0).coins[0]).toBe(8);
    expect(has(r.events, 'killed')).toBe(false);
    expect(isHidden(r.state, 0)).toBe(true);
    expect(visibleStateFor(r.state, null).players[0]!.coins[0]).toBe('hidden');
  });
});

describe('hidden player kills', () => {
  const setup = () =>
    make({ players: 2, coins: { 0: [4], 2: [32, 10] }, privacy: hiddenPrivacy(0) });
  it('is exposed until their next turn, then re-hides with the clock still running', () => {
    let r = play(setup(), roll(2), move(0));
    expect(has(r.events, 'privacyExposed')).toBe(true);
    expect(r.state.privacy).toEqual({ seat: 0, turnsLeft: 2, exposed: true });
    expect(isHidden(r.state, 0)).toBe(false);
    expect(visibleStateFor(r.state, null).players[0]!.coins[0]).toBe(6);

    r = play(r.state, roll(1), move(1)); // seat 2's turn; seat 0 still visible
    expect(has(r.events, 'privacyRehidden')).toBe(true);
    expect(r.state.privacy).toEqual({ seat: 0, turnsLeft: 2, exposed: false });
    expect(visibleStateFor(r.state, null).players[0]!.coins[0]).toBe('hidden');
  });
  it('earns no token but still ends privacy at no coins', () => {
    const s = make({ players: 2, coins: { 0: [54], 2: [10] }, privacy: hiddenPrivacy(0) });
    const r = play(s, roll(2), move(0));
    expect(r.state.privacy).toBeNull();
    expect(r.events).toContainEqual({ type: 'privacyEnded', seat: 0, reason: 'noCoins' });
  });
});

describe('information leaks', () => {
  const hiddenGame = () =>
    make({ players: 2, coins: { 0: [5, 20, 56], 2: [10] }, privacy: hiddenPrivacy(0) });

  it('masks hidden coins on the track for observers but not base/home', () => {
    const v = visibleStateFor(hiddenGame(), null).players[0]!;
    expect(v.coins).toEqual(['hidden', 'hidden', 56, -1]);
  });
  it('masks them for other seats as well; the owner sees everything', () => {
    expect(visibleStateFor(hiddenGame(), 2).players[0]!.coins[0]).toBe('hidden');
    expect(visibleStateFor(hiddenGame(), 0).players[0]!.coins).toEqual([5, 20, 56, -1]);
  });
  it('never exposes the full state JSON of the hidden player to observers', () => {
    const json = JSON.stringify(visibleStateFor(hiddenGame(), null).players[0]);
    expect(json).not.toContain('"coins":[5');
    expect(json).not.toContain('20');
  });
  it('gives observers no legal moves, and only the mover when it is their turn', () => {
    const s = play(hiddenGame(), roll(3)).state; // seat0 to move
    expect(visibleStateFor(s, null).legalMoves).toEqual([]);
    expect(visibleStateFor(s, 2).legalMoves).toEqual([]);
    expect(visibleStateFor(s, 0).legalMoves).toEqual([0, 1]);
  });
  it('redacts a concealed move down to hiddenMove for observers', () => {
    const { events } = play(hiddenGame(), roll(3), move(1));
    const seen = visibleEventsFor(events, null);
    expect(seen).toContainEqual({ type: 'hiddenMove', seat: 0 });
    expect(seen.some((e) => e.type === 'moved')).toBe(false);
    const json = JSON.stringify(seen);
    expect(json).not.toContain('path');
    expect(json).not.toContain('"from"');
    expect(json).not.toContain('"to"');
  });
  it('the owner still sees the full move event', () => {
    const { events } = play(hiddenGame(), roll(3), move(1));
    expect(visibleEventsFor(events, 0).some((e) => e.type === 'moved')).toBe(true);
  });
  it('redacts a concealed "no legal move" the same way', () => {
    const s = make({ players: 2, coins: { 0: [55, 56, 56, 56] }, privacy: hiddenPrivacy(0) });
    const { events } = play(s, roll(3));
    expect(events.some((e) => e.type === 'noMoves')).toBe(true);
    const seen = visibleEventsFor(events, null);
    expect(seen.some((e) => e.type === 'noMoves')).toBe(false);
    expect(seen).toContainEqual({ type: 'hiddenMove', seat: 0 });
  });
  it('visible moves of non-hidden players are not redacted', () => {
    const s = make({ players: 2, coins: { 0: [5] } });
    const { events } = play(s, roll(3), move(0));
    expect(visibleEventsFor(events, null).some((e) => e.type === 'moved')).toBe(true);
  });
  it('a hidden player\'s kill is public (square and victim), and so is the exposure', () => {
    const s = make({ players: 2, coins: { 0: [4], 2: [32] }, privacy: hiddenPrivacy(0) });
    const seen = visibleEventsFor(play(s, roll(2), move(0)).events, null);
    expect(seen.some((e) => e.type === 'killed')).toBe(true);
    expect(seen.some((e) => e.type === 'privacyExposed')).toBe(true);
    expect(seen.some((e) => e.type === 'moved')).toBe(false);
  });
});

describe('view flags', () => {
  it('canActivate / canCancel mirror the engine guards', () => {
    const s = make({ players: 2, coins: { 0: [5] }, tokens: [0] });
    expect(visibleStateFor(s, null).canActivate).toBe(true);
    expect(visibleStateFor(s, null).canCancel).toBe(false);
    const h = play(s, activate).state;
    expect(visibleStateFor(h, null).canActivate).toBe(false);
    expect(visibleStateFor(h, null).canCancel).toBe(true);
    const other = play(h, roll(1), move(0)).state; // seat 2's turn, seat 0 still hidden
    expect(visibleStateFor(other, null).canCancel).toBe(false);
    expect(visibleStateFor(other, null).privacy).not.toBeNull();
  });
});
