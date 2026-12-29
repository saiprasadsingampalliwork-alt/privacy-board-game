import { describe, expect, it } from 'vitest';
import { createGame, visibleStateFor } from '../engine';
import { netReducer, type OnlineGameState } from './onlineState';
import type { GameFrameMsg, GameSnapshotMsg } from './protocol';

const view = visibleStateFor(createGame(2), 0);
const snap = (seq: number, autoMove = false): GameSnapshotMsg => ({ seq, view, log: [{ id: 1, text: 'hi' }], autoMove });
const frame = (seq: number, autoMove = false): GameFrameMsg => ({
  seq,
  view,
  events: [{ type: 'rolled', seat: 0, value: 3 }],
  lines: [{ id: seq + 1, text: `line ${seq}` }],
  autoMove,
});
const start = (seq = 0) => netReducer(null, { kind: 'snapshot', msg: snap(seq) })!;

describe('online game state', () => {
  it('a snapshot starts a fresh epoch with one frame and no events to animate', () => {
    const s = start(5);
    expect(s.frames).toHaveLength(1);
    expect(s.frames[0]).toMatchObject({ id: 5, events: [], lines: [{ id: 1, text: 'hi' }] });
    expect(s.lastSeq).toBe(5);
    const s2 = netReducer(s, { kind: 'snapshot', msg: snap(9) })!;
    expect(s2.epoch).toBe(s.epoch + 1);
    expect(s2.frames).toHaveLength(1);
  });
  it('appends frames in order and tracks the auto-move flag from the latest', () => {
    let s: OnlineGameState = start();
    s = netReducer(s, { kind: 'frame', msg: frame(1, true) })!;
    expect(s.autoMove).toBe(true);
    s = netReducer(s, { kind: 'frame', msg: frame(2, false) })!;
    expect(s.frames.map((f) => f.id)).toEqual([0, 1, 2]);
    expect(s.autoMove).toBe(false);
  });
  it('ignores duplicates and late frames', () => {
    let s: OnlineGameState = start();
    s = netReducer(s, { kind: 'frame', msg: frame(1) })!;
    const same = netReducer(s, { kind: 'frame', msg: frame(1) });
    expect(same).toBe(s);
    expect(netReducer(s, { kind: 'frame', msg: frame(0) })).toBe(s);
  });
  it('a gap asks for a resync instead of applying the frame', () => {
    let s: OnlineGameState = start();
    s = netReducer(s, { kind: 'frame', msg: frame(3) })!;
    expect(s.needsResync).toBe(true);
    expect(s.frames).toHaveLength(1);
    expect(netReducer(s, { kind: 'frame', msg: frame(4) })).toBe(s); // still waiting, no repeat
    s = netReducer(s, { kind: 'snapshot', msg: snap(4) })!;
    expect(s.needsResync).toBe(false);
  });
  it('frames before any snapshot are ignored', () => {
    expect(netReducer(null, { kind: 'frame', msg: frame(1) })).toBeNull();
  });
  it('keeps a bounded number of frames', () => {
    let s: OnlineGameState = start();
    for (let i = 1; i <= 100; i++) s = netReducer(s, { kind: 'frame', msg: frame(i) })!;
    expect(s.frames.length).toBeLessThanOrEqual(60);
    expect(s.frames.at(-1)!.id).toBe(100);
  });
  it('reset clears everything', () => {
    expect(netReducer(start(), { kind: 'reset' })).toBeNull();
  });
});
