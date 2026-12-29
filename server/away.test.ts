import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPlayer } from '../src/engine';
import { harness } from './testHarness';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Starts an n-player game. Dice are scripted: 3s, which never move anything out of base. */
function game(n: 2 | 3 | 4 = 3, over = {}) {
  const h = harness({ gameGraceMs: 60_000, skipDelayMs: 1000, lobbyGraceMs: 10 * 3600_000, emptyRoomTtlMs: 30 * 60_000, ...over });
  const { code, players } = h.lobby(n);
  expect(h.svc.startGame(code, players[0]!.playerId)).toEqual({ ok: true });
  const advance = (ms: number) => {
    h.clock.now += ms;
    vi.advanceTimersByTime(ms);
  };
  const info = (i: number) => h.last(players[i]!.playerId, 'room:update');
  const drop = (i: number) => h.svc.disconnect(code, players[i]!.playerId, `c${i}`);
  const back = (i: number) => h.svc.joinRoom('7.7.7.7', code, '', players[i]!.token, `c${i}b${Math.random()}`);
  const act = (i: number, type: 'ROLL' | 'MOVE' = 'ROLL', coin = 0) =>
    h.svc.handleIntent(code, players[i]!.playerId, (type === 'MOVE' ? { type, coin } : { type }) as never);
  const turnSeat = () => h.svc._debugGame(code)!.players[h.svc._debugGame(code)!.current]!.seat;
  return { h, code, players, advance, info, drop, back, act, turnSeat };
}

describe('pause when a player drops', () => {
  it('pauses everyone for the grace period and tells them how long', () => {
    const g = game();
    g.drop(1);
    expect(g.info(0).pause).toEqual({ kind: 'reconnect', msLeft: 60_000 });
    expect(g.info(0).players[1]).toMatchObject({ connected: false, away: false });
    g.advance(20_000);
    g.h.svc.resync(g.code, g.players[0]!.playerId);
    expect(g.info(0).pause).toEqual({ kind: 'reconnect', msLeft: 40_000 });
  });
  it('refuses actions while paused, even from the player whose turn it is', () => {
    const g = game();
    g.drop(1); // not Red, but the game is paused for everyone
    expect(g.act(0)).toMatchObject({ ok: false, error: 'paused' });
  });
  it('coming back in time resumes at once, with nothing skipped', () => {
    const g = game();
    g.drop(1);
    g.advance(30_000);
    g.back(1);
    expect(g.info(0).pause).toBeNull();
    expect(g.act(0)).toEqual({ ok: true });
    g.advance(120_000);
    expect(g.h.svc._debugGame(g.code)!.current).toBe(1); // Red rolled a 3 and passed to Green: no skips happened
  });
  it('after the grace period the player is away and the game resumes without them', () => {
    const g = game();
    g.drop(2);
    g.advance(60_000);
    expect(g.info(0).players[2]).toMatchObject({ connected: false, away: true });
    expect(g.info(0).pause).toBeNull();
    expect(g.act(0)).toEqual({ ok: true });
  });
});

