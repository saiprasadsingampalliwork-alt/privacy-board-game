import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  autoMoveCoin,
  coinsAllowed,
  createGame,
  currentPlayer,
  defaultCoins,
  type Action,
  type GameEvent,
  type GameState,
  reduce,
  removePlayer,
  type ReduceResult,
  type Seat,
  seatsFor,
  visibleEventsFor,
  visibleStateFor,
} from '../src/engine';
import type {
  Ack,
  ClientIntent,
  ErrorCode,
  GameFrameMsg,
  GameSnapshotMsg,
  JoinAck,
  LogLine,
  Pause,
  PlayerInfo,
  RoomInfo,
  RoomPhase,
  ServerToClient,
} from '../src/net/protocol';
import { describeEvent } from '../src/shared/describe';
import { EMOJI_COOLDOWN_MS, isEmojiId } from '../src/shared/emoji';
import type { ServerConfig } from './config';
import { RateLimiter } from './rateLimit';

export type Send = <K extends keyof ServerToClient>(
  memberId: string,
  event: K,
  payload: Parameters<ServerToClient[K]>[0],
) => void;

interface Member {
  id: string;
  token: string;
  name: string;
  seat: Seat | null;
  connected: boolean;
  /** Socket that currently owns this member; stale sockets cannot flip presence. */
  connId: string | null;
  lobbyTimer: ReturnType<typeof setTimeout> | null;
  /** In a running game: dropped for longer than the grace period, so their turns are skipped. */
  away: boolean;
  graceEndsAt: number;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

interface Room {
  code: string;
  phase: RoomPhase;
  hostId: string;
  members: Member[];
  /** Coins per player for 5-6 player games (the host's choice). */
  coins: number;
  game: GameState | null;
  seq: number;
  log: LogLine[];
  nextLine: number;
  lastConnectedAt: number;
  /** A game has been started at least once: nobody new may join any more. */
  started: boolean;
  skipTimer: ReturnType<typeof setTimeout> | null;
}

export interface Deps {
  now: () => number;
  /** Dice. Server-side only; clients never supply a value. */
  rollDie: () => number;
}

export const defaultDeps: Deps = {
  now: Date.now,
  rollDie: () => randomInt(1, 7),
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const CODE_RE = /^[A-Z2-9]{6}$/;

const fail = (error: ErrorCode, message: string, retryAfterMs?: number) =>
  ({ ok: false, error, message, ...(retryAfterMs ? { retryAfterMs } : {}) }) as const;

export function sanitizeName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  return cleaned || fallback;
}

function tokensEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class RoomService {
  private rooms = new Map<string, Room>();
  private createLimiter: RateLimiter;
  private attemptLimiter: RateLimiter;
  private failLimiter: RateLimiter;
  /** Last reaction time per member, for the one-per-3-seconds rule. */
  private lastReaction = new Map<string, number>();

  constructor(
    private send: Send,
    private cfg: ServerConfig,
    private deps: Deps = defaultDeps,
    /** Called when a re-bind replaces a live socket, so the transport can close the old one. */
    private dropConn: (connId: string) => void = () => {},
  ) {
    const r = cfg.rate;
    this.createLimiter = new RateLimiter(r.createLimit, r.createWindowMs, deps.now);
    this.attemptLimiter = new RateLimiter(r.joinLimit, r.joinWindowMs, deps.now);
    this.failLimiter = new RateLimiter(r.failLimit, r.failWindowMs, deps.now);
  }

  // ---------- rooms and lobby ----------

  createRoom(ip: string, rawName: unknown, connId: string): JoinAck {
    const wait = this.createLimiter.blockedFor(ip);
    if (wait) return fail('rate_limited', 'Too many rooms created. Try again shortly.', wait);
    this.createLimiter.hit(ip);

    let code = '';
    do {
      code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));

    const member = this.newMember(sanitizeName(rawName, 'Player 1'), connId);
    const room: Room = {
      code,
      phase: 'lobby',
      hostId: member.id,
      members: [member],
      coins: defaultCoins(6),
      game: null,
      seq: 0,
      log: [],
      nextLine: 1,
      lastConnectedAt: this.deps.now(),
      started: false,
      skipTimer: null,
    };
    this.rooms.set(code, room);
    this.broadcastRoom(room);
    return { ok: true, code, token: member.token, playerId: member.id };
  }

