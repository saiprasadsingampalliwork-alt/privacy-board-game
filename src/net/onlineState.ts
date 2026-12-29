import type { Frame } from '../shared/frame';
import type { GameFrameMsg, GameSnapshotMsg } from './protocol';

/** The client's picture of an online game, built only from what the server sent. */
export interface OnlineGameState {
  /** Bumped on every snapshot so the screen can restart cleanly (no animation for missed events). */
  epoch: number;
  frames: Frame[];
  lastSeq: number;
  /** The server said exactly one move is waiting (sent to the mover only). */
  autoMove: boolean;
  /** A frame arrived out of order: ask the server for a fresh snapshot. */
  needsResync: boolean;
}

export type NetMsg =
  | { kind: 'snapshot'; msg: GameSnapshotMsg }
  | { kind: 'frame'; msg: GameFrameMsg }
  | { kind: 'reset' };

const MAX_FRAMES = 60;

export function netReducer(state: OnlineGameState | null, m: NetMsg): OnlineGameState | null {
  switch (m.kind) {
    case 'reset':
      return null;
    case 'snapshot': {
      const { seq, view, log, autoMove } = m.msg;
      return {
        epoch: (state?.epoch ?? 0) + 1,
        frames: [{ id: seq, plain: view, peek: view, events: [], lines: log }],
        lastSeq: seq,
        autoMove,
        needsResync: false,
      };
    }
    case 'frame': {
      const { seq, view, events, lines, autoMove } = m.msg;
      if (!state) return state; // frames mean nothing until a snapshot has arrived
      if (seq <= state.lastSeq) return state; // duplicate or late
      if (seq > state.lastSeq + 1) return state.needsResync ? state : { ...state, needsResync: true };
      return {
        ...state,
        frames: [...state.frames, { id: seq, plain: view, peek: view, events, lines }].slice(-MAX_FRAMES),
        lastSeq: seq,
        autoMove,
      };
    }
  }
}
