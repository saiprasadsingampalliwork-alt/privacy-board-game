import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  autoMoveCoin,
  createGame,
  currentPlayer,
  type Action,
  type GameEvent,
  type GameState,
  reduce,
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
  PlayerInfo,
  RoomInfo,
  RoomPhase,
  ServerToClient,
} from '../src/net/protocol';
import { describeEvent } from '../src/shared/describe';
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
}

interface Room {
  code: string;
  phase: RoomPhase;
  hostId: string;
  members: Member[];
  game: GameState | null;
  seq: number;
  log: LogLine[];
  nextLine: number;
  lastConnectedAt: number;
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
      game: null,
      seq: 0,
      log: [],
      nextLine: 1,
      lastConnectedAt: this.deps.now(),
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

    if (room.phase !== 'lobby') return refuse('already_started', 'This game has already started.');
    if (room.members.length >= this.cfg.maxPlayers) return refuse('room_full', 'This room is full.');

    const member = this.newMember(sanitizeName(rawName, `Player ${room.members.length + 1}`), connId);
    room.members.push(member);
    room.lastConnectedAt = this.deps.now();
    this.broadcastRoom(room);
    return { ok: true, code, token: member.token, playerId: member.id };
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
    room.game = createGame(room.members.length);
    room.phase = 'playing';
    room.seq = 0;
    this.broadcastRoom(room);
    for (const m of room.members) this.sendSnapshot(room, m);
    return { ok: true };
  }

  leaveRoom(code: string, memberId: string): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (room.phase !== 'lobby') {
      return fail('wrong_phase', 'Leaving a game in progress is not available yet.');
    }
    this.removeFromLobby(room, member);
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
      member.lobbyTimer = setTimeout(() => this.removeFromLobby(room, member), this.cfg.lobbyGraceMs);
    }
    this.broadcastRoom(room);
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
    for (const room of this.rooms.values()) for (const m of room.members) if (m.lobbyTimer) clearTimeout(m.lobbyTimer);
    this.rooms.clear();
  }

  // ---------- the game ----------

  handleIntent(code: string, memberId: string, intent: ClientIntent): Ack {
    const room = this.rooms.get(code);
    const member = room?.members.find((m) => m.id === memberId);
    if (!room || !member) return fail('not_in_room', 'You are not in this room.');
    if (room.phase !== 'playing' || !room.game) return fail('wrong_phase', 'The game is not running.');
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
    return { ok: true };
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
    };
  }

  /** (Re)binds a member to a socket and brings them up to date. */
  private attach(room: Room, member: Member, connId: string): void {
    const old = member.connId;
    if (member.lobbyTimer) clearTimeout(member.lobbyTimer);
    member.lobbyTimer = null;
    member.connected = true;
    member.connId = connId; // set before anything is sent, so messages reach the new socket
    room.lastConnectedAt = this.deps.now();
    if (old && old !== connId) this.dropConn(old);
    this.broadcastRoom(room);
    if (room.game && member.seat !== null) this.sendSnapshot(room, member);
  }

  /** The socket currently owning a member, for the transport layer. */
  connIdOf(memberId: string): string | null {
    for (const room of this.rooms.values()) {
      const m = room.members.find((x) => x.id === memberId);
      if (m) return m.connId;
    }
    return null;
  }

  private removeFromLobby(room: Room, member: Member): void {
    if (member.lobbyTimer) clearTimeout(member.lobbyTimer);
    room.members = room.members.filter((m) => m !== member);
    if (room.members.length === 0) return void this.deleteRoom(room);
    if (room.hostId === member.id) room.hostId = (room.members.find((m) => m.connected) ?? room.members[0]!).id;
    this.broadcastRoom(room);
  }

  private deleteRoom(room: Room): void {
    for (const m of room.members) if (m.lobbyTimer) clearTimeout(m.lobbyTimer);
    this.rooms.delete(room.code);
  }

  private roomInfo(room: Room, viewer: Member): RoomInfo {
    const players: PlayerInfo[] = room.members.map((m) => ({
      id: m.id,
      name: m.name,
      seat: m.seat,
      connected: m.connected,
      isHost: m.id === room.hostId,
      you: m.id === viewer.id,
    }));
    return { code: room.code, phase: room.phase, players, youId: viewer.id };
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
