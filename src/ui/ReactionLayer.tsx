import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { Seat } from '../engine';
import { EmojiPixels } from './emojiArt';
import { CREAM, INK } from './palette';
import type { Pt } from './geometry';
import { pointVisible, REACTION_MS, type ReactionItem } from './reactions';

const SIZE = 1.5; // cells

/**
 * Reactions pop out of the sender's yard, float up and fade in about 1.5 seconds. Drawn on top of the
 * board but never catches a tap (pointer-events none), and never moves the page. If the yard is not on
 * screen (a phone scrolled to the other end), `onOffscreen` tells the screen to show it on the badge.
 */
export function ReactionLayer({
  reactions,
  yardOf,
  reduced,
  onOffscreen,
}: {
  reactions: ReactionItem[];
  yardOf: (seat: Seat) => Pt;
  reduced: boolean;
  onOffscreen: (id: number) => void;
}) {
  return (
    <g pointerEvents="none">
      {reactions.map((r) => (
        <Floating key={r.id} item={r} at={yardOf(r.seat)} reduced={reduced} onOffscreen={onOffscreen} />
      ))}
    </g>
  );
}

function Floating({ item, at, reduced, onOffscreen }: { item: ReactionItem; at: Pt; reduced: boolean; onOffscreen: (id: number) => void }) {
  const probe = useRef<SVGRectElement>(null);
  useEffect(() => {
    const el = probe.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const tray = document.querySelector('.tray')?.getBoundingClientRect().top ?? null;
    if (!pointVisible(b.left + b.width / 2, b.top + b.height / 2, window.innerHeight, window.innerWidth, tray)) onOffscreen(item.id);
  }, [item.id, onOffscreen]);
  const d = REACTION_MS / 1000;
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <rect ref={probe} x={-0.1} y={-0.1} width={0.2} height={0.2} fill="none" />
      <motion.g
        initial={{ y: 0.4, scale: reduced ? 1 : 0.3, opacity: 0 }}
        animate={
          reduced
            ? { y: 0, scale: 1, opacity: [0, 1, 1, 0] }
            : { y: [0.4, -0.2, -2.6], scale: [0.3, 1.15, 1], opacity: [0, 1, 1, 0] }
        }
        transition={{ duration: d, times: reduced ? [0, 0.1, 0.7, 1] : [0, 0.15, 1], ease: 'linear', ...(reduced ? {} : { opacity: { duration: d, times: [0, 0.1, 0.7, 1] } }) }}
        style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}
      >
        {/* a cream tile with a dark border, so it reads on any yard colour */}
        <rect x={-SIZE / 2 - 0.3} y={-SIZE / 2 - 0.3} width={SIZE + 0.6} height={SIZE + 0.6} fill={INK} shapeRendering="crispEdges" />
        <rect x={-SIZE / 2 - 0.2} y={-SIZE / 2 - 0.2} width={SIZE + 0.4} height={SIZE + 0.4} fill={CREAM} shapeRendering="crispEdges" />
        <g transform={`translate(${-SIZE / 2} ${-SIZE / 2}) scale(${SIZE / 12})`}>
          <EmojiPixels id={item.emoji} />
        </g>
      </motion.g>
    </g>
  );
}
