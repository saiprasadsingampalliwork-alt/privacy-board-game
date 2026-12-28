import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense, useRef, useState } from 'react';
import type { ViewState } from '../engine';
import { Board } from './Board';
import { Dice } from './Dice';
import { SEAT_COLORS, SEAT_NAMES } from './geometry';
import { useAutoMove } from './useAutoMove';
import { type BoardApi, useDirector } from './useDirector';
import { useGame } from './useGame';
import { screenReveals } from './reveal';
import { usePeek } from './usePeek';

// DEV ONLY: replaced by `null` in production builds, so the panel is never bundled.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel')) : null;

export function App() {
  const [players, setPlayers] = useState<number | null>(null);
  const [autoReveal, setAutoReveal] = useAutoReveal();
  return (
    <MotionConfig reducedMotion="user">
      {players === null ? (
        <Setup onStart={setPlayers} />
      ) : (
        <Game
          key={players}
          players={players}
          autoReveal={autoReveal}
          setAutoReveal={setAutoReveal}
          onExit={() => setPlayers(null)}
        />
      )}
    </MotionConfig>
  );
}

/** "Auto-reveal on own turn" setting: on by default, remembered between visits. */
function useAutoReveal(): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => {
    try {
      return localStorage.getItem('ludo.autoReveal') !== 'off';
    } catch {
      return true;
    }
  });
  return [
    v,
    (next) => {
      setV(next);
      try {
        localStorage.setItem('ludo.autoReveal', next ? 'on' : 'off');
      } catch {
        /* storage unavailable: setting just won't persist */
      }
    },
  ];
}

function Setup({ onStart }: { onStart: (n: number) => void }) {
  return (
    <main className="setup">
      <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        Ludo
      </motion.h1>
      <p className="tag">with privacy mode</p>
      <p>How many players?</p>
      <div className="row center">
        {[2, 3, 4].map((n) => (
          <button key={n} className="btn primary" onClick={() => onStart(n)}>
            {n} players
          </button>
        ))}
      </div>
    </main>
  );
}

