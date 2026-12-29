import { describe, expect, it } from 'vitest';
import { visibleEventsFor } from '../engine';
import { activate, hiddenPrivacy, make, move, play, roll } from '../engine/testUtils';
import { cueOf, planFrame, type Step } from './plan';
import { sfx } from './sound';

const cues = (events: Parameters<typeof planFrame>[0], reduced = false) =>
  planFrame(events, reduced)
    .steps.map(cueOf)
    .filter((c): c is NonNullable<typeof c> => c !== null);
const noDice = (events: ReturnType<typeof visibleEventsFor>) => events.filter((e) => e.type !== 'rolled');

const hiddenGame = () => make({ players: 2, coins: { 0: [5, 20], 2: [10] }, privacy: hiddenPrivacy(0) });

describe('sound never reveals a hidden move', () => {
  it('every hidden move makes the same single cue, whatever the roll or coin', () => {
    const seen = new Set<string>();
    for (const [r, c] of [[3, 0], [5, 1], [1, 0], [6, 1]] as const) {
      const { events } = play(hiddenGame(), roll(r), move(c));
      seen.add(JSON.stringify(cues(noDice(visibleEventsFor(events, null)))));
    }
    expect([...seen]).toEqual(['["hidden"]']);
  });
  it('a hidden "no legal move" sounds exactly like a hidden move', () => {
    const moved = play(hiddenGame(), roll(3), move(0)).events;
    const stuck = play(make({ players: 2, coins: { 0: [55, 56, 56, 56] }, privacy: hiddenPrivacy(0) }), roll(3)).events;
    expect(cues(noDice(visibleEventsFor(moved, null)))).toEqual(cues(noDice(visibleEventsFor(stuck, null))));
  });
  it("the mover's own screen plays the same cue as the observers' screens", () => {
    const { events } = play(hiddenGame(), roll(3), move(0));
    expect(cues(visibleEventsFor(events, 0))).toEqual(cues(visibleEventsFor(events, null)));
  });
  it('holds with reduced motion too', () => {
    const { events } = play(hiddenGame(), roll(3), move(0));
    expect(cues(visibleEventsFor(events, 0), true)).toEqual(cues(visibleEventsFor(events, null), true));
  });
  it('a concealed hop is never audible: it is only ever part of the fixed beat', () => {
    const { events } = play(hiddenGame(), roll(3), move(0));
    const steps = planFrame(visibleEventsFor(events, 0), false).steps;
    expect(steps.some((s: Step) => s.kind === 'hop')).toBe(false);
  });
  it('a visible move ticks (hops) and does not use the hidden cue', () => {
    const { events } = play(make({ players: 2, coins: { 0: [5] } }), roll(3), move(0));
    const plan = planFrame(visibleEventsFor(events, null), false);
    expect(plan.steps.some((s) => s.kind === 'hop')).toBe(true);
    expect(cues(visibleEventsFor(events, null))).not.toContain('hidden');
  });
  it('kills are public, so they get the kill cue, even from a hidden player', () => {
    const s = make({ players: 2, coins: { 0: [5], 2: [35] }, privacy: hiddenPrivacy(0) });
    const { events } = play(s, roll(4), move(0));
    expect(cues(visibleEventsFor(events, null))).toContain('kill');
  });
  it('going private plays smoke once, over the public activation only', () => {
    const { events } = play(make({ players: 2, coins: { 0: [5] }, tokens: [0] }), activate);
    expect(cues(visibleEventsFor(events, null))).toEqual(['smoke']);
  });
});

describe('sound engine', () => {
  it('does nothing when there is no audio support, and can be muted', () => {
    expect(() => sfx.play('dice')).not.toThrow();
    sfx.setMuted(true);
    expect(sfx.getMuted()).toBe(true);
    expect(() => sfx.play('kill')).not.toThrow();
    sfx.setMuted(false);
    expect(sfx.getMuted()).toBe(false);
  });
});