describe('skipping away players', () => {
  it('skips an away player\'s turn after a short delay, and says so in the log', () => {
    const g = game(3);
    g.drop(1);
    g.advance(60_000);
    g.act(0); // Red rolls 3 -> Green's turn, but Green is away
    expect(g.turnSeat()).toBe(1);
    g.advance(999);
    expect(g.turnSeat()).toBe(1);
    g.advance(1);
    expect(g.turnSeat()).toBe(2);
    const frame = g.h.of(g.players[0]!.playerId, 'game:frame').at(-1);
    expect(frame.lines.map((l: { text: string }) => l.text)).toContain('Green is away: turn skipped');
    expect(frame.events.map((e: { type: string }) => e.type)).toEqual(['turnSkipped', 'turnEnded', 'turnStarted']);
  });
  it('skips several away players in a row', () => {
    const g = game(4);
    g.drop(1);
    g.drop(2);
    g.advance(60_000);
    g.act(0);
    g.advance(1000);
    expect(g.turnSeat()).toBe(2);
    g.advance(1000);
    expect(g.turnSeat()).toBe(3);
  });
  it('an away player who returns takes their turn normally, with their coins intact', () => {
    const g = game(3);
    const gm = g.h.svc._debugGame(g.code)!;
    gm.players[1]!.coins = [5, -1, -1, -1];
    g.h.svc._debugSetGame(g.code, gm);
    g.drop(1);
    g.advance(60_000);
    g.back(1);
    const snap = g.h.last(g.players[1]!.playerId, 'game:snapshot');
    expect(snap.view.players[1].coins[0]).toBe(5);
    g.act(0); // Red passes to Green, who is back: no skip
    g.advance(5000);
    expect(g.turnSeat()).toBe(1);
    expect(g.act(1)).toEqual({ ok: true });
  });
  it('does not skip if they return during the skip delay', () => {
    const g = game(3);
    g.drop(1);
    g.advance(60_000);
    g.act(0);
    g.advance(500);
    g.back(1);
    g.advance(5000);
    expect(g.turnSeat()).toBe(1);
  });
  it('a skipped turn ticks the privacy clock', () => {
    const g = game(3);
    const gm = g.h.svc._debugGame(g.code)!;
    gm.players[1]!.coins = [5, -1, -1, -1];
    gm.privacy = { seat: 1, turnsLeft: 3, exposed: false };
    gm.current = 1;
    g.h.svc._debugSetGame(g.code, gm);
    g.drop(1);
    g.advance(60_000); // away, and it is already their turn
    g.advance(1000);
    expect(g.h.svc._debugGame(g.code)!.privacy?.turnsLeft).toBe(2);
  });
  it('drops the pending roll of an away player mid-turn', () => {
    const g = game(3);
    const gm = g.h.svc._debugGame(g.code)!;
    gm.players[0]!.coins = [10, -1, -1, -1];
    g.h.svc._debugSetGame(g.code, gm);
    g.h.queue.push(3);
    g.act(0); // rolls 3, must move
    expect(g.h.svc._debugGame(g.code)!.phase).toBe('awaitMove');
    g.drop(0);
    g.advance(60_000);
    g.advance(1000);
    const after = g.h.svc._debugGame(g.code)!;
    expect(after.phase).toBe('awaitRoll');
    expect(getPlayer(after, 0).coins[0]).toBe(10);
    expect(g.turnSeat()).toBe(1);
  });
});

describe('only one player connected', () => {
  it('pauses with no timeout and never skips the one who is left', () => {
    const g = game(2);
    g.drop(1);
    expect(g.info(0).pause).toEqual({ kind: 'alone' });
    g.advance(10 * 60_000);
    expect(g.info(0).pause).toEqual({ kind: 'alone' });
    expect(g.act(0)).toMatchObject({ ok: false, error: 'paused' });
    expect(g.turnSeat()).toBe(0);
  });
  it('resumes when the other player returns, even long after the grace period', () => {
    const g = game(2);
    g.drop(1);
    g.advance(10 * 60_000);
    g.back(1);
    expect(g.info(0).pause).toBeNull();
    expect(g.act(0)).toEqual({ ok: true });
  });
  it('in a 3-player game, the second drop pauses; the first player coming back resumes with the other still skipped', () => {
    const g = game(3);
    g.drop(1);
    g.advance(60_000); // Green away
    g.drop(2);
    expect(g.info(0).pause).toEqual({ kind: 'alone' });
    g.back(2);
    expect(g.info(0).pause).toBeNull();
  });
  it('the room is deleted 30 minutes after the last player disconnected', () => {
    const g = game(2);
    g.drop(0);
    g.drop(1);
    g.advance(29 * 60_000);
    expect(g.h.svc.sweep()).toBe(0);
    g.advance(2 * 60_000);
    expect(g.h.svc.sweep()).toBe(1);
    expect(g.h.svc._roomCount()).toBe(0);
  });
});

