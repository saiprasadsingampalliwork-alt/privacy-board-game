import { describe, expect, it } from 'vitest';
import { visibleEventsFor } from '../engine';
import { hiddenPrivacy, make, move, play, roll } from '../engine/testUtils';
import { planDuration, planFrame } from './plan';
import { eventViewer, hiddenSeatOf, makeView } from './useGame';

const hiddenGame = () =>
  make({ players: 2, coins: { 0: [5, 20], 2: [10] }, privacy: hiddenPrivacy(0) });

describe('animation plan for hidden moves', () => {
  it('is identical for different coins and different rolls', () => {
    const a = play(hiddenGame(), roll(3), move(0)).events;
    const b = play(hiddenGame(), roll(5), move(1)).events;
    const moveOnly = (ev: typeof a) => visibleEventsFor(ev, null).filter((e) => e.type === 'hiddenMove');
    const pa = planFrame(moveOnly(a), false);
    const pb = planFrame(moveOnly(b), false);
    expect(pa).toEqual(pb);
    expect(planDuration(pa)).toBe(planDuration(pb));
  });
  it('is identical for a hidden move and a hidden "no legal move"', () => {
    const moved = play(hiddenGame(), roll(3), move(0)).events;
    const stuck = play(
      make({ players: 2, coins: { 0: [55, 56, 56, 56] }, privacy: hiddenPrivacy(0) }),
      roll(3),
    ).events;
    const only = (ev: typeof moved) => visibleEventsFor(ev, null).filter((e) => e.type === 'hiddenMove');
    expect(planFrame(only(moved), false)).toEqual(planFrame(only(stuck), false));
    expect(planFrame(only(moved), true)).toEqual(planFrame(only(stuck), true));
  });
  it('carries no coin, path or square data', () => {
    const ev = visibleEventsFor(play(hiddenGame(), roll(3), move(1)).events, null);
    const json = JSON.stringify(planFrame(ev, false).steps.filter((s) => s.kind !== 'dice'));
    expect(json).not.toMatch(/"(coin|path|from|to|square)"/);
    expect(planFrame(ev, false).steps.some((s) => s.kind === 'hop')).toBe(false);
  });
  it('only the owner-filtered plan carries a hop, and it has the same notice and duration', () => {
    for (const [r, c] of [[3, 0], [5, 1], [1, 0]] as const) {
      const { events } = play(hiddenGame(), roll(r), move(c));
      const peeked = planFrame(visibleEventsFor(events, eventViewer(hiddenGame(), true)), false);
      const plain = planFrame(visibleEventsFor(events, eventViewer(hiddenGame(), false)), false);
      const beat = (p: typeof peeked) => p.steps.find((s) => s.kind === 'hiddenBeat');
      expect(beat(peeked)).toMatchObject({ kind: 'hiddenBeat', seat: 0, ms: beat(plain)!.kind === 'hiddenBeat' ? (beat(plain) as { ms: number }).ms : -1 });
      expect((beat(peeked) as { hop?: unknown }).hop).toBeDefined();
      expect((beat(plain) as { hop?: unknown }).hop).toBeUndefined();
      expect(planDuration(peeked)).toBe(planDuration(plain));
    }
  });
  it('the hop is squeezed into the fixed beat whatever the path length', () => {
    for (const r of [1, 2, 6]) {
      const { events } = play(make({ players: 2, coins: { 0: [5] }, privacy: hiddenPrivacy(0) }), roll(r), move(0));
      const p = planFrame(visibleEventsFor(events, 0), false);
      const b = p.steps.find((s) => s.kind === 'hiddenBeat');
      if (!b || b.kind !== 'hiddenBeat' || !b.hop) throw new Error('expected a hop');
      expect(b.hop.msPerHop * b.hop.path.length).toBeCloseTo(b.ms);
    }
  });
  it('an owner-filtered concealed "no legal move" equals the observer plan', () => {
    const s = make({ players: 2, coins: { 0: [55, 56, 56, 56] }, privacy: hiddenPrivacy(0) });
    const { events } = play(s, roll(3));
    expect(planFrame(visibleEventsFor(events, 0), false)).toEqual(planFrame(visibleEventsFor(events, null), false));
  });
  it('visible moves hop square by square', () => {
    const { events } = play(make({ players: 2, coins: { 0: [5] } }), roll(3), move(0));
    const hop = planFrame(visibleEventsFor(events, null), false).steps.find((s) => s.kind === 'hop');
    expect(hop && hop.kind === 'hop' && hop.path).toEqual([6, 7, 8]);
  });
  it('reduced motion removes hop and tumble time but keeps hidden timing uniform', () => {
    const { events } = play(make({ players: 2, coins: { 0: [5] } }), roll(3), move(0));
    const steps = planFrame(visibleEventsFor(events, null), true).steps;
    const hop = steps.find((s) => s.kind === 'hop');
    expect(hop && hop.kind === 'hop' && hop.msPerHop).toBe(0);
    const dice = steps.find((s) => s.kind === 'dice');
    expect(dice && dice.kind === 'dice' && dice.tumble).toBe(false);
  });
});

describe('peeking and highlights', () => {
  it("peeking on an opponent's turn keeps the current player's move highlights", () => {
    // seat 0 hidden, seat 2 to move with a roll pending
    const s = play(
      make({ players: 2, coins: { 0: [5], 2: [10] }, privacy: hiddenPrivacy(0), turn: 2 }),
      roll(3),
    ).state;
    expect(makeView(s, false).legalMoves).toEqual([0]);
    expect(makeView(s, true).legalMoves).toEqual([0]);
    expect(makeView(s, true).players[0]!.coins[0]).toBe(5); // peeker sees own coin
    expect(makeView(s, false).players[0]!.coins[0]).toBe('hidden');
  });
  it('a hidden current player gets highlights only while peeking', () => {
    const s = play(hiddenGame(), roll(3)).state;
    expect(makeView(s, false).legalMoves).toEqual([]);
    expect(makeView(s, true).legalMoves).toEqual([0, 1]);
  });
  it('a visible player gets highlights and hidden coins stay masked', () => {
    const s = play(
      make({ players: 2, coins: { 0: [5], 2: [10] }, privacy: hiddenPrivacy(0), turn: 2 }),
      roll(3),
    ).state;
    expect(hiddenSeatOf(s)).toBe(0);
    expect(JSON.stringify(makeView(s, false))).not.toContain('"coins":[5');
  });
});
