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
import { TONES } from './palette';
import { sfx } from './sound';
import type { BoardApi } from './useDirector';

const SEATS: Seat[] = [0, 1, 2, 3];
const BASE_ORIGIN: Record<Seat, Pt> = { 0: [0, 0], 1: [9, 0], 2: [9, 9], 3: [0, 9] };
const CREAM = '#fffaf0';
const GRID = '#ecdfc2';

function Star({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.48;
    return `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`;
  }).join(' ');
  return <polygon points={pts} fill={fill} strokeLinejoin="round" stroke={fill} strokeWidth="0.04" />;
}

function Defs() {
  return (
    <defs>
      <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f3c98a" />
        <stop offset="1" stopColor="#d9a05b" />
      </linearGradient>
      <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="0.07" />
      </filter>
      {TONES.map((t, s) => (
        <g key={s}>
          <linearGradient id={`quad${s}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={t.light} />
            <stop offset="0.45" stopColor={t.main} />
            <stop offset="1" stopColor={t.deep} />
          </linearGradient>
          <linearGradient id={`pawn${s}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={t.main} />
            <stop offset="0.35" stopColor={t.light} />
            <stop offset="1" stopColor={t.deep} />
          </linearGradient>
          <radialGradient id={`head${s}`} cx="0.35" cy="0.3" r="0.85">
            <stop offset="0" stopColor={t.light} />
            <stop offset="0.5" stopColor={t.main} />
            <stop offset="1" stopColor={t.deep} />
          </radialGradient>
        </g>
      ))}
    </defs>
  );
}

interface SpriteMotion {
  x: MotionValue<number>;
  y: MotionValue<number>;
  lift: MotionValue<number>;
  sx: MotionValue<number>;
  sy: MotionValue<number>;
  seat: Seat;
  /** Where the pawn is (or is gliding to) once the current frame is shown. */
  target: Pt;
  /** On the shared track or home column (not in the yard or finished). */
  onTrack: boolean;
}

interface SpriteProps {
  id: string;
  seat: Seat;
  target: Pt;
  movable: boolean;
  /** This coin belongs to the hidden player and is being shown to them: faded, marked and wisping. */
  revealedHidden: boolean;
  onTrack: boolean;
  reduced: boolean;
  registry: Map<string, SpriteMotion>;
  onMove: () => void;
}

/** A glossy pawn. Mount/unmount fades it (the privacy fade); position changes glide. */
function Sprite({ id, seat, target, movable, revealedHidden, onTrack, reduced, registry, onMove }: SpriteProps) {
  const x = useMotionValue(target[0]);
  const y = useMotionValue(target[1]);
  const lift = useMotionValue(0);
  const sx = useMotionValue(1);
  const sy = useMotionValue(1);

  useEffect(() => {
    registry.set(id, { x, y, lift, sx, sy, seat, target: [target[0], target[1]], onTrack });
    return () => {
      if (registry.get(id)?.x === x) registry.delete(id);
    };
  }, [id, registry, x, y, lift, sx, sy, seat, onTrack, target[0], target[1]]);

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

  const t = TONES[seat];
  return (
    <motion.g style={{ x, y }} className={movable ? 'coin movable' : 'coin'} onClick={movable ? onMove : undefined}>
      <motion.g
        initial={{ opacity: 0, scale: 0.4 }}
        animate={{ opacity: revealedHidden ? 0.62 : 1, scale: 1 }}
        exit={{ opacity: 0, scale: 1.5 }}
        transition={{ duration: reduced ? 0.01 : 0.35, ease: 'easeOut' }}
        style={{ transformBox: 'view-box', transformOrigin: '0 0' }}
      >
        <g transform="translate(0 -0.14) scale(1.45)">
        <ellipse cx="0" cy="0.4" rx="0.33" ry="0.1" fill="#2a1450" opacity="0.28" />
        <motion.g style={{ y: lift }}>
          {/* squash & stretch around the pawn's foot */}
          <g transform="translate(0 0.32)">
            <motion.g style={{ scaleX: sx, scaleY: sy, transformBox: 'view-box', transformOrigin: '0 0' }}>
              <g transform="translate(0 -0.32)" className={movable && !reduced ? 'bob' : undefined}>
                {revealedHidden && (
                  <circle r="0.5" fill="none" stroke={t.deep} strokeWidth="0.06" strokeDasharray="0.14 0.1" className="dashring" />
                )}
                {movable && <circle r="0.52" className="ring" fill="none" stroke={t.light} strokeWidth="0.09" />}
                {/* base, body, collar, head */}
                <ellipse cx="0" cy="0.31" rx="0.33" ry="0.12" fill={t.deep} />
                <path
                  d="M -0.27 0.3 C -0.27 0.08 -0.13 0.03 -0.1 -0.1 L 0.1 -0.1 C 0.13 0.03 0.27 0.08 0.27 0.3 Z"
                  fill={`url(#pawn${seat})`}
                />
                <ellipse cx="0" cy="-0.1" rx="0.17" ry="0.055" fill={t.deep} />
                <ellipse cx="0" cy="-0.115" rx="0.15" ry="0.04" fill={t.light} />
                <circle cx="0" cy="-0.27" r="0.2" fill={`url(#head${seat})`} />
                <ellipse cx="-0.07" cy="-0.34" rx="0.06" ry="0.04" fill="#fff" opacity="0.8" />
                <path d="M -0.17 0.24 C -0.19 0.14 -0.12 0.08 -0.1 0.02" stroke="#fff" strokeOpacity="0.5" strokeWidth="0.04" fill="none" strokeLinecap="round" />
                {/* hit area, bigger than the pawn so it is easy to tap */}
                {movable && <circle r="0.6" fill="transparent" />}
              </g>
            </motion.g>
          </g>
        </motion.g>
        {revealedHidden && !reduced && <Wisps />}
        </g>
      </motion.g>
    </motion.g>
  );
}

/** Soft smoke curling off a pawn, only drawn on the hidden player's own screen. */
function Wisps() {
  return (
    <g pointerEvents="none">
      {[0, 1, 2].map((i) => (
        <motion.circle
          key={i}
          r="0.12"
          fill="#e6dbff"
          initial={{ cx: (i - 1) * 0.1, cy: -0.4, opacity: 0, r: 0.08 }}
          animate={{ cx: (i - 1) * 0.22, cy: -1, opacity: [0, 0.7, 0], r: 0.24 }}
          transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.8, ease: 'easeOut' }}
        />
      ))}
    </g>
  );
}

