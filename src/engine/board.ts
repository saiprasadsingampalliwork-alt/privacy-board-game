import { BASE, COINS_PER_PLAYER, FINISHED, LAST_TRACK, type Seat } from './types';

export const TRACK_LENGTH = 52;
export const SEAT_SPACING = 13;

/** Absolute index of a seat's start square. */
export const startSquare = (seat: Seat): number => seat * SEAT_SPACING;

/** Absolute index (0..51) of a coin on the shared track, or null if in base / home column / finished. */
export function trackSquare(seat: Seat, progress: number): number | null {
  if (progress < 0 || progress > LAST_TRACK) return null;
  return (startSquare(seat) + progress) % TRACK_LENGTH;
}

/** Safe squares: the 4 start squares and the star square 8 steps after each. */
const SAFE = new Set<number>();
for (let s = 0; s < 4; s++) {
  SAFE.add(s * SEAT_SPACING);
  SAFE.add(s * SEAT_SPACING + 8);
}
export const isSafeSquare = (square: number): boolean => SAFE.has(square);
export const SAFE_SQUARES: readonly number[] = [...SAFE].sort((a, b) => a - b);

/** A coin is "on the track" for privacy purposes if it is out of base and not yet home. */
export const isOnBoard = (progress: number): boolean => progress > BASE && progress < FINISHED;

export const allHome = (coins: readonly number[]): boolean =>
  coins.length === COINS_PER_PLAYER && coins.every((c) => c === FINISHED);

/** Seats used for a given player count (2 players sit opposite). */
export function seatsFor(playerCount: number): Seat[] {
  switch (playerCount) {
    case 2:
      return [0, 2];
    case 3:
      return [0, 1, 2];
    case 4:
      return [0, 1, 2, 3];
    default:
      throw new Error('Ludo supports 2–4 players');
  }
}
