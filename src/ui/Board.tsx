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
import { CREAM, INK, TONES } from './palette';
import { ReactionLayer } from './ReactionLayer';
import type { ReactionItem } from './reactions';

const noop = () => {};
import { sfx } from './sound';
import type { BoardApi } from './useDirector';

const SEATS: Seat[] = [0, 1, 2, 3];
/** Pixel-art motion moves in a few visible steps rather than smoothly. */
export const stepped = (n: number) => (p: number) => Math.min(1, Math.floor(p * n + 0.5) / n);
// Seats 4 and 5 only exist on the 6-player ring, which has no screen yet (next stage): placeholders.
const BASE_ORIGIN: Record<Seat, Pt> = { 0: [0, 0], 1: [9, 0], 2: [9, 9], 3: [0, 9], 4: [0, 0], 5: [0, 0] };

export function Plus({ cx, cy, fill }: { cx: number; cy: number; fill: string }) {
  return (
    <g fill={fill}>
      <rect x={cx - 0.1} y={cy - 0.3} width="0.2" height="0.6" />
      <rect x={cx - 0.3} y={cy - 0.1} width="0.6" height="0.2" />
    </g>
  );
}

/** Pixel pawn bitmap: o outline, b body, h highlight. 11 wide, 13 tall. */
const PAWN = [
  '....ooo....',
  '...obbbo...',
  '..obhbbbo..',
  '...obbbo...',
  '....ooo....',
  '...obbbo...',
  '...obbbo...',
  '..obbbbbo..',
  '.obbbbbbbo.',
  '.obhbbbbbo.',
  '.ooooooooo.',
];
const PX = 0.1;
/** Pawns on the board are drawn at 80% of the bitmap size. The tap area below is unchanged, and a bit bigger. */
const PAWN_SCALE = 0.8;

function pawnRects(seat: number) {
  const t = TONES[seat]!;
  const color: Record<string, string> = { o: INK, b: t.main, h: t.light };
  const out: { x: number; y: number; w: number; fill: string }[] = [];
  PAWN.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      const ch = row[c]!;
      if (ch === '.') {
        c++;
        continue;
      }
      let e = c;
      while (e < row.length && row[e] === ch) e++;
      out.push({ x: (c - 5.5) * PX, y: (r - 5.5) * PX, w: (e - c) * PX, fill: color[ch]! });
      c = e;
    }
  });
  return out;
}

/** The pawn's silhouette (every painted pixel, one colour to be set by the user of it), for outlines. */
function maskRects() {
  const out: { x: number; y: number; w: number }[] = [];
  PAWN.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (row[c] === '.') {
        c++;
        continue;
      }
      let e = c;
      while (e < row.length && row[e] !== '.') e++;
      out.push({ x: (c - 5.5) * PX, y: (r - 5.5) * PX, w: (e - c) * PX });
      c = e;
    }
  });
  return out;
}

/** The pawn's pixels grown by `k` pixels in every direction, as rows of runs (clean pixel steps, no gaps). */
function grown(k: number) {
  const on = new Set<string>();
  PAWN.forEach((row, r) => [...row].forEach((ch, c) => ch !== '.' && on.add(`${r},${c}`)));
  const rows: { y: number; x: number; w: number }[] = [];
  for (let r = -k; r < PAWN.length + k; r++) {
    let c = -k;
    while (c < PAWN[0]!.length + k) {
      const hit = (cc: number) => {
        for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) if (on.has(`${r + dr},${cc + dc}`)) return true;
        return false;
      };
      if (!hit(c)) {
        c++;
        continue;
      }
      let e = c;
      while (e < PAWN[0]!.length + k && hit(e)) e++;
      rows.push({ y: (r - 5.5) * PX, x: (c - 5.5) * PX, w: (e - c) * PX });
      c = e;
    }
  }
  return rows;
}
const OUTLINE_CREAM = grown(2);
const OUTLINE_INK = grown(3);

/**
 * "You can move this pawn": a thick outline that follows the pawn's own shape (cream inside, dark outside,
 * so it shows on every tile and every seat colour), and a small arrow above it. Steady, never flashing.
 */
