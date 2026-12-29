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
    const t = setInterval(() => setFace(1 + Math.floor(Math.random() * 6)), 150);
    return () => clearInterval(t);
  }, [dice.rolling, dice.value]);

  const jitter = (p: number) => Math.floor(p * 6) / 6;
  return (
    <motion.div
      className="die"
      aria-label={dice.value ? `Dice shows ${dice.value}` : 'Dice'}
      animate={dice.rolling && !reduced ? { x: [0, -3, 3, -3, 2, 0], y: [0, -3, 0, -2, 0, 0] } : { x: 0, y: 0 }}
      transition={dice.rolling ? { duration: 0.85, ease: jitter } : { duration: 0 }}
    >
      <svg viewBox="0 0 12 12" width="100%" height="100%" shapeRendering="crispEdges" aria-hidden>
        <rect width="12" height="12" fill="#efe6d0" />
        {face && PIPS[face]!.map(([c, r], i) => <rect key={i} x={2 + c * 3.3} y={2 + r * 3.3} width="2.4" height="2.4" fill="#17120e" />)}
      </svg>
    </motion.div>
  );
}
