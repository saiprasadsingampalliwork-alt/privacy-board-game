import { createGame } from './game';
import type { Action, GameEvent, GameState, PrivacyState, Seat } from './types';
import { reduce } from './game';

interface MakeOpts {
  players?: 2 | 3 | 4 | 5 | 6;
  coins?: Partial<Record<Seat, number[]>>;
  tokens?: Seat[];
  privacy?: PrivacyState | null;
  /** Seat whose turn it is (default: first player). */
  turn?: Seat;
}

export function make(opts: MakeOpts = {}): GameState {
  const s = createGame(opts.players ?? 4);
  for (const p of s.players) {
    const c = opts.coins?.[p.seat];
    if (c) p.coins = [...c, -1, -1, -1, -1].slice(0, 4);
    p.hasToken = opts.tokens?.includes(p.seat) ?? false;
    p.tokenTurns = p.hasToken ? 3 : 0;
  }
  if (opts.turn !== undefined) s.current = s.players.findIndex((p) => p.seat === opts.turn);
  s.privacy = opts.privacy ?? null;
  return s;
}

/** Applies actions in order, throwing if any is rejected. Returns the final state and all events. */
export function play(state: GameState, ...actions: Action[]): { state: GameState; events: GameEvent[] } {
  let s = state;
  const events: GameEvent[] = [];
  for (const a of actions) {
    const r = reduce(s, a);
    if (!r.ok) throw new Error(`Action ${JSON.stringify(a)} rejected: ${r.error}`);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

export const roll = (value: number): Action => ({ type: 'ROLL', value });
export const move = (coin: number): Action => ({ type: 'MOVE', coin });
export const activate: Action = { type: 'ACTIVATE_PRIVACY' };
export const cancel: Action = { type: 'CANCEL_PRIVACY' };
export const hiddenPrivacy = (seat: Seat, turnsLeft = 3, exposed = false): PrivacyState => ({
  seat,
  turnsLeft,
  exposed,
});
export const has = (events: GameEvent[], type: GameEvent['type']): boolean =>
  events.some((e) => e.type === type);