function OutlineLayer({ layer }: { layer: 'ink' | 'cream' }) {
  const rows = layer === 'ink' ? OUTLINE_INK : OUTLINE_CREAM;
  return (
    <g pointerEvents="none" shapeRendering="crispEdges" transform={`scale(${PAWN_SCALE})`}>
      {rows.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={PX} fill={layer === 'ink' ? INK : CREAM} />
      ))}
    </g>
  );
}

function MovableMark() {
  return (
    <>
      <OutlineLayer layer="ink" />
      <OutlineLayer layer="cream" />
    </>
  );
}

/**
 * Movable pawns of one seat that share a square all make the same move, so they get ONE outline around
 * the whole stack and ONE arrow, drawn behind the pawns (all the dark outlines first, then all the
 * cream ones, so the outlines merge into a single shape).
 */
export function stackedMovables<T extends { seat: Seat; coin: number; pt: Pt; progress: number }>(
  drawn: T[],
  cur: Seat,
  movable: ReadonlySet<number>,
): T[][] {
  const by = new Map<string, T[]>();
  for (const d of drawn) {
    if (d.seat !== cur || !movable.has(d.coin) || d.progress < 0) continue;
    const k = d.pt.join(',');
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  return [...by.values()].filter((g) => g.length >= 2);
}

export function StackMark({ pts, reduced }: { pts: Pt[]; reduced: boolean }) {
  let sum = 0;
  for (const p of pts) sum += p[0];
  const cx = sum / pts.length;
  const top = Math.min(...pts.map((p) => p[1]));
  return (
    <motion.g
      pointerEvents="none"
      animate={reduced ? { y: 0 } : { y: [0, -0.07, 0] }}
      transition={reduced ? { duration: 0 } : { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
    >
      {(['ink', 'cream'] as const).map((layer) =>
        pts.map((p, i) => (
          <g key={`${layer}${i}`} transform={`translate(${p[0]} ${p[1]})`}>
            <OutlineLayer layer={layer} />
          </g>
        )),
      )}
      <g transform={`translate(${cx} ${top})`}>
        <MovableArrow />
      </g>
    </motion.g>
  );
}

function MovableArrow() {
  const rows: [number, number][] = [[-0.25, 0.5], [-0.15, 0.3], [-0.05, 0.1]];
  return (
    <g pointerEvents="none" shapeRendering="crispEdges">
      {rows.map(([x, w], i) => (
        <rect key={`d${i}`} x={x - 0.06} y={-1.2 + i * 0.1 - 0.05} width={w + 0.12} height="0.2" fill={INK} />
      ))}
      {rows.map(([x, w], i) => (
        <rect key={`l${i}`} x={x} y={-1.2 + i * 0.1} width={w} height="0.1" fill={CREAM} />
      ))}
    </g>
  );
}

export function Defs() {
  return (
    <defs>
      <g id="pawnMask" shapeRendering="crispEdges">
        {maskRects().map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={PX} />
        ))}
      </g>
      {TONES.map((_, s) => (
        <g key={s} id={`pawn${s}`} shapeRendering="crispEdges">
          {pawnRects(s).map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={PX} fill={r.fill} />
          ))}
        </g>
      ))}
    </defs>
  );
}

/** The pawn as a small standalone picture (used on the menu screens). */
export function PawnIcon({ seat, size = 44 }: { seat: Seat; size?: number }) {
  const w = 11 * PX;
  return (
    <svg viewBox={`${-w / 2} ${-5.5 * PX} ${w} ${11 * PX}`} width={size} height={size} shapeRendering="crispEdges" aria-hidden>
      {pawnRects(seat).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={PX} fill={r.fill} />
      ))}
    </svg>
  );
}

export interface SpriteMotion {
  x: MotionValue<number>;
  y: MotionValue<number>;
  lift: MotionValue<number>;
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
  /** Draw this pawn's own outline and arrow (not when it is part of a stack that is marked as one). */
  mark?: boolean;
  /** This coin belongs to the hidden player and is being shown to them: faded, marked and wisping. */
  revealedHidden: boolean;
  onTrack: boolean;
  /** Finished pawns are drawn smaller so the four fit in the centre. */
  finished: boolean;
  /** Going private right now: glow, then crumble into pixels. Only ever set for pawns already on screen. */
  crumbling: boolean;
  reduced: boolean;
  registry: Map<string, SpriteMotion>;
  onMove: () => void;
}

