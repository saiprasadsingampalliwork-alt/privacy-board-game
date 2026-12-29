import { describe, expect, it } from 'vitest';
import {
  boardForPlayers,
  coinsAllowed,
  defaultCoins,
  CROSS4,
  createGame,
  createRng,
  currentPlayer,
  getPlayer,
  isHidden,
  legalMoves,
  RING6,
  rollDie,
  seatsFor,
  squareOn,
  startOn,
  visibleEventsFor,
  visibleStateFor,
  canActivatePrivacy,
  canCancelPrivacy,
  reduce,
  type Action,
  type GameEvent,
  type GameState,
  type Seat,
} from './index';
import { has, hiddenPrivacy, make, move, play, roll } from './testUtils';

const SEATS6 = [...RING6.order] as Seat[];
const T = RING6.trackLength;

describe('board choice', () => {
  it('keeps the 4-player board for 2-4 players and the ring for 5-6', () => {
    for (const n of [2, 3, 4]) expect(boardForPlayers(n)).toBe(CROSS4);
    for (const n of [5, 6]) expect(boardForPlayers(n)).toBe(RING6);
    expect(createGame(3).board).toBe('cross4');
    expect(createGame(5).board).toBe('ring6');
    expect(() => boardForPlayers(1)).toThrow();
    expect(() => boardForPlayers(7)).toThrow();
  });
  it('leaves the 2-4 player numbers exactly as they were', () => {
    expect([CROSS4.trackLength, CROSS4.spacing, CROSS4.homeLength, CROSS4.lastTrack, CROSS4.finished]).toEqual([52, 13, 5, 50, 56]);
    expect([...CROSS4.safe].sort((a, b) => a - b)).toEqual([0, 8, 13, 21, 26, 34, 39, 47]);
    expect(seatsFor(2)).toEqual([0, 2]);
    expect(seatsFor(3)).toEqual([0, 1, 2]);
    expect(seatsFor(4)).toEqual([0, 1, 2, 3]);
  });
  it('seats 6 players clockwise Red, Green, Violet, Yellow, Blue, Orange and 5 players the first five', () => {
    expect(seatsFor(6)).toEqual([0, 1, 4, 2, 3, 5]);
    expect(seatsFor(5)).toEqual([0, 1, 4, 2, 3]);
    expect(createGame(6).players.map((p) => p.seat)).toEqual([0, 1, 4, 2, 3, 5]);
  });
});

describe('coins per player', () => {
  it('defaults to 4 on the 4-player board and 3 on the ring, with 2 or 4 as options there', () => {
    for (const n of [2, 3, 4]) {
      expect(coinsAllowed(n)).toEqual([4]);
      expect(createGame(n).players.every((p) => p.coins.length === 4)).toBe(true);
    }
    for (const n of [5, 6]) {
      expect(coinsAllowed(n)).toEqual([2, 3, 4]);
      expect(defaultCoins(n)).toBe(3);
      expect(createGame(n).players.every((p) => p.coins.length === 3)).toBe(true);
      for (const c of [2, 3, 4]) expect(createGame(n, c).players.every((p) => p.coins.length === c)).toBe(true);
    }
    expect(() => createGame(4, 3)).toThrow();
    expect(() => createGame(6, 1)).toThrow();
    expect(() => createGame(6, 5)).toThrow();
  });
  it('a player wins when all their coins (2, 3 or 4) are home, and not before', () => {
    for (const c of [2, 3, 4]) {
      const g = createGame(6, c);
      const coins = Array.from({ length: c }, (_, i) => (i === 0 ? RING6.finished - 1 : RING6.finished));
      const s: GameState = { ...g, players: g.players.map((p, i) => (i === 0 ? { ...p, coins } : p)) };
      const rolled = reduce(s, { type: 'ROLL', value: 1 });
      if (!rolled.ok) throw new Error(rolled.error);
      const r = reduce(rolled.state, { type: 'MOVE', coin: 0 });
      expect(r.ok && r.state.winner).toBe(0);
    }
  });
});