function Burst({ pt, color, reduced }: { pt: Pt; color: string; reduced: boolean }) {
  if (reduced) return null;
  const confetti = ['#ffd75c', '#ff8a92', '#6db4ff', '#55dd93', '#fff', color];
  return (
    <g transform={`translate(${pt[0]} ${pt[1]})`} pointerEvents="none">
      <motion.circle
        r="0.2"
        fill="none"
        stroke={color}
        strokeWidth="0.16"
        initial={{ r: 0.2, opacity: 0.95 }}
        animate={{ r: 1.3, opacity: 0 }}
        transition={{ duration: 0.55, ease: 'easeOut' }}
      />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 12;
        return (
          <motion.rect
            key={i}
            width="0.14"
            height="0.22"
            rx="0.04"
            fill={confetti[i % confetti.length]}
            initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
            animate={{ x: Math.cos(a) * 1.25, y: Math.sin(a) * 1.25 + 0.3, opacity: 0, rotate: 260 + i * 30 }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
          />
        );
      })}
      <motion.text
        textAnchor="middle"
        fontSize="0.8"
        fontWeight="800"
        fill="#fff"
        stroke={color}
        strokeWidth="0.16"
        paintOrder="stroke"
        strokeLinejoin="round"
        className="pop"
        initial={{ opacity: 0, scale: 0.3, y: 0 }}
        animate={{ opacity: [0, 1, 1, 0], scale: [0.3, 1.25, 1, 1], y: [0, -0.3, -0.5, -0.9] }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      >
        POP!
      </motion.text>
    </g>
  );
}

