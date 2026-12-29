import type { Seat, ViewEvent, ViewState } from '../engine';
import type { EmojiId } from '../shared/emoji';

/**
 * Messages between client and server. Nothing here can carry raw game state:
 * the server only ever sends a recipient's own filtered view and filtered events.
 */

export interface LogLine {
  id: number;
  text: string;
}

/** What a client may ask for. The server decides dice values and the auto-move coin. */
export type ClientIntent =
  | { type: 'ROLL' }
  | { type: 'MOVE'; coin: number }
  | { type: 'ACTIVATE_PRIVACY' }
  | { type: 'CANCEL_PRIVACY' }
  /** Play the single waiting move (only valid when the server said one is pending). */
  | { type: 'AUTO_MOVE' };

export type RoomPhase = 'lobby' | 'playing' | 'over';

export interface PlayerInfo {
  id: string;
  name: string;
  /** Null until the game starts. */
  seat: Seat | null;
  connected: boolean;
  /** Disconnected for longer than the grace period: their turns are skipped until they return. */
  away: boolean;
  isHost: boolean;
  you: boolean;
}

/** Why nobody can act right now. */
export type Pause =
  /** Someone just dropped: everyone waits up to `msLeft` for them to come back. */
  | { kind: 'reconnect'; msLeft: number }
  /** Fewer than two players are connected: the game waits as long as it takes. */
  | { kind: 'alone' };

export interface RoomInfo {
  code: string;
  phase: RoomPhase;
  players: PlayerInfo[];
  youId: string;
  /** Null while the game is running normally (or not running at all). */
  pause: Pause | null;
  /** No new players can join (the game has started once). */
  closed: boolean;
  /** Coins each player gets when 5 or 6 play (2, 3 or 4; the host chooses). 2-4 players always get 4. */
  coins: number;
}

export interface GameFrameMsg {
  /** Increases with every accepted action; clients ignore anything not newer. */
  seq: number;
  view: ViewState;
  events: ViewEvent[];
  /** Public log lines produced by this action (the same for every recipient). */
  lines: LogLine[];
  /** True only for the current player when exactly one distinct move is waiting. */
  autoMove: boolean;
}

/** A reaction, as everyone in the room sees it. The sender is the seat the server knows, never a claim by the client. */
export interface ReactionMsg {
  seat: Seat;
  emoji: EmojiId;
}

export interface GameSnapshotMsg {
  seq: number;
  view: ViewState;
  /** Recent public log. */
  log: LogLine[];
  autoMove: boolean;
}

export type ErrorCode =
  | 'bad_request'
  | 'not_found'
  | 'room_full'
  | 'already_started'
  | 'rate_limited'
  | 'not_host'
  | 'not_enough_players'
  | 'players_offline'
  | 'not_in_room'
  | 'not_your_turn'
  | 'illegal'
  | 'paused'
  | 'wrong_phase';

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: ErrorCode; message: string; retryAfterMs?: number };

export type JoinAck = Ack<{ code: string; token: string; playerId: string }>;

export interface ClientToServer {
  'room:create': (req: { name: string }, ack: (r: JoinAck) => void) => void;
  /** With a token this re-binds a returning player to their seat. */
  'room:join': (req: { code: string; name: string; token?: string }, ack: (r: JoinAck) => void) => void;
  /** Host only, in the lobby: coins per player for 5-6 player games. */
  'room:setCoins': (req: { coins: number }, ack: (r: Ack) => void) => void;
  'room:start': (ack: (r: Ack) => void) => void;
  /** Leaves for good. In a running game this removes the player's coins. */
  'room:leave': (ack: (r: Ack) => void) => void;
  /** Host only, after a game ends: back to the lobby with the same players. */
  'room:rematch': (ack: (r: Ack) => void) => void;
  'game:action': (intent: ClientIntent, ack: (r: Ack) => void) => void;
  'game:resync': () => void;
  /** Emoji reaction. Allowed at any time during a game, whoever's turn it is. Never touches the game. */
  'game:react': (req: { emoji: EmojiId }, ack: (r: Ack) => void) => void;
}

export interface ServerToClient {
  'room:update': (info: RoomInfo) => void;
  'game:frame': (msg: GameFrameMsg) => void;
  'game:snapshot': (msg: GameSnapshotMsg) => void;
  'game:reaction': (msg: ReactionMsg) => void;
}
