import { describe, expect, it } from 'vitest';
import { neededScroll } from './scrollToMovable';

const view = { top: 24, bottom: 600 };
describe('neededScroll', () => {
  it('does nothing when the pawns are already in view', () => {
    expect(neededScroll({ top: 100, bottom: 140 }, view)).toBe(0);
  });
  it('scrolls down just enough to bring pawns below the view into sight', () => {
    expect(neededScroll({ top: 700, bottom: 740 }, view)).toBe(140);
  });
  it('scrolls up when the pawns are above the view', () => {
    expect(neededScroll({ top: -300, bottom: -260 }, view)).toBe(-324);
  });
  it('shows the top of a group that is taller than the view', () => {
    expect(neededScroll({ top: 400, bottom: 1500 }, view)).toBe(376);
  });
  it('does nothing when there is no room at all', () => {
    expect(neededScroll({ top: 0, bottom: 10 }, { top: 24, bottom: 20 })).toBe(0);
  });
});
