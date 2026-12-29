import { AnimatePresence, animate, motion } from 'motion/react';
import { type MutableRefObject, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { BOARDS, RING6, type Seat, type ViewState } from '../engine';
import { ReactionLayer } from './ReactionLayer';
import type { ReactionItem } from './reactions';
import { Burst, Defs, Plus, Sprite, StackMark, type SpriteMotion, stackedMovables, stepped } from './Board';
import type { Pt } from './geometry';
import { SEAT_COLORS } from './geometry';
import { CREAM, INK, TONES } from './palette';
import { ringCoinPoint, ringSize, ringSquarePoint, turn } from './ringGeometry';
import { RING_ARMS, RING_COLS, RING_HOME, RING_LOOP, RING_ROWS } from './ringLayout';
import { scrollToMovablePawns } from './scrollToMovable';
import { sfx } from './sound';
import type { BoardApi } from './useDirector';

const FINISHED = BOARDS.ring6.finished;
const T = RING6.trackLength;
const SEATS = RING6.order;

/** A small solid triangle in a cell, pointing along (dx, dy). */
function Arrow({ cell, dx, dy, fill }: { cell: readonly [number, number]; dx: number; dy: number; fill: string }) {
  const cx = cell[0] + 0.5;
  const cy = cell[1] + 0.5;
  const px = -dy;
  const py = dx;
  const pts = [
    [cx + dx * 0.3, cy + dy * 0.3],
    [cx - dx * 0.22 + px * 0.26, cy - dy * 0.22 + py * 0.26],
    [cx - dx * 0.22 - px * 0.26, cy - dy * 0.22 - py * 0.26],
  ];
  return <polygon points={pts.map((p) => p.join(',')).join(' ')} fill={fill} />;
}

/** The grid-aligned 6-player ring. Drawn wide; turned a quarter on phones so it stands upright and fills the width. */
export function RingBoard({
  view,
  peeking,
  locked,
  reduced,
  portrait,
  apiRef,
  onMove,
  reactions = [],
  onOffscreen = () => {},
}: {
  view: ViewState;
  peeking: boolean;
  locked: boolean;
  reduced: boolean;
  portrait: boolean;
  apiRef: MutableRefObject<BoardApi | null>;
  onMove: (coin: number) => void;
  reactions?: ReactionItem[];
  onOffscreen?: (id: number) => void;
}) {
  const hiddenSeat = view.privacy && !view.privacy.exposed ? view.privacy.seat : null;
  const active = new Set(view.players.map((p) => p.seat));
  const cur = view.players[view.current]!;
  const movable = new Set(locked ? [] : view.legalMoves);
  const coinCount = view.players[0]!.coins.length;

  const registry = useRef(new Map<string, SpriteMotion>()).current;
  const [raised, setRaised] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ id: number; pt: Pt; color: string }[]>([]);
  const [going, setGoing] = useState<{ id: number; seat: Seat } | null>(null);
  const burstId = useRef(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const portraitRef = useRef(portrait);
  portraitRef.current = portrait;
  const at = (seat: Seat, progress: number, coin: number): Pt => turn(ringCoinPoint(seat, progress, coin), portraitRef.current);

  useImperativeHandle(
    apiRef,
    (): BoardApi => ({
      async hop(seat, coin, path, msPerHop, audible) {
        const id = `${seat}-${coin}`;
        const s = registry.get(id);
        if (!s) return;
        setRaised(id);
        for (const p of path) {
          const [px, py] = at(seat, p, coin);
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
            if (!s) return;
            const [px, py] = at(m.seat, m.to, m.coin);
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
        const id = ++burstId.current;
        setBursts((b) => [...b, { id, pt: turn(ringSquarePoint(square), portraitRef.current), color: SEAT_COLORS[victim] }]);
        setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1000);
      },
      smoke(seat) {
        if (reduced) return;
        const id = ++burstId.current;
        setGoing({ id, seat });
        setTimeout(() => setGoing((g) => (g?.id === id ? null : g)), 1600);
      },
    }),
    [registry, reduced],
  );

  // On a phone, bring the pawns that can move into view. Only pawns drawn as movable on THIS screen count,
  // and those exist only for the player whose turn it is: nobody else's page moves, hidden pawns or not.
  const movableKey = portrait ? `${cur.seat}:${view.roll}:${[...movable].join(',')}` : '';
  useEffect(() => {
    if (!movableKey || movable.size === 0) return;
    const t = setTimeout(() => svgRef.current && scrollToMovablePawns(svgRef.current, !reduced), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movableKey, reduced]);

  interface Drawn { seat: Seat; coin: number; pt: Pt; progress: number }
  const drawn: Drawn[] = [];
  for (const p of view.players) {
    p.coins.forEach((c, i) => {
      if (c === 'hidden') return; // a hidden coin has no position in the view, so nothing is drawn
      drawn.push({ seat: p.seat, coin: i, pt: turn(ringCoinPoint(p.seat, c, i), portrait), progress: c });
    });
  }
  const groups = new Map<string, Drawn[]>();
  for (const d of drawn) {
    if (d.progress < 0 || d.progress === FINISHED) continue;
    const k = d.pt.join(',');
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const place = (d: Drawn): Pt => {
    const g = groups.get(d.pt.join(','));
    if (!g || g.length < 2) return d.pt;
    const a = (Math.PI * 2 * g.indexOf(d)) / g.length - Math.PI / 4;
    return [d.pt[0] + Math.cos(a) * 0.22, d.pt[1] + Math.sin(a) * 0.18];
  };
  const rank = (d: Drawn) => (`${d.seat}-${d.coin}` === raised ? 1000 : (d.seat === cur.seat && movable.has(d.coin) ? 500 : 0) + place(d)[1]);
  const ordered = [...drawn].sort((a, b) => rank(a) - rank(b));
  const stacks = stackedMovables(drawn, cur.seat, movable);
  const stacked = new Set(stacks.flat().map((d) => `${d.seat}-${d.coin}`));

  const [W, H] = ringSize(portrait);
  const pad = 0.15;
  const startIdx = new Set(SEATS.map((_, p) => p * RING6.spacing));
  const starIdx = new Set(SEATS.map((_, p) => p * RING6.spacing + 8));
  const seatAtStart = (i: number) => SEATS[i / RING6.spacing]!;

  return (
    <svg ref={svgRef} viewBox={`${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`} className={`board ring6${portrait ? ' portrait' : ''}`} role="img" aria-label="Ludo board for up to six players" shapeRendering="crispEdges">
      <Defs />
      <rect x={-pad} y={-pad} width={W + 2 * pad} height={H + 2 * pad} fill={INK} />

      <g transform={portrait ? `rotate(90) translate(0 ${-RING_ROWS})` : undefined}>
        <rect x={0} y={0} width={RING_COLS} height={RING_ROWS} fill="#241c15" />
        <rect x={0.06} y={0.06} width={RING_COLS - 0.12} height={RING_ROWS - 0.12} fill="none" stroke={CREAM} strokeWidth="0.12" />
        {RING_ARMS.map((a, p) => {
          const seat = SEATS[p]!;
          const t = TONES[seat];
          const on = active.has(seat);
          const [yx, yy] = a.yard;
          return (
            <g key={`yard${p}`} opacity={on ? 1 : 0.6}>
              <rect x={yx} y={yy} width="4" height="4" fill={CREAM} />
              <rect x={yx + 0.1} y={yy + 0.1} width="3.8" height="3.8" fill={t.main} />
              {on && <rect x={yx + 0.65} y={yy + 0.65} width="2.7" height="2.7" fill={INK} />}
              {on && <rect x={yx + 0.8} y={yy + 0.8} width="2.4" height="2.4" fill={CREAM} />}
              {on &&
                Array.from({ length: coinCount }, (_, i) => {
                  const q = ringCoinPoint(seat, -1, i);
                  return <rect key={i} x={q[0] - 0.22} y={q[1] - 0.22} width="0.44" height="0.44" fill={t.main} opacity="0.35" />;
                })}
            </g>
          );
        })}

        {RING_LOOP.map(([c, r], i) => {
          const isStart = startIdx.has(i);
          return (
            <g key={`t${i}`}>
              <rect x={c} y={r} width="1" height="1" fill={isStart ? TONES[seatAtStart(i)].main : CREAM} stroke={INK} strokeWidth="0.08" />
              {starIdx.has(i) && <Plus cx={c + 0.5} cy={r + 0.5} fill={INK} />}
            </g>
          );
        })}

        {RING_HOME.map((run, p) => {
          const seat = SEATS[p]!;
          const t = TONES[seat];
          const arm = RING_ARMS[p]!;
          const tip = RING_LOOP[(p * RING6.spacing - 2 + T) % T]!;
          const entry = run[0]!;
          return (
            <g key={`home${p}`} opacity={active.has(seat) ? 1 : 0.6}>
              {/* home entry: a seat-coloured arrow on the last track square, pointing into the home run */}
              <Arrow cell={tip} dx={entry[0] - tip[0]} dy={entry[1] - tip[1]} fill={t.main} />
              {run.map(([c, r], i) => (
                <g key={i}>
                  <rect x={c} y={r} width="1" height="1" fill={t.main} stroke={INK} strokeWidth="0.08" />
                  {i === run.length - 1 && <rect x={c + 0.18} y={r + 0.18} width="0.64" height="0.64" fill="none" stroke={CREAM} strokeWidth="0.08" />}
                </g>
              ))}
              <rect x={arm.midCol} y={arm.tipRow} width="1" height="1" fill="none" stroke={t.main} strokeWidth="0.14" />
            </g>
          );
        })}
      </g>

      {going && (
        <motion.rect
          key={going.id}
          x={-pad}
          y={-pad}
          width={W + 2 * pad}
          height={H + 2 * pad}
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
          const onTrack = d.progress >= 0 && d.progress < FINISHED;
          return (
            <Sprite
              key={id}
              id={id}
              seat={d.seat}
              target={place(d)}
              movable={d.seat === cur.seat && movable.has(d.coin)}
              mark={!stacked.has(id)}
              revealedHidden={peeking && d.seat === hiddenSeat && onTrack}
              onTrack={onTrack}
              finished={d.progress === FINISHED}
              crumbling={going !== null && going.seat === d.seat && onTrack}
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
      <ReactionLayer
        reactions={reactions}
        yardOf={(seat) => {
          const ps = [0, 1, 2, 3].map((k) => turn(ringCoinPoint(seat, -1, k), portrait));
          return [(ps[0]![0] + ps[1]![0] + ps[2]![0] + ps[3]![0]) / 4, (ps[0]![1] + ps[1]![1] + ps[2]![1] + ps[3]![1]) / 4];
        }}
        reduced={reduced}
        onOffscreen={onOffscreen}
      />
    </svg>
  );
}