/** A glossy pawn. Mount/unmount fades it (the privacy fade); position changes glide. */
export function Sprite({ id, seat, target, movable, mark = true, revealedHidden, onTrack, finished, crumbling, reduced, registry, onMove }: SpriteProps) {
  const x = useMotionValue(target[0]);
  const y = useMotionValue(target[1]);
  const lift = useMotionValue(0);

  useEffect(() => {
    registry.set(id, { x, y, lift, seat, target: [target[0], target[1]], onTrack });
    return () => {
      if (registry.get(id)?.x === x) registry.delete(id);
    };
  }, [id, registry, x, y, lift, seat, onTrack, target[0], target[1]]);

  useEffect(() => {
    if (reduced) {
      x.set(target[0]);
      y.set(target[1]);
      return;
    }
    const a = animate(x, target[0], { duration: 0.32, ease: stepped(5) });
    const b = animate(y, target[1], { duration: 0.32, ease: stepped(5) });
    return () => {
      a.stop();
      b.stop();
    };
  }, [target[0], target[1], reduced, x, y]);

  const t = TONES[seat];
  return (
    <motion.g style={{ x, y }} className={movable ? 'coin movable' : 'coin'} onClick={movable ? onMove : undefined}>
      <motion.g
        initial={{ opacity: 0 }}
        animate={{ opacity: revealedHidden ? 0.5 : 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0.01 : 0.45, ease: stepped(3) }}
      >
        <rect x="-0.24" y="0.24" width="0.48" height="0.08" fill={INK} opacity="0.35" shapeRendering="crispEdges" />
        {revealedHidden && (
          <rect x="-0.46" y="-0.46" width="0.92" height="0.92" fill="none" stroke={t.main} strokeWidth="0.07" strokeDasharray="0.14 0.1" shapeRendering="crispEdges" />
        )}
        {crumbling && <Glow color={t.light} />}
        <motion.g style={{ y: lift }}>
          {/* a gentle bob (a slow 0.07 cell rise and fall) for pawns that can move; none with reduced motion */}
          <motion.g
            animate={movable && !reduced ? { y: [0, -0.07, 0] } : { y: 0 }}
            transition={movable && !reduced ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : { duration: 0 }}
          >
            {movable && mark && !crumbling && <MovableMark />}
            {crumbling ? (
              <Crumble seat={seat} />
            ) : (
              <use href={`#pawn${seat}`} transform={`scale(${finished ? PAWN_SCALE * 0.65 : PAWN_SCALE})`} />
            )}
            {movable && mark && !crumbling && <MovableArrow />}
          </motion.g>
        </motion.g>
        {movable && <rect x="-0.65" y="-0.65" width="1.3" height="1.3" fill="transparent" />}
        {revealedHidden && !reduced && <Wisps color={t.light} />}
      </motion.g>
    </motion.g>
  );
}

/** A few slow pixels drifting up from a pawn, only drawn on the hidden player's own screen. */
function Wisps({ color }: { color: string }) {
  return (
    <g pointerEvents="none" shapeRendering="crispEdges">
      {[0, 1, 2].map((i) => (
        <motion.rect
          key={i}
          width="0.1"
          height="0.1"
          fill={color}
          initial={{ x: (i - 1) * 0.25, y: -0.4, opacity: 0 }}
          animate={{ y: -0.95, opacity: [0, 0.8, 0] }}
          transition={{ duration: 2.6, repeat: Infinity, delay: i * 0.85, ease: stepped(5) }}
        />
      ))}
    </g>
  );
}

/** A gentle burst of pixels where a pawn was captured. */
export function Burst({ pt, color, reduced }: { pt: Pt; color: string; reduced: boolean }) {
  if (reduced) return null;
  const cols = [color, CREAM, TONES[2].light, color];
  return (
    <g transform={`translate(${pt[0]} ${pt[1]})`} pointerEvents="none" shapeRendering="crispEdges">
      {Array.from({ length: 8 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 8;
        return (
          <motion.rect
            key={i}
            width="0.14"
            height="0.14"
            x="-0.07"
            y="-0.07"
            fill={cols[i % cols.length]}
            initial={{ x: -0.07, y: -0.07, opacity: 0.9 }}
            animate={{ x: Math.cos(a) * 0.85 - 0.07, y: Math.sin(a) * 0.85 - 0.07, opacity: 0 }}
            transition={{ duration: 0.9, ease: stepped(4) }}
          />
        );
      })}
    </g>
  );
}

