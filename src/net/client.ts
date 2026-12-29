import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  ClientIntent,
  ClientToServer,
  GameFrameMsg,
  GameSnapshotMsg,
  JoinAck,
  ReactionMsg,
  RoomInfo,
  ServerToClient,
} from './protocol';
import type { EmojiId } from '../shared/emoji';
import type { Session } from './session';

export type ConnStatus = 'connecting' | 'online' | 'reconnecting';

export interface ClientHandlers {
  status(s: ConnStatus): void;
  room(info: RoomInfo): void;
  frame(m: GameFrameMsg): void;
  snapshot(m: GameSnapshotMsg): void;
  reaction(m: ReactionMsg): void;
  /** The saved seat can no longer be used (room gone, or taken over from another window). */
  sessionLost(reason: string): void;
}

const ACK_TIMEOUT_MS = 8000;
const noReply: Ack = { ok: false, error: 'bad_request', message: 'The server did not answer. Check your connection.' };

/**
 * Thin typed wrapper around the socket. It owns reconnection: after a drop it re-joins the room
 * with the saved token, and the server answers with a fresh snapshot.
 */
export class OnlineClient {
  private socket: Socket<ServerToClient, ClientToServer>;
  private session: Session | null = null;

  constructor(
    private h: Partial<ClientHandlers>,
    url?: string,
  ) {
    this.socket = io(url ?? undefined, { reconnectionDelayMax: 4000, transports: ['websocket', 'polling'] });
    this.h.status?.('connecting');

    this.socket.on('connect', () => {
      this.h.status?.('online');
      if (this.session) void this.rejoin();
    });
    this.socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') {
        // The server closed us on purpose: another window took this seat. Do not fight for it.
        this.session = null;
        this.h.sessionLost?.('You joined this room from another window, so this one was disconnected.');
        return;
      }
      this.h.status?.('reconnecting');
    });
    this.socket.on('connect_error', () => this.h.status?.('reconnecting'));
    this.socket.on('room:update', (info) => this.h.room?.(info));
    this.socket.on('game:frame', (m) => this.h.frame?.(m));
    this.socket.on('game:snapshot', (m) => this.h.snapshot?.(m));
    this.socket.on('game:reaction', (m) => this.h.reaction?.(m));
  }

  /** Sets the seat to re-join on every (re)connect. Joins now if already connected. */
  resume(session: Session): void {
    this.session = session;
    if (this.socket.connected) void this.rejoin();
  }

  private async rejoin(): Promise<void> {
    const s = this.session;
    if (!s) return;
    const r = await this.call<JoinAck>('room:join', { code: s.code, name: '', token: s.token });
    if (!r.ok && this.session === s) {
      this.session = null;
      this.h.sessionLost?.(
        r.error === 'not_found' ? 'That room is no longer available.' : r.message,
      );
    }
  }

  private call<T extends Ack>(event: keyof ClientToServer, ...args: unknown[]): Promise<T> {
    return new Promise((resolve) => {
      const s = this.socket.timeout(ACK_TIMEOUT_MS) as unknown as { emit(e: string, ...a: unknown[]): void };
      s.emit(event, ...args, (err: Error | null, res: T) => resolve(err ? (noReply as T) : res));
    });
  }

  async create(name: string): Promise<JoinAck> {
    const r = await this.call<JoinAck>('room:create', { name });
    if (r.ok) this.session = { code: r.code, token: r.token };
    return r;
  }

  async join(code: string, name: string): Promise<JoinAck> {
    const r = await this.call<JoinAck>('room:join', { code, name });
    if (r.ok) this.session = { code: r.code, token: r.token };
    return r;
  }

  setCoins(coins: number): Promise<Ack> {
    return this.call('room:setCoins', { coins });
  }

  start(): Promise<Ack> {
    return this.call('room:start');
  }

  rematch(): Promise<Ack> {
    return this.call('room:rematch');
  }

  /** Leaves for good: in a running game this removes your coins and you cannot come back. */
  async leave(): Promise<Ack> {
    const r = await this.call<Ack>('room:leave');
    if (r.ok) this.session = null;
    return r;
  }

  intent(i: ClientIntent): Promise<Ack> {
    return this.call('game:action', i);
  }

  react(emoji: EmojiId): Promise<Ack> {
    return this.call('game:react', { emoji });
  }

  resync(): void {
    this.socket.emit('game:resync');
  }

  /** @internal Simulates a network drop (tests): the socket reconnects by itself. */
  _dropTransport(): void {
    this.socket.io.engine.close();
  }

  /** Disconnects without leaving the room: the seat stays reserved and can be re-joined. */
  close(): void {
    this.session = null;
    this.socket.removeAllListeners();
    this.socket.close();
  }
}
