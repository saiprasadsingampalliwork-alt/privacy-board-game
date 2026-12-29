import { BASE, type BoardId, COINS_PER_PLAYER, FINISHED, type Seat } from './types';

/**
 * A board, described only by the numbers the rules need. Geometry (where squares are drawn) lives in the UI.
 *
 * The loop has `order.length * spacing` squares. Seat `order[k]` starts on square `k * spacing`. A coin
 * moves clockwise: progress p is on square (start + p) mod loop for p in 0..lastTrack (= loop - 2, so the
 * square just before its own start is never used by its own coins), then `homeLength` private home
 * squares, then finished. Safe squares are every start and the star 8 squares after it, so each seat sees
 * the same pattern relative to its own start.
 */
export interface BoardSpec {
  id: BoardId;
  /** Seats around the board, clockwise. Turn order follows this order. */
  order: readonly Seat[];
  trackLength: number;
  spacing: number;
  homeLength: number;
  lastTrack: number;
  finished: number;
  safe: ReadonlySet<number>;
}

function makeSpec(id: BoardId, order: readonly Seat[], spacing: number, homeLength: number): BoardSpec {
  const trackLength = order.length * spacing;
  const safe = new Set<number>();
  for (let k = 0; k < order.length; k++) {
    safe.add(k * spacing);
    safe.add(k * spacing + 8);
  }
  const lastTrack = trackLength - 2;
  return { id, order, trackLength, spacing, homeLength, lastTrack, finished: lastTrack + homeLength + 1, safe };
}

/** The original board: 4 corners, 52 squares, 5 home squares. Used for 2–4 players. Unchanged. */
export const CROSS4 = makeSpec('cross4', [0, 1, 2, 3], 13, 5);
/** The 6-player ring: 78 squares (13 per seat, as on the 4-player board), 3 home squares then a finish square. */
export const RING6 = makeSpec('ring6', [0, 1, 4, 2, 3, 5], 13, 3);

export const BOARDS: Record<BoardId, BoardSpec> = { cross4: CROSS4, ring6: RING6 };
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export function boardForPlayers(playerCount: number): BoardSpec {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error('Ludo supports 2–6 players');
  }
  return playerCount <= 4 ? CROSS4 : RING6;
}

/** Index of a seat around the board (0 = first seat clockwise). */
export const positionOf = (spec: BoardSpec, seat: Seat): number => spec.order.indexOf(seat);

/** Absolute index of a seat's start square on the given board. */
export const startOn = (spec: BoardSpec, seat: Seat): number => positionOf(spec, seat) * spec.spacing;

/** Absolute square (0..trackLength-1) of a coin on the shared track, or null if in base / home / finished. */
export function squareOn(spec: BoardSpec, seat: Seat, progress: number): number | null {
  if (progress < 0 || progress > spec.lastTrack) return null;
  return (startOn(spec, seat) + progress) % spec.trackLength;
}

export const isSafeOn = (spec: BoardSpec, square: number): boolean => spec.safe.has(square);

/** Out of base and not yet home: what "on the track" means for privacy. */
export const isOnTrackOn = (spec: BoardSpec, progress: number): boolean => progress > BASE && progress < spec.finished;

export const allHomeOn = (spec: BoardSpec, coins: readonly number[]): boolean =>
  coins.length === COINS_PER_PLAYER && coins.every((c) => c === spec.finished);

/** Seats used for a given player count, in turn order. 5 and 7 player games leave the last seat empty. */
export function seatsFor(playerCount: number): Seat[] {
  switch (playerCount) {
    case 2:
      return [0, 2];
    case 3:
      return [0, 1, 2];
    case 4:
      return [0, 1, 2, 3];
    case 5:
      return RING6.order.slice(0, 5) as Seat[];
    case 6:
      return [...RING6.order];
    default:
      throw new Error('Ludo supports 2–6 players');
  }
}

// ---- 4-player board shortcuts (the original API, unchanged) ----

export const TRACK_LENGTH = CROSS4.trackLength;
export const SEAT_SPACING = CROSS4.spacing;
export const startSquare = (seat: Seat): number => startOn(CROSS4, seat);
export const trackSquare = (seat: Seat, progress: number): number | null => squareOn(CROSS4, seat, progress);
export const isSafeSquare = (square: number): boolean => isSafeOn(CROSS4, square);
export const SAFE_SQUARES: readonly number[] = [...CROSS4.safe].sort((a, b) => a - b);
/** A coin is "on the track" for privacy purposes if it is out of base and not yet home (4-player board). */
export const isOnBoard = (progress: number): boolean => isOnTrackOn(CROSS4, progress);
export const allHome = (coins: readonly number[]): boolean => coins.length === COINS_PER_PLAYER && coins.every((c) => c === FINISHED);
