import { describe, expect, it } from 'vitest';
import { BOARDS, createRng, isHidden, type GameState, type Seat, type ViewState } from '../src/engine';
import type { ClientIntent, GameFrameMsg, GameSnapshotMsg } from '../src/net/protocol';
import { defaultConfig } from './config';
import { RoomService } from './rooms';

/**
 * The core security test. Scripted clients play seeded random games against the real room
 * logic, deciding every move only from the view the server sent them. After every action we
 * inspect every payload each client received and check it against the server's real state.
 */

interface Msg {
  to: string;
  event: string;
  payload: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const FRAME_KEYS = ['autoMove', 'events', 'lines', 'seq', 'view'];
const SNAPSHOT_KEYS = ['autoMove', 'log', 'seq', 'view'];
const VIEW_KEYS = ['board', 'canActivate', 'canCancel', 'current', 'legalMoves', 'phase', 'players', 'privacy', 'roll', 'rollsThisTurn', 'winner'];

function checkView(view: ViewState, viewerSeat: Seat, game: GameState, where: string) {
  expect(Object.keys(view).sort(), `${where}: view keys`).toEqual(VIEW_KEYS);
  for (const vp of view.players) {
    const real = game.players.find((p) => p.seat === vp.seat)!;
    const masked = isHidden(game, vp.seat) && vp.seat !== viewerSeat;
    real.coins.forEach((c, i) => {
      const shown = vp.coins[i];
      if (masked && c > -1 && c < BOARDS[game.board].finished) expect(shown, `${where}: seat ${vp.seat} coin ${i} leaked to seat ${viewerSeat}`).toBe('hidden');
      else expect(shown, `${where}: seat ${vp.seat} coin ${i}`).toBe(c);
    });
  }
  const cur = game.players[game.current]!.seat;
  if (viewerSeat !== cur) expect(view.legalMoves, `${where}: legal moves leaked to non-mover`).toEqual([]);
}

function checkMessages(
  msgs: Msg[],
  seatOf: Map<string, Seat>,
  game: GameState,
  where: string,
  seenLines: Map<number, string>,
) {
  const cur = game.players[game.current]!.seat;
  let publicLines: string | null = null;
  for (const m of msgs) {
    const seat = seatOf.get(m.to);
    if (m.event === 'room:update' || seat === undefined) continue;
    if (m.event === 'game:frame') {
      const f = m.payload as GameFrameMsg;
      expect(Object.keys(f).sort(), `${where}: frame keys`).toEqual(FRAME_KEYS);
      checkView(f.view, seat, game, where);
      expect(f.autoMove && seat !== cur, `${where}: autoMove told to a non-mover`).toBe(false);
      for (const e of f.events) {
        if ((e.type === 'moved' || e.type === 'noMoves') && e.concealed) {
          expect(e.seat, `${where}: concealed ${e.type} of seat ${e.seat} sent to seat ${seat}`).toBe(seat);
        }
      }
      // Hidden moves must not appear in the public text either.
      const lines = JSON.stringify(f.lines);
      if (publicLines === null) publicLines = lines;
      expect(lines, `${where}: log lines differ between recipients`).toBe(publicLines);
      for (const l of f.lines) seenLines.set(l.id, l.text);
      if (f.events.some((e) => e.type === 'hiddenMove') || f.events.some((e) => e.type === 'moved' && e.concealed)) {
        expect(lines, `${where}: hidden move named in the log`).not.toMatch(/moved coin/);
      }
    } else if (m.event === 'game:snapshot') {
      const s = m.payload as GameSnapshotMsg;
      expect(Object.keys(s).sort(), `${where}: snapshot keys`).toEqual(SNAPSHOT_KEYS);
      checkView(s.view, seat, game, where + ' (snapshot)');
      // A snapshot may only repeat lines that were already broadcast publicly, word for word.
      for (const l of s.log) expect(seenLines.get(l.id), `${where}: snapshot line ${l.id} was never broadcast`).toBe(l.text);
    }
  }
}

function play(seed: number, players: 2 | 3 | 4 | 5 | 6, withLeaves = false, coins?: number) {
  const rng = createRng(seed);
  const outbox: Msg[] = [];
  const svc = new RoomService((to, event, payload) => outbox.push({ to, event, payload }), defaultConfig, {
    now: () => 0,
    rollDie: () => 1 + Math.floor(rng() * 6),
  });
  const host = svc.createRoom('1.1.1.1', 'P1', 'c0');
  if (!host.ok) throw new Error('create');
  const members = [host];
  const connOf = new Map<string, string>([[host.playerId, 'c0']]);
  for (let i = 1; i < players; i++) {
    const j = svc.joinRoom(`2.2.2.${i}`, host.code, `P${i + 1}`, undefined, `c${i}`);
    if (!j.ok) throw new Error('join');
    members.push(j);
    connOf.set(j.playerId, `c${i}`);
  }
  if (coins !== undefined) expect(svc.setCoins(host.code, host.playerId, coins)).toEqual({ ok: true });
  svc.startGame(host.code, host.playerId);
  if (coins !== undefined && players >= 5) expect(svc._debugGame(host.code)!.players[0]!.coins).toHaveLength(coins);

  const seatOf = new Map<string, Seat>();
  const seenLines = new Map<number, string>();
  const lastView = new Map<string, { view: ViewState; autoMove: boolean }>();
  const absorb = (from: number) => {
    for (const m of outbox.slice(from)) {
      if (m.event === 'game:snapshot' || m.event === 'game:frame') {
        lastView.set(m.to, { view: m.payload.view, autoMove: m.payload.autoMove });
      }
      if (m.event === 'room:update') {
        for (const p of m.payload.players) if (p.seat !== null) seatOf.set(p.id, p.seat);
      }
    }
  };
  absorb(0);
  checkMessages(outbox, seatOf, svc._debugGame(host.code)!, `seed ${seed} start`, seenLines);

  let steps = 0;
  let hiddenMoves = 0;
  let leaves = 0;
  while (svc._debugGame(host.code)!.phase !== 'over') {
    if (++steps > 30000) throw new Error(`seed ${seed}: did not finish`);
    const game = svc._debugGame(host.code)!;
    const curSeat = game.players[game.current]!.seat;
    const me = members.find((m) => seatOf.get(m.playerId) === curSeat)!;
    const mine = lastView.get(me.playerId)!;
    const v = mine.view;

    let intent: ClientIntent;
    if (v.phase === 'awaitRoll') {
      if (v.canActivate && rng() < 0.6) intent = { type: 'ACTIVATE_PRIVACY' };
      else if (v.canCancel && rng() < 0.05) intent = { type: 'CANCEL_PRIVACY' };
      else intent = { type: 'ROLL' };
    } else if (v.canCancel && rng() < 0.05) intent = { type: 'CANCEL_PRIVACY' };
    else if (mine.autoMove && rng() < 0.7) intent = { type: 'AUTO_MOVE' };
    else intent = { type: 'MOVE', coin: v.legalMoves[Math.floor(rng() * v.legalMoves.length)]! };

    const from = outbox.length;
    const r = svc.handleIntent(host.code, me.playerId, intent);
    if (!r.ok) throw new Error(`seed ${seed} step ${steps}: ${JSON.stringify(intent)} rejected: ${r.message}`);
    const after = svc._debugGame(host.code)!;
    const fresh = outbox.slice(from);
    absorb(from);
    checkMessages(fresh, seatOf, after, `seed ${seed} step ${steps}`, seenLines);
    for (const m of fresh) {
      if (m.event === 'game:frame' && m.to !== me.playerId && m.payload.events.some((e: { type: string }) => e.type === 'hiddenMove')) hiddenMoves++;
    }

    // now and then someone drops and comes back: the snapshot must be just as clean
    if (rng() < 0.03) {
      const who = members[Math.floor(rng() * members.length)]!;
      const mark = outbox.length;
      svc.disconnect(host.code, who.playerId, connOf.get(who.playerId)!);
      svc.joinRoom(`3.3.${steps % 250}.${Math.floor(steps / 250) % 250}`, host.code, 'x', who.token, `r${steps}`);
      absorb(mark);
      checkMessages(outbox.slice(mark), seatOf, after, `seed ${seed} step ${steps} reconnect`, seenLines);
    }
    // now and then someone leaves for good: the frame the others get must be just as clean
    if (withLeaves && after.phase !== 'over' && rng() < 0.01) {
      const who = members[Math.floor(rng() * members.length)]!;
      const mark = outbox.length;
      expect(svc.leaveRoom(host.code, who.playerId)).toEqual({ ok: true });
      members.splice(members.indexOf(who), 1);
      absorb(mark);
      expect(outbox.slice(mark).filter((m) => m.to === who.playerId && m.event !== 'room:update')).toEqual([]);
      checkMessages(outbox.slice(mark), seatOf, svc._debugGame(host.code)!, `seed ${seed} step ${steps} leave`, seenLines);
      leaves++;
    }
  }
  return { steps, hiddenMoves, leaves };
}

describe('server never leaks hidden coins (seeded random games)', () => {
  it('holds for 2 to 6 players across many seeds', () => {
    let hiddenMoves = 0;
    for (const n of [2, 3, 4, 5, 6] as const) {
      for (let seed = 1; seed <= 40; seed++) hiddenMoves += play(seed, n).hiddenMoves;
    }
    // make sure the interesting path (a hidden player acting, seen by others) was exercised
    expect(hiddenMoves).toBeGreaterThan(20);
  }, 120_000);
  it('holds when players leave mid-game (coins removed, hidden player gone, last one wins)', () => {
    let leaves = 0;
    for (const n of [3, 4, 5, 6] as const) {
      for (let seed = 1; seed <= 40; seed++) leaves += play(seed, n, true).leaves;
    }
    expect(leaves).toBeGreaterThan(10);
  }, 120_000);
  it.each([2, 4])('holds for 6 players with %i coins each', (coins) => {
    let hiddenMoves = 0;
    for (let seed = 1; seed <= 25; seed++) hiddenMoves += play(seed, 6, true, coins).hiddenMoves;
    expect(hiddenMoves).toBeGreaterThan(0);
  }, 120_000);
  it('is reproducible for a given seed', () => {
    expect(play(7, 3)).toEqual(play(7, 3));
  });
});