  joinRoom(ip: string, rawCode: unknown, rawName: unknown, token: unknown, connId: string): JoinAck {
    const blocked = Math.max(this.failLimiter.blockedFor(ip), this.attemptLimiter.blockedFor(ip));
    if (blocked) return fail('rate_limited', 'Too many attempts. Try again later.', blocked);
    this.attemptLimiter.hit(ip);

    const refuse = (error: ErrorCode, message: string) => {
      this.failLimiter.hit(ip);
      return fail(error, message);
    };

    const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
    const room = CODE_RE.test(code) ? this.rooms.get(code) : undefined;
    // Same answer for "no such room" and "bad format" so the response is not an oracle.
    if (!room) return refuse('not_found', 'Room not found.');

    if (typeof token === 'string' && token) {
      const member = room.members.find((m) => tokensEqual(m.token, token));
      if (!member) return refuse('not_found', 'Room not found.');
      this.attach(room, member, connId);
      return { ok: true, code, token: member.token, playerId: member.id };
    }

    if (room.phase !== 'lobby' || room.started) return refuse('already_started', 'This game has already started.');
    if (room.members.length >= this.cfg.maxPlayers) return refuse('room_full', 'This room is full.');

    const member = this.newMember(sanitizeName(rawName, `Player ${room.members.length + 1}`), connId);
    room.members.push(member);
    room.lastConnectedAt = this.deps.now();
    this.broadcastRoom(room);
    return { ok: true, code, token: member.token, playerId: member.id };
  }

