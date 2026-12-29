/**
 * Seat = a colour and its place at the table. On the 4-player board seats 0–3 run clockwise. On the 6-player ring
 * the clockwise order is given by the board spec (0, 1, 4, 2, 3, 5), so seat ids are colours, not positions.
 */
export type Seat = 0 | 1 | 2 | 3 | 4 | 5;

export const COINS_PER_PLAYER = 4;

/**
 * Coin progress encoding (per owner), for the 4-player board:
 *   -1        in base
 *   0..50     on the shared track (0 = the owner's start square)
 *   51..55    in the owner's private home column
 *   56        finished (home)
 * Other boards use the same shape with their own numbers: see `BoardSpec` in board.ts
 * (lastTrack = loop length - 2, then `homeLength` home squares, then finished). The constants
 * below are the 4-player board's values.
 */
export const BASE = -1;
export const LAST_TRACK = 50;
export const FINISHED = 56;

export interface PlayerState {
  seat: Seat;
  coins: number[];
  hasToken: boolean;
  /** Own turns left to activate the token (3 when earned or renewed, 0 with no token). */
  tokenTurns: number;
}

export interface PrivacyState {
  seat: Seat;
  /** Own turns left, counting the current one. Starts at 3. */
  turnsLeft: number;
  /** True after a hidden coin kills: coins are visible until the owner's next turn starts. */
  exposed: boolean;
}

export type BoardId = 'cross4' | 'ring6';

export type Phase = 'awaitRoll' | 'awaitMove' | 'over';

export interface GameState {
  /** Which board is in play. Chosen from the player count and fixed for the game. */
  board: BoardId;
  /** Players in turn order. */
  players: PlayerState[];
  /** Index into `players` of the player whose turn it is. */
  current: number;
  phase: Phase;
  /** The roll waiting to be played (phase 'awaitMove'). */
  roll: number | null;
  rollsThisTurn: number;
  consecutiveSixes: number;
  privacy: PrivacyState | null;
  winner: Seat | null;
  /**
   * How the board looked when the current turn's first roll was made, so a third six can undo the
   * turn. Null until that first roll. Never sent to clients.
   */
  turnStart: TurnStart | null;
}

export interface TurnStart {
  coins: { seat: Seat; coins: number[] }[];
  /** The mover earned a privacy token during this turn. */
  tokenEarned: boolean;
  /** The mover's token and its countdown as they stood at the first roll. */
  tokenBefore: { hasToken: boolean; tokenTurns: number };
  /** Another player was hidden at the first roll, so the mover could not have activated this turn. */
  othersHidden: boolean;
  /** Privacy that ended by itself this turn because no coins were left on the track (as it stood). */
  endedPrivacy: PrivacyState | null;
  /**
   * Every coin movement this turn, oldest first: the mover's own moves and the coins they killed
   * (victim from its square to the yard). A third six undoes them newest first, so each pawn retraces its route.
   */
  moves: { seat: Seat; coin: number; from: number; to: number }[];
}

export type Action =
  | { type: 'ACTIVATE_PRIVACY' }
  | { type: 'CANCEL_PRIVACY' }
  /** The dice value is supplied by the caller so the engine stays deterministic. */
  | { type: 'ROLL'; value: number }
  | { type: 'MOVE'; coin: number }
  /**
   * The server ends the current player's turn because they are away. Valid in any phase; a pending
   * roll is dropped. The turn counts like any other for the privacy clock.
   */
  | { type: 'SKIP_TURN' };

export type PrivacyEndReason = 'expired' | 'cancelled' | 'noCoins' | 'left';

/** One step of the undo: a coin goes from `from` back to `to` (the undo list is newest move first). */
export interface Restore {
  seat: Seat;
  coin: number;
  from: number;
  to: number;
  concealed: boolean;
}

export type GameEvent =
  | { type: 'turnStarted'; seat: Seat }
  | { type: 'turnSkipped'; seat: Seat }
  | { type: 'playerLeft'; seat: Seat }
  | { type: 'turnEnded'; seat: Seat }
  | { type: 'privacyActivated'; seat: Seat }
  | { type: 'privacyEnded'; seat: Seat; reason: PrivacyEndReason }
  | { type: 'privacyExposed'; seat: Seat }
  | { type: 'privacyRehidden'; seat: Seat }
  /** A third six undid the turn, and privacy that had ended only for lack of coins on the track is back. */
  | { type: 'privacyRestored'; seat: Seat }
  | { type: 'rolled'; seat: Seat; value: number }
  | { type: 'sixVoided'; seat: Seat }
  /**
   * The third six undid the whole turn: every coin that changed goes back to where it stood at the
   * start of the turn. `concealed` entries belong to the hidden player; only their owner is told.
   */
  | { type: 'turnRolledBack'; seat: Seat; restores: Restore[]; tokenLost: boolean }
  | { type: 'noMoves'; seat: Seat; concealed: boolean }
  | {
      type: 'moved';
      seat: Seat;
      coin: number;
      from: number;
      to: number;
      /** Progress values visited, one per hop. */
      path: number[];
      /** The mover was hidden when the move began. */
      concealed: boolean;
    }
  | {
      type: 'killed';
      seat: Seat;
      victim: Seat;
      victimCoin: number;
      killerCoin: number;
      /** Absolute track square (0..51) where the kill happened. */
      square: number;
    }
  | { type: 'tokenEarned'; seat: Seat }
  /** The token was not activated within its 3 turns. */
  | { type: 'tokenExpired'; seat: Seat }
  | { type: 'finished'; seat: Seat; coin: number }
  | { type: 'won'; seat: Seat };

/** What an observer is told when a hidden player acts: that they acted, nothing more. */
export type HiddenMoveEvent = { type: 'hiddenMove'; seat: Seat };
export type ViewEvent = GameEvent | HiddenMoveEvent;

export type ReduceResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: string };
