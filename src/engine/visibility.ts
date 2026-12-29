import { canActivatePrivacy, canCancelPrivacy, currentPlayer, isHidden, legalMoves, specOf } from './game';
import type { BoardId, GameEvent, GameState, PrivacyState, Phase, Seat, ViewEvent } from './types';

export interface ViewPlayer {
  seat: Seat;
  /** Progress per coin, or 'hidden' for a concealed coin on the track. */
  coins: (number | 'hidden')[];
  hasToken: boolean;
  /** Own turns left to activate the token (0 without one). Public, like the token itself. */
  tokenTurns: number;
}

/** What a given viewer is allowed to know. Contains no hidden coin positions. */
export interface ViewState {
  /** Which board is in play, so the screen knows how to draw it. */
  board: BoardId;
  players: ViewPlayer[];
  current: number;
  phase: Phase;
  roll: number | null;
  rollsThisTurn: number;
  privacy: PrivacyState | null;
  winner: Seat | null;
  /** Movable coins; only filled for the current player's own view (never for observers). */
  legalMoves: number[];
  /** The current player may activate privacy right now. */
  canActivate: boolean;
  /** The current player is the hidden player and may cancel right now. */
  canCancel: boolean;
}

/**
 * State as seen by `viewer` (a seat, or null for someone who is not the owner).
 * Hidden coins on the track are masked unless the viewer owns them.
 * Base and finished coins are always visible.
 */
export function visibleStateFor(state: GameState, viewer: Seat | null): ViewState {
  const cur = currentPlayer(state).seat;
  const finished = specOf(state).finished;
  return {
    board: state.board,
    players: state.players.map((p) => {
      const mask = isHidden(state, p.seat) && viewer !== p.seat;
      return {
        seat: p.seat,
        hasToken: p.hasToken,
        tokenTurns: p.tokenTurns,
        coins: p.coins.map((c) => (mask && c > -1 && c < finished ? 'hidden' : c)),
      };
    }),
    current: state.current,
    phase: state.phase,
    roll: state.roll,
    rollsThisTurn: state.rollsThisTurn,
    privacy: state.privacy ? { ...state.privacy } : null,
    winner: state.winner,
    legalMoves: viewer !== null && viewer === cur ? legalMoves(state) : [],
    canActivate: canActivatePrivacy(state),
    canCancel: canCancelPrivacy(state),
  };
}

/**
 * Events as seen by `viewer`. A concealed move (or a concealed "no legal move")
 * is collapsed to a bare `hiddenMove` for everyone but the owner: no coin id,
 * no from/to, no path. Everything else is already public by the rules
 * (rolls, kills, privacy changes, tokens).
 */
export function visibleEventsFor(events: readonly GameEvent[], viewer: Seat | null): ViewEvent[] {
  return events.map((e): ViewEvent => {
    if (e.type === 'turnRolledBack') {
      // Coins under the smoke go back unseen: only their owner is told where.
      return { ...e, restores: e.restores.filter((r) => !r.concealed || r.seat === viewer) };
    }
    if ((e.type === 'moved' || e.type === 'noMoves') && e.concealed && e.seat !== viewer) {
      return { type: 'hiddenMove', seat: e.seat };
    }
    return e;
  });
}
