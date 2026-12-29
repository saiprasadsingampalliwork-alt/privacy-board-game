import type { EmojiId } from '../shared/emoji';
import { COLOURS, EMOJI_ART } from './emojiData';
import { INK } from './palette';

export const EMOJI_LABEL: Record<EmojiId, string> = {
  laugh: 'Laugh',
  cool: 'Cool',
  angry: 'Angry',
  cry: 'Cry',
  shocked: 'Shocked',
  clap: 'Clap',
};

interface Run {
  x: number;
  y: number;
  w: number;
  fill: string;
}

function runs(id: EmojiId): Run[] {
  const out: Run[] = [];
  EMOJI_ART[id].forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      if (ch === '.') {
        x++;
        continue;
      }
      let e = x;
      while (e < row.length && row[e] === ch) e++;
      out.push({ x, y, w: e - x, fill: COLOURS[ch]! });
      x = e;
    }
  });
  return out;
}

const CACHE = new Map<EmojiId, Run[]>();
const runsOf = (id: EmojiId) => {
  let r = CACHE.get(id);
  if (!r) CACHE.set(id, (r = runs(id)));
  return r;
};

/** The pixels as SVG rects in a 12 x 12 box (put it inside an <svg> or scale it with a transform). */
export function EmojiPixels({ id }: { id: EmojiId }) {
  return (
    <g shapeRendering="crispEdges">
      {runsOf(id).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </g>
  );
}

/** A standalone emoji icon, `size` CSS pixels square. */
export function EmojiIcon({ id, size = 32 }: { id: EmojiId; size?: number }) {
  return (
    <svg className="emojiSvg" viewBox="0 0 12 12" width={size} height={size} aria-hidden style={{ imageRendering: 'pixelated', display: 'block' }}>
      <EmojiPixels id={id} />
    </svg>
  );
}


import { useEffect, useState } from 'react';
import { ANIM_MS, CANVAS, frameAt, frameOf } from './emojiAnim';

const gridRuns = (grid: string[]): Run[] => {
  const out: Run[] = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      if (ch === '.') {
        x++;
        continue;
      }
      let e = x;
      while (e < row.length && row[e] === ch) e++;
      out.push({ x, y, w: e - x, fill: COLOURS[ch] ?? INK });
      x = e;
    }
  });
  return out;
};

/**
 * Milliseconds since this reaction appeared, ticking every 40 ms until ANIM_MS (then it holds). With
 * reduced motion there is no clock at all: it reads as 0 and nothing moves.
 */
export function useElapsed(reduced: boolean): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const t0 = performance.now();
    const iv = setInterval(() => {
      const e = performance.now() - t0;
      setMs(Math.min(ANIM_MS, e));
      if (e >= ANIM_MS) clearInterval(iv);
    }, 40);
    return () => clearInterval(iv);
  }, [reduced]);
  return ms;
}

/** The frame to show `ms` into the animation, or the still frame with reduced motion. */
export const frameFor = (id: EmojiId, ms: number, reduced: boolean) => (reduced ? STILL_FRAME[id] : frameAt(ms));

/** The animated frame as SVG rects in a 16 x 16 box. */
export function EmojiFramePixels({ id, frame }: { id: EmojiId; frame: number }) {
  return (
    <g shapeRendering="crispEdges">
      {gridRuns(frameOf(id, frame)).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </g>
  );
}

/** A standalone animated emoji (used on the badge when the yard is off screen). */
export function EmojiAnimated({ id, size, reduced, still }: { id: EmojiId; size: number; reduced: boolean; still: number }) {
  const ms = useElapsed(reduced);
  const f = reduced ? still : frameAt(ms);
  return (
    <svg className="emojiSvg" viewBox={`0 0 ${CANVAS} ${CANVAS}`} width={size} height={size} aria-hidden style={{ imageRendering: 'pixelated', display: 'block' }}>
      <EmojiFramePixels id={id} frame={f} />
    </svg>
  );
}

/** The still frame shown with reduced motion: the moment each reaction is most itself. */
export const STILL_FRAME: Record<EmojiId, number> = { laugh: 0, cool: 9, angry: 12, cry: 6, shocked: 5, clap: 2 };
