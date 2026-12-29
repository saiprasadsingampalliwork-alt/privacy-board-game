import { describe, expect, it } from 'vitest';
import { RING6, startOn } from '../engine';
import { RING_ARMS, RING_COLS, RING_HOME, RING_LOOP, RING_ROWS, RING_YARD_SIZE, type Cell } from './ringLayout';

const key = (c: Cell) => `${c[0]},${c[1]}`;
const near = (a: Cell, b: Cell) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
const T = RING6.trackLength;

describe('ring layout matches the ring rules', () => {
  it('is one closed loop of 78 distinct, orthogonally connected squares inside the board', () => {
    expect(RING_LOOP).toHaveLength(T);
    expect(new Set(RING_LOOP.map(key)).size).toBe(T);
    RING_LOOP.forEach((c, i) => {
      expect(near(c, RING_LOOP[(i + 1) % T]!), `square ${i} to ${(i + 1) % T}`).toBe(true);
      expect(c[0] >= 0 && c[0] < RING_COLS && c[1] >= 0 && c[1] < RING_ROWS).toBe(true);
    });
  });

  it('puts every start square exactly 13 squares after the previous one', () => {
    const starts = RING_ARMS.map((a) => RING_LOOP.findIndex((c) => c[0] === a.depCol && c[1] === a.startRow));
    expect(starts).toEqual([0, 13, 26, 39, 52, 65]);
    RING6.order.forEach((seat, p) => expect(startOn(RING6, seat)).toBe(starts[p]));
  });

  it('puts every seat\'s last track square on the tip of its own arm, two before its start', () => {
    RING_ARMS.forEach((a, p) => {
      const start = p * 13;
      const tip = RING_LOOP[(start - 2 + T) % T]!;
      expect(tip).toEqual([a.midCol, a.tipRow]);
      // the square beside the tip is never used by its own coins
      expect(RING_LOOP[(start - 1 + T) % T]).toEqual([a.depCol, a.tipRow]);
    });
  });

  it('gives every seat the same home run: 3 squares then a finish, connected, off the loop and unshared', () => {
    const loop = new Set(RING_LOOP.map(key));
    const seen = new Set<string>();
    RING_HOME.forEach((run, p) => {
      expect(run).toHaveLength(RING6.homeLength + 1);
      const tip: Cell = [RING_ARMS[p]!.midCol, RING_ARMS[p]!.tipRow];
      expect(near(tip, run[0]!)).toBe(true);
      run.forEach((c, i) => {
        if (i > 0) expect(near(run[i - 1]!, c)).toBe(true);
        expect(loop.has(key(c))).toBe(false);
        expect(seen.has(key(c))).toBe(false);
        seen.add(key(c));
      });
    });
  });

  it('shows every seat the same pattern: same landmarks at the same distances, same safe squares', () => {
    const at = (p: number, k: number) => RING_LOOP[(p * 13 + k) % T]!;
    RING_ARMS.forEach((a, p) => {
      const next = RING_ARMS[(p + 1) % 6]!;
      expect(at(p, 0)).toEqual([a.depCol, a.startRow]); // start
      expect(at(p, 2)).toEqual([a.depCol, a.baseRow]); // end of its departure lane, at the band
      expect(at(p, 7)).toEqual([next.arrCol, next.baseRow]); // next arm's arrival lane begins
      expect(at(p, 10)).toEqual([next.arrCol, next.tipRow]); // outer end of that lane
      expect(at(p, 11)).toEqual([next.midCol, next.tipRow]); // next arm's tip (its home entry)
      expect(at(p, 12)).toEqual([next.depCol, next.tipRow]); // the square beside it
    });
    const safeOffsets = (p: number) => [...RING6.safe].map((s) => (s - p * 13 + T) % T).sort((x, y) => x - y);
    for (let p = 1; p < 6; p++) expect(safeOffsets(p)).toEqual(safeOffsets(0));
    // the star 8 squares after a start is on the next arm's arrival lane, in every case
    RING_ARMS.forEach((_, p) => expect(at(p, 8)[0]).toBe(RING_ARMS[(p + 1) % 6]!.arrCol));
  });

  it('gives every seat a clear 4x4 yard, flush with the board edge, and its start square touches its own yard', () => {
    const blocked = new Set([...RING_LOOP.map(key), ...RING_HOME.flat().map(key)]);
    const taken = new Set<string>();
    RING_ARMS.forEach((a, p) => {
      const cells: Cell[] = [];
      for (let dc = 0; dc < RING_YARD_SIZE; dc++) for (let dr = 0; dr < RING_YARD_SIZE; dr++) cells.push([a.yard[0] + dc, a.yard[1] + dr]);
      for (const c of cells) {
        expect(c[0] >= 0 && c[0] < RING_COLS && c[1] >= 0 && c[1] < RING_ROWS).toBe(true);
        expect(blocked.has(key(c))).toBe(false);
        expect(taken.has(key(c))).toBe(false);
        taken.add(key(c));
      }
      // clean outline: every yard sits flush against the top edge (top arms) or the bottom edge (bottom arms)
      expect(a.up ? a.yard[1] : a.yard[1] + RING_YARD_SIZE).toBe(a.up ? 0 : RING_ROWS);
      // the seat's start square shares an edge with its own yard...
      const start = RING_LOOP[p * 13]!;
      expect(cells.some((y) => near(y, start)), `seat position ${p} start touches its yard`).toBe(true);
      // ...and with no other seat's yard
      RING_ARMS.forEach((o, q) => {
        if (q === p) return;
        for (let dc = 0; dc < RING_YARD_SIZE; dc++) for (let dr = 0; dr < RING_YARD_SIZE; dr++) {
          expect(near([o.yard[0] + dc, o.yard[1] + dr], start)).toBe(false);
        }
      });
    });
  });

  it('fills the board rectangle: the yards and arms reach the left, right, top and bottom edges', () => {
    const xs = [...RING_LOOP.map((c) => c[0]), ...RING_ARMS.flatMap((a) => [a.yard[0], a.yard[0] + RING_YARD_SIZE - 1])];
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(RING_COLS - 1);
    const ys = [...RING_LOOP.map((c) => c[1]), ...RING_ARMS.flatMap((a) => [a.yard[1], a.yard[1] + RING_YARD_SIZE - 1])];
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(RING_ROWS - 1);
  });

  it('the old 70-square layout was uneven (kept as a record of why it changed)', () => {
    // gaps between consecutive start squares in the first mockup: 10, 15, 10, 10, 15, 10
    const gaps = [10, 15, 10, 10, 15, 10];
    expect(gaps.reduce((a, b) => a + b)).toBe(70);
    expect(new Set(gaps).size).toBeGreaterThan(1);
  });
});
