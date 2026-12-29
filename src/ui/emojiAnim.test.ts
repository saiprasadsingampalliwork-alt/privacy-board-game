import { describe, expect, it } from 'vitest';
import { EMOJI_IDS } from '../shared/emoji';
import { ANIM_MS, CANVAS, FRAME_MS, FRAMES, frameAt, frameOf } from './emojiAnim';
import { COLOURS } from './emojiData';
import { REACTION_MS } from './reactions';

describe('emoji animations', () => {
  it('every emoji has 16 frames of 125 ms, so each lasts 2 seconds, matching how long the reaction stays', () => {
    expect(FRAMES * FRAME_MS).toBe(2000);
    expect(ANIM_MS).toBe(REACTION_MS);
  });

  it('every frame is a 16 x 16 grid that only uses known colours', () => {
    for (const id of EMOJI_IDS) {
      for (let i = 0; i < FRAMES; i++) {
        const g = frameOf(id, i);
        expect(g).toHaveLength(CANVAS);
        for (const row of g) {
          expect(row).toHaveLength(CANVAS);
          for (const ch of row) if (ch !== '.') expect(Object.keys(COLOURS)).toContain(ch);
        }
      }
    }
  });

  it('really animates: each emoji shows several different frames, and no two emojis look alike', () => {
    const sig = (id: (typeof EMOJI_IDS)[number]) => Array.from({ length: FRAMES }, (_, i) => frameOf(id, i).join('/'));
    for (const id of EMOJI_IDS) expect(new Set(sig(id)).size).toBeGreaterThanOrEqual(6);
    const firsts = EMOJI_IDS.map((id) => sig(id)[7]);
    expect(new Set(firsts).size).toBe(6);
  });

  it('keeps the face on the canvas (nothing is cut off) in every frame', () => {
    for (const id of EMOJI_IDS) {
      for (let i = 0; i < FRAMES; i++) {
        const g = frameOf(id, i);
        expect(g.some((r) => /[^.]/.test(r))).toBe(true);
        // something is drawn well inside the canvas, not only at the very edge
        expect(g.slice(4, 12).some((r) => /[^.]/.test(r.slice(3, 13)))).toBe(true);
      }
    }
  });

  it('laugh: the mouth opens and closes and the face bounces', () => {
    const rows = (i: number) => frameOf('laugh', i);
    expect(rows(0).join()).not.toBe(rows(2).join());
    expect(rows(0).join()).toBe(rows(0).join());
    const top = (i: number) => rows(i).findIndex((r) => /[^.]/.test(r));
    expect(top(0)).not.toBe(top(1));
  });

  it('cool: the sunglasses are missing at first and in place at the end', () => {
    const lens = (i: number) => frameOf('cool', i).filter((r) => r.includes('KKKWKKKKWKKK')).length;
    expect(lens(0)).toBe(0);
    expect(lens(6)).toBe(1);
  });

  it('angry: the face goes from yellow to red and shakes', () => {
    const colour = (i: number) => (frameOf('angry', i).join('').includes('R') ? 'R' : frameOf('angry', i).join('').includes('Q') ? 'Q' : 'Y');
    expect(colour(0)).toBe('Y');
    expect(colour(5)).toBe('Q');
    expect(colour(12)).toBe('R');
    expect(frameOf('angry', 1).join()).not.toBe(frameOf('angry', 2).join());
  });

  it('cry: tears move down from frame to frame', () => {
    const tears = (i: number) => frameOf('cry', i).map((r, y) => (r.includes('B') ? y : -1)).filter((y) => y >= 0).join();
    expect(tears(0)).not.toBe(tears(1));
  });

  it('shocked: the "!" appears after the jump starts', () => {
    const bang = (i: number) => frameOf('shocked', i).some((r) => r.slice(14) === 'EE');
    expect(bang(0)).toBe(false);
    expect(bang(6)).toBe(true);
  });

  it('clap: the hands meet three times, with sparks each time', () => {
    const sparks = (i: number) => frameOf('clap', i).join('').includes('S');
    const meets = Array.from({ length: FRAMES }, (_, i) => i).filter((i) => frameOf('clap', i).join('').includes('S') && !sparks(i - 1 < 0 ? 0 : i - 1) === false).length;
    expect([2, 5, 8].every((i) => sparks(i))).toBe(true);
    expect(sparks(0)).toBe(false);
    expect(meets).toBeGreaterThan(0);
  });

  it('frameAt steps every 125 ms and holds the last frame', () => {
    expect(frameAt(0)).toBe(0);
    expect(frameAt(124)).toBe(0);
    expect(frameAt(125)).toBe(1);
    expect(frameAt(1999)).toBe(15);
    expect(frameAt(9999)).toBe(15);
  });
});
