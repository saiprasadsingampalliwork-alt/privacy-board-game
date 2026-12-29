import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lazy, type MutableRefObject, Suspense, useRef } from 'react';
import type { Seat, ViewState } from '../engine';
import type { ConnStatus } from '../net/client';
import type { Frame } from '../shared/frame';
import { Board } from './Board';
import { Dice } from './Dice';
import { SEAT_COLORS, SEAT_NAMES } from './geometry';
import { screenReveals } from './reveal';
import { useAutoMove } from './useAutoMove';
import { type BoardApi, useDirector } from './useDirector';
import type { DevTools } from './useGame';
import { usePeek } from './usePeek';

// DEV ONLY (local play): replaced by `null` in production builds, so the panel is never bundled.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel')) : null;

export interface GameScreenProps {
  frames: Frame[];
  actions: { roll(): void; move(coin: number): void; activate(): void; cancel(): void };
  autoMove: { pending: boolean; play(): void };
  /** Local hot-seat play: reveal rules, peek, dev panel. */
  local?: {
    autoReveal: boolean;
    setAutoReveal(v: boolean): void;
    /** Written with "is the hidden player's screen revealed", used when the next action is filtered. */
    revealRef: MutableRefObject<boolean>;
    dev?: DevTools;
  };
  /** Online play: this screen belongs to one player. */
  online?: {
    mySeat: Seat;
    names: Partial<Record<Seat, string>>;
    offline: Seat[];
    /** An action has been sent and its result has not arrived yet. */
    sending: boolean;
    status: ConnStatus;
  };
  onExit(): void;
  exitLabel: string;
}