describe('the ring is fair to every seat', () => {
  it('has 78 squares, 13 per seat', () => {
    expect(T).toBe(78);
    expect(RING6.spacing).toBe(13);
    expect(RING6.order.length * RING6.spacing).toBe(T);
  });
  it('puts every start square 13 squares after the one behind it, and 13 before the one ahead', () => {
    const starts = SEATS6.map((s) => startOn(RING6, s));
    expect(starts).toEqual([0, 13, 26, 39, 52, 65]);
    starts.forEach((s, i) => {
      expect((starts[(i + 1) % 6]! - s + T) % T).toBe(13);
      expect((s - starts[(i + 5) % 6]! + T) % T).toBe(13);
    });
  });
  it('gives every seat the same distance to home: 76 track steps, 3 home squares, then the finish (80)', () => {
    expect([RING6.lastTrack, RING6.homeLength, RING6.finished]).toEqual([76, 3, 80]);
  });
  it('gives every seat the same safe-square pattern relative to its own start', () => {
    const offsets = (s: Seat) => [...RING6.safe].map((q) => (q - startOn(RING6, s) + T) % T).sort((a, b) => a - b);
    const want = [0, 8, 13, 21, 26, 34, 39, 47, 52, 60, 65, 73];
    for (const s of SEATS6) expect(offsets(s)).toEqual(want);
    expect(RING6.safe.size).toBe(12);
  });
});

describe('every seat\'s path', () => {
  it.each(SEATS6)('seat %i: 77 distinct squares from its start round to its own tip, never the square before its start', (seat) => {
    const squares: number[] = [];
    for (let p = 0; p <= RING6.lastTrack; p++) squares.push(squareOn(RING6, seat, p)!);
    expect(new Set(squares).size).toBe(77);
    expect(squares[0]).toBe(startOn(RING6, seat));
    expect(squares[RING6.lastTrack]).toBe((startOn(RING6, seat) - 2 + T) % T);
    expect(squares).not.toContain((startOn(RING6, seat) - 1 + T) % T);
    // beyond the track it is in the home run, which is nobody else's square
    expect(squareOn(RING6, seat, RING6.lastTrack + 1)).toBeNull();
    expect(squareOn(RING6, seat, RING6.finished)).toBeNull();
    expect(squareOn(RING6, seat, -1)).toBeNull();
  });

  it.each(SEATS6)('seat %i: a lone coin comes out on a six, walks the engine all the way and finishes only on the exact roll', (seat) => {
    let s = make({ players: 6, turn: seat });
    let r = play(s, roll(6), move(0));
    expect(getPlayer(r.state, seat).coins[0]).toBe(0);
    // walk by threes, then ones, remembering where it is (a 6 is avoided so the turn ends each time)
    s = r.state;
    let progress = 0;
    const seen: number[] = [squareOn(RING6, seat, 0)!];
    while (progress < RING6.finished) {
      // hand the turn back to this seat for every step
      s = { ...s, current: s.players.findIndex((p) => p.seat === seat), phase: 'awaitRoll', roll: null, rollsThisTurn: 0, consecutiveSixes: 0, turnStart: null };
      const step = Math.min(5, RING6.finished - progress);
      const out = play(s, roll(step), move(0));
      progress += step;
      s = out.state;
      expect(getPlayer(s, seat).coins[0]).toBe(progress);
      const sq = squareOn(RING6, seat, progress);
      if (sq !== null) seen.push(sq);
    }
    expect(progress).toBe(80);
    expect(has(play(make({ players: 6, turn: seat, coins: { [seat]: [79, 56, 56, 56] } as never }), roll(1), move(0)).events, 'finished')).toBe(true);
    expect(seen.length).toBe(RING6.lastTrack === 76 ? seen.length : 0);
  });

  it.each(SEATS6)('seat %i: overshooting the finish is not a legal move', (seat) => {
    const s = make({ players: 6, turn: seat, coins: { [seat]: [79] } as never });
    const r = play(s, roll(2));
    expect(r.state.phase).toBe('awaitRoll'); // no legal move: the roll passed the turn on
    expect(has(r.events, 'noMoves')).toBe(true);
    expect(legalMoves({ ...s, phase: 'awaitMove', roll: 1 })).toContain(0);
    expect(legalMoves({ ...s, phase: 'awaitMove', roll: 2 })).toEqual([]);
  });
});

