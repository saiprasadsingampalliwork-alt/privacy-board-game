/**
 * DEV ONLY. Raw-state editing for reproducing cases. Only referenced from branches guarded by
 * `import.meta.env.DEV`, so production builds drop it (see `npm run verify:prod`).
 * This is the one deliberate exception, besides useGame.ts, to "UI never touches raw state".
 */
import { type GameState, isOnTrackOn, type Seat, specOf } from '../engine';

export interface DevSnapshot {
  seats: Seat[];
  coins: Record<number, number[]>;
  tokens: Record<number, boolean>;
  privacy: { seat: Seat; turnsLeft: number; exposed: boolean } | null;
  turn: Seat;
}

export interface DevPatch {
  coins?: Partial<Record<Seat, number[]>>;
  tokens?: Partial<Record<Seat, boolean>>;
  /** Turns left on a token being given (default 3). */
  tokenTurns?: Partial<Record<Seat, number>>;
  privacy?: { seat: Seat; turnsLeft: number; exposed: boolean } | null;
  turn?: Seat;
}

export function devSnapshot(state: GameState): DevSnapshot {
  return {
    seats: state.players.map((p) => p.seat),
    coins: Object.fromEntries(state.players.map((p) => [p.seat, [...p.coins]])),
    tokens: Object.fromEntries(state.players.map((p) => [p.seat, p.hasToken])),
    privacy: state.privacy ? { ...state.privacy } : null,
    turn: state.players[state.current]!.seat,
  };
}

export type DevResult = { ok: true; state: GameState } | { ok: false; error: string };

/** Applies a patch to a copy of the state. The turn restarts at "awaiting a roll". */
export function applyDevPatch(prev: GameState, patch: DevPatch): DevResult {
  const s = structuredClone(prev);
  for (const [seatKey, coins] of Object.entries(patch.coins ?? {})) {
    const p = s.players.find((x) => x.seat === Number(seatKey));
    if (!p) return { ok: false, error: `Seat ${seatKey} is not in this game` };
    if (!coins || coins.length !== p.coins.length) return { ok: false, error: `Each player needs ${p.coins.length} coins` };
    if (coins.some((c) => !Number.isInteger(c) || c < -1 || c > specOf(s).finished)) {
      return { ok: false, error: 'Coin positions must be whole numbers from -1 to the finish square' };
    }
    p.coins = [...coins];
  }
  for (const [seatKey, has] of Object.entries(patch.tokens ?? {})) {
    const p = s.players.find((x) => x.seat === Number(seatKey));
    if (p && has !== undefined) {
      p.hasToken = has;
      p.tokenTurns = has ? p.tokenTurns || 3 : 0;
    }
  }
  for (const [seatKey, n] of Object.entries(patch.tokenTurns ?? {})) {
    const p = s.players.find((x) => x.seat === Number(seatKey));
    if (p?.hasToken && n !== undefined) p.tokenTurns = n;
  }
  if (patch.privacy !== undefined) {
    if (patch.privacy === null) s.privacy = null;
    else {
      const hp = s.players.find((x) => x.seat === patch.privacy!.seat);
      if (!hp) return { ok: false, error: 'Privacy seat is not in this game' };
      if (!hp.coins.some((c) => isOnTrackOn(specOf(s), c))) return { ok: false, error: 'A hidden player needs a coin on the track' };
      if (![1, 2, 3].includes(patch.privacy.turnsLeft)) return { ok: false, error: 'Turns left must be 1–3' };
      s.privacy = { ...patch.privacy };
    }
  } else if (s.privacy && !s.players.find((x) => x.seat === s.privacy!.seat)!.coins.some((c) => isOnTrackOn(specOf(s), c))) {
    return { ok: false, error: 'That would leave the hidden player with no coin on the track' };
  }
  if (patch.turn !== undefined) {
    const idx = s.players.findIndex((x) => x.seat === patch.turn);
    if (idx < 0) return { ok: false, error: 'Turn seat is not in this game' };
    s.current = idx;
  }
  s.phase = 'awaitRoll';
  s.roll = null;
  s.rollsThisTurn = 0;
  s.consecutiveSixes = 0;
  s.winner = null;
  return { ok: true, state: s };
}

