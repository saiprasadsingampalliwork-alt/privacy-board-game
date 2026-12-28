import type { Seat } from '../engine';

/**
 * Decides whether the screen shows the hidden player's own coins right now.
 * Pure: it only chooses which viewer the UI hands to the engine's visibility filters.
 *
 *  - autoReveal ON: the screen "belongs" to whoever's turn it is. The hidden player sees their
 *    coins on their own turn, and nobody can reveal them on anyone else's turn.
 *  - autoReveal OFF: the manual Space / Peek button decides.
 */
export function screenReveals(o: {
  autoReveal: boolean;
  manualPeek: boolean;
  hiddenSeat: Seat | null;
  currentSeat: Seat;
}): boolean {
  if (o.hiddenSeat === null) return false;
  return o.autoReveal ? o.hiddenSeat === o.currentSeat : o.manualPeek;
}
