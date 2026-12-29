import { describe, expect, it } from 'vitest';
import { visibleEventsFor } from '../engine';
import { hiddenPrivacy, make, move, play, roll } from '../engine/testUtils';
import { planFrame, retrace } from './plan';

describe('retrace', () => {
  it('goes back one square at a time, through the home column', () => {
    expect(retrace(22, 16)).toEqual([21, 20, 19, 18, 17, 16]);
    expect(retrace(54, 49)).toEqual([53, 52, 51, 50, 49]);
  });
  it('hops a brought-out pawn straight to its yard, and a killed pawn from its yard to the capture square', () => {
    expect(retrace(0, -1)).toEqual([-1]);
    expect(retrace(-1, 36)).toEqual([36]);
  });
});

describe('the undo animation', () => {
  const frame = (coins: number[], viewer: 0 | 2 | null, reduced = false) => {
    const events = play(make({ players: 2, coins: { 0: coins, 2: [30] } }), roll(6), move(0), roll(6), move(0), roll(6)).events;
    return planFrame(visibleEventsFor(events, viewer), reduced);
  };
  const revert = (p: ReturnType<typeof frame>) => {
    const s = p.steps.find((x) => x.kind === 'revert');
    if (!s || s.kind !== 'revert') throw new Error('no revert step');
    return s;
  };

  it('retraces in reverse order and lasts at most 1.5 seconds however far the pawns went', () => {
    for (const start of [2, 20, 40]) {
      const s = revert(frame([start], 0));
      expect(s.moves.map((m) => m.path.length)).toEqual([6, 6]);
      expect(s.moves[0]!.path).toEqual([start + 11, start + 10, start + 9, start + 8, start + 7, start + 6]);
      expect(s.ms).toBeLessThanOrEqual(1500);
      const hops = s.moves.reduce((n, m) => n + m.path.length, 0);
      expect(hops * s.msPerHop).toBeLessThanOrEqual(s.ms);
    }
  });

  it('stays within the time even when many hops are undone', () => {
    const s = revert(frame([1], 0));
    expect(s.moves.reduce((n, m) => n + m.path.length, 0) * s.msPerHop).toBeLessThan(1500);
  });

  it('plays instantly with reduced motion', () => {
    const s = revert(frame([10], 0, true));
    expect(s.msPerHop).toBe(0);
    expect(s.ms).toBeLessThanOrEqual(200);
  });

  it('is identical for observers whatever a hidden pawn did: same length, no hidden path in it', () => {
    const plans = [10, 30].map((start) => {
      const events = play(
        make({ players: 2, coins: { 0: [start, 5], 2: [20] }, privacy: hiddenPrivacy(0) }),
        roll(6), move(0), roll(6), move(0), roll(6),
      ).events;
      return JSON.stringify(planFrame(visibleEventsFor(events, 2), false).steps.filter((s) => s.kind === 'revert'));
    });
    expect(plans[0]).toBe(plans[1]);
    expect(JSON.parse(plans[0]!)[0].moves).toEqual([]);
    expect(JSON.parse(plans[0]!)[0].ms).toBe(1400);
  });
});
