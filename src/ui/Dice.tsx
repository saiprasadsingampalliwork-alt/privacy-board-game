import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { DiceState } from './useDirector';

const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};

interface Props {
  dice: DiceState;
  reduced: boolean;
  /** The die is the roll button: tappable only when it is your turn to roll. */
  canRoll: boolean;
  onRoll(): void;
  /** Shown when the die has not been rolled on this screen yet (e.g. after a reconnect). */
  fallback: number | null;
}

/** The die. A real button: Tab to it, Enter or Space rolls. It always shows the last roll, never a blank face. */
export function Dice({ dice, reduced, canRoll, onRoll, fallback }: Props) {
  const rest = dice.value ?? fallback ?? 1;
  const [face, setFace] = useState<number>(rest);

  // While it rattles, the face flicks over and the flicks get slower, like a die running out of energy.
  useEffect(() => {
    if (!dice.rolling) {
      setFace(rest);
      return;
    }
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      setFace((prev) => {
        const f = 1 + Math.floor(Math.random() * 6);
        return f === prev ? (f % 6) + 1 : f;
      });
      n++;
      t = setTimeout(tick, Math.min(320, 130 + n * 26));
    };
    t = setTimeout(tick, 130);
    return () => clearTimeout(t);
  }, [dice.rolling, rest]);

  const stepped = (p: number) => Math.floor(p * 9) / 9;
  return (
    <div className="dieWrap">
      <motion.button
        type="button"
        className={canRoll ? 'die ready' : 'die'}
        data-roll
        disabled={!canRoll}
        onClick={onRoll}
        aria-label={canRoll ? 'Roll the dice' : dice.rolling ? 'Rolling' : `Dice shows ${rest}`}
        // a small stepped rattle that settles down, then stops with a clack
        animate={
          dice.rolling && !reduced
            ? { x: [0, -3, 3, -3, 2, -2, 2, -1, 1, 0], y: [0, -2, 0, -2, 0, -1, 0, -1, 0, 0] }
            : { x: 0, y: 0 }
        }
        transition={dice.rolling ? { duration: 0.85, ease: stepped } : { duration: 0 }}
      >
        <svg viewBox="0 0 12 12" width="100%" height="100%" shapeRendering="crispEdges" aria-hidden>
          <rect width="12" height="12" fill="#efe6d0" />
          {PIPS[face]!.map(([c, r], i) => (
            <rect key={i} x={2 + c * 3.3} y={2 + r * 3.3} width="2.4" height="2.4" fill="#17120e" />
          ))}
        </svg>
      </motion.button>
      {canRoll && <span className="rollHint">Tap to roll</span>}
    </div>
  );
}
