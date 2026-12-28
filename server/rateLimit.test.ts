import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rateLimit';

describe('RateLimiter', () => {
  it('blocks after the limit and frees up as the window slides', () => {
    let now = 0;
    const l = new RateLimiter(3, 1000, () => now);
    for (let i = 0; i < 3; i++) {
      expect(l.blockedFor('a')).toBe(0);
      l.hit('a');
      now += 100;
    }
    expect(l.blockedFor('a')).toBeGreaterThan(0);
    expect(l.blockedFor('b')).toBe(0); // other keys unaffected
    now = 1001; // first hit (t=0) has expired
    expect(l.blockedFor('a')).toBe(0);
  });
  it('reports how long to wait', () => {
    let now = 0;
    const l = new RateLimiter(1, 1000, () => now);
    l.hit('a');
    now = 400;
    expect(l.blockedFor('a')).toBe(600);
  });
  it('prunes idle keys', () => {
    let now = 0;
    const l = new RateLimiter(1, 10, () => now);
    l.hit('a');
    now = 100;
    l.prune();
    expect(l.blockedFor('a')).toBe(0);
  });
});
