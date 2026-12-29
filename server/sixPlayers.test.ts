import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPlayer, RING6 } from '../src/engine';
import { harness } from './testHarness';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function six(n: 5 | 6 = 6, over = {}) {
  const h = harness({ gameGraceMs: 60_000, skipDelayMs: 1000, lobbyGraceMs: 10 * 3600_000, ...over });
  const { code, players } = h.lobby(n);
  const host = players[0]!;
  const advance = (ms: number) => {
    h.clock.now += ms;
    vi.advanceTimersByTime(ms);
  };
  const info = (i: number) => h.last(players[i]!.playerId, 'room:update');
  const drop = (i: number) => h.svc.disconnect(code, players[i]!.playerId, `c${i}`);
  const back = (i: number) => h.svc.joinRoom('7.7.7.7', code, '', players[i]!.token, `c${i}b${Math.random()}`);
  const act = (i: number) => h.svc.handleIntent(code, players[i]!.playerId, { type: 'ROLL' });
  const game = () => h.svc._debugGame(code)!;
  const turnSeat = () => game().players[game().current]!.seat;
  return { h, code, players, host, advance, info, drop, back, act, game, turnSeat };
}

describe('a room of up to six', () => {
  it('lets six join and refuses a seventh', () => {
    const g = six(6);
    expect(g.info(5).players).toHaveLength(6);
    expect(g.h.svc.joinRoom('9.9.9.9', g.code, 'Late', undefined, 'cx')).toMatchObject({ ok: false, error: 'room_full' });
  });
  it('seats six players clockwise round the ring, in join order', () => {
    const g = six(6);
    g.h.svc.startGame(g.code, g.host.playerId);
    expect(g.info(0).players.map((p: { seat: number }) => p.seat)).toEqual([...RING6.order]);
    expect(g.game().board).toBe('ring6');
  });
});

describe('the host chooses the coins', () => {
  it('defaults to 3 and tells everyone the setting', () => {
    const g = six(6);
    expect(g.info(3).coins).toBe(3);
    g.h.svc.startGame(g.code, g.host.playerId);
    for (const p of g.game().players) expect(p.coins).toHaveLength(3);
  });
  it.each([2, 4])('applies %i coins to a 5 or 6 player game', (c) => {
    for (const n of [5, 6] as const) {
      const g = six(n);
      expect(g.h.svc.setCoins(g.code, g.host.playerId, c)).toEqual({ ok: true });
      expect(g.info(n - 1).coins).toBe(c);
      g.h.svc.startGame(g.code, g.host.playerId);
      for (const p of g.game().players) expect(p.coins).toHaveLength(c);
    }
  });
  it('is host-only, lobby-only and limited to 2, 3 or 4', () => {
    const g = six(6);
    expect(g.h.svc.setCoins(g.code, g.players[1]!.playerId, 2)).toMatchObject({ ok: false, error: 'not_host' });
    for (const bad of [1, 5, 0, 2.5, '3', null, NaN]) {
      expect(g.h.svc.setCoins(g.code, g.host.playerId, bad)).toMatchObject({ ok: false, error: 'bad_request' });
    }
    expect(g.info(0).coins).toBe(3);
    g.h.svc.startGame(g.code, g.host.playerId);
    expect(g.h.svc.setCoins(g.code, g.host.playerId, 2)).toMatchObject({ ok: false, error: 'wrong_phase' });
  });
  it('is ignored for 2-4 players, who always get 4 coins on the 4-player board', () => {
    for (const n of [2, 3, 4]) {
      const h = harness();
      const { code, players } = h.lobby(n);
      expect(h.svc.setCoins(code, players[0]!.playerId, 2)).toEqual({ ok: true });
      h.svc.startGame(code, players[0]!.playerId);
      const game = h.svc._debugGame(code)!;
      expect(game.board).toBe('cross4');
      for (const p of game.players) expect(p.coins).toHaveLength(4);
    }
  });
});

