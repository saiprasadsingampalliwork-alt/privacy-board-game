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

export function Dice({ dice, reduced }: { dice: DiceState; reduced: boolean }) {
  const [face, setFace] = useState<number | null>(dice.value);

  // While tumbling, flick through random faces; settle on the real value.
  useEffect(() => {
    if (!dice.rolling) {
      setFace(dice.value);
      return;
    }
    const t = setInterval(() => setFace(1 + Math.floor(Math.random() * 6)), 85);
    return () => clearInterval(t);
  }, [dice.rolling, dice.value]);

  return (
    <motion.div
      className="die"
      aria-label={dice.value ? `Dice shows ${dice.value}` : 'Dice'}
      animate={
        dice.rolling && !reduced
          ? { rotate: [0, 120, 250, 360, 450], scale: [1, 1.15, 0.95, 1.1, 1], y: [0, -8, 0, -4, 0] }
          : { rotate: 0, scale: 1, y: 0 }
      }
      transition={dice.rolling ? { duration: 0.85, ease: 'easeInOut' } : { type: 'spring', stiffness: 400, damping: 18 }}
    >
      <svg viewBox="0 0 3 3" width="34" height="34">
        {face &&
          PIPS[face]!.map(([c, r], i) => <circle key={i} cx={c + 0.5} cy={r + 0.5} r="0.3" fill="currentColor" />)}
      </svg>
    </motion.div>
  );
}
