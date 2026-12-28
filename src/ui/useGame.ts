import { type MutableRefObject, useCallback, useReducer } from 'react';
import {
  type Action,
  createGame,
  type GameState,
  reduce,
  rollDie,
  type Seat,
  type ViewEvent,
  type ViewState,
  visibleEventsFor,
  visibleStateFor,
} from '../engine';
import { describeEvent } from './format';

/**
 * The ONLY module in the UI that holds raw GameState.
 * Everything else renders from the frames (ViewState / ViewEvent values) it returns.
 */

export interface LogLine {
  id: number;
  text: string;
}

/** One accepted action, as the UI is allowed to see it. */
export interface Frame {
  id: number;
  /** Board as everyone sees it. */
  plain: ViewState;
  /** Board as seen while the hidden player peeks (same as `plain` if nobody is hidden). */
  peek: ViewState;
  /** Events filtered for whoever was looking at the screen when the action happened. */
  events: ViewEvent[];
  /** Public log lines (never peek-dependent). */
  lines: LogLine[];
}

interface Store {
  state: GameState;
  frames: Frame[];
  nextLine: number;
}

type StoreAction = { kind: 'act'; action: Action; peeking: boolean };

/** Seat that is currently hidden from the table, from public information only. */
export function hiddenSeatOf(state: GameState): Seat | null {
  const p = visibleStateFor(state, null).privacy;
  return p && !p.exposed ? p.seat : null;
}

/**
 * The board for the screen. `peeking` shows the hidden player's own coins.
 * Move highlights follow the current player, so an opponent peeking never removes them;
 * a hidden current player only gets highlights while peeking.
 */
export function makeView(state: GameState, peeking: boolean): ViewState {
  const hidden = hiddenSeatOf(state);
  const v = visibleStateFor(state, peeking ? hidden : null);
  const cur = v.players[v.current]!.seat;
  const showMoves = hidden === null || hidden !== cur || peeking;
  return { ...v, legalMoves: showMoves ? visibleStateFor(state, cur).legalMoves : [] };
}

/** Whose eyes the animation events are filtered for at the moment of an action. */
export function eventViewer(state: GameState, peeking: boolean): Seat | null {
  return peeking ? hiddenSeatOf(state) : null;
}

function makeFrame(id: number, state: GameState, events: ViewEvent[], lines: LogLine[]): Frame {
  return { id, plain: makeView(state, false), peek: makeView(state, true), events, lines };
}

function init(players: number): Store {
  const state = createGame(players);
  return { state, frames: [makeFrame(0, state, [], [])], nextLine: 1 };
}

function storeReducer(store: Store, a: StoreAction): Store {
  const r = reduce(store.state, a.action);
  if (!r.ok) return store;
  const animEvents = visibleEventsFor(r.events, eventViewer(store.state, a.peeking));
  const lines: LogLine[] = [];
  let n = store.nextLine;
  for (const e of visibleEventsFor(r.events, null)) {
    const text = describeEvent(e);
    if (text) lines.push({ id: n++, text });
  }
  const last = store.frames[store.frames.length - 1]!;
  const frame = makeFrame(last.id + 1, r.state, animEvents, lines);
  return { state: r.state, frames: [...store.frames, frame].slice(-60), nextLine: n };
}

export function useGame(players: number, peekRef: MutableRefObject<boolean>) {
  const [store, dispatch] = useReducer(storeReducer, players, init);
  const act = useCallback(
    (action: Action) => dispatch({ kind: 'act', action, peeking: peekRef.current }),
    [peekRef],
  );
  return {
    frames: store.frames,
    roll: useCallback(() => act({ type: 'ROLL', value: rollDie(Math.random) }), [act]),
    move: useCallback((coin: number) => act({ type: 'MOVE', coin }), [act]),
    activate: useCallback(() => act({ type: 'ACTIVATE_PRIVACY' }), [act]),
    cancel: useCallback(() => act({ type: 'CANCEL_PRIVACY' }), [act]),
  };
}
