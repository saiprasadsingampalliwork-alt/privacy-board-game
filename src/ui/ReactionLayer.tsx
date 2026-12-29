import { useEffect, useRef } from 'react';
import type { Seat } from '../engine';
import { ANIM_MS } from './emojiAnim';
import { CANVAS } from './emojiAnim';
import { EmojiFramePixels, frameFor, useElapsed } from './emojiArt';
import type { Pt } from './geometry';
import { CREAM, INK } from './palette';
import { pointVisible, type ReactionItem } from './reactions';

/** Size of the emoji on the board, in cells. Big enough to read across a table. */
export const SIZE = 3;

/**
 * Reactions pop out of the sender's yard, play their own 2-second pixel animation while floating up, and
 * fade at the end. Drawn on top of the board but never catch a tap (pointer-events none), never move the
 * page. If the yard is not on screen (a phone scrolled to the other end), `onOffscreen` tells the screen
 * to show it on the badge too.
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

const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

function Floating({ item, at, reduced, onOffscreen }: { item: ReactionItem; at: Pt; reduced: boolean; onOffscreen: (id: number) => void }) {
  const probe = useRef<SVGRectElement>(null);
  useEffect(() => {
    const el = probe.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const tray = document.querySelector('.tray')?.getBoundingClientRect().top ?? null;
    if (!pointVisible(b.left + b.width / 2, b.top + b.height / 2, window.innerHeight, window.innerWidth, tray)) onOffscreen(item.id);
  }, [item.id, onOffscreen]);

  const ms = useElapsed(reduced);
  const t = ms / ANIM_MS;
  // pop out of the yard in the first 0.2 s, then float up about three cells
  const pop = reduced ? 1 : t < 0.1 ? 0.4 + 0.75 * (t / 0.1) : t < 0.2 ? 1.15 - 0.15 * ((t - 0.1) / 0.1) : 1;
  const rise = reduced ? 0 : 3.4 * easeOut(Math.min(1, t));
  const fade = t > 0.85 ? Math.max(0, 1 - (t - 0.85) / 0.15) : 1;
  const half = SIZE / 2;
  return (
    <g transform={`translate(${at[0]} ${at[1] - rise})`} opacity={fade}>
      <rect ref={probe} x={-0.1} y={-0.1} width={0.2} height={0.2} fill="none" />
      <g transform={`scale(${pop})`}>
        {/* a cream tile with a dark border, so it reads on any yard colour */}
        <rect x={-half - 0.3} y={-half - 0.3} width={SIZE + 0.6} height={SIZE + 0.6} fill={INK} shapeRendering="crispEdges" />
        <rect x={-half - 0.2} y={-half - 0.2} width={SIZE + 0.4} height={SIZE + 0.4} fill={CREAM} shapeRendering="crispEdges" />
        <g transform={`translate(${-half} ${-half}) scale(${SIZE / CANVAS})`}>
          <EmojiFramePixels id={item.emoji} frame={frameFor(item.emoji, ms, reduced)} />
        </g>
      </g>
    </g>
  );
}
