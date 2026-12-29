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
          ? { rotate: [-8, 120, 250, 360, 440], scale: [1, 1.18, 0.94, 1.1, 1], y: [0, -16, 0, -8, 0], x: [0, 4, -4, 2, 0] }
          : { rotate: -8, scale: 1, y: 0, x: 0 }
      }
      transition={dice.rolling ? { duration: 0.85, ease: 'easeInOut' } : { type: 'spring', stiffness: 380, damping: 11 }}
    >
      <svg viewBox="0 0 64 70" width="100%" height="100%" aria-hidden>
        <defs>
          <linearGradient id="dieTop" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e4e0f4" />
          </linearGradient>
        </defs>
        <rect x="4" y="12" width="56" height="54" rx="14" fill="#b9b1d8" />
        <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#dieTop)" />
        <rect x="8" y="7" width="48" height="20" rx="10" fill="#fff" opacity="0.6" />
        {face &&
          PIPS[face]!.map(([c, r], i) => <circle key={i} cx={16 + c * 16} cy={16 + r * 16} r="5" fill="#25306b" />)}
      </svg>
    </motion.div>
  );
}
