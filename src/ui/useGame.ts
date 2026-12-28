import { type MutableRefObject, useCallback, useReducer, useRef } from 'react';
import {
  type Action,
  autoMoveCoin,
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
import { type DevPatch, type DevSnapshot, applyDevPatch, devSnapshot } from './devState';
import { describeEvent } from '../shared/describe';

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

export interface Store {
  state: GameState;
  frames: Frame[];
  nextLine: number;
  /** DEV ONLY: dice values to use for the next rolls. Always empty in production. */
  devRolls: number[];
}

type StoreAction =
  | { kind: 'act'; action: Action; peeking: boolean }
  | { kind: 'dev'; patch: DevPatch }
  | { kind: 'devRolls'; rolls: number[] };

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

export function init(players: number): Store {
  const state = createGame(players);
  return { state, frames: [makeFrame(0, state, [], [])], nextLine: 1, devRolls: [] };
}

export function storeReducer(store: Store, a: StoreAction): Store {
  if (import.meta.env.DEV && a.kind === 'devRolls') return { ...store, devRolls: a.rolls };
  if (import.meta.env.DEV && a.kind === 'dev') {
    const d = applyDevPatch(store.state, a.patch);
    if (!d.ok) return store;
    const last = store.frames[store.frames.length - 1]!;
    const line = { id: store.nextLine, text: '[dev] state edited' };
    const frame = makeFrame(last.id + 1, d.state, [], [line]);
    return { ...store, state: d.state, frames: [...store.frames, frame].slice(-60), nextLine: store.nextLine + 1 };
  }
  if (a.kind !== 'act') return store;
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
  const usedRoll = import.meta.env.DEV && a.action.type === 'ROLL' && store.devRolls.length > 0;
  return {
    state: r.state,
    frames: [...store.frames, frame].slice(-60),
    nextLine: n,
    devRolls: usedRoll ? store.devRolls.slice(1) : store.devRolls,
  };
}

/** DEV ONLY handle returned by useGame; undefined in production builds. */
export interface DevTools {
  snapshot: DevSnapshot;
  rolls: number[];
  /** Returns an error message, or null on success. */
  apply(patch: DevPatch): string | null;
  setRolls(rolls: number[]): void;
}

export function useGame(players: number, peekRef: MutableRefObject<boolean>) {
  const [store, dispatch] = useReducer(storeReducer, players, init);
  const act = useCallback(
    (action: Action) => dispatch({ kind: 'act', action, peeking: peekRef.current }),
    [peekRef],
  );
  const latest = useRef(store);
  latest.current = store;

  const dev: DevTools | undefined = import.meta.env.DEV
    ? {
        snapshot: devSnapshot(store.state),
        rolls: store.devRolls,
        apply(patch) {
          const r = applyDevPatch(latest.current.state, patch);
          if (!r.ok) return r.error;
          dispatch({ kind: 'dev', patch });
          return null;
        },
        setRolls: (rolls) => dispatch({ kind: 'devRolls', rolls }),
      }
    : undefined;

  // Whether exactly one meaningfully different move is waiting. The coin itself stays in here.
  const autoMovePending = store.state.phase === 'awaitMove' && autoMoveCoin(store.state) !== null;

  return {
    frames: store.frames,
    dev,
    autoMovePending,
    autoMove: useCallback(() => {
      const coin = autoMoveCoin(latest.current.state);
      if (coin !== null) act({ type: 'MOVE', coin });
    }, [act]),
    roll: useCallback(() => {
      const forced = import.meta.env.DEV ? latest.current.devRolls[0] : undefined;
      act({ type: 'ROLL', value: forced ?? rollDie(Math.random) });
    }, [act]),
    move: useCallback((coin: number) => act({ type: 'MOVE', coin }), [act]),
    activate: useCallback(() => act({ type: 'ACTIVATE_PRIVACY' }), [act]),
    cancel: useCallback(() => act({ type: 'CANCEL_PRIVACY' }), [act]),
  };
}
