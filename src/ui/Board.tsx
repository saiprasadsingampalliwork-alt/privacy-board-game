import { AnimatePresence, animate, motion, useMotionValue, type MotionValue } from 'motion/react';
import { type MutableRefObject, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Seat, ViewState } from '../engine';
import {
  coinPoint,
  HOME_COLUMN,
  type Pt,
  SEAT_COLORS,
  START_INDICES,
  STAR_INDICES,
  TRACK_CELLS,
} from './geometry';
import type { BoardApi } from './useDirector';

const SEATS: Seat[] = [0, 1, 2, 3];
const BASE_ORIGIN: Record<Seat, Pt> = { 0: [0, 0], 1: [9, 0], 2: [9, 9], 3: [0, 9] };

function Star({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    return `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`;
  }).join(' ');
  return <polygon points={pts} fill="#9aa3b8" />;
}

interface SpriteMotion {
  x: MotionValue<number>;
  y: MotionValue<number>;
  lift: MotionValue<number>;
}

interface SpriteProps {
  id: string;
  seat: Seat;
  target: Pt;
  movable: boolean;
  /** This coin belongs to the hidden player and is being shown to them: faded and marked. */
  revealedHidden: boolean;
  reduced: boolean;
  registry: Map<string, SpriteMotion>;
  onMove: () => void;
}

/** A coin. Mount/unmount fades it (this is the privacy fade); position changes glide. */
function Sprite({ id, seat, target, movable, revealedHidden, reduced, registry, onMove }: SpriteProps) {
  const x = useMotionValue(target[0]);
  const y = useMotionValue(target[1]);
  const lift = useMotionValue(0);

  useEffect(() => {
    registry.set(id, { x, y, lift });
    return () => {
      if (registry.get(id)?.x === x) registry.delete(id);
    };
  }, [id, registry, x, y, lift]);

  useEffect(() => {
    if (reduced) {
      x.set(target[0]);
      y.set(target[1]);
      return;
    }
    const a = animate(x, target[0], { duration: 0.32, ease: 'easeInOut' });
    const b = animate(y, target[1], { duration: 0.32, ease: 'easeInOut' });
    return () => {
      a.stop();
      b.stop();
    };
  }, [target[0], target[1], reduced, x, y]);

  const color = SEAT_COLORS[seat];
  return (
    <motion.g style={{ x, y }} className={movable ? 'coin movable' : 'coin'} onClick={movable ? onMove : undefined}>
      <motion.g
        style={{ y: lift, transformBox: 'fill-box', transformOrigin: 'center' }}
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: revealedHidden ? 0.72 : 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.5 }}
        transition={{ duration: reduced ? 0.01 : 0.45, ease: 'easeOut' }}
      >
        <ellipse cx="0.02" cy="0.2" rx="0.3" ry="0.16" fill="#0004" />
        {revealedHidden && <circle r="0.47" fill="none" stroke="#fff" strokeWidth="0.06" strokeDasharray="0.12 0.1" />}
        {movable && <circle r="0.5" className="ring" fill="none" stroke={color} strokeWidth="0.08" />}
        <circle r="0.34" fill={color} stroke="#fff" strokeWidth="0.07" />
        <circle r="0.2" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.04" />
        <circle cx="-0.1" cy="-0.1" r="0.07" fill="#fff" opacity="0.6" />
      </motion.g>
    </motion.g>
  );
}

