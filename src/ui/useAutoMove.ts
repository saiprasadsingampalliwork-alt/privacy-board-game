import { useEffect } from 'react';

/** Pause between the roll and the automatic move: long enough to read the roll or hit Cancel. */
export const AUTO_MOVE_PAUSE_MS = 600;
export const AUTO_MOVE_PAUSE_REDUCED_MS = 300;

/**
 * Plays the single waiting move after a short pause, once nothing is animating.
 * The pause is the same for every player, hidden or not. Any state change (Cancel, a manual
 * click, a new frame) clears the timer; it re-arms when the screen is idle again.
 */
export function useAutoMove(opts: {
  pending: boolean;
  busy: boolean;
  /** Changes whenever the shown frame changes, so the timer restarts after e.g. Cancel. */
  frameId: number;
  reduced: boolean;
  play: () => void;
}) {
  const { pending, busy, frameId, reduced, play } = opts;
  useEffect(() => {
    if (!pending || busy) return;
    const t = setTimeout(play, reduced ? AUTO_MOVE_PAUSE_REDUCED_MS : AUTO_MOVE_PAUSE_MS);
    return () => clearTimeout(t);
  }, [pending, busy, frameId, reduced, play]);
}
