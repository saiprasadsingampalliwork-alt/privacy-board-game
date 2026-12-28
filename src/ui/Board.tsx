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

interface Props {
  view: ViewState;
  /** True while the viewer is looking at a hidden player's own coins. */
  peeking: boolean;
  onMove: (coin: number) => void;
}

export function Board({ view, peeking, onMove }: Props) {
  const hiddenSeat = view.privacy && !view.privacy.exposed ? view.privacy.seat : null;
  const active = new Set(view.players.map((p) => p.seat));
  const cur = view.players[view.current]!;
  const movable = new Set(view.legalMoves);

  // Group visible coins by drawn position so stacks can be fanned out.
  interface Drawn { seat: Seat; coin: number; pt: Pt; progress: number }
  const drawn: Drawn[] = [];
  for (const p of view.players) {
    p.coins.forEach((c, i) => {
      if (c === 'hidden') return; // never drawn: a hidden coin has no position in the view
      drawn.push({ seat: p.seat, coin: i, pt: coinPoint(p.seat, c, i), progress: c });
    });
  }
  const groups = new Map<string, Drawn[]>();
  for (const d of drawn) {
    if (d.progress < 0) continue; // base slots are unique
    const k = d.pt.join(',');
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const place = (d: Drawn): Pt => {
    const g = groups.get(d.pt.join(','));
    if (!g || g.length < 2) return d.pt;
    const idx = g.indexOf(d);
    const a = (Math.PI * 2 * idx) / g.length - Math.PI / 4;
    return [d.pt[0] + Math.cos(a) * 0.2, d.pt[1] + Math.sin(a) * 0.2];
  };
  const ordered = [...drawn].sort(
    (a, b) => Number(movable.has(a.coin) && a.seat === cur.seat) - Number(movable.has(b.coin) && b.seat === cur.seat),
  );

  return (
    <svg viewBox="0 0 15 15" className="board" role="img" aria-label="Ludo board">
      <rect x="0" y="0" width="15" height="15" rx="0.5" fill="#f4f1ea" />

      {SEATS.map((s) => {
        const o = BASE_ORIGIN[s];
        const on = active.has(s);
        return (
          <g key={`base${s}`} opacity={on ? 1 : 0.28}>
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
        const startOf = START_INDICES.indexOf(i as 0) >= 0 ? (i / 13) as Seat : null;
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

      {/* centre */}
      <g>
        <polygon points="6,6 7.5,7.5 6,9" fill={SEAT_COLORS[0]} />
        <polygon points="6,6 9,6 7.5,7.5" fill={SEAT_COLORS[1]} />
        <polygon points="9,6 9,9 7.5,7.5" fill={SEAT_COLORS[2]} />
        <polygon points="6,9 9,9 7.5,7.5" fill={SEAT_COLORS[3]} />
      </g>

      {/* coins */}
      {ordered.map((d) => {
        const [x, y] = place(d);
        const canMove = d.seat === cur.seat && movable.has(d.coin);
        return (
          <g
            key={`${d.seat}-${d.coin}`}
            className={canMove ? 'coin movable' : 'coin'}
            transform={`translate(${x} ${y})`}
            onClick={canMove ? () => onMove(d.coin) : undefined}
          >
            {peeking && d.seat === hiddenSeat && d.progress >= 0 && d.progress < 56 && (
              <circle r="0.46" fill="none" stroke="#fff" strokeWidth="0.06" strokeDasharray="0.12 0.1" />
            )}
            {canMove && <circle r="0.5" className="ring" fill="none" stroke={SEAT_COLORS[d.seat]} strokeWidth="0.08" />}
            <circle r="0.34" fill={SEAT_COLORS[d.seat]} stroke="#fff" strokeWidth="0.07" />
            <circle r="0.14" fill="#fff" opacity="0.5" />
          </g>
        );
      })}
    </svg>
  );
}
