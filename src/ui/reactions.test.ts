import { describe, expect, it } from 'vitest';
import { EMOJI_IDS } from '../shared/emoji';
import { pointVisible } from './reactions';

describe('pointVisible (is the sender\'s yard on screen?)', () => {
  it('is visible inside the window above the tray', () => {
    expect(pointVisible(100, 200, 800, 375, 700)).toBe(true);
  });
  it('is not visible above the window, below it, or under the sticky tray', () => {
    expect(pointVisible(100, -20, 800, 375, 700)).toBe(false);
    expect(pointVisible(100, 900, 800, 375, null)).toBe(false);
    expect(pointVisible(100, 750, 800, 375, 700)).toBe(false);
  });
});

describe('the six reactions', () => {
  it('are exactly laugh, cool, angry, cry, shocked and clap', () => {
    expect([...EMOJI_IDS]).toEqual(['laugh', 'cool', 'angry', 'cry', 'shocked', 'clap']);
  });
});