describe('leaving a game', () => {
  it('removes the player and their coins; the others get a frame and play on', () => {
    const g = game(3);
    const out = g.h.svc.leaveRoom(g.code, g.players[1]!.playerId);
    expect(out).toEqual({ ok: true });
    const frame = g.h.of(g.players[0]!.playerId, 'game:frame').at(-1);
    expect(frame.view.players.map((p: { seat: number }) => p.seat)).toEqual([0, 2]);
    expect(frame.lines.map((l: { text: string }) => l.text)).toContain('Green left the game');
    expect(g.info(0).players).toHaveLength(2);
    expect(g.h.of(g.players[1]!.playerId, 'game:frame')).toHaveLength(0); // the leaver gets nothing
    expect(g.act(0)).toEqual({ ok: true });
    expect(g.turnSeat()).toBe(2);
  });
  it('cannot rejoin with the old token afterwards', () => {
    const g = game(3);
    g.h.svc.leaveRoom(g.code, g.players[1]!.playerId);
    expect(g.back(1)).toMatchObject({ ok: false, error: 'not_found' });
  });
  it('the current player leaving passes the turn on', () => {
    const g = game(3);
    g.h.svc.leaveRoom(g.code, g.players[0]!.playerId);
    expect(g.turnSeat()).toBe(1);
    expect(g.act(1)).toEqual({ ok: true });
  });
  it('leaving while paused is allowed, and can end the pause', () => {
    const g = game(3);
    g.drop(2);
    expect(g.info(0).pause?.kind).toBe('reconnect');
    g.h.svc.leaveRoom(g.code, g.players[1]!.playerId); // only Red connected now
    expect(g.info(0).pause).toEqual({ kind: 'alone' });
  });
  it('the host leaving hands the host role on', () => {
    const g = game(3);
    g.h.svc.leaveRoom(g.code, g.players[0]!.playerId);
    expect(g.info(1).players.filter((p: { isHost: boolean }) => p.isHost)).toHaveLength(1);
  });
  it('when one player is left they win, and the game is over', () => {
    const g = game(2);
    g.h.svc.leaveRoom(g.code, g.players[1]!.playerId);
    const frame = g.h.of(g.players[0]!.playerId, 'game:frame').at(-1);
    expect(frame.view.phase).toBe('over');
    expect(frame.view.winner).toBe(0);
    expect(g.info(0).phase).toBe('over');
  });
  it('an offline player who is left alone with a leaver still ends the game cleanly', () => {
    const g = game(2);
    g.drop(1);
    g.h.svc.leaveRoom(g.code, g.players[0]!.playerId);
    g.back(1);
    const snap = g.h.last(g.players[1]!.playerId, 'game:snapshot');
    expect(snap.view.phase).toBe('over');
    expect(snap.view.winner).toBe(2);
  });
  it('the last person leaving deletes the room', () => {
    const g = game(2);
    g.h.svc.leaveRoom(g.code, g.players[1]!.playerId);
    g.h.svc.leaveRoom(g.code, g.players[0]!.playerId);
    expect(g.h.svc._roomCount()).toBe(0);
  });
});

describe('play again', () => {
  it('is for the host, only once the game is over', () => {
    const g = game(3);
    expect(g.h.svc.rematch(g.code, g.players[0]!.playerId)).toMatchObject({ ok: false, error: 'wrong_phase' });
  });
  it('returns the same players to the lobby; no new player can join; a fresh game can start', () => {
    const g = game(3);
    const gm = g.h.svc._debugGame(g.code)!;
    gm.players[0]!.coins = [56, 56, 56, 55];
    g.h.svc._debugSetGame(g.code, gm);
    g.h.queue.push(1);
    g.act(0);
    g.act(0, 'MOVE', 3);
    expect(g.info(1).phase).toBe('over');
    expect(g.h.svc.rematch(g.code, g.players[1]!.playerId)).toMatchObject({ ok: false, error: 'not_host' });
    expect(g.h.svc.rematch(g.code, g.players[0]!.playerId)).toEqual({ ok: true });
    expect(g.info(1)).toMatchObject({ phase: 'lobby', closed: true });
    expect(g.info(1).players.every((p: { seat: unknown }) => p.seat === null)).toBe(true);
    expect(g.h.svc.joinRoom('8.8.8.8', g.code, 'Late', undefined, 'cz')).toMatchObject({ ok: false, error: 'already_started' });
    expect(g.h.svc.startGame(g.code, g.players[0]!.playerId)).toEqual({ ok: true });
    const snap = g.h.last(g.players[1]!.playerId, 'game:snapshot');
    expect(snap.view.phase).toBe('awaitRoll');
    expect(snap.view.players.every((p: { coins: number[] }) => p.coins.every((c) => c === -1))).toBe(true);
    expect(snap.log).toEqual([]);
  });
  it('someone who is offline when the new lobby opens is dropped after the lobby grace', () => {
    const g = game(3, { lobbyGraceMs: 5000 });
    const gm = g.h.svc._debugGame(g.code)!;
    gm.players[0]!.coins = [56, 56, 56, 55];
    g.h.svc._debugSetGame(g.code, gm);
    g.h.queue.push(1);
    g.act(0);
    g.act(0, 'MOVE', 3);
    g.drop(2);
    g.h.svc.rematch(g.code, g.players[0]!.playerId);
    expect(g.info(0).players).toHaveLength(3);
    g.advance(5001);
    expect(g.info(0).players).toHaveLength(2);
  });
});
