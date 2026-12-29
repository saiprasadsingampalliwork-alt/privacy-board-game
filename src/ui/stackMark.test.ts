import { describe, expect, it } from 'vitest';
import { stackedMovables } from './Board';

const d = (seat: 0 | 1, coin: number, x: number, progress = 5) => ({ seat, coin, pt: [x, 1] as [number, number], progress });

describe('stackedMovables', () => {
  it('groups the mover\'s movable pawns that share a square, so they get one outline and one arrow', () => {
    const g = stackedMovables([d(0, 0, 3), d(0, 1, 3), d(0, 2, 4)], 0, new Set([0, 1, 2]));
    expect(g).toHaveLength(1);
    expect(g[0]!.map((x) => x.coin)).toEqual([0, 1]);
  });
  it('ignores pawns that cannot move, other seats and yard pawns', () => {
    expect(stackedMovables([d(0, 0, 3), d(0, 1, 3)], 0, new Set([0]))).toEqual([]);
    expect(stackedMovables([d(0, 0, 3), d(1, 0, 3)], 0, new Set([0]))).toEqual([]);
    expect(stackedMovables([d(0, 0, 3, -1), d(0, 1, 3, -1)], 0, new Set([0, 1]))).toEqual([]);
  });
});
