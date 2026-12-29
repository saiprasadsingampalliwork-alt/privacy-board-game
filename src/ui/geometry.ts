import type { Seat } from '../engine';

/** Board is a 15×15 grid; coordinates are in cell units. */
export type Pt = readonly [number, number];

export { SEAT_NAMES } from '../shared/describe';
export const SEAT_COLORS = ['#7a1f2e', '#7d8a35', '#d19a2b', '#1d5468', '#6b3f8f', '#c2602a'] as const;

/** The 52 shared track cells (col,row), clockwise, index 0 = seat 0's start square. */
export const TRACK_CELLS: readonly Pt[] = [
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
  [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
  [7, 0], [8, 0],
  [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
  [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
  [14, 7], [14, 8],
  [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
  [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
  [7, 14], [6, 14],
  [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
  [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  [0, 7], [0, 6],
];

/** Home-column cells for progress 51..55 (progress 56 is the centre). */
export const HOME_COLUMN: Record<Seat, readonly Pt[]> = {
  0: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  1: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  2: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  3: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  // Seats 4 and 5 exist only on the 6-player ring, which has no screen yet (next stage).
  4: [],
  5: [],
};

const BASE_ORIGIN: Record<Seat, Pt> = { 0: [0, 0], 1: [9, 0], 2: [9, 9], 3: [0, 9], 4: [0, 0], 5: [0, 0] };
const BASE_SLOTS: readonly Pt[] = [[2, 2], [4, 2], [2, 4], [4, 4]];
const FINISH_DIR: Record<Seat, Pt> = { 0: [-1, 0], 1: [0, -1], 2: [1, 0], 3: [0, 1], 4: [0, 0], 5: [0, 0] };

export const cellCenter = ([c, r]: Pt): Pt => [c + 0.5, r + 0.5];

/** Where a coin is drawn, in cell units (centre of the cell / slot). */
export function coinPoint(seat: Seat, progress: number, coin: number): Pt {
  if (progress < 0) {
    const o = BASE_ORIGIN[seat];
    const s = BASE_SLOTS[coin]!;
    return [o[0] + s[0], o[1] + s[1]];
  }
  if (progress <= 50) return cellCenter(TRACK_CELLS[(seat * 13 + progress) % 52]!);
  if (progress <= 55) return cellCenter(HOME_COLUMN[seat][progress - 51]!);
  const d = FINISH_DIR[seat];
  const spread = (coin - 1.5) * 0.34;
  return [7.5 + d[0] * 0.8 + d[1] * spread, 7.5 + d[1] * 0.8 + d[0] * spread];
}

/** Track indices of the safe squares: starts and stars. */
export const STAR_INDICES = [8, 21, 34, 47] as const;
export const START_INDICES = [0, 13, 26, 39] as const;