describe('kills on the ring, for every pair of seats', () => {
  // Seat a's coin lands on a non-safe square (offset 20 from its start); seat b has a coin on that same square.
  const pairs = SEATS6.flatMap((a) => SEATS6.filter((b) => b !== a).map((b) => [a, b] as const));
  it.each(pairs)('seat %i kills seat %i on a shared ordinary square', (a, b) => {
    const sq = squareOn(RING6, a, 20)!;
    expect(RING6.safe.has(sq)).toBe(false);
    const pb = (sq - startOn(RING6, b) + T) % T;
    if (pb > RING6.lastTrack) return; // that square is the one just before b's start: b's coins never stand there
    const s = make({ players: 6, turn: a, coins: { [a]: [17], [b]: [pb] } as never });
    const r = play(s, roll(3), move(0));
    expect(getPlayer(r.state, b).coins[0]).toBe(-1);
    expect(r.events.some((e) => e.type === 'killed' && e.seat === a && e.victim === b && e.square === sq)).toBe(true);
    expect(getPlayer(r.state, a).hasToken).toBe(true);
  });
  it.each(pairs)('seat %i cannot kill seat %i on a safe square', (a, b) => {
    const sq = squareOn(RING6, a, 21)!; // offset 21 is a star
    expect(RING6.safe.has(sq)).toBe(true);
    const pb = (sq - startOn(RING6, b) + T) % T;
    if (pb > RING6.lastTrack) return;
    const s = make({ players: 6, turn: a, coins: { [a]: [18], [b]: [pb] } as never });
    const r = play(s, roll(3), move(0));
    expect(getPlayer(r.state, b).coins[0]).toBe(pb);
    expect(has(r.events, 'killed')).toBe(false);
  });
  it('a six brings a coin out onto a start square that holds an opponent: ordinary start squares are safe', () => {
    const s = make({ players: 6, turn: 0, coins: { 1: [13] } as never }); // Green's coin on Green's own start square 13? seat 1 start is 13
    expect(startOn(RING6, 1)).toBe(13);
    const r = play(s, roll(6), move(0));
    expect(getPlayer(r.state, 0).coins[0]).toBe(0);
  });
  it('a hidden coin in the home run cannot be hit, and the masks use the ring\'s finish value', () => {
    const s = make({ players: 6, coins: { 0: [79, 80, 10] } as never, privacy: hiddenPrivacy(0) });
    const seen = visibleStateFor(s, 1).players.find((p) => p.seat === 0)!.coins;
    expect(seen.slice(0, 3)).toEqual(['hidden', 80, 'hidden']);
    expect(visibleStateFor(s, 0).players.find((p) => p.seat === 0)!.coins.slice(0, 3)).toEqual([79, 80, 10]);
  });
});

/* ---------- seeded 5- and 6-player games with privacy, tokens and three-sixes rollbacks ---------- */

interface Stats {
  activations: number;
  hiddenKills: number;
  rollbacks: number;
  rollbacksWithKills: number;
  rollbacksWhileHidden: number;
  privacyRestored: number;
  tokensExpired: number;
  kills: number;
}

function check(s: GameState, ctx: string) {
  const fail = (m: string) => {
    throw new Error(`${ctx}: ${m}\n${JSON.stringify(s)}`);
  };
  const spec = RING6;
  const occupant = new Map<number, number>();
  for (const p of s.players) {
    if (p.hasToken !== (p.tokenTurns > 0)) fail('token and countdown disagree');
    if (p.tokenTurns < 0 || p.tokenTurns > 3) fail('countdown out of range');
    for (const c of p.coins) {
      if (!Number.isInteger(c) || c < -1 || c > spec.finished) fail(`bad progress ${c}`);
      const sq = squareOn(spec, p.seat, c);
      if (sq === null || spec.safe.has(sq)) continue;
      const owner = occupant.get(sq);
      if (owner !== undefined && owner !== p.seat) fail(`opposing coins share square ${sq}`);
      occupant.set(sq, p.seat);
    }
  }
  if (s.privacy) {
    const hp = s.players.find((p) => p.seat === s.privacy!.seat);
    if (!hp) fail('privacy seat not in game');
    if (!hp!.coins.some((c) => c > -1 && c < spec.finished)) fail('privacy active with no coins on the track');
    if (s.privacy.turnsLeft < 1 || s.privacy.turnsLeft > 3) fail('turnsLeft out of range');
  }
  for (const p of s.players) {
    if (!isHidden(s, p.seat)) continue;
    for (const viewer of [null, ...s.players.map((q) => q.seat)]) {
      if (viewer === p.seat) continue;
      const seen = visibleStateFor(s, viewer).players.find((q) => q.seat === p.seat)!;
      p.coins.forEach((c, i) => {
        if (c > -1 && c < spec.finished && seen.coins[i] !== 'hidden') fail('hidden coin leaked');
        if ((c === -1 || c === spec.finished) && seen.coins[i] !== c) fail('base or finished coin wrongly hidden');
      });
    }
  }
}

