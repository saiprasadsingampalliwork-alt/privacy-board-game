import { describe, expect, it } from 'vitest';
import { createGame, reduce } from '../engine';
import { applyDevPatch, devSnapshot, parseRolls, PRESETS } from './devState';

describe('dev patching', () => {
  it('sets coins, tokens, turn and resets the phase', () => {
    const g = createGame(2);
    const r = applyDevPatch(g, { coins: { 0: [4, -1, -1, -1] }, tokens: { 0: true }, turn: 2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const snap = devSnapshot(r.state);
    expect(snap.coins[0]).toEqual([4, -1, -1, -1]);
    expect(snap.tokens[0]).toBe(true);
    expect(snap.turn).toBe(2);
    expect(r.state.phase).toBe('awaitRoll');
  });
  it('does not mutate the original state', () => {
    const g = createGame(2);
    const before = JSON.stringify(g);
    applyDevPatch(g, { coins: { 0: [4, 4, 4, 4] } });
    expect(JSON.stringify(g)).toBe(before);
  });
  it('rejects bad positions, missing seats and impossible privacy', () => {
    const g = createGame(2);
    expect(applyDevPatch(g, { coins: { 0: [57, -1, -1, -1] } }).ok).toBe(false);
    expect(applyDevPatch(g, { coins: { 0: [1.5, -1, -1, -1] } }).ok).toBe(false);
    expect(applyDevPatch(g, { coins: { 1: [0, 0, 0, 0] } }).ok).toBe(false);
    expect(applyDevPatch(g, { privacy: { seat: 0, turnsLeft: 3, exposed: false } }).ok).toBe(false);
    expect(applyDevPatch(g, { turn: 1 }).ok).toBe(false);
  });
  it('rejects removing the last on-track coin of a hidden player', () => {
    const g = applyDevPatch(createGame(2), {
      coins: { 0: [4, -1, -1, -1] },
      privacy: { seat: 0, turnsLeft: 3, exposed: false },
    });
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    expect(applyDevPatch(g.state, { coins: { 0: [-1, -1, -1, -1] } }).ok).toBe(false);
  });
  it('produces states the engine accepts', () => {
    for (const p of PRESETS) {
      const r = applyDevPatch(createGame(4), p.patch);
      expect(r.ok, p.label).toBe(true);
      if (!r.ok) continue;
      const first = reduce(r.state, { type: 'ROLL', value: p.rolls[0]! });
      expect(first.ok, p.label).toBe(true);
    }
  });
  it('parses roll lists', () => {
    expect(parseRolls('6, 6 3')).toEqual([6, 6, 3]);
    expect(parseRolls('')).toEqual([]);
    expect(parseRolls('7')).toBeNull();
    expect(parseRolls('a')).toBeNull();
  });
});
