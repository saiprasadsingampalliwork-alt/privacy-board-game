import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lazy, type MutableRefObject, Suspense, useEffect, useRef, useState } from 'react';
import type { Seat, ViewState } from '../engine';
import type { ConnStatus } from '../net/client';
import type { Pause } from '../net/protocol';
import type { Frame } from '../shared/frame';
import { Board } from './Board';
import { Dice } from './Dice';
import { SEAT_COLORS, SEAT_NAMES } from './geometry';
import { screenReveals } from './reveal';
import { useAutoMove } from './useAutoMove';
import { type BoardApi, useDirector } from './useDirector';
import type { DevTools } from './useGame';
import { sfx, useMuted } from './sound';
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
    /** Offline for longer than the grace period: their turns are skipped. */
    away: Seat[];
    pause: Pause | null;
    /** When the pause info arrived (ms epoch), for the countdown. */
    pauseAt: number;
    isHost: boolean;
    roomCode: string;
    /** Leave for good. */
    onLeave(): void;
    onPlayAgain(): void;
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
  const paused = !!online?.pause;
  const locked = dir.busy || !!online?.sending || paused;
  const myTurn = online ? currentSeat === online.mySeat : true;
  const nameOf = (s: Seat) => online?.names[s] ?? SEAT_NAMES[s];
  useAutoMove({ pending: autoMove.pending, busy: locked, frameId: dir.shownId, reduced, play: autoMove.play });

  const cur = view.players[view.current]!;
  const over = view.phase === 'over';
  const myHiddenTurn = hidden !== null && hidden === cur.seat;
  const lines = frames.filter((f) => f.id <= dir.shownId).flatMap((f) => f.lines);
  const stalledOn = online && !over && !paused && online.offline.includes(currentSeat) ? currentSeat : null;

  // Sound that depends only on public information: your own turn starting, and the game ending.
  const myTurnNow = !!online && myTurn && !over && !paused && !dir.busy;
  const prevMine = useRef(myTurnNow);
  useEffect(() => {
    if (myTurnNow && !prevMine.current) sfx.play('turn');
    prevMine.current = myTurnNow;
  }, [myTurnNow]);
  const prevOver = useRef(over);
  useEffect(() => {
    if (over && !prevOver.current) sfx.play('win');
    prevOver.current = over;
  }, [over]);
  useEffect(() => {
    const go = () => sfx.unlock();
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
    };
  }, []);
  const [muted, setMuted] = useMuted();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <main className="game">
      <header className="topbar">
        <div className="brand">
          Midnight <b>Ludo</b>
        </div>
        {online && (
          <div className="room">
            <i className={online.status === 'online' ? '' : 'off'} />
            <span>Room {online.roomCode}</span>
          </div>
        )}
        <button
          className="iconbtn"
          aria-pressed={muted}
          aria-label={muted ? 'Unmute sound' : 'Mute sound'}
          title={muted ? 'Unmute' : 'Mute'}
          onClick={() => setMuted(!muted)}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 9v6h4l5 4V5L8 9H4z" />
            {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
          </svg>
        </button>
        <button className="iconbtn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </header>
      {menuOpen && (
        <div className="menuSheet" role="menu">
          {local && (
            <label className="setting">
              <input type="checkbox" checked={local.autoReveal} onChange={(e) => local.setAutoReveal(e.target.checked)} />
              Auto-reveal on own turn
            </label>
          )}
          <button className="btn ghost" onClick={onExit}>
            {exitLabel}
          </button>
          {online && <LeaveGame over={over} onLeave={online.onLeave} />}
        </div>
      )}

      <Scoreboard view={view} tokenPulse={dir.tokenPulse} notice={dir.notice} nameOf={nameOf} online={online} />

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

      <div className="side">
        <div className="dock">
          {online && online.status !== 'online' && (
            <div className="banner warn" role="status">
              {online.status === 'connecting' ? 'Connecting…' : 'Connection lost. Reconnecting…'}
            </div>
          )}
          <TurnCard view={view} dice={dir.dice} reduced={reduced} notice={dir.notice} nameOf={nameOf} you={online ? online.mySeat : null} />
          {online && !over && online.pause && (
            <PauseBanner pause={online.pause} at={online.pauseAt} names={online.offline.map(nameOf)} />
          )}
          {stalledOn !== null && online?.away.includes(stalledOn) && (
            <div className="banner" role="status">
              {nameOf(stalledOn)} is away. Their turn is being skipped.
            </div>
          )}
          {online && !over && !paused && online.away.length > 0 && stalledOn === null && (
            <div className="banner" role="status">
              {online.away.map(nameOf).join(', ')} {online.away.length === 1 ? 'is' : 'are'} away: turns are skipped until they rejoin.
            </div>
          )}

          {!over && (
            <div className="controls">
              {view.privacy && (
                <div className="privbar">
                  <span>
                    <strong>{online && view.privacy.seat === online.mySeat ? 'You are' : `${nameOf(view.privacy.seat)} is`}</strong>{' '}
                    {view.privacy.exposed ? 'exposed until the next turn' : 'hidden'} · {view.privacy.turnsLeft} turn
                    {view.privacy.turnsLeft === 1 ? '' : 's'} left
                  </span>
                  <span className="pips" aria-hidden>
                    {[0, 1, 2].map((i) => (
                      <i key={i} className={i < view.privacy!.turnsLeft ? 'on' : ''} />
                    ))}
                  </span>
                </div>
              )}
              <div className="actions">
                <button
                  className="btn prim"
                  disabled={view.phase !== 'awaitRoll' || locked || !myTurn}
                  onClick={() => !locked && myTurn && actions.roll()}
                >
                  {online && !myTurn ? `Waiting for ${nameOf(currentSeat)}…` : view.phase === 'awaitMove' && myTurn ? 'Pick a coin' : 'Roll dice'}
                </button>
                {myTurn && cur.hasToken && hidden === null && !view.privacy ? (
                  <button className="btn priv" disabled={!view.canActivate || locked} onClick={() => !locked && actions.activate()}>
                    <svg className="smk" viewBox="0 0 24 24" aria-hidden>
                      <path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 8.5a4.5 4.5 0 0 1 .5 8.97V18H7z" />
                    </svg>
                    Go private
                  </button>
                ) : view.privacy ? (
                  <button className="btn danger" disabled={!view.canCancel || locked || !myTurn} onClick={() => !locked && myTurn && actions.cancel()}>
                    Cancel privacy
                  </button>
                ) : null}
              </div>
              {local && hidden !== null && !autoReveal && (
                <button className={peek.toggled ? 'btn peek on' : 'btn peek'} aria-pressed={peek.peeking} {...peek.buttonProps}>
                  {peek.peeking ? 'Peeking…' : 'Peek'}
                </button>
              )}
              {view.phase === 'awaitMove' && !locked && myTurn && (
                <p className="hint">
                  {view.legalMoves.length > 0
                    ? 'Tap a glowing chip to move it.'
                    : myHiddenTurn
                      ? online || autoReveal
                        ? 'No coin can move with this roll.'
                        : 'Peek (hold Space), then click the coin you want to move.'
                      : ''}
                </p>
              )}
              {local && hidden !== null && !autoReveal && (
                <p className="hint small">Hold Space, hold the button (touch) or click it (mouse) to peek.</p>
              )}
              {local && hidden !== null && autoReveal && <p className="hint small">Auto-reveal: you see your coins on your own turn only.</p>}
              {online && hidden !== null && hidden === online.mySeat && (
                <p className="hint small">Only you can see your coins right now (shown faded).</p>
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
                {online &&
                  (online.isHost ? (
                    <button className="btn prim" onClick={online.onPlayAgain}>
                      Play again
                    </button>
                  ) : (
                    <p className="hint">Waiting for the host to start another game…</p>
                  ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <ol className="log">
          {[...lines].reverse().slice(0, 8).map((l) => (
            <li key={l.id}>{l.text}</li>
          ))}
        </ol>
      </div>
      {DevPanel && local?.dev && (
        <Suspense fallback={null}>
          <DevPanel dev={local.dev} />
        </Suspense>
      )}
    </main>
  );
}

/** Counts down from `msLeft` as of `at`. */
function useCountdown(msLeft: number, at: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.ceil((msLeft - (now - at)) / 1000));
}

function PauseBanner({ pause, at, names }: { pause: Pause; at: number; names: string[] }) {
  const secs = useCountdown(pause.kind === 'reconnect' ? pause.msLeft : 0, at);
  return (
    <div className="banner warn" role="status">
      {pause.kind === 'reconnect' ? (
        <>
          <strong>Game paused.</strong> Waiting for {names.join(', ') || 'a player'} to reconnect ({secs} s). After that, their turns are
          skipped.
        </>
      ) : (
        <>
          <strong>Game paused.</strong> You are the only one connected. The game continues when another player is back.
        </>
      )}
    </div>
  );
}

function LeaveGame({ over, onLeave }: { over: boolean; onLeave(): void }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <button className="btn ghost danger-text" onClick={() => (over ? onLeave() : setSure(true))}>
        Leave game
      </button>
    );
  }
  return (
    <div className="banner" role="alertdialog" aria-label="Leave the game?">
      <p style={{ margin: '0 0 8px' }}>Leave for good? Your coins are removed and you cannot come back to this game.</p>
      <div className="row">
        <button className="btn danger" onClick={onLeave}>
          Leave game
        </button>
        <button className="btn" onClick={() => setSure(false)} autoFocus>
          Stay
        </button>
      </div>
    </div>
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
    <motion.div className="turn" animate={{ borderColor: SEAT_COLORS[cur.seat] }} transition={{ duration: 0.3 }} style={{ ['--c' as string]: SEAT_COLORS[cur.seat] }}>
      <div className="turnText">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={cur.seat}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            transition={{ duration: 0.18 }}
          >
            <div className="who">
              <span className="gem" />
              {you === cur.seat ? 'Your turn' : `${nameOf(cur.seat)}'s turn`}
            </div>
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
    <div className="players">
      {view.players.map((p) => {
        const base = p.coins.filter((c) => c === -1).length;
        const home = p.coins.filter((c) => c === 56).length;
        const hid = p.coins.filter((c) => c === 'hidden').length;
        const beating = notice?.seat === p.seat;
        const offline = online?.offline.includes(p.seat) ?? false;
        const isTurn = view.players[view.current]!.seat === p.seat;
        return (
          <div key={p.seat} className={`pchip${isTurn ? ' active' : ''}${beating ? ' beat' : ''}`} style={{ ['--c' as string]: SEAT_COLORS[p.seat] }}>
            <span className="gem" />
            <span className="nm">{nameOf(p.seat)}</span>
            <span className="st">
              <span>base {base}</span> <span>home {home}</span>
            </span>
            <span className="badges">
              {online?.mySeat === p.seat && <span className="badge you">you</span>}
              {offline && <span className="badge off">{online?.away.includes(p.seat) ? 'away' : 'offline'}</span>}
              {hid > 0 && <span className="badge hid">{hid} hidden</span>}
              <AnimatePresence>
                {p.hasToken && (
                  <motion.span
                    key={tokenPulse?.seat === p.seat ? tokenPulse.n : 'token'}
                    className="badge token"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 16 }}
                  >
                    token
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </div>
        );
      })}
    </div>
  );
}
