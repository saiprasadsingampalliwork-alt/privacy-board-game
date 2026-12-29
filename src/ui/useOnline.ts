import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { type ConnStatus, OnlineClient } from '../net/client';
import { netReducer } from '../net/onlineState';
import type { ClientIntent, RoomInfo } from '../net/protocol';
import type { EmojiId } from '../shared/emoji';
import { REACTION_MS, type ReactionItem } from './reactions';
import { clearResume, clearSession, loadResume, loadTabSession, saveSession, type Session } from '../net/session';

/** Everything the online screens need. Holds only what the server chose to send us. */
export function useOnline() {
  const clientRef = useRef<OnlineClient | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [room, setRoom] = useState<RoomInfo | null>(null);
  // When the room info arrived: a pause countdown is measured from here.
  const [roomAt, setRoomAt] = useState(0);
  const [game, dispatch] = useReducer(netReducer, null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [reactions, setReactions] = useState<ReactionItem[]>([]);
  const reactionId = useRef(0);
  const [busy, setBusy] = useState(false); // create/join/start in flight
  // A seat saved by this tab that we are re-joining on load.
  const [resuming, setResuming] = useState(() => loadTabSession() !== null);

  useEffect(() => {
    const client = new OnlineClient({
      status: setStatus,
      room: (info) => {
        setRoom(info);
        setRoomAt(Date.now());
        // Back in the lobby (play again): the finished game is gone.
        if (info.phase === 'lobby') dispatch({ kind: 'reset' });
        setResuming(false);
      },
      frame: (msg) => dispatch({ kind: 'frame', msg }),
      reaction: (m) => {
        // Purely cosmetic: nothing here touches the game state, the frames or whose turn it is.
        const id = ++reactionId.current;
        setReactions((r) => [...r.slice(-11), { id, seat: m.seat, emoji: m.emoji }]);
        setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), REACTION_MS + 250);
      },
      snapshot: (msg) => dispatch({ kind: 'snapshot', msg }),
      sessionLost: (reason) => {
        clearSession();
        clearResume();
        setRoom(null);
        dispatch({ kind: 'reset' });
        setResuming(false);
        setNotice(reason);
      },
    });
    clientRef.current = client;
    const saved = loadTabSession();
    if (saved) client.resume(saved);
    return () => {
      client.close();
      clientRef.current = null;
    };
  }, []);

  // An action's result (or a fresh snapshot) means the server has answered.
  const seq = game?.lastSeq;
  useEffect(() => setSending(false), [seq, game?.epoch]);

  // A gap in the frame numbers: ask for a clean snapshot instead of guessing.
  useEffect(() => {
    if (game?.needsResync) clientRef.current?.resync();
  }, [game?.needsResync]);

  const enter = useCallback(async (name: string, run: (c: OnlineClient) => ReturnType<OnlineClient['create']>) => {
    const c = clientRef.current;
    if (!c) return false;
    setBusy(true);
    setNotice(null);
    const r = await run(c);
    setBusy(false);
    if (!r.ok) {
      setNotice(r.error === 'rate_limited' && r.retryAfterMs ? `${r.message} (${Math.ceil(r.retryAfterMs / 1000)} s)` : r.message);
      return false;
    }
    saveSession({ code: r.code, token: r.token, name });
    return true;
  }, []);

  const create = useCallback((name: string) => enter(name, (c) => c.create(name)), [enter]);
  const join = useCallback((code: string, name: string) => enter(name, (c) => c.join(code, name)), [enter]);

  const resume = useCallback((s: Session) => {
    setNotice(null);
    setResuming(true);
    clientRef.current?.resume(s);
    saveSession(s);
  }, []);

  const start = useCallback(async () => {
    const r = await clientRef.current?.start();
    if (r && !r.ok) setNotice(r.message);
  }, []);

  const setCoins = useCallback(async (coins: number) => {
    const r = await clientRef.current?.setCoins(coins);
    if (r && !r.ok) setNotice(r.message);
  }, []);

  const intent = useCallback((i: ClientIntent) => {
    setSending(true);
    void clientRef.current?.intent(i).then((r) => {
      if (!r.ok) {
        setSending(false);
        setNotice(r.message);
      }
    });
  }, []);

  /** Leaves for good (lobby, running game or finished game). */
  const leaveRoom = useCallback(async () => {
    const r = await clientRef.current?.leave();
    if (r?.ok) {
      clearSession();
      setRoom(null);
      dispatch({ kind: 'reset' });
      return true;
    }
    if (r) setNotice(r.message);
    return false;
  }, []);

  /** Sends a reaction. Returns how many ms the server wants us to wait, or 0. Errors are never shown: it is only an emoji. */
  const react = useCallback(async (emoji: EmojiId): Promise<number> => {
    const r = await clientRef.current?.react(emoji);
    return r && !r.ok ? (r.retryAfterMs ?? 0) : 0;
  }, []);

  const playAgain = useCallback(async () => {
    const r = await clientRef.current?.rematch();
    if (r && !r.ok) setNotice(r.message);
  }, []);

  /** Back to the menu without giving up the seat: it can be re-joined with the Rejoin button. */
  const backToMenu = useCallback(() => {
    clientRef.current?.close();
    try {
      sessionStorage.removeItem('ludo.session.v1');
    } catch {
      /* ignore */
    }
  }, []);

  return {
    status,
    room,
    roomAt,
    game,
    notice,
    dismissNotice: () => setNotice(null),
    sending,
    reactions,
    react,
    busy,
    resuming,
    resumable: loadResume(),
    create,
    join,
    resume,
    start,
    setCoins,
    leaveRoom,
    playAgain,
    backToMenu,
    roll: useCallback(() => intent({ type: 'ROLL' }), [intent]),
    move: useCallback((coin: number) => intent({ type: 'MOVE', coin }), [intent]),
    activate: useCallback(() => intent({ type: 'ACTIVATE_PRIVACY' }), [intent]),
    cancel: useCallback(() => intent({ type: 'CANCEL_PRIVACY' }), [intent]),
    autoMove: useCallback(() => intent({ type: 'AUTO_MOVE' }), [intent]),
  };
}