export function GameScreen({ frames, actions, autoMove, local, online, onExit, exitLabel }: GameScreenProps) {
  const reduced = useReducedMotion() ?? false;
  const apiRef = useRef<BoardApi | null>(null);
  const dir = useDirector(frames, reduced, apiRef);

  // The screen shows the frame the director has committed, never the newest one.
  const frame = frames.find((f) => f.id === dir.shownId) ?? frames[0]!;
  const hidden = frame.plain.privacy && !frame.plain.privacy.exposed ? frame.plain.privacy.seat : null;
  const currentSeat = frame.plain.players[frame.plain.current]!.seat;

  const autoReveal = local?.autoReveal ?? false;
  const peekKey = `${frame.plain.current}|${frame.plain.privacy?.seat ?? '-'}|${frame.plain.privacy?.exposed ?? '-'}|${autoReveal}`;
  // Manual peeking exists only in local play with auto-reveal off.
  const peek = usePeek(!!local && hidden !== null && !autoReveal, peekKey);

  // Local: the screen belongs to whoever's turn it is. Online: it always belongs to me.
  const revealed = online
    ? hidden !== null && hidden === online.mySeat
    : screenReveals({ autoReveal, manualPeek: peek.peeking, hiddenSeat: hidden, currentSeat });
  if (local) local.revealRef.current = revealed;

  const view = revealed ? frame.peek : frame.plain;
  const locked = dir.busy || !!online?.sending;
  const myTurn = online ? currentSeat === online.mySeat : true;
  const nameOf = (s: Seat) => online?.names[s] ?? SEAT_NAMES[s];
  useAutoMove({ pending: autoMove.pending, busy: locked, frameId: dir.shownId, reduced, play: autoMove.play });

  const cur = view.players[view.current]!;
  const over = view.phase === 'over';
  const myHiddenTurn = hidden !== null && hidden === cur.seat;
  const lines = frames.filter((f) => f.id <= dir.shownId).flatMap((f) => f.lines);
  const waitingOn = online && !myTurn && !over && online.offline.includes(currentSeat) ? currentSeat : null;

  return (
    <main className="game">
      <section className="boardWrap">
        <Board view={view} peeking={revealed} locked={locked} reduced={reduced} apiRef={apiRef} onMove={(c) => !locked && myTurn && actions.move(c)} />
        <AnimatePresence>
          {hidden !== null && (online || autoReveal || !revealed) && (
            <motion.div className="veilNote" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {revealed && (online || autoReveal)
                ? 'Your coins are hidden from the others'
                : `${nameOf(hidden)}'s coins are hidden`}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <aside className="panel">
        {online && online.status !== 'online' && (
          <div className="banner warn" role="status">
            {online.status === 'connecting' ? 'Connecting…' : 'Connection lost. Reconnecting…'}
          </div>
        )}
        <TurnCard view={view} dice={dir.dice} reduced={reduced} notice={dir.notice} nameOf={nameOf} you={online ? online.mySeat : null} />
        {waitingOn !== null && (
          <div className="banner" role="status">
            Waiting for <strong>{nameOf(waitingOn)}</strong> to reconnect. The turn is stalled until they are back.
          </div>
        )}

        {!over && (
          <div className="controls">
            <button
              className="btn primary big"
              disabled={view.phase !== 'awaitRoll' || locked || !myTurn}
              onClick={() => !locked && myTurn && actions.roll()}
            >
              {online && !myTurn ? `Waiting for ${nameOf(currentSeat)}…` : 'Roll dice'}
            </button>
            {view.phase === 'awaitMove' && !locked && myTurn && (
              <p className="hint">
                {view.legalMoves.length > 0
                  ? 'Click a highlighted coin to move it.'
                  : myHiddenTurn
                    ? online || autoReveal
                      ? 'No coin can move with this roll.'
                      : 'Peek (hold Space), then click the coin you want to move.'
                    : ''}
              </p>
            )}

            {myTurn && cur.hasToken && hidden === null && !view.privacy && (
              <button className="btn" disabled={!view.canActivate || locked} onClick={() => !locked && actions.activate()}>
                Go private (use token)
              </button>
            )}

            {view.privacy && (
              <div className="privacyBox">
                <div>
                  <strong>{online && view.privacy.seat === online.mySeat ? 'You are' : `${nameOf(view.privacy.seat)} is`}</strong>{' '}
                  {view.privacy.exposed ? 'exposed until the next turn' : 'hidden'} · {view.privacy.turnsLeft} turn
                  {view.privacy.turnsLeft === 1 ? '' : 's'} left
                </div>
                <div className="row">
                  <button
                    className="btn danger"
                    disabled={!view.canCancel || locked || !myTurn}
                    onClick={() => !locked && myTurn && actions.cancel()}
                  >
                    Cancel privacy
                  </button>
                  {local && hidden !== null && !autoReveal && (
                    <button className={peek.toggled ? 'btn peek on' : 'btn peek'} aria-pressed={peek.peeking} {...peek.buttonProps}>
                      {peek.peeking ? 'Peeking…' : 'Peek'}
                    </button>
                  )}
                </div>
                {local && hidden !== null && !autoReveal && (
                  <p className="hint small">Hold Space, hold the button (touch) or click it (mouse) to peek.</p>
                )}
                {local && hidden !== null && autoReveal && (
                  <p className="hint small">Auto-reveal: you see your coins on your own turn only.</p>
                )}
                {online && hidden !== null && hidden === online.mySeat && (
                  <p className="hint small">Only you can see your coins right now (shown faded).</p>
                )}
              </div>
            )}
          </div>
        )}

        <AnimatePresence>
          {over && (
            <motion.div className="winner" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}>
              <h2 style={{ color: SEAT_COLORS[view.winner!] }}>
                {online && view.winner === online.mySeat ? 'You win!' : `${nameOf(view.winner!)} wins!`}
              </h2>
              {!reduced && <Confetti color={SEAT_COLORS[view.winner!]} />}
            </motion.div>
          )}
        </AnimatePresence>

        <Scoreboard view={view} tokenPulse={dir.tokenPulse} notice={dir.notice} nameOf={nameOf} online={online} />
        <ol className="log">
          {[...lines].reverse().slice(0, 12).map((l) => (
            <li key={l.id}>{l.text}</li>
          ))}
        </ol>
        {local && (
          <label className="setting">
            <input type="checkbox" checked={local.autoReveal} onChange={(e) => local.setAutoReveal(e.target.checked)} />
            Auto-reveal on own turn
          </label>
        )}
        <button className="btn ghost" onClick={onExit}>
          {exitLabel}
        </button>
      </aside>
      {DevPanel && local?.dev && (
        <Suspense fallback={null}>
          <DevPanel dev={local.dev} />
        </Suspense>
      )}
    </main>
  );
}

function Confetti({ color }: { color: string }) {
  return (
    <div className="confetti" aria-hidden>
      {Array.from({ length: 28 }, (_, i) => (
        <motion.span
          key={i}
          style={{ left: `${(i * 37) % 100}%`, background: i % 3 ? color : '#fff' }}
          initial={{ y: -20, opacity: 1, rotate: 0 }}
          animate={{ y: 220, opacity: 0, rotate: 360 + i * 20 }}
          transition={{ duration: 1.6 + (i % 5) * 0.2, delay: (i % 7) * 0.08, ease: 'easeIn' }}
        />
      ))}
    </div>
  );
}

function TurnCard({
  view,
  dice,
  reduced,
  notice,
  nameOf,
  you,
}: {
  view: ViewState;
  dice: { value: number | null; rolling: boolean };
  reduced: boolean;
  notice: { id: number; text: string; seat?: number } | null;
  nameOf: (s: Seat) => string;
  you: Seat | null;
}) {
  const cur = view.players[view.current]!;
  return (
    <motion.div className="turn" animate={{ borderColor: SEAT_COLORS[cur.seat] }} transition={{ duration: 0.3 }}>
      <div className="dot" style={{ background: SEAT_COLORS[cur.seat] }} />
      <div className="turnText">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={cur.seat}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            transition={{ duration: 0.18 }}
          >
            <div className="who">{you === cur.seat ? 'Your turn' : `${nameOf(cur.seat)}'s turn`}</div>
            <div className="sub">
              {notice
                ? notice.seat !== undefined
                  ? `${nameOf(notice.seat as Seat)} ${notice.text}`
                  : notice.text
                : view.phase === 'awaitMove'
                  ? `Rolled ${view.roll}`
                  : 'Roll the dice'}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
      <Dice dice={dice} reduced={reduced} />
    </motion.div>
  );
}

function Scoreboard({
  view,
  tokenPulse,
  notice,
  nameOf,
  online,
}: {
  view: ViewState;
  tokenPulse: { seat: number; n: number } | null;
  notice: { seat?: number } | null;
  nameOf: (s: Seat) => string;
  online?: GameScreenProps['online'];
}) {
  return (
    <ul className="score">
      {view.players.map((p) => {
        const base = p.coins.filter((c) => c === -1).length;
        const home = p.coins.filter((c) => c === 56).length;
        const hid = p.coins.filter((c) => c === 'hidden').length;
        const beating = notice?.seat === p.seat;
        const offline = online?.offline.includes(p.seat) ?? false;
        return (
          <li key={p.seat} className={beating ? 'beat' : ''}>
            <span className="dot" style={{ background: SEAT_COLORS[p.seat] }} />
            <span className="name">{nameOf(p.seat)}</span>
            <span>base {base}</span>
            <span>home {home}</span>
            {online?.mySeat === p.seat && <span className="pill you">you</span>}
            {offline && <span className="pill offline">offline</span>}
            {hid > 0 && <span className="pill">{hid} hidden</span>}
            <AnimatePresence>
              {p.hasToken && (
                <motion.span
                  key={tokenPulse?.seat === p.seat ? tokenPulse.n : 'token'}
                  className="pill token"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  exit={{ scale: 0, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 500, damping: 16 }}
                >
                  token
                </motion.span>
              )}
            </AnimatePresence>
          </li>
        );
      })}
    </ul>
  );
}
