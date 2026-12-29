import { afterEach, describe, expect, it, vi } from 'vitest';
import { hiddenPrivacy, make } from '../src/engine/testUtils';
import { harness } from './testHarness';

afterEach(() => vi.useRealTimers());

describe('rooms and lobby', () => {
  it('creates a room with an unambiguous 6-character code and marks the host', () => {
    const h = harness();
    const r = h.svc.createRoom('9.9.9.9', '  Ann  ', 'c0');
    expect(r.ok && r.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    if (!r.ok) return;
    const info = h.last(r.playerId, 'room:update');
    expect(info.players).toEqual([
      expect.objectContaining({ name: 'Ann', isHost: true, you: true, connected: true, seat: null }),
    ]);
  });
  it('sanitizes names', () => {
    const h = harness();
    const r = h.svc.createRoom('9.9.9.9', '<b>Bob\u0000</b>   the   Great and Terrible', 'c0');
    if (!r.ok) throw new Error();
    const name = h.last(r.playerId, 'room:update').players[0].name;
    expect(name).not.toMatch(/[<>\u0000]/);
    expect(name.length).toBeLessThanOrEqual(20);
    expect(h.svc.createRoom('9.9.9.8', 42, 'c1')).toMatchObject({ ok: true });
  });
  it('lets players join the lobby; each sees themselves as "you"', () => {
    const h = harness();
    const { code, players } = h.lobby(3);
    expect(code).toHaveLength(6);
    const info = h.last(players[1]!.playerId, 'room:update');
    expect(info.players).toHaveLength(3);
    expect(info.players.filter((p: { you: boolean }) => p.you)).toHaveLength(1);
    expect(info.youId).toBe(players[1]!.playerId);
  });
  it('rejects a seventh player (a room holds up to six)', () => {
    const h = harness();
    const { code } = h.lobby(6);
    expect(h.svc.joinRoom('3.3.3.3', code, 'Late', undefined, 'cx')).toMatchObject({ ok: false, error: 'room_full' });
  });
  it('accepts codes case-insensitively', () => {
    const h = harness();
    const { code } = h.lobby(2);
    expect(h.svc.joinRoom('3.3.3.3', code.toLowerCase(), 'X', undefined, 'cx')).toMatchObject({ ok: true });
  });
});

describe('starting', () => {
  it('only the host can start, with at least 2 players, all connected', () => {
    const h = harness();
    const { code, players } = h.lobby(2);
    const solo = h.svc.createRoom('5.5.5.5', 'Solo', 'cs');
    if (!solo.ok) throw new Error();
    expect(h.svc.startGame(solo.code, solo.playerId)).toMatchObject({ ok: false, error: 'not_enough_players' });
    expect(h.svc.startGame(code, players[1]!.playerId)).toMatchObject({ ok: false, error: 'not_host' });
    h.svc.disconnect(code, players[1]!.playerId, 'c1');
    expect(h.svc.startGame(code, players[0]!.playerId)).toMatchObject({ ok: false, error: 'players_offline' });
    h.svc.joinRoom('2.2.2.9', code, 'x', players[1]!.token, 'c1b'); // comes back
    expect(h.svc.startGame(code, players[0]!.playerId)).toEqual({ ok: true });
  });
  it.each([
    [2, [0, 2]],
    [3, [0, 1, 2]],
    [4, [0, 1, 2, 3]],
  ])('%i players get seats %j in join order', (n, seats) => {
    const h = harness();
    const { code, players } = h.lobby(n);
    h.svc.startGame(code, players[0]!.playerId);
    expect(h.last(players[0]!.playerId, 'room:update').players.map((p: { seat: number }) => p.seat)).toEqual(seats);
    for (const p of players) expect(h.last(p.playerId, 'game:snapshot')).toBeDefined();
  });
  it('nobody new can join after the start, but a known token still re-binds', () => {
    const h = harness();
    const { code, players } = h.lobby(2);
    h.svc.startGame(code, players[0]!.playerId);
    expect(h.svc.joinRoom('7.7.7.7', code, 'Late', undefined, 'cx')).toMatchObject({ ok: false, error: 'already_started' });
    h.svc.disconnect(code, players[1]!.playerId, 'c1');
    const back = h.svc.joinRoom('2.2.2.1', code, 'whatever', players[1]!.token, 'c1b');
    expect(back).toMatchObject({ ok: true, playerId: players[1]!.playerId });
    expect(h.last(players[1]!.playerId, 'game:snapshot').view.players).toHaveLength(2);
  });
});

describe('sessions and presence', () => {
  it('a stale socket cannot flip presence after a re-bind', () => {
    const h = harness();
    const { code, players } = h.lobby(2);
    h.svc.joinRoom('2.2.2.1', code, 'x', players[1]!.token, 'newSocket');
    h.svc.disconnect(code, players[1]!.playerId, 'c1'); // the old socket closing
    const info = h.last(players[0]!.playerId, 'room:update');
    expect(info.players[1].connected).toBe(true);
  });
  it('a wrong token is refused', () => {
    const h = harness();
    const { code } = h.lobby(2);
    expect(h.svc.joinRoom('8.8.8.8', code, 'x', 'deadbeef', 'cx')).toMatchObject({ ok: false, error: 'not_found' });
  });
  it('removes a lobby member who stays away, and passes the host role on', () => {
    vi.useFakeTimers();
    const h = harness({ lobbyGraceMs: 1000 });
    const { code, players } = h.lobby(3);
    h.svc.disconnect(code, players[0]!.playerId, 'c0'); // the host drops
    vi.advanceTimersByTime(1001);
    const info = h.last(players[1]!.playerId, 'room:update');
    expect(info.players).toHaveLength(2);
    expect(info.players.find((p: { isHost: boolean }) => p.isHost).id).toBe(players[1]!.playerId);
  });
  it('a lobby member who returns in time keeps their place', () => {
    vi.useFakeTimers();
    const h = harness({ lobbyGraceMs: 1000 });
    const { code, players } = h.lobby(2);
    h.svc.disconnect(code, players[1]!.playerId, 'c1');
    vi.advanceTimersByTime(500);
    h.svc.joinRoom('2.2.2.1', code, 'x', players[1]!.token, 'c1b');
    vi.advanceTimersByTime(2000);
    expect(h.last(players[0]!.playerId, 'room:update').players).toHaveLength(2);
  });
  it('leaving the lobby removes you; the last one out deletes the room', () => {
    const h = harness();
    const { code, players } = h.lobby(2);
    expect(h.svc.leaveRoom(code, players[1]!.playerId)).toEqual({ ok: true });
    expect(h.svc._roomCount()).toBe(1);
    h.svc.leaveRoom(code, players[0]!.playerId);
    expect(h.svc._roomCount()).toBe(0);
  });
});

describe('room expiry (30 minutes with nobody connected)', () => {
  it('deletes only after the TTL, and never while someone is connected', () => {
    vi.useFakeTimers();
    const h = harness({ emptyRoomTtlMs: 30 * 60_000, lobbyGraceMs: 10 * 60 * 60_000 });
    const { code, players } = h.lobby(2);
    h.clock.now = 60 * 60_000;
    expect(h.svc.sweep()).toBe(0); // connected for the whole hour
    h.svc.disconnect(code, players[0]!.playerId, 'c0');
    h.svc.disconnect(code, players[1]!.playerId, 'c1');
    h.clock.now += 29 * 60_000;
    expect(h.svc.sweep()).toBe(0);
    h.clock.now += 61_000;
    expect(h.svc.sweep()).toBe(1);
    expect(h.svc._roomCount()).toBe(0);
  });
  it('a player coming back resets the clock', () => {
    vi.useFakeTimers();
    const h = harness({ emptyRoomTtlMs: 1000, lobbyGraceMs: 10 * 60 * 60_000 });
    const { code, players } = h.lobby(2);
    h.svc.disconnect(code, players[0]!.playerId, 'c0');
    h.svc.disconnect(code, players[1]!.playerId, 'c1');
    h.clock.now = 900;
    h.svc.joinRoom('2.2.2.1', code, 'x', players[1]!.token, 'again');
    h.clock.now = 1800;
    expect(h.svc.sweep()).toBe(0);
  });
});

describe('join rate limiting (code guessing)', () => {
  it('blocks an address after too many failed joins, even for a valid code', () => {
    const h = harness({ rate: { failLimit: 3 } as never });
    const { code } = h.lobby(2);
    for (let i = 0; i < 3; i++) {
      expect(h.svc.joinRoom('6.6.6.6', 'ZZZZZZ', 'x', undefined, 'c')).toMatchObject({ ok: false, error: 'not_found' });
    }
    const r = h.svc.joinRoom('6.6.6.6', code, 'x', undefined, 'c');
    expect(r).toMatchObject({ ok: false, error: 'rate_limited' });
    expect((r as { retryAfterMs?: number }).retryAfterMs).toBeGreaterThan(0);
    // another address is unaffected
    expect(h.svc.joinRoom('6.6.6.7', code, 'x', undefined, 'c2')).toMatchObject({ ok: true });
  });
  it('wrong tokens and bad formats count as failures too, and the answer is the same as for an unknown room', () => {
    const h = harness({ rate: { failLimit: 2 } as never });
    const { code } = h.lobby(2);
    const a = h.svc.joinRoom('6.6.6.6', code, 'x', 'wrongtoken', 'c');
    const b = h.svc.joinRoom('6.6.6.6', 'nope', 'x', undefined, 'c');
    expect(a).toMatchObject({ ok: false, error: 'not_found', message: 'Room not found.' });
    expect(b).toMatchObject({ ok: false, error: 'not_found', message: 'Room not found.' });
    expect(h.svc.joinRoom('6.6.6.6', code, 'x', undefined, 'c')).toMatchObject({ error: 'rate_limited' });
  });
  it('limits how fast rooms can be created', () => {
    const h = harness({ rate: { createLimit: 2 } as never });
    expect(h.svc.createRoom('4.4.4.4', 'a', 'c1').ok).toBe(true);
    expect(h.svc.createRoom('4.4.4.4', 'a', 'c2').ok).toBe(true);
    expect(h.svc.createRoom('4.4.4.4', 'a', 'c3')).toMatchObject({ ok: false, error: 'rate_limited' });
  });
  it('limits successful join spam as well', () => {
    const h = harness({ rate: { joinLimit: 2 } as never });
    const { code } = h.lobby(1);
    h.svc.joinRoom('5.5.5.5', code, 'a', undefined, 'c1');
    h.svc.joinRoom('5.5.5.5', code, 'b', undefined, 'c2');
    expect(h.svc.joinRoom('5.5.5.5', code, 'c', undefined, 'c3')).toMatchObject({ error: 'rate_limited' });
  });
});

describe('playing: authority and per-seat frames', () => {
  const started = (dice: number[] = []) => {
    const h = harness({}, dice);
    const { code, players } = h.lobby(2); // seats 0 and 2
    h.svc.startGame(code, players[0]!.playerId);
    return { h, code, a: players[0]!, b: players[1]! };
  };

  it('only the player whose turn it is can act', () => {
    const { h, code, b } = started();
    expect(h.svc.handleIntent(code, b.playerId, { type: 'ROLL' })).toMatchObject({ ok: false, error: 'not_your_turn' });
  });
  it('the server rolls: a value sent by the client is ignored', () => {
    const { h, code, a } = started([2]);
    expect(h.svc.handleIntent(code, a.playerId, { type: 'ROLL', value: 6 } as never)).toEqual({ ok: true });
    const frame = h.last(a.playerId, 'game:frame');
    expect(frame.events).toContainEqual({ type: 'rolled', seat: 0, value: 2 });
  });
  it('rejects malformed and unknown intents', () => {
    const { h, code, a } = started();
    expect(h.svc.handleIntent(code, a.playerId, { type: 'MOVE', coin: 9 })).toMatchObject({ ok: false, error: 'bad_request' });
    expect(h.svc.handleIntent(code, a.playerId, { type: 'MOVE', coin: 0.5 })).toMatchObject({ error: 'bad_request' });
    expect(h.svc.handleIntent(code, a.playerId, { type: 'TELEPORT' } as never)).toMatchObject({ error: 'bad_request' });
    expect(h.svc.handleIntent(code, a.playerId, null as never)).toMatchObject({ error: 'bad_request' });
  });
  it('rejects engine-illegal moves', () => {
    const { h, code, a } = started([3]);
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' }); // no coin out: turn passes
    expect(h.svc.handleIntent(code, a.playerId, { type: 'MOVE', coin: 0 })).toMatchObject({ ok: false });
  });
  it('sends every player a frame with an increasing seq and identical public log lines', () => {
    const { h, code, a, b } = started([3]);
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' });
    const fa = h.last(a.playerId, 'game:frame');
    const fb = h.last(b.playerId, 'game:frame');
    expect(fa.seq).toBe(1);
    expect(fb.seq).toBe(1);
    expect(fa.lines).toEqual(fb.lines);
    expect(fa.lines.length).toBeGreaterThan(0);
  });
  it('each frame holds only that player\'s view: legal moves go to the mover alone', () => {
    const { h, code, a, b } = started([6]);
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' });
    expect(h.last(a.playerId, 'game:frame').view.legalMoves.length).toBeGreaterThan(0);
    expect(h.last(b.playerId, 'game:frame').view.legalMoves).toEqual([]);
  });
  it('the game ending moves the room to "over"', () => {
    const { h, code, a } = started([1]);
    h.svc._debugSetGame(code, make({ players: 2, coins: { 0: [55, 56, 56, 56] } }));
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' });
    h.svc.handleIntent(code, a.playerId, { type: 'MOVE', coin: 0 });
    expect(h.last(a.playerId, 'room:update').phase).toBe('over');
    expect(h.svc.handleIntent(code, a.playerId, { type: 'ROLL' })).toMatchObject({ ok: false, error: 'wrong_phase' });
  });
});

describe('auto-move signal', () => {
  const setup = (coins: number[], dice: number[]) => {
    const h = harness({}, dice);
    const { code, players } = h.lobby(2);
    h.svc.startGame(code, players[0]!.playerId);
    h.svc._debugSetGame(code, make({ players: 2, coins: { 0: coins, 2: [30] } }));
    return { h, code, a: players[0]!, b: players[1]! };
  };
  it('only the current player is told, and only when exactly one distinct move waits', () => {
    const { h, code, a, b } = setup([10, 56, 56, 56], [3]);
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' });
    expect(h.last(a.playerId, 'game:frame').autoMove).toBe(true);
    expect(h.last(b.playerId, 'game:frame').autoMove).toBe(false);
  });
  it('is false when there is a real choice (a six with one coin out and others in base)', () => {
    const { h, code, a } = setup([10, -1, -1, -1], [6]);
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' });
    expect(h.last(a.playerId, 'game:frame').autoMove).toBe(false);
    expect(h.svc.handleIntent(code, a.playerId, { type: 'AUTO_MOVE' })).toMatchObject({ ok: false, error: 'illegal' });
  });
  it('AUTO_MOVE plays the single move without the client naming a coin', () => {
    const { h, code, a } = setup([10, 56, 56, 56], [3]);
    h.svc.handleIntent(code, a.playerId, { type: 'ROLL' });
    expect(h.svc.handleIntent(code, a.playerId, { type: 'AUTO_MOVE' })).toEqual({ ok: true });
    expect(h.svc._debugGame(code)!.players[0]!.coins[0]).toBe(13);
  });
  it('AUTO_MOVE is refused before any roll', () => {
    const { h, code, a } = setup([10, 56, 56, 56], []);
    expect(h.svc.handleIntent(code, a.playerId, { type: 'AUTO_MOVE' })).toMatchObject({ ok: false, error: 'illegal' });
  });
  it('works for a hidden player and a cancel in between leaves the move waiting', () => {
    const h = harness({}, [3]);
    const { code, players } = h.lobby(2);
    h.svc.startGame(code, players[0]!.playerId);
    h.svc._debugSetGame(code, make({ players: 2, coins: { 0: [10, 56, 56, 56], 2: [30] }, privacy: hiddenPrivacy(0) }));
    h.svc.handleIntent(code, players[0]!.playerId, { type: 'ROLL' });
    expect(h.last(players[0]!.playerId, 'game:frame').autoMove).toBe(true);
    expect(h.svc.handleIntent(code, players[0]!.playerId, { type: 'CANCEL_PRIVACY' })).toEqual({ ok: true });
    expect(h.last(players[0]!.playerId, 'game:frame').autoMove).toBe(true);
    expect(h.svc.handleIntent(code, players[0]!.playerId, { type: 'AUTO_MOVE' })).toEqual({ ok: true });
  });
});

describe('snapshots', () => {
  it('a reconnecting player gets their own view and the recent public log', () => {
    const h = harness({}, [3]);
    const { code, players } = h.lobby(2);
    h.svc.startGame(code, players[0]!.playerId);
    h.svc.handleIntent(code, players[0]!.playerId, { type: 'ROLL' });
    h.svc.disconnect(code, players[1]!.playerId, 'c1');
    h.svc.joinRoom('2.2.2.1', code, 'x', players[1]!.token, 'c1b');
    const snap = h.last(players[1]!.playerId, 'game:snapshot');
    expect(snap.seq).toBe(1);
    expect(snap.log.map((l: { text: string }) => l.text)).toContain('Red rolled a 3');
    expect(snap.view.players).toHaveLength(2);
  });
  it('resync resends the snapshot on request', () => {
    const h = harness();
    const { code, players } = h.lobby(2);
    h.svc.startGame(code, players[0]!.playerId);
    const before = h.of(players[1]!.playerId, 'game:snapshot').length;
    h.svc.resync(code, players[1]!.playerId);
    expect(h.of(players[1]!.playerId, 'game:snapshot').length).toBe(before + 1);
  });
});