/** Soft glow behind a pawn that is going private: three stepped squares that fade in and out. */
function Glow({ color }: { color: string }) {
  return (
    <g pointerEvents="none" shapeRendering="crispEdges">
      {[[1.5, 0.1], [1.1, 0.14], [0.72, 0.2]].map(([size, peak], i) => (
        <motion.rect
          key={i}
          x={-size! / 2}
          y={-size! / 2 - 0.05}
          width={size}
          height={size}
          fill={color}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, peak!, peak!, 0] }}
          transition={{ duration: 1, times: [0, 0.25, 0.7, 1], ease: 'linear' }}
        />
      ))}
    </g>
  );
}

/** The pawn drawn pixel by pixel, crumbling away from the top row down. About one second in all. */
function Crumble({ seat }: { seat: Seat }) {
  const pieces = pawnRects(seat).flatMap((r) => {
    const row = Math.round((r.y + 5.5 * PX) / PX);
    return Array.from({ length: Math.round(r.w / PX) }, (_, k) => ({ x: r.x + k * PX, y: r.y, fill: r.fill, row, k }));
  });
  return (
    <g transform={`scale(${PAWN_SCALE})`} pointerEvents="none" shapeRendering="crispEdges">
      {pieces.map((p, i) => (
        <motion.rect
          key={i}
          x={p.x}
          width={PX}
          height={PX}
          fill={p.fill}
          initial={{ y: p.y, opacity: 1 }}
          animate={{ y: p.y + 0.18 + ((p.k * 3 + p.row) % 4) * 0.08, opacity: 0 }}
          transition={{ duration: 0.4, delay: p.row * 0.055, ease: stepped(4) }}
        />
      ))}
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
  /** Online only: emoji reactions to float up out of the senders' yards. */
  reactions?: ReactionItem[];
  onOffscreen?: (id: number) => void;
}

/** The middle of a seat's yard, where its reactions pop out. */
export const yardCentre = (seat: Seat): Pt => {
  const ps = [0, 1, 2, 3].map((k) => coinPoint(seat, -1, k));
  return [(ps[0]![0] + ps[1]![0] + ps[2]![0] + ps[3]![0]) / 4, (ps[0]![1] + ps[1]![1] + ps[2]![1] + ps[3]![1]) / 4];
};

export function Board({ view, peeking, locked, reduced, apiRef, onMove, reactions = [], onOffscreen = noop }: Props) {
  const hiddenSeat = view.privacy && !view.privacy.exposed ? view.privacy.seat : null;
  const active = new Set(view.players.map((p) => p.seat));
  const cur = view.players[view.current]!;
  const movable = new Set(locked ? [] : view.legalMoves);

  const registry = useRef(new Map<string, SpriteMotion>()).current;
  const [raised, setRaised] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ id: number; pt: Pt; color: string }[]>([]);
  const [going, setGoing] = useState<{ id: number; seat: Seat } | null>(null);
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
            animate(s.x, px, { duration: d, ease: stepped(4) }),
            animate(s.y, py, { duration: d, ease: stepped(4) }),
            animate(s.lift, [0, -0.24, 0], { duration: d, ease: stepped(4) }),
          ]);
        }
        setRaised(null);
      },
      async glide(moves, ms) {
        await Promise.all(
          moves.map(async (m) => {
            const s = registry.get(`${m.seat}-${m.coin}`);
            if (!s) return; // not drawn on this screen: nothing to slide
            const [px, py] = coinPoint(m.seat, m.to, m.coin);
            if (reduced || ms === 0) {
              s.x.set(px);
              s.y.set(py);
              return;
            }
            const d = ms / 1000;
            await Promise.all([
              animate(s.x, px, { duration: d, ease: stepped(6) }),
              animate(s.y, py, { duration: d, ease: stepped(6) }),
            ]);
          }),
        );
      },
      burst(square, victim) {
        const [c, r] = TRACK_CELLS[square]!;
        const id = ++burstId.current;
        setBursts((b) => [...b, { id, pt: [c + 0.5, r + 0.5], color: SEAT_COLORS[victim] }]);
        setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1000);
      },
      smoke(seat) {
        // Only pawns that are already drawn (so already seen by everyone) take part: the sprites exist
        // only for coins in the view. With reduced motion there is no glow, dim or crumble.
        if (reduced) return;
        const id = ++burstId.current;
        setGoing({ id, seat });
        setTimeout(() => setGoing((g) => (g?.id === id ? null : g)), 1600);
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
  const stacks = stackedMovables(drawn, cur.seat, movable);
  const stacked = new Set(stacks.flat().map((d) => `${d.seat}-${d.coin}`));

  return (
    <svg viewBox="-0.15 -0.15 15.3 15.3" className="board" role="img" aria-label="Ludo board" shapeRendering="crispEdges">
      <Defs />
      <rect x="-0.15" y="-0.15" width="15.3" height="15.3" fill={INK} />

      {SEATS.map((s) => {
        const o = BASE_ORIGIN[s];
        const t = TONES[s];
        return (
          <g key={`base${s}`} opacity={active.has(s) ? 1 : 0.6}>
            <rect x={o[0]} y={o[1]} width="6" height="6" fill={CREAM} />
            <rect x={o[0] + 0.12} y={o[1] + 0.12} width="5.76" height="5.76" fill={t.main} />
            {active.has(s) && <rect x={o[0] + 0.96} y={o[1] + 0.96} width="4.08" height="4.08" fill={INK} />}
            {active.has(s) && <rect x={o[0] + 1.14} y={o[1] + 1.14} width="3.72" height="3.72" fill={CREAM} />}
            {active.has(s) && [0, 1, 2, 3].map((i) => {
              const p = coinPoint(s, -1, i);
              return <rect key={i} x={p[0] - 0.25} y={p[1] - 0.25} width="0.5" height="0.5" fill={t.main} opacity="0.35" />;
            })}
          </g>
        );
      })}

      {TRACK_CELLS.map(([c, r], i) => {
        const startOf = START_INDICES.indexOf(i as 0) >= 0 ? ((i / 13) as Seat) : null;
        const isSafe = (STAR_INDICES as readonly number[]).includes(i);
        return (
          <g key={`t${i}`}>
            <rect x={c} y={r} width="1" height="1" fill={startOf !== null ? TONES[startOf].main : CREAM} stroke={INK} strokeWidth="0.08" />
            {isSafe && <Plus cx={c + 0.5} cy={r + 0.5} fill={INK} />}
          </g>
        );
      })}
      {SEATS.map((s) =>
        HOME_COLUMN[s].map(([c, r], i) => (
          <rect key={`h${s}${i}`} x={c} y={r} width="1" height="1" fill={TONES[s].main} opacity={active.has(s) ? 1 : 0.6} stroke={INK} strokeWidth="0.08" />
        )),
      )}

      <g stroke={CREAM} strokeWidth="0.08" strokeLinejoin="miter">
        <polygon points="6,6 7.5,7.5 6,9" fill={TONES[0].main} />
        <polygon points="6,6 9,6 7.5,7.5" fill={TONES[1].main} />
        <polygon points="9,6 9,9 7.5,7.5" fill={TONES[2].main} />
        <polygon points="6,9 9,9 7.5,7.5" fill={TONES[3].main} />
      </g>

      {going && (
        <motion.rect
          key={going.id}
          x="-0.15"
          y="-0.15"
          width="15.3"
          height="15.3"
          fill={INK}
          pointerEvents="none"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.3, 0.3, 0] }}
          transition={{ duration: 1, times: [0, 0.25, 0.7, 1], ease: 'linear' }}
        />
      )}

      {stacks.map((g) => (
        <StackMark key={`${g[0]!.seat}-${g[0]!.pt.join(',')}`} pts={g.map(place)} reduced={reduced} />
      ))}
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
              mark={!stacked.has(id)}
              revealedHidden={peeking && d.seat === hiddenSeat && d.progress >= 0 && d.progress < 56}
              onTrack={d.progress >= 0 && d.progress < 56}
              finished={d.progress === 56}
              crumbling={going !== null && going.seat === d.seat && d.progress >= 0 && d.progress < 56}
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
      <ReactionLayer reactions={reactions} yardOf={yardCentre} reduced={reduced} onOffscreen={onOffscreen} />
    </svg>
  );
}