function Game({
  players,
  autoReveal,
  setAutoReveal,
  onExit,
}: {
  players: number;
  autoReveal: boolean;
  setAutoReveal: (v: boolean) => void;
  onExit: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const peekRef = useRef(false);
  const apiRef = useRef<BoardApi | null>(null);

  const g = useGame(players, peekRef);
  const dir = useDirector(g.frames, reduced, apiRef);

  // The screen shows the frame the director has committed, never the newest state.
  const frame = g.frames.find((f) => f.id === dir.shownId) ?? g.frames[0]!;
  const hidden = frame.plain.privacy && !frame.plain.privacy.exposed ? frame.plain.privacy.seat : null;
  const peekKey = `${frame.plain.current}|${frame.plain.privacy?.seat ?? '-'}|${frame.plain.privacy?.exposed ?? '-'}|${autoReveal}`;
  // Manual peeking only exists when auto-reveal is off.
  const peek = usePeek(hidden !== null && !autoReveal, peekKey);
  const revealed = screenReveals({
    autoReveal,
    manualPeek: peek.peeking,
    hiddenSeat: hidden,
    currentSeat: frame.plain.players[frame.plain.current]!.seat,
  });
  // The same flag picks both the board and the viewer the animation events are filtered for.
  peekRef.current = revealed;

  const view = revealed ? frame.peek : frame.plain;
  const locked = dir.busy;
  useAutoMove({ pending: g.autoMovePending, busy: dir.busy, frameId: dir.shownId, reduced, play: g.autoMove });
  const cur = view.players[view.current]!;
  const over = view.phase === 'over';
  const myHiddenTurn = hidden !== null && hidden === cur.seat;
  const lines = g.frames.filter((f) => f.id <= dir.shownId).flatMap((f) => f.lines);

  return (
    <main className="game">
      <section className="boardWrap">
        <Board view={view} peeking={revealed} locked={locked} reduced={reduced} apiRef={apiRef} onMove={(c) => !locked && g.move(c)} />
        <AnimatePresence>
          {hidden !== null && (autoReveal || !revealed) && (
            <motion.div className="veilNote" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {autoReveal && revealed
                ? `Your coins are hidden from the others`
                : `${SEAT_NAMES[hidden]}'s coins are hidden`}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <aside className="panel">
        <TurnCard view={view} dice={dir.dice} reduced={reduced} notice={dir.notice} />

        {!over && (
          <div className="controls">
            <button className="btn primary big" disabled={view.phase !== 'awaitRoll' || locked} onClick={() => !locked && g.roll()}>
              Roll dice
            </button>
            {view.phase === 'awaitMove' && !locked && (
              <p className="hint">
                {view.legalMoves.length > 0
                  ? 'Click a highlighted coin to move it.'
                  : myHiddenTurn
                    ? autoReveal
                      ? 'No coin can move with this roll.'
                      : 'Peek (hold Space), then click the coin you want to move.'
                    : ''}
              </p>
            )}

            {cur.hasToken && hidden === null && !view.privacy && (
              <button className="btn" disabled={!view.canActivate || locked} onClick={() => !locked && g.activate()}>
                Go private (use token)
              </button>
            )}

            {view.privacy && (
              <div className="privacyBox">
                <div>
                  <strong>{SEAT_NAMES[view.privacy.seat]}</strong>{' '}
                  {view.privacy.exposed ? 'is exposed until their next turn' : 'is hidden'} · {view.privacy.turnsLeft} turn
                  {view.privacy.turnsLeft === 1 ? '' : 's'} left
                </div>
                <div className="row">
                  <button className="btn danger" disabled={!view.canCancel || locked} onClick={() => !locked && g.cancel()}>
                    Cancel privacy
                  </button>
                  {hidden !== null && !autoReveal && (
                    <button
                      className={peek.toggled ? 'btn peek on' : 'btn peek'}
                      aria-pressed={peek.peeking}
                      {...peek.buttonProps}
                    >
                      {peek.peeking ? 'Peeking…' : 'Peek'}
                    </button>
                  )}
                </div>
                {hidden !== null && !autoReveal && (
                  <p className="hint small">Hold Space, hold the button (touch) or click it (mouse) to peek.</p>
                )}
                {hidden !== null && autoReveal && (
                  <p className="hint small">Auto-reveal: you see your coins on your own turn only.</p>
                )}
              </div>
            )}
          </div>
        )}

        <AnimatePresence>
          {over && (
            <motion.div className="winner" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}>
              <h2 style={{ color: SEAT_COLORS[view.winner!] }}>{SEAT_NAMES[view.winner!]} wins!</h2>
              {!reduced && <Confetti color={SEAT_COLORS[view.winner!]} />}
            </motion.div>
          )}
        </AnimatePresence>

        <Scoreboard view={view} tokenPulse={dir.tokenPulse} notice={dir.notice} />
        <ol className="log">
          {[...lines].reverse().slice(0, 12).map((l) => (
            <li key={l.id}>{l.text}</li>
          ))}
        </ol>
        <label className="setting">
          <input type="checkbox" checked={autoReveal} onChange={(e) => setAutoReveal(e.target.checked)} />
          Auto-reveal on own turn
        </label>
        <button className="btn ghost" onClick={onExit}>
          New game
        </button>
      </aside>
      {DevPanel && g.dev && (
        <Suspense fallback={null}>
          <DevPanel dev={g.dev} />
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
}: {
  view: ViewState;
  dice: { value: number | null; rolling: boolean };
  reduced: boolean;
  notice: { id: number; text: string; seat?: number } | null;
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
            <div className="who">{SEAT_NAMES[cur.seat]}'s turn</div>
            <div className="sub">
              {notice
                ? notice.seat !== undefined
                  ? `${SEAT_NAMES[notice.seat]} ${notice.text}`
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
}: {
  view: ViewState;
  tokenPulse: { seat: number; n: number } | null;
  notice: { seat?: number } | null;
}) {
  return (
    <ul className="score">
      {view.players.map((p) => {
        const base = p.coins.filter((c) => c === -1).length;
        const home = p.coins.filter((c) => c === 56).length;
        const hid = p.coins.filter((c) => c === 'hidden').length;
        const beating = notice?.seat === p.seat;
        return (
          <li key={p.seat} className={beating ? 'beat' : ''}>
            <span className="dot" style={{ background: SEAT_COLORS[p.seat] }} />
            <span className="name">{SEAT_NAMES[p.seat]}</span>
            <span>base {base}</span>
            <span>home {home}</span>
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