/** The going-private smoke: puffs over the pawns everyone has already seen on the track. */
function Smoke({ pts, reduced }: { pts: Pt[]; reduced: boolean }) {
  if (reduced) return null;
  return (
    <g pointerEvents="none">
      {pts.flatMap((p, k) =>
        Array.from({ length: 6 }, (_, i) => {
          const dx = (i - 2.5) * 0.18;
          return (
            <motion.circle
              key={`${k}-${i}`}
              fill={i % 2 ? '#fff' : '#d9c9ff'}
              initial={{ cx: p[0], cy: p[1], r: 0.12, opacity: 0 }}
              animate={{ cx: p[0] + dx, cy: p[1] - 0.55 - (i % 3) * 0.2, r: 0.5 + (i % 3) * 0.12, opacity: [0, 0.95, 0] }}
              transition={{ duration: 0.95, delay: i * 0.04, ease: 'easeOut' }}
            />
          );
        }),
      )}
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
  const [smokes, setSmokes] = useState<{ id: number; pts: Pt[] }[]>([]);
  const [shake, setShake] = useState(false);
  const burstId = useRef(0);

  useImperativeHandle(
    apiRef,
    (): BoardApi => ({
      async hop(seat, coin, path, msPerHop, audible) {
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
          if (audible) sfx.play('hop');
          await Promise.all([
            animate(s.x, px, { duration: d, ease: 'easeInOut' }),
            animate(s.y, py, { duration: d, ease: 'easeInOut' }),
            animate(s.lift, [0, -0.38, 0], { duration: d, ease: 'easeOut' }),
            // stretch on take-off, squash on landing
            animate(s.sy, [1, 1.14, 1, 0.8, 1], { duration: d, times: [0, 0.2, 0.6, 0.85, 1] }),
            animate(s.sx, [1, 0.9, 1, 1.15, 1], { duration: d, times: [0, 0.2, 0.6, 0.85, 1] }),
          ]);
        }
        setRaised(null);
      },
      burst(square, victim) {
        const [c, r] = TRACK_CELLS[square]!;
        const id = ++burstId.current;
        setBursts((b) => [...b, { id, pt: [c + 0.5, r + 0.5], color: SEAT_COLORS[victim] }]);
        if (!reduced) {
          setShake(true);
          setTimeout(() => setShake(false), 480);
        }
        setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1000);
      },
      smoke(seat) {
        // Only pawns that are already drawn (so already seen by everyone) get smoke.
        const pts: Pt[] = [];
        registry.forEach((s) => {
          if (s.seat === seat && s.onTrack) pts.push(s.target);
        });
        if (!pts.length) return;
        const id = ++burstId.current;
        setSmokes((l) => [...l, { id, pts }]);
        setTimeout(() => setSmokes((l) => l.filter((x) => x.id !== id)), 1500);
      },
    }),
    [registry, reduced],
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
    return [d.pt[0] + Math.cos(a) * 0.22, d.pt[1] + Math.sin(a) * 0.18];
  };
  // draw back-to-front so lower pawns overlap the ones behind them
  const rank = (d: Drawn) =>
    `${d.seat}-${d.coin}` === raised ? 1000 : (d.seat === cur.seat && movable.has(d.coin) ? 500 : 0) + place(d)[1];
  const ordered = [...drawn].sort((a, b) => rank(a) - rank(b));

  return (
    <svg viewBox="-1 -1 17 17.5" className={shake ? 'board shake' : 'board'} role="img" aria-label="Ludo board">
      <Defs />
      {/* wooden frame with a visible lip */}
      <rect x="-0.8" y="-0.35" width="16.6" height="16.6" rx="1.2" fill="#a86a33" />
      <rect x="-0.8" y="-0.8" width="16.6" height="16.6" rx="1.2" fill="url(#wood)" />
      <rect x="-0.8" y="-0.8" width="16.6" height="8" rx="1.2" fill="url(#gloss)" opacity="0.35" />
      <rect x="-0.4" y="-0.4" width="15.8" height="15.8" rx="0.8" fill="#c88a4a" />
      <rect x="-0.3" y="-0.3" width="15.6" height="15.6" rx="0.72" fill="none" stroke="#fbe1b3" strokeOpacity="0.55" strokeWidth="0.06" />

      <clipPath id="plate">
        <rect x="0" y="0" width="15" height="15" rx="0.55" />
      </clipPath>
      <g clipPath="url(#plate)">
        <rect width="15" height="15" fill={CREAM} />

        {SEATS.map((s) => {
          const o = BASE_ORIGIN[s];
          const t = TONES[s];
          return (
            <g key={`base${s}`} opacity={active.has(s) ? 1 : 0.3}>
              <rect x={o[0]} y={o[1]} width="6" height="6" fill={`url(#quad${s})`} />
              <rect x={o[0] + 0.9} y={o[1] + 0.9} width="4.2" height="4.2" rx="0.7" fill={t.deep} />
              <rect x={o[0] + 1} y={o[1] + 1} width="4" height="4" rx="0.62" fill={CREAM} />
              {[0, 1, 2, 3].map((i) => {
                const p = coinPoint(s, -1, i);
                return <circle key={i} cx={p[0]} cy={p[1]} r="0.55" fill={t.main} opacity="0.2" />;
              })}
            </g>
          );
        })}

        {/* one seamless inlaid track: a single cream cross with a hairline grid */}
        <rect x="0" y="6" width="15" height="3" fill={CREAM} />
        <rect x="6" y="0" width="3" height="15" fill={CREAM} />
        {TRACK_CELLS.map(([c, r], i) => {
          const startOf = START_INDICES.indexOf(i as 0) >= 0 ? ((i / 13) as Seat) : null;
          const isStar = (STAR_INDICES as readonly number[]).includes(i);
          return (
            <g key={`t${i}`}>
              <rect x={c} y={r} width="1" height="1" fill={startOf !== null ? TONES[startOf].main : 'none'} stroke={GRID} strokeWidth="0.05" />
              {isStar && <Star cx={c + 0.5} cy={r + 0.5} r={0.33} fill="#8e9bbd" />}
              {startOf !== null && <Star cx={c + 0.5} cy={r + 0.5} r={0.28} fill="#fff" />}
            </g>
          );
        })}
        {SEATS.map((s) =>
          HOME_COLUMN[s].map(([c, r], i) => (
            <rect key={`h${s}${i}`} x={c} y={r} width="1" height="1" fill={TONES[s].main} opacity={active.has(s) ? 1 : 0.3} stroke="#fff" strokeOpacity="0.45" strokeWidth="0.05" />
          )),
        )}

        <g strokeLinejoin="round" stroke="#fff" strokeWidth="0.05" strokeOpacity="0.6">
          <polygon points="6,6 7.5,7.5 6,9" fill={TONES[0].main} />
          <polygon points="6,6 9,6 7.5,7.5" fill={TONES[1].main} />
          <polygon points="9,6 9,9 7.5,7.5" fill={TONES[2].main} />
          <polygon points="6,9 9,9 7.5,7.5" fill={TONES[3].main} />
        </g>
      </g>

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
              onTrack={d.progress >= 0 && d.progress < 56}
              reduced={reduced}
              registry={registry}
              onMove={() => onMove(d.coin)}
            />
          );
        })}
      </AnimatePresence>

      {smokes.map((s) => (
        <Smoke key={s.id} pts={s.pts} reduced={reduced} />
      ))}
      {bursts.map((b) => (
        <Burst key={b.id} pt={b.pt} color={b.color} reduced={reduced} />
      ))}
    </svg>
  );
}