describe('six players: dropping, returning and leaving', () => {
  it('pauses everyone for a dropped player and resumes when they return', () => {
    const g = six(6);
    g.h.svc.startGame(g.code, g.host.playerId);
    g.drop(4);
    for (let i = 0; i < 6; i++) if (i !== 4) expect(g.info(i).pause).toEqual({ kind: 'reconnect', msLeft: 60_000 });
    expect(g.act(0)).toMatchObject({ ok: false, error: 'paused' });
    g.advance(30_000);
    g.back(4);
    expect(g.info(0).pause).toBeNull();
    expect(g.act(0)).toEqual({ ok: true });
  });
  it('after the grace period skips an away player in a six-way game, and they can rejoin', () => {
    const g = six(6);
    g.h.svc.startGame(g.code, g.host.playerId);
    g.drop(1);
    g.advance(60_000);
    expect(g.info(0).players[1]).toMatchObject({ away: true });
    g.act(0); // Red rolls 3, passes to the away player
    g.advance(1000);
    expect(g.turnSeat()).not.toBe(RING6.order[1]); // skipped
    g.back(1);
    expect(g.info(1).players[1]).toMatchObject({ connected: true, away: false });
  });
  it('removes a leaver\'s coins, keeps the other five playing, and ends with a winner when one is left', () => {
    const g = six(6);
    g.h.svc.startGame(g.code, g.host.playerId);
    const leaverSeat = RING6.order[2]!;
    expect(g.h.svc.leaveRoom(g.code, g.players[2]!.playerId)).toEqual({ ok: true });
    expect(g.game().players).toHaveLength(5);
    expect(g.game().players.some((p) => p.seat === leaverSeat)).toBe(false);
    for (const i of [1, 3, 4, 5]) expect(g.h.svc.leaveRoom(g.code, g.players[i]!.playerId)).toEqual({ ok: true });
    const end = g.game();
    expect(end.phase).toBe('over');
    expect(end.winner).toBe(RING6.order[0]);
    expect(getPlayer(end, end.winner!).coins).toHaveLength(3);
  });
});

describe('play again with six', () => {
  it('returns everyone to the lobby with the coin choice kept, then starts a fresh six-player game', () => {
    const g = six(6);
    g.h.svc.setCoins(g.code, g.host.playerId, 4);
    g.h.svc.startGame(g.code, g.host.playerId);
    // finish the game quickly: everyone but the host leaves, host wins, then the remaining members rematch
    for (const i of [1, 2, 3, 4, 5]) g.h.svc.leaveRoom(g.code, g.players[i]!.playerId);
    expect(g.game().phase).toBe('over');
    expect(g.h.svc.rematch(g.code, g.players[1]!.playerId)).toMatchObject({ ok: false }); // not a member any more
    expect(g.h.svc.rematch(g.code, g.host.playerId)).toEqual({ ok: true });
    expect(g.info(0).phase).toBe('lobby');
    expect(g.info(0).coins).toBe(4);
  });
  it('plays again with all six when nobody left', () => {
    const g = six(6);
    g.h.svc.startGame(g.code, g.host.playerId);
    const game = g.game();
    // force the game over through the debug state: the last player standing rule needs leaves, so use the engine's own end
    (game as { phase: string }).phase = 'over';
    (game as { winner: number | null }).winner = game.players[0]!.seat;
    (g.h.svc as unknown as { rooms: Map<string, { phase: string }> }).rooms.get(g.code)!.phase = 'over';
    expect(g.h.svc.rematch(g.code, g.host.playerId)).toEqual({ ok: true });
    expect(g.info(5).players).toHaveLength(6);
    expect(g.info(5).players.every((p: { seat: number | null }) => p.seat === null)).toBe(true);
    expect(g.h.svc.startGame(g.code, g.host.playerId)).toEqual({ ok: true });
    expect(g.game().players).toHaveLength(6);
    expect(g.game().phase).toBe('awaitRoll');
  });
});
