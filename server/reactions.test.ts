import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { io as connectClient, type Socket } from 'socket.io-client';
import { EMOJI_IDS } from '../src/shared/emoji';
import type { JoinAck, ReactionMsg } from '../src/net/protocol';
import { createApp, type RunningServer } from './app';
import { defaultConfig } from './config';
import { defaultDeps } from './rooms';
import { harness } from './testHarness';

function started(n = 3) {
  const h = harness({ skipDelayMs: 1000, lobbyGraceMs: 10 * 3600_000 });
  const { code, players } = h.lobby(n);
  h.svc.startGame(code, players[0]!.playerId);
  const react = (i: number, ...e: [unknown?]) => h.svc.react(code, players[i]!.playerId, e.length ? e[0] : 'laugh');
  const got = (i: number) => h.of(players[i]!.playerId, 'game:reaction') as ReactionMsg[];
  return { h, code, players, react, got };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('emoji reactions (service)', () => {
  it('sends the reaction to everyone in the room, including the sender, with the sender taken from their seat', () => {
    const g = started(3);
    const seat1 = (g.h.svc._debugGame(g.code)!.players[1]!).seat;
    expect(g.react(1, 'clap')).toEqual({ ok: true });
    for (let i = 0; i < 3; i++) expect(g.got(i)).toEqual([{ seat: seat1, emoji: 'clap' }]);
  });

  it('works on other players\' turns (it is not their turn)', () => {
    const g = started(3);
    const cur = g.h.svc._debugGame(g.code)!.current;
    const other = [0, 1, 2].find((i) => i !== cur)!;
    expect(g.react(other, 'cry')).toEqual({ ok: true });
  });

  it('accepts exactly the six known ids and nothing else', () => {
    for (const id of EMOJI_IDS) {
      const g = started(2);
      expect(g.react(0, id)).toEqual({ ok: true });
    }
    const g = started(2);
    for (const bad of ['😂', 'LAUGH', 'laugh ', '', 'wave', null, undefined, 3, {}, ['laugh'], '__proto__']) {
      expect(g.react(0, bad)).toMatchObject({ ok: false, error: 'bad_request' });
    }
    expect(g.got(1)).toEqual([]);
  });

  it('allows one reaction per player every 3 seconds, per player', () => {
    const g = started(3);
    expect(g.react(0)).toEqual({ ok: true });
    g.h.clock.now += 2999;
    const r = g.react(0, 'cool');
    expect(r).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(r.ok === false && r.retryAfterMs).toBe(1);
    expect(g.react(1)).toEqual({ ok: true }); // someone else is not affected
    g.h.clock.now += 1;
    expect(g.react(0, 'cool')).toEqual({ ok: true });
    expect(g.got(2).map((m) => m.emoji)).toEqual(['laugh', 'laugh', 'cool']);
  });

  it('a refused reaction does not restart the cooldown', () => {
    const g = started(2);
    g.react(0);
    g.h.clock.now += 2000;
    g.react(0); // refused
    g.h.clock.now += 1000;
    expect(g.react(0)).toEqual({ ok: true });
  });

  it('is refused in the lobby and for people who are not in the room', () => {
    const h = harness();
    const { code, players } = h.lobby(2);
    expect(h.svc.react(code, players[0]!.playerId, 'laugh')).toMatchObject({ ok: false, error: 'wrong_phase' });
    expect(h.svc.react(code, 'nobody', 'laugh')).toMatchObject({ ok: false, error: 'not_in_room' });
    expect(h.svc.react('ZZZZZZ', players[0]!.playerId, 'laugh')).toMatchObject({ ok: false, error: 'not_in_room' });
  });

  it('does not change the game: no new frame, same sequence, same state, same turn', () => {
    const g = started(3);
    const before = JSON.stringify(g.h.svc._debugGame(g.code));
    const frames = g.h.sent.filter((s) => s.event === 'game:frame' || s.event === 'game:snapshot').length;
    g.react(0);
    g.react(1, 'angry');
    expect(JSON.stringify(g.h.svc._debugGame(g.code))).toBe(before);
    expect(g.h.sent.filter((s) => s.event === 'game:frame' || s.event === 'game:snapshot').length).toBe(frames);
  });

  it('only reaches connected players', () => {
    const g = started(3);
    g.h.svc.disconnect(g.code, g.players[2]!.playerId, 'c2');
    g.react(0);
    expect(g.got(2)).toEqual([]);
    expect(g.got(1)).toHaveLength(1);
  });

  it('the reaction message carries only a seat and an emoji id', () => {
    const g = started(2);
    g.react(0);
    expect(Object.keys(g.got(1)[0]!).sort()).toEqual(['emoji', 'seat']);
  });
});

describe('emoji reactions (real sockets)', () => {
  let app: RunningServer;
  let port: number;
  const open: Socket[] = [];
  beforeEach(async () => {
    vi.useRealTimers();
    app = createApp({ ...defaultConfig, sweepIntervalMs: 60_000 }, { ...defaultDeps, rollDie: () => 4 });
    port = await app.listen(0);
  });
  afterEach(async () => {
    for (const s of open.splice(0)) s.close();
    await app.close();
  });
  const client = () => {
    const s = connectClient(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true, reconnection: false });
    open.push(s);
    return s;
  };
  const call = <T>(s: Socket, event: string, ...args: unknown[]) => new Promise<T>((r) => s.emit(event, ...args, (x: T) => r(x)));

  it('delivers to the other player, ignores a spoofed sender, and refuses a second one inside 3 s', async () => {
    const a = client();
    const b = client();
    await Promise.all([a, b].map((s) => (s.connected ? null : new Promise<void>((r) => s.once('connect', () => r())))));
    const created = await call<JoinAck>(a, 'room:create', { name: 'Ann' });
    if (!created.ok) throw new Error('create');
    const joined = await call<JoinAck>(b, 'room:join', { code: created.code, name: 'Ben' });
    if (!joined.ok) throw new Error('join');
    await call(a, 'room:start');
    const seen = new Promise<ReactionMsg>((r) => b.once('game:reaction', r));
    // extra fields (a claimed sender) are ignored: the server uses the seat it holds
    const ack = await call<{ ok: boolean }>(a, 'game:react', { emoji: 'shocked', seat: 3, from: 'someone' });
    expect(ack.ok).toBe(true);
    const msg = await seen;
    expect(msg.emoji).toBe('shocked');
    expect([0, 2]).toContain(msg.seat); // a seat of the two players, never the spoofed 3
    expect(await call(a, 'game:react', { emoji: 'clap' })).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(await call(a, 'game:react', 'laugh')).toMatchObject({ ok: false });
    expect(await call(b, 'game:react', { emoji: '😂' })).toMatchObject({ ok: false, error: 'bad_request' });
  });
});
