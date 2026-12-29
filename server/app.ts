import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type { Ack, ClientIntent, ClientToServer, JoinAck, ServerToClient } from '../src/net/protocol';
import { hopsFromEnv, resolveClientIp } from './clientIp';
import { type ServerConfig, defaultConfig } from './config';
import { RateLimiter } from './rateLimit';
import { type Deps, defaultDeps, RoomService } from './rooms';
import { createStaticHandler } from './static';

type GameSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, { code?: string; memberId?: string }>;

export interface RunningServer {
  http: HttpServer;
  io: Server<ClientToServer, ServerToClient>;
  service: RoomService;
  listen(port?: number): Promise<number>;
  close(): Promise<void>;
}

const bad = (message: string): Ack => ({ ok: false, error: 'bad_request', message });

function clientIp(socket: GameSocket, hops: number): string {
  return resolveClientIp(socket.handshake.address, socket.handshake.headers['x-forwarded-for'], hops);
}

export function createApp(
  cfg: ServerConfig = defaultConfig,
  deps: Deps = defaultDeps,
  opts: { staticDir?: string; trustedHops?: number } = {},
): RunningServer {
  const hops = opts.trustedHops ?? hopsFromEnv();
  const serveStatic = opts.staticDir ? createStaticHandler(opts.staticDir) : null;
  // Socket.IO attaches its own listener for /socket.io/; this handler sees everything else.
  const http = createHttpServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok');
      return;
    }
    if (serveStatic?.(req, res)) return;
    res.writeHead(404).end();
  });

  const origin = process.env.ALLOWED_ORIGIN; // same-origin deployments need no CORS
  const io = new Server<ClientToServer, ServerToClient>(http, {
    maxHttpBufferSize: 10_000,
    ...(origin ? { cors: { origin } } : {}),
  });

  // Messages go to whichever socket currently owns the member (set by the service before it sends).
  const socketOf = (connId: string | null) => (connId ? (io.sockets.sockets.get(connId) as GameSocket | undefined) : undefined);
  const service = new RoomService(
    (memberId, event, payload) => {
      // The generic Send signature already ties payload to event; Socket.IO's overloads can't see that.
      (socketOf(service.connIdOf(memberId)) as { emit(e: string, p: unknown): void } | undefined)?.emit(event, payload);
    },
    cfg,
    deps,
    (connId) => socketOf(connId)?.disconnect(true), // one live socket per player
  );
  const actionLimiter = new RateLimiter(40, 10_000, deps.now); // per socket

  const sweeper = setInterval(() => service.sweep(), cfg.sweepIntervalMs);
  sweeper.unref();

  io.on('connection', (raw) => {
    const socket = raw as GameSocket;
    const ip = clientIp(socket, hops);
    if (process.env.DEBUG_CLIENT_IP) console.log(`[ip] resolved=${ip} peer=${socket.handshake.address} hops=${hops} xff=${String(socket.handshake.headers['x-forwarded-for'] ?? '')}`);

    const bind = (r: JoinAck): JoinAck => {
      if (r.ok) {
        socket.data.code = r.code;
        socket.data.memberId = r.playerId;
      }
      return r;
    };

    socket.on('room:create', (req, ack) => {
      if (typeof ack !== 'function') return;
      if (socket.data.memberId) return ack({ ok: false, error: 'bad_request', message: 'Already in a room.' });
      ack(bind(service.createRoom(ip, req?.name, socket.id)));
    });

    socket.on('room:join', (req, ack) => {
      if (typeof ack !== 'function') return;
      if (socket.data.memberId) return ack({ ok: false, error: 'bad_request', message: 'Already in a room.' });
      ack(bind(service.joinRoom(ip, req?.code, req?.name, req?.token, socket.id)));
    });

    socket.on('room:setCoins', (req, ack) => {
      if (typeof ack !== 'function') return;
      const { code, memberId } = socket.data;
      if (!code || !memberId) return ack({ ok: false, error: 'not_in_room', message: 'Join a room first.' });
      ack(service.setCoins(code, memberId, req?.coins));
    });

    socket.on('room:start', (ack) => {
      if (typeof ack !== 'function') return;
      const { code, memberId } = socket.data;
      if (!code || !memberId) return ack({ ok: false, error: 'not_in_room', message: 'Join a room first.' });
      ack(service.startGame(code, memberId));
    });

    socket.on('room:leave', (ack) => {
      if (typeof ack !== 'function') return;
      const { code, memberId } = socket.data;
      if (!code || !memberId) return ack({ ok: false, error: 'not_in_room', message: 'Join a room first.' });
      const r = service.leaveRoom(code, memberId);
      if (r.ok) {
        socket.data.code = undefined;
        socket.data.memberId = undefined;
      }
      ack(r);
    });

    socket.on('room:rematch', (ack) => {
      if (typeof ack !== 'function') return;
      const { code, memberId } = socket.data;
      if (!code || !memberId) return ack({ ok: false, error: 'not_in_room', message: 'Join a room first.' });
      ack(service.rematch(code, memberId));
    });

    socket.on('game:action', (intent: ClientIntent, ack) => {
      if (typeof ack !== 'function') return;
      const { code, memberId } = socket.data;
      if (!code || !memberId) return ack({ ok: false, error: 'not_in_room', message: 'Join a room first.' });
      if (actionLimiter.blockedFor(socket.id)) return ack({ ok: false, error: 'rate_limited', message: 'Slow down.' });
      actionLimiter.hit(socket.id);
      if (!intent || typeof intent !== 'object') return ack(bad('Malformed action.'));
      ack(service.handleIntent(code, memberId, intent));
    });

    socket.on('game:react', (req, ack) => {
      if (typeof ack !== 'function') return;
      const { code, memberId } = socket.data;
      if (!code || !memberId) return ack({ ok: false, error: 'not_in_room', message: 'Join a room first.' });
      ack(service.react(code, memberId, req?.emoji));
    });

    socket.on('game:resync', () => {
      const { code, memberId } = socket.data;
      if (code && memberId) service.resync(code, memberId);
    });

    socket.on('disconnect', () => {
      const { code, memberId } = socket.data;
      if (!code || !memberId) return;
      service.disconnect(code, memberId, socket.id);
    });
  });

  return {
    http,
    io,
    service,
    listen: (port = cfg.port) =>
      new Promise((resolve) => {
        http.listen(port, () => {
          const addr = http.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      }),
    close: () =>
      new Promise((resolve) => {
        clearInterval(sweeper);
        service.dispose();
        void io.close(() => resolve());
      }),
  };
}
