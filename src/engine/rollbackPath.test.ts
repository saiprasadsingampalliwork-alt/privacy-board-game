import { describe, expect, it } from 'vitest';
import { getPlayer, RING6, visibleEventsFor, type GameEvent, type Restore } from './index';
import { hiddenPrivacy, make, move, play, roll } from './testUtils';

const undo = (events: GameEvent[]): Restore[] => {
  const e = events.find((x) => x.type === 'turnRolledBack');
  if (!e || e.type !== 'turnRolledBack') throw new Error('no undo');
  return e.restores;
};
const steps = (r: Restore[]) => r.map((x) => `${x.seat}:${x.coin} ${x.from}>${x.to}`);

describe('third-six undo retraces each move, newest first (4-player board)', () => {
  it('undoes a coin that moved twice one move at a time', () => {
    const r = play(make({ players: 2, coins: { 0: [10] } }), roll(6), move(0), roll(6), move(0), roll(6));
    expect(steps(undo(r.events))).toEqual(['0:0 22>16', '0:0 16>10']);
    expect(getPlayer(r.state, 0).coins[0]).toBe(10);
  });

  it('sends a pawn brought out back to its yard, after the move it made from its start square', () => {
    const r = play(make({ players: 2 }), roll(6), move(0), roll(6), move(0), roll(6));
    expect(steps(undo(r.events))).toEqual(['0:0 6>0', '0:0 0>-1']);
  });

  it('retraces through the home column', () => {
    const r = play(make({ players: 2, coins: { 0: [40] } }), roll(6), move(0), roll(6), move(0), roll(6));
    expect(steps(undo(r.events))).toEqual(['0:0 52>46', '0:0 46>40']); // 52 is in the home column
    expect(getPlayer(r.state, 0).coins[0]).toBe(40);
  });

  it('undoes in reverse order: a later move first, then the killed pawn returns before the killer steps back', () => {
    // Red 4 -> 10 kills Yellow (progress 36, square 10); then Red's second coin 20 -> 26; then the third six.
    const r = play(make({ players: 2, coins: { 0: [4, 20], 2: [36] } }), roll(6), move(0), roll(6), move(1), roll(6));
    expect(steps(undo(r.events))).toEqual(['0:1 26>20', '2:0 -1>36', '0:0 10>4']);
    expect(getPlayer(r.state, 2).coins[0]).toBe(36);
  });

  it('every pawn ends exactly where it started, with each entry continuing from the last for that pawn', () => {
    const r = play(make({ players: 2, coins: { 0: [4, 20], 2: [36] } }), roll(6), move(0), roll(6), move(1), roll(6));
    const last = new Map<string, number>();
    for (const x of undo(r.events)) {
      const k = `${x.seat}:${x.coin}`;
      if (last.has(k)) expect(x.from).toBe(last.get(k));
      last.set(k, x.to);
    }
    expect(getPlayer(r.state, 0).coins).toEqual([4, 20, -1, -1]);
  });
});

describe('third-six undo on the 6-player ring', () => {
  it('retraces a coin that moved twice into the home run, and a pawn brought out', () => {
    const lastTrack = RING6.lastTrack; // 76: 72 -> 78 enters the home squares
    const a = play(make({ players: 6, coins: { 0: [66] } }), roll(6), move(0), roll(6), move(0), roll(6));
    expect(steps(undo(a.events))).toEqual(['0:0 78>72', '0:0 72>66']);
    expect(78).toBeGreaterThan(lastTrack);
    expect(getPlayer(a.state, 0).coins[0]).toBe(66);

    const b = play(make({ players: 6 }), roll(6), move(0), roll(6), move(0), roll(6));
    expect(steps(undo(b.events))).toEqual(['0:0 6>0', '0:0 0>-1']);
  });

  it('returns a killed pawn from its yard to where it was captured, before the killer steps back', () => {
    // Red (seat 0) progress 4 -> 10 lands on square 10; Violet (seat 4, start 26) progress 62 is on (26+62)%78 = 10.
    const r = play(make({ players: 6, coins: { 0: [4], 4: [62] } }), roll(6), move(0), roll(6), move(0), roll(6));
    expect(steps(undo(r.events))).toEqual(['0:0 16>10', '4:0 -1>62', '0:0 10>4']);
    expect(getPlayer(r.state, 4).coins[0]).toBe(62);
  });
});

describe('what other players are told about the undo', () => {
  it('hides every step of a hidden player\'s own pawns, however far they travelled', () => {
    for (const start of [10, 30]) {
      const r = play(
        make({ players: 2, coins: { 0: [start, 5], 2: [20] }, privacy: hiddenPrivacy(0) }),
        roll(6), move(0), roll(6), move(0), roll(6),
      );
      const obs = visibleEventsFor(r.events, 2).find((e) => e.type === 'turnRolledBack');
      const own = visibleEventsFor(r.events, 0).find((e) => e.type === 'turnRolledBack');
      expect(obs && obs.type === 'turnRolledBack' ? obs.restores : null).toEqual([]);
      expect(own && own.type === 'turnRolledBack' ? own.restores : null).toHaveLength(2);
    }
  });
});
