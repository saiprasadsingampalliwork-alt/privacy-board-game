import { useCallback, useReducer } from 'react';
import {
  type Action,
  createGame,
  type GameState,
  reduce,
  rollDie,
  type ViewEvent,
  type ViewState,
  visibleEventsFor,
  visibleStateFor,
} from '../engine';
import { describeEvent } from './format';

/**
 * The ONLY module in the UI that holds raw GameState.
 * Everything else renders from the ViewState / ViewEvent values it returns.
 */

export interface LogLine {
  id: number;
  text: string;
}

interface Store {
  state: GameState;
  log: LogLine[];
  nextId: number;
  /** Public (viewer-less) events of the last accepted action. */
  lastEvents: ViewEvent[];
}

type StoreAction = { kind: 'act'; action: Action } | { kind: 'reset'; players: number };

function init(players: number): Store {
  return { state: createGame(players), log: [], nextId: 1, lastEvents: [] };
}

function storeReducer(store: Store, a: StoreAction): Store {
  if (a.kind === 'reset') return init(a.players);
  const r = reduce(store.state, a.action);
  if (!r.ok) return store;
  const events = visibleEventsFor(r.events, null); // the shared log is always the public view
  let id = store.nextId;
  const added: LogLine[] = [];
  for (const e of events) {
    const text = describeEvent(e);
    if (text) added.push({ id: id++, text });
  }
  return {
    state: r.state,
    log: [...store.log, ...added].slice(-60),
    nextId: id,
    lastEvents: events,
  };
}

export function useGame(initialPlayers: number, peeking: boolean) {
  const [store, dispatch] = useReducer(storeReducer, initialPlayers, init);

  // Who is allowed to see what: derived only from public information.
  const publicView = visibleStateFor(store.state, null);
  const hiddenSeat =
    publicView.privacy && !publicView.privacy.exposed ? publicView.privacy.seat : null;
  const currentSeat = publicView.players[publicView.current]!.seat;
  // A hidden player sees their own coins (and gets move highlights) only while peeking.
  // Anyone else gets highlights as the current player; masking still applies to a hidden player.
  const viewer =
    hiddenSeat === null ? currentSeat
    : peeking ? hiddenSeat
    : hiddenSeat === currentSeat ? null
    : currentSeat;
  const view: ViewState = visibleStateFor(store.state, viewer);

  const roll = useCallback(() => dispatch({ kind: 'act', action: { type: 'ROLL', value: rollDie(Math.random) } }), []);
  const move = useCallback((coin: number) => dispatch({ kind: 'act', action: { type: 'MOVE', coin } }), []);
  const activate = useCallback(() => dispatch({ kind: 'act', action: { type: 'ACTIVATE_PRIVACY' } }), []);
  const cancel = useCallback(() => dispatch({ kind: 'act', action: { type: 'CANCEL_PRIVACY' } }), []);
  const reset = useCallback((players: number) => dispatch({ kind: 'reset', players }), []);

  return { view, hiddenSeat, log: store.log, lastEvents: store.lastEvents, roll, move, activate, cancel, reset };
}
