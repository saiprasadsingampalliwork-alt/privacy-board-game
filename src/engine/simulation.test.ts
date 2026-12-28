import { describe, expect, it } from 'vitest';
import { trackSquare, isSafeSquare } from './board';
import { canActivatePrivacy, canCancelPrivacy, createGame, currentPlayer, isHidden, legalMoves, reduce } from './game';
import { createRng, rollDie } from './rng';
import type { Action, GameState } from './types';
import { visibleEventsFor, visibleStateFor } from './visibility';

function checkInvariants(s: GameState, ctx: string) {
  const fail = (m: string) => {
    throw new Error(`${ctx}: ${m}\n${JSON.stringify(s)}`);
  };
  const occupant = new Map<number, number>();
  for (const p of s.players) {
    if (typeof p.hasToken !== 'boolean') fail('token must be boolean (max one)');
    for (const c of p.coins) {
      if (!Number.isInteger(c) || c < -1 || c > 56) fail(`bad progress ${c}`);
      const sq = trackSquare(p.seat, c);
      if (sq === null || isSafeSquare(sq)) continue;
      const owner = occupant.get(sq);
      if (owner !== undefined && owner !== p.seat) fail(`opposing coins share square ${sq}`);
      occupant.set(sq, p.seat);
    }
  }
  if (s.privacy) {
    const hp = s.players.find((p) => p.seat === s.privacy!.seat);
    if (!hp) fail('privacy seat not in game');
    if (!hp!.coins.some((c) => c > -1 && c < 56)) fail('privacy active with no coins on the track');
    if (s.privacy.turnsLeft < 1 || s.privacy.turnsLeft > 3) fail('turnsLeft out of range');
  }
  // Observers never see a hidden player's board coins.
  for (const p of s.players) {
    if (!isHidden(s, p.seat)) continue;
    for (const viewer of [null, ...s.players.map((q) => q.seat)]) {
      if (viewer === p.seat) continue;
      const seen = visibleStateFor(s, viewer).players.find((q) => q.seat === p.seat)!;
      p.coins.forEach((c, i) => {
        const shown = seen.coins[i];
        if (c > -1 && c < 56 && shown !== 'hidden') fail('hidden coin leaked');
      });
    }
  }
}

function playGame(seed: number, playerCount: 2 | 3 | 4) {
  const rng = createRng(seed);
  let s = createGame(playerCount);
  let steps = 0;
  let activations = 0;
  let hiddenKills = 0;
  while (s.phase !== 'over') {
    if (++steps > 40000) throw new Error(`seed ${seed}: game did not finish`);
    const ctx = `seed ${seed} players ${playerCount} step ${steps}`;
    let action: Action;
    if (canActivatePrivacy(s) && rng() < 0.6) action = { type: 'ACTIVATE_PRIVACY' };
    else if (canCancelPrivacy(s) && rng() < 0.05) action = { type: 'CANCEL_PRIVACY' };
    else if (s.phase === 'awaitRoll') action = { type: 'ROLL', value: rollDie(rng) };
    else {
      const moves = legalMoves(s);
      action = { type: 'MOVE', coin: moves[Math.floor(rng() * moves.length)]! };
    }
    const r = reduce(s, action);
    if (!r.ok) throw new Error(`${ctx}: ${JSON.stringify(action)} rejected: ${r.error}`);
    if (r.events.some((e) => e.type === 'privacyActivated')) activations++;
    if (r.events.some((e) => e.type === 'privacyExposed')) hiddenKills++;
    // Redacted events for observers must never carry concealed move data.
    for (const e of visibleEventsFor(r.events, null)) {
      if ((e.type === 'moved' || e.type === 'noMoves') && e.concealed) throw new Error(`${ctx}: leaked ${e.type}`);
    }
    s = r.state;
    checkInvariants(s, ctx);
  }
  const w = s.players.find((p) => p.seat === s.winner)!;
  expect(w.coins.every((c) => c === 56)).toBe(true);
  expect(currentPlayer(s).seat).toBe(s.winner);
  return { activations, hiddenKills };
}

describe('seeded simulation', () => {
  it('plays 300 random games per player count without breaking an invariant', () => {
    let activations = 0;
    let hiddenKills = 0;
    for (const n of [2, 3, 4] as const) {
      for (let seed = 1; seed <= 300; seed++) {
        const r = playGame(seed, n);
        activations += r.activations;
        hiddenKills += r.hiddenKills;
      }
    }
    // Make sure the privacy paths were actually exercised.
    expect(activations).toBeGreaterThan(100);
    expect(hiddenKills).toBeGreaterThan(0);
  });
  it('is deterministic for a given seed', () => {
    expect(playGame(42, 4)).toEqual(playGame(42, 4));
  });
});
