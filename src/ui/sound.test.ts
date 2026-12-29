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

describe('mute silences everything', () => {
  it('creates no sound while muted, cuts the master gain at once, and plays again when unmuted', () => {
    let voices = 0;
    const masters: number[] = [];
    const param = () => ({ value: 1, setValueAtTime: (v: number) => masters.push(v), exponentialRampToValueAtTime: () => {} });
    const node = (): Record<string, unknown> => ({ connect: () => node(), start: () => {}, stop: () => {}, frequency: param(), gain: param(), Q: {} });
    class FakeCtx {
      state = 'running';
      currentTime = 0;
      sampleRate = 8000;
      destination = {};
      resume() {}
      createGain() {
        return node();
      }
      createOscillator() {
        voices++;
        return node();
      }
      createBuffer() {
        return { getChannelData: () => new Float32Array(8000) };
      }
      createBufferSource() {
        voices++;
        return node();
      }
      createBiquadFilter() {
        return node();
      }
    }
    const g = globalThis as { AudioContext?: unknown };
    const prev = g.AudioContext;
    g.AudioContext = FakeCtx;
    try {
      sfx.setMuted(false);
      sfx.play('win');
      const audible = voices;
      expect(audible).toBeGreaterThan(0);
      sfx.setMuted(true);
      expect(masters.at(-1)).toBe(0); // anything still ringing is cut
      for (const c of ['dice', 'diceQuick', 'blip', 'hop', 'hidden', 'kill', 'smoke', 'token', 'noMove', 'void', 'win', 'turn'] as const) sfx.play(c);
      expect(voices).toBe(audible);
      sfx.setMuted(false);
      sfx.play('blip');
      expect(voices).toBeGreaterThan(audible);
    } finally {
      g.AudioContext = prev;
      sfx.setMuted(false);
    }
  });
});

describe('dice cue', () => {
  it('uses the long rattle with motion and the short one with reduced motion', () => {
    const { events } = play(make({ players: 2, coins: { 0: [5] } }), roll(3));
    const vis = visibleEventsFor(events, null);
    expect(cues(vis)[0]).toBe('dice');
    expect(cues(vis, true)[0]).toBe('diceQuick');
  });
});

describe('undoing a turn (third six) leaks nothing', () => {
  const undone = () =>
    play(make({ players: 2, coins: { 0: [10, 20], 2: [30] }, privacy: hiddenPrivacy(0) }), roll(6), move(0), roll(6), move(1), roll(6)).events;
  const tail = (events: ReturnType<typeof undone>, viewer: 0 | 2 | null, reduced = false) => {
    const e = visibleEventsFor(events, viewer).filter((x) => x.type === 'turnRolledBack' || x.type === 'sixVoided');
    return planFrame(e, reduced);
  };
  it('lasts the same time for the owner and for observers, and makes no extra sound', () => {
    for (const reduced of [false, true]) {
      const own = tail(undone(), 0, reduced);
      const obs = tail(undone(), 2, reduced);
      expect(own.steps.map((s) => s.kind)).toEqual(obs.steps.map((s) => s.kind));
      expect(own.steps.map(cueOf)).toEqual(obs.steps.map(cueOf));
      const ms = (p: typeof own) => p.steps.flatMap((s) => (s.kind === 'revert' ? [s.ms] : []));
      expect(ms(own)).toEqual(ms(obs));
    }
  });
  it('the observers step has no hidden coin in it', () => {
    const obs = tail(undone(), 2).steps.find((s) => s.kind === 'revert');
    expect(obs && obs.kind === 'revert' ? obs.moves : null).toEqual([]);
  });
});

describe('reaction sounds', () => {
  it('there is a cue for each of the six emojis', async () => {
    const { EMOJI_IDS } = await import('../shared/emoji');
    const src = (await import('node:fs')).readFileSync(new URL('./sound.ts', import.meta.url), 'utf8');
    for (const id of EMOJI_IDS) expect(src).toContain(`'emoji:${id}'`);
  });
});
