import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OnlineClient, type ClientHandlers } from '../src/net/client';
import type { GameFrameMsg, GameSnapshotMsg, RoomInfo } from '../src/net/protocol';
import { createApp, type RunningServer } from './app';
import { defaultConfig } from './config';
import { defaultDeps } from './rooms';

let app: RunningServer;
let url: string;
const clients: OnlineClient[] = [];

beforeEach(async () => {
  app = createApp({ ...defaultConfig, rate: { ...defaultConfig.rate, createLimit: 99 } }, { ...defaultDeps, rollDie: () => 4 });
  url = `http://localhost:${await app.listen(0)}`;
});
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await app.close();
});

function make() {
  const log = { rooms: [] as RoomInfo[], frames: [] as GameFrameMsg[], snaps: [] as GameSnapshotMsg[], lost: [] as string[], status: [] as string[] };
  const handlers: Partial<ClientHandlers> = {
    status: (s) => log.status.push(s),
    room: (r) => log.rooms.push(r),
    frame: (f) => log.frames.push(f),
    snapshot: (s) => log.snaps.push(s),
    sessionLost: (r) => log.lost.push(r),
  };
  const client = new OnlineClient(handlers, url);
  clients.push(client);
  return { client, log };
}
const until = async (cond: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 15));
  }
};

describe('OnlineClient against the real server', () => {
  it('creates, joins, starts and plays through the typed client', async () => {
    const a = make();
    const b = make();
    await until(() => a.log.status.includes('online') && b.log.status.includes('online'));
    const created = await a.client.create('Ann');
    if (!created.ok) throw new Error('create');
    expect(await b.client.join(created.code, 'Ben')).toMatchObject({ ok: true });
    await until(() => a.log.rooms.at(-1)?.players.length === 2);
    expect(await a.client.start()).toEqual({ ok: true });
    await until(() => a.log.snaps.length > 0 && b.log.snaps.length > 0);
    expect(await a.client.intent({ type: 'ROLL' })).toEqual({ ok: true });
    await until(() => b.log.frames.length > 0);
    expect(b.log.frames[0]!.events).toContainEqual({ type: 'rolled', seat: 0, value: 4 });
    // Ann rolled 4 with no coin out, so the turn passed to Ben: Ann is now refused.
    expect(await a.client.intent({ type: 'ROLL' })).toMatchObject({ ok: false, error: 'not_your_turn' });
  });

  it('reconnects by itself after a network drop and receives a snapshot', async () => {
    const a = make();
    const b = make();
    await until(() => a.log.status.includes('online') && b.log.status.includes('online'));
    const created = await a.client.create('Ann');
    if (!created.ok) throw new Error('create');
    await b.client.join(created.code, 'Ben');
    await a.client.start();
    await a.client.intent({ type: 'ROLL' });
    await until(() => b.log.snaps.length === 1);

    b.client._dropTransport();
    await until(() => b.log.status.includes('reconnecting'));
    await until(() => b.log.snaps.length === 2, 8000); // auto re-join → fresh snapshot
    expect(b.log.snaps[1]!.log.map((l) => l.text)).toContain('Red rolled a 4');
    expect(b.log.lost).toEqual([]);
    // the other player saw the presence flip and flip back
    await until(() => a.log.rooms.at(-1)!.players.every((p) => p.connected));
  });

  it('reports a lost session when the saved room no longer exists', async () => {
    const x = make();
    await until(() => x.log.status.includes('online'));
    x.client.resume({ code: 'ZZZZZZ', token: 'nope' });
    await until(() => x.log.lost.length === 1);
    expect(x.log.lost[0]).toMatch(/no longer available/);
  });

  it('a second window taking the seat disconnects the first without a fight', async () => {
    const a = make();
    const b = make();
    await until(() => a.log.status.includes('online') && b.log.status.includes('online'));
    const created = await a.client.create('Ann');
    if (!created.ok) throw new Error('create');
    await b.client.join(created.code, 'Ben');
    const b2 = make();
    await until(() => b2.log.status.includes('online'));
    b2.client.resume({ code: created.code, token: created.token });
    // (b2 resumes Ann's seat: the first window, a, must be told it lost the session)
    await until(() => a.log.lost.length === 1);
    expect(a.log.lost[0]).toMatch(/another window/);
  });
});