function Burst({ pt, color, reduced }: { pt: Pt; color: string; reduced: boolean }) {
  if (reduced) return null;
  return (
    <g transform={`translate(${pt[0]} ${pt[1]})`} pointerEvents="none">
      <motion.circle
        r="0.2"
        fill="none"
        stroke={color}
        strokeWidth="0.14"
        initial={{ r: 0.2, opacity: 0.95 }}
        animate={{ r: 1.25, opacity: 0 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
      />
      {Array.from({ length: 10 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 10;
        return (
          <motion.circle
            key={i}
            r="0.07"
            fill={i % 2 ? color : '#fff'}
            initial={{ cx: 0, cy: 0, opacity: 1 }}
            animate={{ cx: Math.cos(a) * 1.1, cy: Math.sin(a) * 1.1, opacity: 0, r: 0.02 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
        );
      })}
    </g>
  );
}

interface Props {
  view: ViewState;
  /** True while the hidden player's own coins are shown. */
  peeking: boolean;
  /** Input is ignored (and highlights are not offered) while a move animates. */
  locked: boolean;
  reduced: boolean;
  apiRef: MutableRefObject<BoardApi | null>;
  onMove: (coin: number) => void;
}

export function Board({ view, peeking, locked, reduced, apiRef, onMove }: Props) {
  const hiddenSeat = view.privacy && !view.privacy.exposed ? view.privacy.seat : null;
  const active = new Set(view.players.map((p) => p.seat));
  const cur = view.players[view.current]!;
  const movable = new Set(locked ? [] : view.legalMoves);

  const registry = useRef(new Map<string, SpriteMotion>()).current;
  const [raised, setRaised] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ id: number; pt: Pt; color: string }[]>([]);
  const burstId = useRef(0);

  useImperativeHandle(
    apiRef,
    (): BoardApi => ({
      async hop(seat, coin, path, msPerHop) {
        const id = `${seat}-${coin}`;
        const s = registry.get(id);
        if (!s) return;
        setRaised(id);
        for (const p of path) {
          const [px, py] = coinPoint(seat, p, coin);
          if (msPerHop === 0) {
            s.x.set(px);
            s.y.set(py);
            continue;
          }
          const d = msPerHop / 1000;
          await Promise.all([
            animate(s.x, px, { duration: d, ease: 'easeInOut' }),
            animate(s.y, py, { duration: d, ease: 'easeInOut' }),
            animate(s.lift, [0, -0.3, 0], { duration: d, ease: 'easeOut' }),
          ]);
        }
        setRaised(null);
      },
      burst(square, victim) {
        const [c, r] = TRACK_CELLS[square]!;
        const id = ++burstId.current;
        setBursts((b) => [...b, { id, pt: [c + 0.5, r + 0.5], color: SEAT_COLORS[victim] }]);
        setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 800);
      },
    }),
    [registry],
  );

  interface Drawn { seat: Seat; coin: number; pt: Pt; progress: number }
  const drawn: Drawn[] = [];
  for (const p of view.players) {
    p.coins.forEach((c, i) => {
      if (c === 'hidden') return; // a hidden coin has no position in the view, so nothing is drawn
      drawn.push({ seat: p.seat, coin: i, pt: coinPoint(p.seat, c, i), progress: c });
    });
  }
  const groups = new Map<string, Drawn[]>();
  for (const d of drawn) {
    if (d.progress < 0) continue;
    const k = d.pt.join(',');
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const place = (d: Drawn): Pt => {
    const g = groups.get(d.pt.join(','));
    if (!g || g.length < 2) return d.pt;
    const a = (Math.PI * 2 * g.indexOf(d)) / g.length - Math.PI / 4;
    return [d.pt[0] + Math.cos(a) * 0.2, d.pt[1] + Math.sin(a) * 0.2];
  };
  const rank = (d: Drawn) =>
    `${d.seat}-${d.coin}` === raised ? 2 : d.seat === cur.seat && movable.has(d.coin) ? 1 : 0;
  const ordered = [...drawn].sort((a, b) => rank(a) - rank(b));

  return (
    <svg viewBox="0 0 15 15" className="board" role="img" aria-label="Ludo board">
      <rect x="0" y="0" width="15" height="15" rx="0.5" fill="#f4f1ea" />

      {SEATS.map((s) => {
        const o = BASE_ORIGIN[s];
        return (
          <g key={`base${s}`} opacity={active.has(s) ? 1 : 0.28}>
            <rect x={o[0]} y={o[1]} width="6" height="6" fill={SEAT_COLORS[s]} />
            <rect x={o[0] + 0.9} y={o[1] + 0.9} width="4.2" height="4.2" rx="0.5" fill="#fffdf8" />
            {[0, 1, 2, 3].map((i) => {
              const p = coinPoint(s, -1, i);
              return <circle key={i} cx={p[0]} cy={p[1]} r="0.5" fill={SEAT_COLORS[s]} opacity="0.18" />;
            })}
          </g>
        );
      })}

      {TRACK_CELLS.map(([c, r], i) => {
        const startOf = START_INDICES.indexOf(i as 0) >= 0 ? ((i / 13) as Seat) : null;
        const isStar = (STAR_INDICES as readonly number[]).includes(i);
        return (
          <g key={`t${i}`}>
            <rect
              x={c}
              y={r}
              width="1"
              height="1"
              fill={startOf !== null ? SEAT_COLORS[startOf] : '#fffdf8'}
              stroke="#c9c4b6"
              strokeWidth="0.04"
            />
            {isStar && <Star cx={c + 0.5} cy={r + 0.5} r={0.32} />}
            {startOf !== null && <Star cx={c + 0.5} cy={r + 0.5} r={0.3} />}
          </g>
        );
      })}

      {SEATS.map((s) =>
        HOME_COLUMN[s].map(([c, r], i) => (
          <rect
            key={`h${s}${i}`}
            x={c}
            y={r}
            width="1"
            height="1"
            fill={SEAT_COLORS[s]}
            opacity={active.has(s) ? 0.85 : 0.25}
            stroke="#f4f1ea"
            strokeWidth="0.04"
          />
        )),
      )}

      <g>
        <polygon points="6,6 7.5,7.5 6,9" fill={SEAT_COLORS[0]} />
        <polygon points="6,6 9,6 7.5,7.5" fill={SEAT_COLORS[1]} />
        <polygon points="9,6 9,9 7.5,7.5" fill={SEAT_COLORS[2]} />
        <polygon points="6,9 9,9 7.5,7.5" fill={SEAT_COLORS[3]} />
      </g>

      {/* privacy tint: fades in while someone is hidden and nobody is peeking */}
      <motion.rect
        x="0"
        y="0"
        width="15"
        height="15"
        rx="0.5"
        fill="#1b1f5e"
        pointerEvents="none"
        initial={false}
        animate={{ opacity: hiddenSeat !== null && !peeking ? 0.14 : 0 }}
        transition={{ duration: reduced ? 0.01 : 0.6 }}
      />

      <AnimatePresence>
        {ordered.map((d) => {
          const id = `${d.seat}-${d.coin}`;
          return (
            <Sprite
              key={id}
              id={id}
              seat={d.seat}
              target={place(d)}
              movable={d.seat === cur.seat && movable.has(d.coin)}
              revealedHidden={peeking && d.seat === hiddenSeat && d.progress >= 0 && d.progress < 56}
              reduced={reduced}
              registry={registry}
              onMove={() => onMove(d.coin)}
            />
          );
        })}
      </AnimatePresence>

      {bursts.map((b) => (
        <Burst key={b.id} pt={b.pt} color={b.color} reduced={reduced} />
      ))}
    </svg>
  );
}