/** Parses "6, 6 3" into dice values, or null if anything is not 1–6. */
export function parseRolls(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  const nums = parts.map(Number);
  return nums.every((n) => Number.isInteger(n) && n >= 1 && n <= 6) ? nums : null;
}

/**
 * Presets use seats 0 and 2, which exist in every game size.
 * Seat 0 start = square 0; seat 2 start = square 26 (so seat 2 progress p is square (26+p) % 52).
 */
export interface Preset {
  label: string;
  hint: string;
  patch: DevPatch;
  rolls: number[];
}
const hidden0 = { seat: 0 as Seat, turnsLeft: 3, exposed: false };
export const PRESETS: Preset[] = [
  {
    label: 'Hidden coin kills',
    hint: 'Red (hidden) rolls 2: peek, click the coin, kill Yellow on square 6.',
    patch: { coins: { 0: [4, -1, -1, -1], 2: [32, -1, -1, -1] }, tokens: { 0: false, 2: false }, privacy: hidden0, turn: 0 },
    rolls: [2],
  },
  {
    label: 'Kill a hidden coin',
    hint: 'Yellow is hidden on square 6. Red rolls 2 and kills it.',
    patch: {
      coins: { 0: [4, -1, -1, -1], 2: [32, 40, -1, -1] },
      tokens: { 0: false, 2: false },
      privacy: { seat: 2, turnsLeft: 3, exposed: false },
      turn: 0,
    },
    rolls: [2],
  },
  {
    label: 'Hidden stack killed',
    hint: 'Two hidden Red coins stacked on square 10. Yellow rolls 2.',
    patch: { coins: { 0: [10, 10, 20, -1], 2: [34, -1, -1, -1] }, tokens: { 0: false, 2: false }, privacy: hidden0, turn: 2 },
    rolls: [2],
  },
  {
    label: 'Hidden on safe square',
    hint: 'Red hidden on safe square 8. Yellow rolls 4 and lands there: no kill.',
    patch: { coins: { 0: [8, -1, -1, -1], 2: [30, -1, -1, -1] }, tokens: { 0: false, 2: false }, privacy: hidden0, turn: 2 },
    rolls: [4],
  },
  {
    label: 'Privacy ends (no coins)',
    hint: 'Red hidden with one coin at 54. Peek, roll 2, finish it: privacy ends.',
    patch: { coins: { 0: [54, -1, -1, -1], 2: [10, -1, -1, -1] }, tokens: { 0: false, 2: false }, privacy: hidden0, turn: 0 },
    rolls: [2],
  },
  {
    label: 'Token ready',
    hint: 'Red holds a token and has a coin out: "Go private" is available.',
    patch: { coins: { 0: [5, -1, -1, -1], 2: [20, -1, -1, -1] }, tokens: { 0: true, 2: false }, privacy: null, turn: 0 },
    rolls: [3, 3, 3],
  },
  {
    label: 'Token expires soon',
    hint: 'Red holds a token with 1 turn left. Roll without going private and watch the token expire.',
    patch: { coins: { 0: [5, -1, -1, -1], 2: [20, -1, -1, -1] }, tokens: { 0: true, 2: false }, tokenTurns: { 0: 1 }, privacy: null, turn: 0 },
    rolls: [3, 3],
  },
  {
    label: 'Expires next turn',
    hint: 'Red hidden with 1 turn left: it ends when this turn ends.',
    patch: {
      coins: { 0: [5, -1, -1, -1], 2: [20, -1, -1, -1] },
      tokens: { 0: false, 2: false },
      privacy: { seat: 0, turnsLeft: 1, exposed: false },
      turn: 0,
    },
    rolls: [3],
  },
  {
    label: 'Triple six',
    hint: 'Red rolls 6, 6, 6: the third six undoes the whole turn.',
    patch: { coins: { 0: [10, -1, -1, -1], 2: [30, -1, -1, -1] }, tokens: { 0: false, 2: false }, privacy: null, turn: 0 },
    rolls: [6, 6, 6],
  },
];