  /** Host only, in the lobby: how many coins each player gets in a 5-6 player game. */
  setCoins(code: string, memberId: string, coins: unknown): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (room.hostId !== memberId) return fail('not_host', 'Only the host can change this.');
    if (room.phase !== 'lobby') return fail('wrong_phase', 'The game has already started.');
    if (typeof coins !== 'number' || !coinsAllowed(6).includes(coins)) return fail('bad_request', 'Pick 2, 3 or 4 coins.');
    room.coins = coins;
    this.broadcastRoom(room);
    return { ok: true };
  }

  startGame(code: string, memberId: string): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (room.hostId !== memberId) return fail('not_host', 'Only the host can start the game.');
    if (room.phase !== 'lobby') return fail('wrong_phase', 'The game has already started.');
    if (room.members.length < 2) return fail('not_enough_players', 'You need at least 2 players.');
    if (room.members.some((m) => !m.connected)) return fail('players_offline', 'Waiting for everyone to be connected.');

    const seats = seatsFor(room.members.length);
    room.members.forEach((m, i) => {
      m.seat = seats[i]!;
      if (m.lobbyTimer) clearTimeout(m.lobbyTimer);
      m.lobbyTimer = null;
    });
    const n = room.members.length;
    room.game = createGame(n, coinsAllowed(n).includes(room.coins) ? room.coins : defaultCoins(n));
    room.phase = 'playing';
    room.started = true;
    room.seq = 0;
    room.log = [];
    this.broadcastRoom(room);
    for (const m of room.members) this.sendSnapshot(room, m);
    return { ok: true };
  }

  /** Leaves for good. In a running game the player's coins leave the board and the others play on. */
  leaveRoom(code: string, memberId: string): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');

    if (room.phase === 'playing' && room.game && member.seat !== null) {
      const result = removePlayer(room.game, member.seat);
      if (!result.ok) return fail('illegal', result.error);
      this.removeMember(room, member); // before sending, so the leaver gets no frame
      if (this.rooms.has(room.code)) {
        this.commit(room, result);
        this.broadcastRoom(room);
        this.pump(room);
      }
      return { ok: true };
    }
    this.removeMember(room, member);
    return { ok: true };
  }

  /** Host only, after a game ends: the same players go back to the lobby for another game. */
  rematch(code: string, memberId: string): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (room.hostId !== memberId) return fail('not_host', 'Only the host can start a new game.');
    if (room.phase !== 'over') return fail('wrong_phase', 'The game is not over yet.');
    room.phase = 'lobby';
    room.game = null;
    room.seq = 0;
    room.log = [];
    for (const m of room.members) {
      m.seat = null;
      m.away = false;
      if (m.graceTimer) clearTimeout(m.graceTimer);
      m.graceTimer = null;
      // Anyone not here for the new lobby is dropped after the usual lobby grace.
      if (!m.connected) m.lobbyTimer = setTimeout(() => this.removeMember(room, m), this.cfg.lobbyGraceMs);
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  // ---------- connections ----------

  disconnect(code: string, memberId: string, connId: string): void {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member || member.connId !== connId) return; // stale socket
    member.connected = false;
    member.connId = null;
    room.lastConnectedAt = this.deps.now();
    if (room.phase === 'lobby') {
      member.lobbyTimer = setTimeout(() => this.removeMember(room, member), this.cfg.lobbyGraceMs);
    } else if (room.phase === 'playing') {
      // Everyone waits a minute for them. After that their turns are skipped until they return.
      member.away = false;
      member.graceEndsAt = this.deps.now() + this.cfg.gameGraceMs;
      if (member.graceTimer) clearTimeout(member.graceTimer);
      member.graceTimer = setTimeout(() => this.markAway(room, member), this.cfg.gameGraceMs);
    }
    this.broadcastRoom(room);
    this.pump(room);
  }

  private markAway(room: Room, member: Member): void {
    member.graceTimer = null;
    if (member.connected || !room.members.includes(member)) return;
    member.away = true;
    this.broadcastRoom(room);
    this.pump(room);
  }

  /** Deletes rooms nobody has been connected to for the TTL. Returns how many were deleted. */
  sweep(): number {
    const now = this.deps.now();
    let removed = 0;
    for (const room of [...this.rooms.values()]) {
      if (room.members.some((m) => m.connected)) {
        room.lastConnectedAt = now;
      } else if (now - room.lastConnectedAt >= this.cfg.emptyRoomTtlMs) {
        this.deleteRoom(room);
        removed++;
      }
    }
    this.createLimiter.prune();
    this.attemptLimiter.prune();
    this.failLimiter.prune();
    return removed;
  }

  dispose(): void {
    for (const room of [...this.rooms.values()]) this.deleteRoom(room);
  }

  // ---------- the game ----------

  /**
   * An emoji reaction. Does not touch the game, the sequence number or the log. The sender is taken from
   * the seat the server holds for this member, and only the six known ids are accepted.
   */
  react(code: string, memberId: string, emoji: unknown): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (!isEmojiId(emoji)) return fail('bad_request', 'Unknown reaction.');
    if ((room.phase !== 'playing' && room.phase !== 'over') || member.seat === null) {
      return fail('wrong_phase', 'Reactions are only for a running game.');
    }
    const now = this.deps.now();
    const last = this.lastReaction.get(member.id);
    if (last !== undefined && now - last < EMOJI_COOLDOWN_MS) {
      return fail('rate_limited', 'One reaction every 3 seconds.', EMOJI_COOLDOWN_MS - (now - last));
    }
    this.lastReaction.set(member.id, now);
    for (const m of room.members) {
      if (m.connected) this.send(m.id, 'game:reaction', { seat: member.seat, emoji });
    }
    return { ok: true };
  }

  handleIntent(code: string, memberId: string, intent: ClientIntent): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (room.phase !== 'playing' || !room.game) return fail('wrong_phase', 'The game is not running.');
    if (this.pauseOf(room)) return fail('paused', 'The game is paused. Waiting for players to reconnect.');
    if (member.seat === null || currentPlayer(room.game).seat !== member.seat) {
      return fail('not_your_turn', 'It is not your turn.');
    }

    let action: Action;
    switch (intent?.type) {
      case 'ROLL':
        action = { type: 'ROLL', value: this.deps.rollDie() };
        break;
      case 'MOVE':
        if (!Number.isInteger(intent.coin) || intent.coin < 0 || intent.coin > 3) {
          return fail('bad_request', 'Invalid coin.');
        }
        action = { type: 'MOVE', coin: intent.coin };
        break;
      case 'ACTIVATE_PRIVACY':
      case 'CANCEL_PRIVACY':
        action = { type: intent.type };
        break;
      case 'AUTO_MOVE': {
        const coin = room.game.phase === 'awaitMove' ? autoMoveCoin(room.game) : null;
        if (coin === null) return fail('illegal', 'There is no single move to play.');
        action = { type: 'MOVE', coin };
        break;
      }
      default:
        return fail('bad_request', 'Unknown action.');
    }

    const result = reduce(room.game, action);
    if (!result.ok) return fail('illegal', result.error);
    this.commit(room, result);
    this.pump(room);
    return { ok: true };
  }

  /** Applies an accepted engine result: stores it, logs it, and sends every player their own view. */
  private commit(room: Room, result: Extract<ReduceResult, { ok: true }>): void {
    room.game = result.state;
    room.seq++;
    if (result.state.phase === 'over') room.phase = 'over';

    const lines: LogLine[] = [];
    for (const e of visibleEventsFor(result.events, null)) {
      const text = describeEvent(e);
      if (text) lines.push({ id: room.nextLine++, text });
    }
    room.log = [...room.log, ...lines].slice(-this.cfg.logSize);

    for (const m of room.members) {
      if (m.seat !== null) this.send(m.id, 'game:frame', this.frameFor(room, m, result.events, lines));
    }
    if (room.phase === 'over') this.broadcastRoom(room);
  }

  // ---------- pausing and skipping ----------

  /** Why the game cannot proceed right now, or null. */
  private pauseOf(room: Room): Pause | null {
    if (room.phase !== 'playing') return null;
    if (room.members.filter((m) => m.connected).length < 2) return { kind: 'alone' };
    const waiting = room.members.filter((m) => !m.connected && !m.away);
    if (waiting.length === 0) return null;
    const until = Math.max(...waiting.map((m) => m.graceEndsAt));
    return { kind: 'reconnect', msLeft: Math.max(0, until - this.deps.now()) };
  }

  private currentMember(room: Room): Member | undefined {
    const seat = room.game ? currentPlayer(room.game).seat : null;
    return room.members.find((m) => m.seat === seat);
  }

  /** If it is an away player's turn and the game is not paused, schedule skipping it. */
  private pump(room: Room): void {
    if (room.skipTimer || room.phase !== 'playing' || !room.game) return;
    if (this.pauseOf(room) || this.currentMember(room)?.connected !== false) return;
    room.skipTimer = setTimeout(() => {
      room.skipTimer = null;
      if (!this.rooms.has(room.code) || room.phase !== 'playing' || !room.game) return;
      // Things may have changed during the delay: they may be back, or someone else may have dropped.
      if (this.pauseOf(room) || this.currentMember(room)?.connected !== false) return;
      const result = reduce(room.game, { type: 'SKIP_TURN' });
      if (!result.ok) return;
      this.commit(room, result);
      this.pump(room); // several away players in a row are skipped one after another
    }, this.cfg.skipDelayMs);
  }

  resync(code: string, memberId: string): void {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return;
    this.send(member.id, 'room:update', this.roomInfo(room, member));
    if (room.game && member.seat !== null) this.sendSnapshot(room, member);
  }

  // ---------- internals ----------

  private newMember(name: string, connId: string): Member {
    return {
      id: randomBytes(8).toString('hex'),
      token: randomBytes(24).toString('hex'),
      name,
      seat: null,
      connected: true,
      connId,
      lobbyTimer: null,
      away: false,
      graceEndsAt: 0,
      graceTimer: null,
    };
  }

  /** (Re)binds a member to a socket and brings them up to date. */
  private attach(room: Room, member: Member, connId: string): void {
    const old = member.connId;
    if (member.lobbyTimer) clearTimeout(member.lobbyTimer);
    member.lobbyTimer = null;
    if (member.graceTimer) clearTimeout(member.graceTimer);
    member.graceTimer = null;
    member.away = false;
    member.connected = true;
    member.connId = connId; // set before anything is sent, so messages reach the new socket
    room.lastConnectedAt = this.deps.now();
    if (old && old !== connId) this.dropConn(old);
    this.broadcastRoom(room);
    if (room.game && member.seat !== null) this.sendSnapshot(room, member);
    this.pump(room);
  }

  /** The socket currently owning a member, for the transport layer. */
  connIdOf(memberId: string): string | null {
    for (const room of this.rooms.values()) {
      const m = room.members.find((x) => x.id === memberId);
      if (m) return m.connId;
    }
    return null;
  }

  private removeMember(room: Room, member: Member): void {
    if (member.lobbyTimer) clearTimeout(member.lobbyTimer);
    if (member.graceTimer) clearTimeout(member.graceTimer);
    room.members = room.members.filter((m) => m !== member);
    this.lastReaction.delete(member.id);
    if (room.members.length === 0) return void this.deleteRoom(room);
    if (room.hostId === member.id) room.hostId = (room.members.find((m) => m.connected) ?? room.members[0]!).id;
    this.broadcastRoom(room);
  }

  private deleteRoom(room: Room): void {
    for (const m of room.members) {
      if (m.lobbyTimer) clearTimeout(m.lobbyTimer);
      if (m.graceTimer) clearTimeout(m.graceTimer);
      this.lastReaction.delete(m.id);
    }
    if (room.skipTimer) clearTimeout(room.skipTimer);
    this.rooms.delete(room.code);
  }

  private roomInfo(room: Room, viewer: Member): RoomInfo {
    const players: PlayerInfo[] = room.members.map((m) => ({
      id: m.id,
      name: m.name,
      seat: m.seat,
      connected: m.connected,
      away: m.away,
      isHost: m.id === room.hostId,
      you: m.id === viewer.id,
    }));
    return { code: room.code, phase: room.phase, players, youId: viewer.id, pause: this.pauseOf(room), closed: room.started, coins: room.coins };
  }

  private broadcastRoom(room: Room): void {
    for (const m of room.members) if (m.connected) this.send(m.id, 'room:update', this.roomInfo(room, m));
  }

  /** True only for the current player when exactly one distinct move is waiting. */
  private autoMoveFor(room: Room, seat: Seat): boolean {
    const g = room.game!;
    return g.phase === 'awaitMove' && currentPlayer(g).seat === seat && autoMoveCoin(g) !== null;
  }

  /** Each recipient's own filtered view of the new state and of what just happened. */
  private frameFor(room: Room, member: Member, events: GameEvent[], lines: LogLine[]): GameFrameMsg {
    const seat = member.seat!;
    return {
      seq: room.seq,
      view: visibleStateFor(room.game!, seat),
      events: visibleEventsFor(events, seat),
      lines,
      autoMove: this.autoMoveFor(room, seat),
    };
  }

  private sendSnapshot(room: Room, member: Member): void {
    const seat = member.seat!;
    const msg: GameSnapshotMsg = {
      seq: room.seq,
      view: visibleStateFor(room.game!, seat),
      log: room.log,
      autoMove: this.autoMoveFor(room, seat),
    };
    this.send(member.id, 'game:snapshot', msg);
  }

  // ---------- test hooks (never wired to the network) ----------

  /** @internal */
  _debugGame(code: string): GameState | null {
    return this.rooms.get(code)?.game ?? null;
  }
  /** @internal Replaces the game state so tests can set up a position. */
  _debugSetGame(code: string, game: GameState): void {
    const room = this.rooms.get(code);
    if (room) room.game = game;
  }
  /** @internal */
  _roomCount(): number {
    return this.rooms.size;
  }
}
