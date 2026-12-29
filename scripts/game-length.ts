// Estimates game length by seeded simulation: npx tsx scripts/game-length.ts
import { canActivatePrivacy, createGame, createRng, legalMoves, reduce, rollDie, specOf, squareOn, type Action, type GameState } from '../src/engine';

function pick(s: GameState, rng: () => number, smart: boolean): number {
  const moves = legalMoves(s);
  if (!smart) return moves[Math.floor(rng() * moves.length)]!;
  const spec = specOf(s);
  const me = s.players[s.current]!;
  let best = moves[0]!, bestScore = -1e9;
  for (const m of moves) {
    const from = me.coins[m]!;
    const to = from === -1 ? 0 : from + s.roll!;
    let score = to - (from === -1 ? 0 : from) + to * 0.1;
    if (from === -1) score += 30;
    if (to === spec.finished) score += 40;
    const sq = squareOn(spec, me.seat, to);
    if (sq !== null && !spec.safe.has(sq) && s.players.some((p) => p.seat !== me.seat && p.coins.some((c) => squareOn(spec, p.seat, c) === sq))) score += 50;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

function game(seed: number, players: number, coins: number, smart: boolean) {
  const rng = createRng(seed);
  let s = createGame(players, coins);
  let rolls = 0;
  while (s.phase !== 'over') {
    let a: Action;
    if (canActivatePrivacy(s) && rng() < 0.6) a = { type: 'ACTIVATE_PRIVACY' };
    else if (s.phase === 'awaitRoll') { a = { type: 'ROLL', value: rollDie(rng) }; rolls++; }
    else a = { type: 'MOVE', coin: pick(s, rng, smart) };
    const r = reduce(s, a);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  return rolls;
}

const N = 200;
const SEC = 4;
const rows: string[] = [];
for (const [players, coins] of [[4, 4], [6, 4], [6, 3], [6, 2], [5, 4], [5, 3], [5, 2]] as const) {
  for (const smart of [false, true]) {
    const r: number[] = [];
    for (let seed = 1; seed <= N; seed++) r.push(game(seed, players, coins, smart));
    r.sort((a, b) => a - b);
    const mean = r.reduce((a, b) => a + b, 0) / N;
    const m = (x: number) => Math.round((x * SEC) / 60);
    rows.push(`${players}p x ${coins} coins ${smart ? 'sensible' : 'random  '}: mean ${Math.round(mean)} rolls (${Math.round(mean / players)}/player), median ${r[N / 2]}, 90% ${r[Math.floor(N * 0.9)]}  ->  ~${m(mean)} min (p90 ~${m(r[Math.floor(N * 0.9)]!)} min) at ${SEC}s per roll`);
  }
}
console.log(rows.join('\n'));