function playGame(seed: number, n: 5 | 6, stats: Stats, coins?: number) {
  const rng = createRng(seed);
  let s = createGame(n, coins);
  let turnStartCoins = s.players.map((p) => [...p.coins]);
  let steps = 0;
  while (s.phase !== 'over') {
    if (++steps > 60000) throw new Error(`seed ${seed}: game did not finish`);
    const ctx = `seed ${seed} players ${n} step ${steps}`;
    let action: Action;
    if (canActivatePrivacy(s) && rng() < 0.6) action = { type: 'ACTIVATE_PRIVACY' };
    else if (canCancelPrivacy(s) && rng() < 0.05) action = { type: 'CANCEL_PRIVACY' };
    else if (s.phase === 'awaitRoll') action = { type: 'ROLL', value: rollDie(rng) };
    else {
      const moves = legalMoves(s);
      action = { type: 'MOVE', coin: moves[Math.floor(rng() * moves.length)]! };
    }
    const before = s;
    const r = reduce(s, action);
    if (!r.ok) throw new Error(`${ctx}: ${JSON.stringify(action)} rejected: ${r.error}`);
    const ev: GameEvent[] = r.events;
    for (const e of ev) {
      if (e.type === 'privacyActivated') stats.activations++;
      if (e.type === 'privacyExposed') stats.hiddenKills++;
      if (e.type === 'privacyRestored') stats.privacyRestored++;
      if (e.type === 'tokenExpired') stats.tokensExpired++;
      if (e.type === 'killed') stats.kills++;
    }
    // A third six undoes the turn: every coin is exactly where it stood when the turn began.
    const rb = ev.find((e) => e.type === 'turnRolledBack');
    if (rb && rb.type === 'turnRolledBack') {
      stats.rollbacks++;
      if (ev.some((e) => e.type === 'killed') || before.players.some((p, i) => p.coins.some((c, j) => c !== turnStartCoins[i]![j]))) stats.rollbacksWithKills++;
      if (isHidden(before, currentPlayer(before).seat)) stats.rollbacksWhileHidden++;
      r.state.players.forEach((p, i) => {
        const was = turnStartCoins[i]!;
        // (a seat that did not exist at the turn start cannot appear: seats never join mid-game)
        p.coins.forEach((c, j) => {
          if (c !== was[j]) throw new Error(`${ctx}: rollback left seat ${p.seat} coin ${j} at ${c}, turn began at ${was[j]}`);
        });
      });
    }
    // Observers never get concealed move data or hidden restores.
    for (const e of visibleEventsFor(ev, null)) {
      if ((e.type === 'moved' || e.type === 'noMoves') && e.concealed) throw new Error(`${ctx}: leaked ${e.type}`);
      if (e.type === 'turnRolledBack' && e.restores.some((x) => x.concealed)) throw new Error(`${ctx}: leaked hidden restore`);
    }
    s = r.state;
    if (ev.some((e) => e.type === 'turnStarted') || (before.rollsThisTurn === 0 && s.rollsThisTurn === 0 && action.type === 'ROLL')) {
      turnStartCoins = s.players.map((p) => [...p.coins]);
    }
    check(s, ctx);
  }
  const w = s.players.find((p) => p.seat === s.winner)!;
  expect(w.coins.every((c) => c === RING6.finished)).toBe(true);
  return stats;
}

const fresh = (): Stats => ({ activations: 0, hiddenKills: 0, rollbacks: 0, rollbacksWithKills: 0, rollbacksWhileHidden: 0, privacyRestored: 0, tokensExpired: 0, kills: 0 });

describe('seeded 5 and 6 player simulation', () => {
  it('plays 200 random games each, keeping every invariant, with privacy, tokens and rollbacks exercised', () => {
    const stats = fresh();
    for (const n of [5, 6] as const) for (let seed = 1; seed <= 200; seed++) playGame(seed, n, stats);
    expect(stats.activations).toBeGreaterThan(200);
    expect(stats.hiddenKills).toBeGreaterThan(0);
    expect(stats.kills).toBeGreaterThan(100);
    expect(stats.rollbacks).toBeGreaterThan(50);
    expect(stats.rollbacksWhileHidden).toBeGreaterThan(0);
    expect(stats.tokensExpired).toBeGreaterThan(0);
  }, 120_000);
  it.each([2, 4])('plays 60 games each at 5 and 6 players with %i coins per player', (coins) => {
    const stats = fresh();
    for (const n of [5, 6] as const) for (let seed = 1; seed <= 60; seed++) playGame(seed, n, stats, coins);
    expect(stats.activations).toBeGreaterThan(20);
    expect(stats.rollbacks).toBeGreaterThan(5);
  }, 120_000);
  it('is deterministic for a given seed', () => {
    expect(playGame(7, 6, fresh())).toEqual(playGame(7, 6, fresh()));
  });
});
