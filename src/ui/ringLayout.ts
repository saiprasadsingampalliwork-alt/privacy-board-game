import { RING6 } from '../engine';

/**
 * Where the squares of the 6-player ring sit on the pixel grid (22 columns by 11 rows). Data only: the
 * screen for it comes in the next stage, and ringLayout.test.ts checks this layout against the rules
 * numbers in RING6, so the board that gets drawn is the board the engine plays.
 *
 * Three arms point up and three point down, all identical, three squares long. The loop runs along the
 * band between them (rows 4 and 6), and short caps at both ends of the band turn it round. Each seat's
 * yard is the 4x4 block on the departure side of its arm, directly beside its start square. Top row, left to
 * right: arm, yard, arm, yard, arm, yard. Bottom row: yard, arm, yard, arm, yard, arm. Every yard is flush
 * with the top or bottom edge, and the board is 22 wide by 11 tall.
 */
export type Cell = readonly [col: number, row: number];

export const RING_COLS = 22;
export const RING_ROWS = 11;

/** Left column of each arm (arms are 3 wide), by position clockwise: top left to right, then bottom right to left. */
const ARM_LEFT = [1, 8, 15, 18, 11, 4] as const;
const TOP = [0, 1, 2] as const;

export interface RingArm {
  /** Position around the board (index into RING6.order). */
  position: number;
  /** Which way the arm points. */
  up: boolean;
  /** Arrival lane column (coins travel outward on it), departure lane column, middle (home column) column. */
  arrCol: number;
  depCol: number;
  midCol: number;
  /** Row of the first arm square on the arrival side at the band, and of the tip. */
  baseRow: number;
  tipRow: number;
  /** Row of the start square (second from the tip on the departure lane). */
  startRow: number;
  /** Top-left cell of the seat's 4x4 yard. */
  yard: Cell;
}

export const RING_ARMS: readonly RingArm[] = ARM_LEFT.map((left, position): RingArm => {
  const up = (TOP as readonly number[]).includes(position);
  return up
    ? { position, up, arrCol: left, depCol: left + 2, midCol: left + 1, baseRow: 4, tipRow: 1, startRow: 2, yard: [left + 3, 0] }
    : { position, up, arrCol: left + 2, depCol: left, midCol: left + 1, baseRow: 6, tipRow: 9, startRow: 8, yard: [left - 4, 7] };
});

function buildLoop(): Cell[] {
  const loop: Cell[] = [];
  const push = (c: number, r: number) => loop.push([c, r]);
  for (let p = 0; p < 6; p++) {
    const a = RING_ARMS[p]!;
    const next = RING_ARMS[(p + 1) % 6]!;
    const dir = a.up ? 1 : -1; // down the lane towards the band is +1 row for a top arm, -1 for a bottom arm
    // start square, then down the departure lane to the band
    for (let r = a.startRow; r !== a.baseRow + dir; r += dir) push(a.depCol, r);
    // along the band to the next arm's arrival lane (the four squares between arms, or the end cap)
    if (p === 2) {
      // right end: along the top band under the last yard, then down the board's right-hand column
      for (let c = a.depCol + 1; c <= next.arrCol; c++) push(c, 4);
      push(next.arrCol, 5);
    } else if (p === 5) {
      // left end: along the bottom band above the last yard, then up the board's left-hand column
      for (let c = a.depCol - 1; c >= next.arrCol; c--) push(c, 6);
      push(next.arrCol, 5);
    } else {
      const east = a.up;
      for (let k = 1; k <= 4; k++) push(a.depCol + (east ? k : -k), a.baseRow);
    }
    // the next arm's arrival lane: base square, up/out to the tip, then the square beside the tip
    const nd = next.up ? -1 : 1; // outward direction
    for (let r = next.baseRow; r !== next.tipRow + nd; r += nd) push(next.arrCol, r);
    push(next.midCol, next.tipRow);
    push(next.depCol, next.tipRow);
  }
  // The walk above starts each arm at its start square but emits the previous arm's tail last, so rotate
  // it to begin at position 0's start.
  const first = loop.findIndex(([c, r]) => c === RING_ARMS[0]!.depCol && r === RING_ARMS[0]!.startRow);
  return [...loop.slice(first), ...loop.slice(0, first)];
}

/** The 78 loop squares in travel order; index i is the board square i of RING6, and index 13*p is position p's start. */
export const RING_LOOP: readonly Cell[] = buildLoop();

/** Each position's private run: 3 home squares (the first is beside the tip) then the finish square. */
export const RING_HOME: readonly (readonly Cell[])[] = RING_ARMS.map((a) => {
  const out: Cell[] = [];
  const dir = a.up ? 1 : -1;
  for (let k = 1; k <= RING6.homeLength; k++) out.push([a.midCol, a.tipRow + dir * k]);
  out.push([a.midCol, 5]); // the finish square, in the middle row
  return out;
});

export const RING_YARD_SIZE = 4;
