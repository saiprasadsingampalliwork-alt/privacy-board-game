import { describe, expect, it } from 'vitest';
import { RING6, type Seat } from '../engine';
import { ringCoinPoint, ringSize, ringSquarePoint, turn } from './ringGeometry';
import { RING_COLS, RING_HOME, RING_ROWS, RING_YARD_SIZE } from './ringLayout';

const SEATS = [...RING6.order] as Seat[];

describe('ring pawn positions', () => {
  it('every seat walks its own path: start, track, home run, finish', () => {
    for (const seat of SEATS) {
      const pos = RING6.order.indexOf(seat);
      expect(ringCoinPoint(seat, 0, 0)).toEqual(ringSquarePoint(pos * 13));
      expect(ringCoinPoint(seat, RING6.lastTrack, 0)).toEqual(ringSquarePoint((pos * 13 + 76) % 78));
      RING_HOME[pos]!.forEach((cell, i) => {
        if (i < 3) expect(ringCoinPoint(seat, RING6.lastTrack + 1 + i, 0)).toEqual([cell[0] + 0.5, cell[1] + 0.5]);
      });
      // up to four finished pawns share the finish square without sitting on top of each other
      const fin = [0, 1, 2, 3].map((c) => ringCoinPoint(seat, RING6.finished, c).join(','));
      expect(new Set(fin).size).toBe(4);
    }
  });
  it('keeps yard coins inside the seat\'s own yard', () => {
    for (const seat of SEATS) {
      for (let c = 0; c < 4; c++) {
        const [x, y] = ringCoinPoint(seat, -1, c);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(RING_COLS);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(RING_ROWS);
      }
    }
    expect(RING_YARD_SIZE).toBe(4);
  });
  it('turns the board a quarter for phones without losing or merging any square', () => {
    expect(ringSize(false)).toEqual([22, 11]);
    expect(ringSize(true)).toEqual([11, 22]);
    const seen = new Set<string>();
    for (let c = 0; c < RING_COLS; c++) for (let r = 0; r < RING_ROWS; r++) {
      const [x, y] = turn([c + 0.5, r + 0.5], true);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(11);
      expect(y).toBeLessThan(22);
      seen.add(`${x},${y}`);
    }
    expect(seen.size).toBe(RING_COLS * RING_ROWS);
    expect(turn([3.5, 4.5], false)).toEqual([3.5, 4.5]);
  });
});
