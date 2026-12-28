import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connectClient, type Socket } from 'socket.io-client';
import type { Ack, GameFrameMsg, GameSnapshotMsg, JoinAck, RoomInfo } from '../src/net/protocol';
import { createApp, type RunningServer } from './app';
import { defaultConfig } from './config';
import { defaultDeps } from './rooms';

let app: RunningServer;
let port: number;
const open: Socket[] = [];

beforeEach(async () => {
  app = createApp(
    { ...defaultConfig, rate: { ...defaultConfig.rate, failLimit: 3, createLimit: 50 }, sweepIntervalMs: 60_000 },
    { ...defaultDeps, rollDie: () => 4 },
  );
  port = await app.listen(0);
});
afterEach(async () => {
  for (const s of open.splice(0)) s.close();
  await app.close();
});

function client(): Socket {
  const s = connectClient(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true, reconnection: false });
  open.push(s);
  return s;
}
const connected = (s: Socket) => (s.connected ? Promise.resolve() : new Promise<void>((r) => s.once('connect', () => r())));
const call = <T>(s: Socket, event: string, ...args: unknown[]) =>
  new Promise<T>((resolve) => s.emit(event, ...args, (r: T) => resolve(r)));
const next = <T>(s: Socket, event: string) => new Promise<T>((resolve) => s.once(event, (p: T) => resolve(p)));

async function twoPlayers() {
  const a = client();
  const b = client();
  await Promise.all([connected(a), connected(b)]);
  const created = await call<JoinAck>(a, 'room:create', { name: 'Ann' });
  if (!created.ok) throw new Error('create');
  const joined = await call<JoinAck>(b, 'room:join', { code: created.code, name: 'Ben' });
  if (!joined.ok) throw new Error('join');
  return { a, b, code: created.code, ca: created, cb: joined };
}

describe('Socket.IO server', () => {
  it('serves a health check', async () => {
    const res = await fetch(`http://localhost:${port}/healthz`);
    expect(await res.text()).toBe('ok');
  });

  it('sends the creator the lobby state straight away, and updates it when someone joins', async () => {
    const a = client();
    await connected(a);
    const first = next<RoomInfo>(a, 'room:update');
    const created = await call<JoinAck>(a, 'room:create', { name: 'Ann' });
    expect(created.ok).toBe(true);
    expect((await first).players).toHaveLength(1);
    const second = next<RoomInfo>(a, 'room:update');
    const b = client();
    await connected(b);
    if (created.ok) await call<JoinAck>(b, 'room:join', { code: created.code, name: 'Ben' });
    expect((await second).players.map((p) => p.name)).toEqual(['Ann', 'Ben']);
  });

  it('runs a lobby → start → first roll over real sockets', async () => {
    const { a, b } = await twoPlayers();
    const snapA = next<GameSnapshotMsg>(a, 'game:snapshot');
    const snapB = next<GameSnapshotMsg>(b, 'game:snapshot');
    expect(await call<Ack>(b, 'room:start')).toMatchObject({ ok: false, error: 'not_host' });
    expect(await call<Ack>(a, 'room:start')).toEqual({ ok: true });
    expect((await snapA).view.players.map((p) => p.seat)).toEqual([0, 2]);
    await snapB;

    const frameA = next<GameFrameMsg>(a, 'game:frame');
    const frameB = next<GameFrameMsg>(b, 'game:frame');
    // a client-supplied dice value is ignored: the server's scripted die gives 4
    expect(await call<Ack>(a, 'game:action', { type: 'ROLL', value: 6 })).toEqual({ ok: true });
    expect((await frameA).events).toContainEqual({ type: 'rolled', seat: 0, value: 4 });
    expect((await frameB).events).toContainEqual({ type: 'rolled', seat: 0, value: 4 });
  });

  it("rejects the other player's turn, and actions before joining", async () => {
    const { a, b } = await twoPlayers();
    await call<Ack>(a, 'room:start');
    expect(await call<Ack>(b, 'game:action', { type: 'ROLL' })).toMatchObject({ ok: false, error: 'not_your_turn' });
    const loner = client();
    await connected(loner);
    expect(await call<Ack>(loner, 'game:action', { type: 'ROLL' })).toMatchObject({ ok: false, error: 'not_in_room' });
  });

  it('a returning player re-binds with their token and gets a snapshot; the old socket is dropped', async () => {
    const { a, b, code, cb } = await twoPlayers();
    await call<Ack>(a, 'room:start');
    await call<Ack>(a, 'game:action', { type: 'ROLL' });
    b.close();
    const b2 = client();
    await connected(b2);
    const snap = next<GameSnapshotMsg>(b2, 'game:snapshot');
    const back = await call<JoinAck>(b2, 'room:join', { code, name: 'ignored', token: cb.ok ? cb.token : '' });
    expect(back).toMatchObject({ ok: true, playerId: cb.ok ? cb.playerId : '' });
    const s = await snap;
    expect(s.view.players).toHaveLength(2);
    expect(s.log.map((l) => l.text)).toContain('Red rolled a 4');
  });

  it('refuses new players once the game has started', async () => {
    const { a, code } = await twoPlayers();
    await call<Ack>(a, 'room:start');
    const late = client();
    await connected(late);
    expect(await call<JoinAck>(late, 'room:join', { code, name: 'Late' })).toMatchObject({ ok: false, error: 'already_started' });
  });

  it('rate-limits code guessing per address', async () => {
    const guesser = client();
    await connected(guesser);
    for (let i = 0; i < 3; i++) {
      expect(await call<JoinAck>(guesser, 'room:join', { code: 'ABCDE' + i, name: 'x' })).toMatchObject({ ok: false, error: 'not_found' });
    }
    expect(await call<JoinAck>(guesser, 'room:join', { code: 'AAAAAA', name: 'x' })).toMatchObject({ ok: false, error: 'rate_limited' });
  });

  it('survives malformed input', async () => {
    const s = client();
    await connected(s);
    s.emit('room:join'); // no ack, no args
    s.emit('room:create', null);
    s.emit('game:action', 'nonsense');
    expect(await call<JoinAck>(s, 'room:join', null)).toMatchObject({ ok: false });
    expect(await call<JoinAck>(s, 'room:create', { name: { evil: true } })).toMatchObject({ ok: true });
    // still alive and answering
    expect(await call<Ack>(s, 'game:action', 42)).toMatchObject({ ok: false });
  });

  it('closes sockets that send oversized messages', async () => {
    const s = client();
    await connected(s);
    const closed = new Promise<void>((r) => s.once('disconnect', () => r()));
    s.emit('room:create', { name: 'x'.repeat(50_000) }, () => {});
    await closed;
    expect(s.connected).toBe(false);
  });

  it('shows presence in the lobby when someone drops', async () => {
    const { a, b } = await twoPlayers();
    const update = next<RoomInfo>(a, 'room:update');
    b.close();
    const info = await update;
    expect(info.players.find((p) => !p.you)!.connected).toBe(false);
  });
});
