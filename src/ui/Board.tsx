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
import { darken, lighten, mix } from './palette';
import { sfx } from './sound';
import type { BoardApi } from './useDirector';

const SEATS: Seat[] = [0, 1, 2, 3];
const BASE_ORIGIN: Record<Seat, Pt> = { 0: [0, 0], 1: [9, 0], 2: [9, 9], 3: [0, 9] };

function Star({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    return `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`;
  }).join(' ');
  return <polygon points={pts} className="star" />;
}

/** Gradients and filters shared by the board and the chips. */
function Defs() {
  return (
    <defs>
      <linearGradient id="plate" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1a0e3d" />
        <stop offset="1" stopColor="#0a0720" />
      </linearGradient>
      <linearGradient id="trim" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#35f3ff" />
        <stop offset=".5" stopColor="#a45bff" />
        <stop offset="1" stopColor="#ff3df2" />
      </linearGradient>
      <linearGradient id="cell" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#20134a" />
        <stop offset="1" stopColor="#110a2c" />
      </linearGradient>
      <radialGradient id="hub">
        <stop offset="0" stopColor="#9ffbff" />
        <stop offset="1" stopColor="#7a35ff" />
      </radialGradient>
      <radialGradient id="flash">
        <stop offset="0" stopColor="#fff" stopOpacity=".95" />
        <stop offset=".4" stopColor="#7ff6ff" stopOpacity=".5" />
        <stop offset="1" stopColor="#ff3df2" stopOpacity="0" />
      </radialGradient>
      <filter id="noise" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="turbulence" baseFrequency=".55" numOctaves="2" seed="9" />
        <feColorMatrix type="matrix" values="0 0 0 0 .55  0 0 0 0 .5  0 0 0 0 .9  0 0 0 .7 -.3" />
      </filter>
      <filter id="blur" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation=".05" />
      </filter>
      <filter id="smokeblur" x="-200%" y="-200%" width="500%" height="500%">
        <feGaussianBlur stdDeviation=".14" />
      </filter>
      {SEATS.map((s) => {
        const c = SEAT_COLORS[s];
        return (
          <g key={s}>
            <linearGradient id={`top${s}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={lighten(c, 0.55)} />
              <stop offset=".55" stopColor={c} />
              <stop offset="1" stopColor={darken(c, 0.3)} />
            </linearGradient>
            <linearGradient id={`side${s}`} x1="0" x2="1">
              <stop offset="0" stopColor={darken(c, 0.55)} />
              <stop offset=".5" stopColor={darken(c, 0.15)} />
              <stop offset="1" stopColor={darken(c, 0.65)} />
            </linearGradient>
            <radialGradient id={`base${s}`} cx=".5" cy=".5" r=".75">
              <stop offset="0" stopColor={mix('#0a0c14', c, 0.3)} />
              <stop offset="1" stopColor={mix('#05060b', c, 0.12)} />
            </radialGradient>
            <filter id={`glow${s}`} x="-80%" y="-80%" width="260%" height="260%">
              <feDropShadow dx="0" dy="0" stdDeviation=".16" floodColor={c} floodOpacity=".9" />
            </filter>
          </g>
        );
      })}
    </defs>
  );
}

interface SpriteMotion {
  x: MotionValue<number>;
  y: MotionValue<number>;
  lift: MotionValue<number>;
  seat: Seat;
  /** On the shared track (not base, home column or finished). */
  onTrack: boolean;
}

interface SpriteProps {
  id: string;
  seat: Seat;
  target: Pt;
  movable: boolean;
  /** On the track, where the owner's privacy applies. */
  onTrack: boolean;
  /** This coin belongs to the hidden player and is being shown to them: faded and marked. */
  revealedHidden: boolean;
  reduced: boolean;
  registry: Map<string, SpriteMotion>;
  onMove: () => void;
}

/** A chip token. Mount/unmount fades it (this is the privacy fade); position changes glide. */
function Sprite({ id, seat, target, movable, onTrack, revealedHidden, reduced, registry, onMove }: SpriteProps) {
  const x = useMotionValue(target[0]);
  const y = useMotionValue(target[1]);
  const lift = useMotionValue(0);

  useEffect(() => {
    registry.set(id, { x, y, lift, seat, onTrack });
    return () => {
      if (registry.get(id)?.x === x) registry.delete(id);
    };
  }, [id, registry, x, y, lift, seat, onTrack]);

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
        <ellipse cx="0" cy=".26" rx=".36" ry=".12" fill="#000" opacity=".6" filter="url(#blur)" />
        {revealedHidden && (
          <>
            <circle r=".48" fill="none" stroke="#35f3ff" strokeWidth=".05" strokeDasharray=".12 .1" className="dashring" />
            {!reduced && (
              <g filter="url(#smokeblur)" pointerEvents="none">
                <circle cx="-.1" cy=".1" r=".22" className="wisp" />
                <circle cx=".12" cy="0" r=".18" className="wisp w2" />
                <circle cx="0" cy="-.1" r=".2" className="wisp w3" />
              </g>
            )}
          </>
        )}
        {movable && <circle r=".52" className="ring" fill="none" stroke={color} strokeWidth=".07" />}
        <g filter={`url(#glow${seat})`}>
          <ellipse cx="0" cy=".1" rx=".34" ry=".26" fill={darken(color, 0.7)} />
          <rect x="-.34" y="-.03" width=".68" height=".13" fill={`url(#side${seat})`} />
          <ellipse cx="0" cy="-.03" rx=".34" ry=".26" fill={`url(#top${seat})`} stroke="#fff" strokeOpacity=".5" strokeWidth=".02" />
        </g>
        <ellipse cx="0" cy="-.03" rx=".24" ry=".17" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth=".022" strokeDasharray=".12 .05" />
        <path d="M0,-.13 L.08,-.03 L0,.07 L-.08,-.03 Z" fill="#fff" fillOpacity=".85" />
        <path d="M-.26,-.12 Q-.12,-.24 .06,-.22" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth=".03" strokeLinecap="round" />
      </motion.g>
    </motion.g>
  );
}

/** A capture: shockwave, flash, rays and shards, plus a banner. Public by the rules, so shown to everyone. */
function Burst({ pt, color }: { pt: Pt; color: string }) {
  const shards = Array.from({ length: 10 }, (_, k) => {
    const a = (k * Math.PI) / 5 + 0.2;
    return { dx: Math.cos(a) * 1.3, dy: Math.sin(a) * 1.3, r: (k * 57) % 360 };
  });
  return (
    <g transform={`translate(${pt[0]} ${pt[1]})`} pointerEvents="none" className="burst">
      <circle className="ring r1" r=".25" fill="none" stroke="#fff" strokeWidth=".07" />
      <circle className="ring r2" r=".25" fill="none" stroke={color} strokeWidth=".1" />
      <circle className="flash" r=".6" fill="url(#flash)" />
      <g className="rays" stroke="#fff" strokeWidth=".05" strokeLinecap="round">
        {Array.from({ length: 12 }, (_, k) => (
          <line key={k} x1="0" y1="0" x2={Math.cos((k * Math.PI) / 6) * 0.9} y2={Math.sin((k * Math.PI) / 6) * 0.9} />
        ))}
      </g>
      {shards.map((s, k) => (
        <polygon
          key={k}
          className="shard"
          points="0,-.07 .12,0 0,.09 -.06,0"
          fill={color}
          style={{ ['--dx' as string]: `${s.dx}px`, ['--dy' as string]: `${s.dy}px`, ['--r' as string]: `${s.r}deg` }}
        />
      ))}
    </g>
  );
}

/** Smoke over coins that were visible a moment ago (the moment they go private). */
function Smoke({ pts }: { pts: Pt[] }) {
  const puffs: [number, number, number, number, number, number][] = [
    [-0.15, 0.05, 0.34, 0, -0.35, -0.7],
    [0.18, 0, 0.3, 0.15, 0.4, -0.8],
    [0, -0.12, 0.38, 0.05, 0, -1.0],
    [0.05, 0.18, 0.28, 0.25, -0.2, -0.6],
    [-0.2, -0.15, 0.26, 0.3, -0.5, -0.9],
  ];
  return (
    <g filter="url(#smokeblur)" pointerEvents="none">
      {pts.flatMap((p, i) =>
        puffs.map(([dx, dy, r, d, tx, ty], k) => (
          <circle
            key={`${i}-${k}`}
            className="puff"
            cx={p[0] + dx}
            cy={p[1] + dy}
            r={r}
            style={{ ['--d' as string]: `${d}s`, ['--tx' as string]: `${tx}px`, ['--ty' as string]: `${ty}px` }}
          />
        )),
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
          if (audible) sfx.play('hop');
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
        setShake(true);
        setTimeout(() => setShake(false), 520);
        setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1300);
      },
      smoke(seat) {
        // Only coins that are drawn right now, i.e. positions everyone could already see.
        const pts: Pt[] = [];
        registry.forEach((s) => {
          if (s.seat === seat && s.onTrack) pts.push([s.x.get(), s.y.get()]);
        });
        if (pts.length === 0 || reduced) return;
        const id = ++burstId.current;
        setSmokes((m) => [...m, { id, pts }]);
        setTimeout(() => setSmokes((m) => m.filter((x) => x.id !== id)), 1500);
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
    return [d.pt[0] + Math.cos(a) * 0.2, d.pt[1] + Math.sin(a) * 0.2];
  };
  const rank = (d: Drawn) =>
    `${d.seat}-${d.coin}` === raised ? 2 : d.seat === cur.seat && movable.has(d.coin) ? 1 : 0;
  const ordered = [...drawn].sort((a, b) => rank(a) - rank(b));

  return (
    <svg viewBox="-.5 -.5 16 16" className={shake && !reduced ? 'board shake' : 'board'} role="img" aria-label="Ludo board">
      <Defs />
      <rect x="-.35" y="-.35" width="15.7" height="15.7" rx=".7" fill="url(#plate)" stroke="url(#trim)" strokeWidth=".07" />
      <rect x="-.35" y="-.35" width="15.7" height="15.7" rx=".7" filter="url(#noise)" opacity=".5" style={{ mixBlendMode: 'overlay' }} />

      {SEATS.map((s) => {
        const o = BASE_ORIGIN[s];
        const c = SEAT_COLORS[s];
        return (
          <g key={`base${s}`} opacity={active.has(s) ? 1 : 0.3}>
            <rect x={o[0] + 0.15} y={o[1] + 0.15} width="5.7" height="5.7" rx=".45" fill={`url(#base${s})`} stroke={c} strokeOpacity=".55" strokeWidth=".05" />
            <circle cx={o[0] + 3} cy={o[1] + 3} r="2.45" fill="#05060a" fillOpacity=".55" stroke={c} strokeOpacity=".35" strokeWidth=".035" />
            {[0, 1, 2, 3].map((i) => {
              const p = coinPoint(s, -1, i);
              return <circle key={i} cx={p[0]} cy={p[1]} r=".46" fill="#000" fillOpacity=".6" stroke={c} strokeOpacity=".5" strokeWidth=".04" />;
            })}
          </g>
        );
      })}

      {TRACK_CELLS.map(([c, r], i) => {
        const startOf = START_INDICES.indexOf(i as 0) >= 0 ? ((i / 13) as Seat) : null;
        const isStar = (STAR_INDICES as readonly number[]).includes(i);
        const sc = startOf !== null ? SEAT_COLORS[startOf] : null;
        return (
          <g key={`t${i}`}>
            <rect
              x={c + 0.05}
              y={r + 0.05}
              width=".9"
              height=".9"
              rx=".12"
              fill={sc ? mix('#0b0d14', sc, 0.55) : 'url(#cell)'}
              className={sc ? undefined : 'cellRect'}
              stroke={sc ?? '#8d6bff'}
              strokeOpacity=".55"
              strokeWidth=".03"
            />
            {isStar && <Star cx={c + 0.5} cy={r + 0.5} r={0.3} />}
          </g>
        );
      })}

      {SEATS.map((s) =>
        HOME_COLUMN[s].map(([c, r], i) => {
          const cc = SEAT_COLORS[s];
          return (
            <g key={`h${s}${i}`} opacity={active.has(s) ? 1 : 0.35}>
              <rect x={c + 0.05} y={r + 0.05} width=".9" height=".9" rx=".12" fill={mix('#0b0d14', cc, 0.5)} stroke={cc} strokeOpacity=".7" strokeWidth=".03" />
              <rect x={c + 0.12} y={r + 0.12} width=".76" height=".76" rx=".08" fill="none" stroke={lighten(cc, 0.5)} strokeOpacity=".25" strokeWidth=".02" />
            </g>
          );
        }),
      )}

      <g>
        {(
          [
            [0, '6,6 6,9 7.5,7.5'],
            [1, '6,6 9,6 7.5,7.5'],
            [2, '9,6 9,9 7.5,7.5'],
            [3, '6,9 9,9 7.5,7.5'],
          ] as const
        ).map(([s, pts]) => (
          <polygon key={s} points={pts} fill={mix('#0a0c13', SEAT_COLORS[s], 0.62)} stroke={lighten(SEAT_COLORS[s], 0.3)} strokeOpacity=".5" strokeWidth=".03" />
        ))}
        <circle cx="7.5" cy="7.5" r=".55" fill="url(#hub)" stroke="#35f3ff" strokeWidth=".04" />
        <circle cx="7.5" cy="7.5" r=".28" fill="none" stroke="#35f3ff" strokeOpacity=".8" strokeWidth=".03" strokeDasharray=".1 .08" />
      </g>

      {/* privacy tint: fades in while someone is hidden and nobody is peeking */}
      <motion.rect
        x="-.35"
        y="-.35"
        width="15.7"
        height="15.7"
        rx=".7"
        fill="#2a1a7a"
        pointerEvents="none"
        initial={false}
        animate={{ opacity: hiddenSeat !== null && !peeking ? 0.16 : 0 }}
        transition={{ duration: reduced ? 0.01 : 0.6 }}
      />

      <AnimatePresence>
        {ordered.map((d) => {
          const id = `${d.seat}-${d.coin}`;
          const onTrack = d.progress >= 0 && d.progress < 56;
          return (
            <Sprite
              key={id}
              id={id}
              seat={d.seat}
              target={place(d)}
              movable={d.seat === cur.seat && movable.has(d.coin)}
              onTrack={onTrack}
              revealedHidden={peeking && d.seat === hiddenSeat && onTrack}
              reduced={reduced}
              registry={registry}
              onMove={() => onMove(d.coin)}
            />
          );
        })}
      </AnimatePresence>

      {smokes.map((m) => (
        <Smoke key={m.id} pts={m.pts} />
      ))}
      {bursts.map((b) => (
        <Burst key={b.id} pt={b.pt} color={b.color} />
      ))}
      {bursts.length > 0 && !reduced && (
        <text x="7.5" y="7.75" textAnchor="middle" className="captured" pointerEvents="none">
          CAPTURED
        </text>
      )}
    </svg>
  );
}
