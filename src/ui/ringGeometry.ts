import { RING6, type Seat } from '../engine';
import type { Pt } from './geometry';
import { RING_ARMS, RING_COLS, RING_HOME, RING_LOOP, RING_ROWS } from './ringLayout';

/** The ring board is drawn 22 wide by 11 tall. On a phone it is turned a quarter to stand 11 wide by 22 tall. */
export const ringSize = (portrait: boolean): Pt => (portrait ? [RING_ROWS, RING_COLS] : [RING_COLS, RING_ROWS]);

/** Turn a point in the wide layout into the point where it is drawn. Pawns are never turned, only moved. */
export const turn = (p: Pt, portrait: boolean): Pt => (portrait ? [RING_ROWS - p[1], p[0]] : p);

export const ringPosition = (seat: Seat): number => RING6.order.indexOf(seat);

/** Slots in a 4x4 yard for up to 4 coins (the middle 2x2). */
const YARD_SLOTS: readonly Pt[] = [[1.5, 1.5], [2.5, 1.5], [1.5, 2.5], [2.5, 2.5]];

/** Where a coin sits in the wide layout, in cell units (centre of its cell or yard slot). */
export function ringCoinPoint(seat: Seat, progress: number, coin: number): Pt {
  const pos = ringPosition(seat);
  if (progress < 0) {
    const y = RING_ARMS[pos]!.yard;
    const s = YARD_SLOTS[coin]!;
    return [y[0] + s[0], y[1] + s[1]];
  }
  if (progress <= RING6.lastTrack) {
    const c = RING_LOOP[(pos * RING6.spacing + progress) % RING6.trackLength]!;
    return [c[0] + 0.5, c[1] + 0.5];
  }
  const cell = RING_HOME[pos]![progress - RING6.lastTrack - 1]!;
  if (progress === RING6.finished) {
    // up to four finished pawns share the finish square
    return [cell[0] + 0.5 + ((coin % 2) - 0.5) * 0.4, cell[1] + 0.5 + (Math.floor(coin / 2) - 0.5) * 0.4];
  }
  return [cell[0] + 0.5, cell[1] + 0.5];
}

/** Centre of a loop square, in the wide layout. */
export function ringSquarePoint(square: number): Pt {
  const c = RING_LOOP[square]!;
  return [c[0] + 0.5, c[1] + 0.5];
}
