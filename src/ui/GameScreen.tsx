import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lazy, type MutableRefObject, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BOARDS, RING6, type Seat, type ViewState } from '../engine';
import type { ConnStatus } from '../net/client';
import type { Pause } from '../net/protocol';
import type { Frame } from '../shared/frame';
import { EMOJI_IDS, EMOJI_COOLDOWN_MS, type EmojiId } from '../shared/emoji';
import { Board } from './Board';
import { EMOJI_LABEL, EmojiAnimated, EmojiIcon, STILL_FRAME } from './emojiArt';
import { REACTION_MS, type ReactionItem, useHideEmojis } from './reactions';
import { RingBoard } from './RingBoard';
import { Dice } from './Dice';
import { SEAT_COLORS, SEAT_NAMES } from './geometry';
import { screenReveals } from './reveal';
import { sfx, useMuted } from './sound';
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
    /** Offline for longer than the grace period: their turns are skipped. */
    away: Seat[];
    pause: Pause | null;
    /** When the pause info arrived (ms epoch), for the countdown. */
    pauseAt: number;
    isHost: boolean;
    /** Leave for good. */
    onLeave(): void;
    onPlayAgain(): void;
    /** An action has been sent and its result has not arrived yet. */
    sending: boolean;
    status: ConnStatus;
    /** Emoji reactions in flight (cosmetic only), and how to send one. Resolves to ms to wait, or 0. */
    reactions: ReactionItem[];
    react(emoji: EmojiId): Promise<number>;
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

  // Sounds that depend only on public information: my turn starting (online) and the game ending.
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

  // Emoji reactions (online only). Hiding them also silences them; the sound mute covers their sound.
  const [hideEmojis, setHideEmojis] = useHideEmojis();
  const reactions = online && !hideEmojis ? online.reactions : [];
  const [offscreen, setOffscreen] = useState<ReadonlySet<number>>(new Set());
  const onOffscreen = useCallback((id: number) => setOffscreen((s) => new Set(s).add(id)), []);
  const heard = useRef(new Set<number>());
  useEffect(() => {
    for (const r of reactions) {
      if (heard.current.has(r.id)) continue;
      heard.current.add(r.id);
      sfx.play(`emoji:${r.emoji}`);
    }
  }, [reactions]);

  const ring = view.board === 'ring6';
  const portrait = usePortrait();
  const badge = (seat: Seat) => (
    <Badge key={seat} seat={seat} view={view} nameOf={nameOf} online={online} tokenPulse={dir.tokenPulse} notice={dir.notice} popups={reactions.filter((r) => r.seat === seat && offscreen.has(r.id))} reduced={reduced} />
  );
  const mine = !online || online.mySeat === cur.seat;
  const rolled = view.phase === 'awaitMove' ? `${mine ? 'You' : nameOf(cur.seat)} rolled a ${view.roll}.` : null;
  const sub = dir.notice
    ? dir.notice.seat !== undefined
      ? `${nameOf(dir.notice.seat as Seat)} ${dir.notice.text}`
      : dir.notice.text
    : rolled
      ? `${rolled}${view.legalMoves.length > 0 && myTurn ? ' Pick a pawn.' : ''}`
      : online && !myTurn
        ? `Waiting for ${nameOf(currentSeat)}…`
        : 'Roll to move.';
  const hintText =
    view.phase === 'awaitMove' && !locked && myTurn && view.legalMoves.length === 0 && myHiddenTurn
      ? online || autoReveal
        ? 'No coin can move with this roll.'
        : 'Peek (hold Space), then click the coin you want to move.'
      : null;
  const who = online && myTurn ? `Your turn, ${nameOf(cur.seat)}` : `${nameOf(cur.seat)}'s turn`;
  const canRoll = !over && view.phase === 'awaitRoll' && !locked && myTurn;
  const showPeek = !!local && hidden !== null && !autoReveal;

  return (
    <main className={ring ? 'game ring6' : 'game'}>
      <header className="top">
        <button className="roundbtn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <h1>Privacy Ludo</h1>
        <div className="topRight">
          {online && !hideEmojis && <EmojiPicker react={online.react} />}
          <button
            className="roundbtn"
            aria-pressed={muted}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            onClick={() => setMuted(!muted)}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" />
              {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
            </svg>
          </button>
        </div>
      </header>
      {menuOpen && (
        <div className="sheet" role="menu">
          {local && (
            <label className="setting">
              <input type="checkbox" checked={local.autoReveal} onChange={(e) => local.setAutoReveal(e.target.checked)} />
              Auto-reveal on own turn
            </label>
          )}
          {online && (
            <label className="setting">
              <input type="checkbox" checked={hideEmojis} onChange={(e) => setHideEmojis(e.target.checked)} />
              Hide emojis
            </label>
          )}
          <ol className="log">
            {[...lines].reverse().slice(0, 6).map((l) => (
              <li key={l.id}>{l.text}</li>
            ))}
          </ol>
          <button className="pbtn light" onClick={onExit}>
            {exitLabel}
          </button>
          {online && <LeaveGame over={over} onLeave={online.onLeave} />}
        </div>
      )}

      {ring ? (
        <div className="table ringTable">
          {/* clockwise round the ring: the first three seats along the top, the other three back along the bottom */}
          <div className="badgeRow ringRow">{RING6.order.slice(0, 3).map(badge)}</div>
          <section className="boardWrap ringWrap">
            <RingBoard view={view} peeking={revealed} locked={locked} reduced={reduced} portrait={portrait} apiRef={apiRef} onMove={(c) => !locked && myTurn && actions.move(c)} reactions={reactions} onOffscreen={onOffscreen} />
          </section>
          <div className="badgeRow ringRow">{[...RING6.order.slice(3)].reverse().map(badge)}</div>
        </div>
      ) : (
        <div className="table">
          <div className="badgeRow">
            {badge(0)}
            {badge(1)}
          </div>
          <section className="boardWrap">
            <Board view={view} peeking={revealed} locked={locked} reduced={reduced} apiRef={apiRef} onMove={(c) => !locked && myTurn && actions.move(c)} reactions={reactions} onOffscreen={onOffscreen} />
          </section>
          <div className="badgeRow">
            {badge(3)}
            {badge(2)}
          </div>
        </div>
      )}

      <div className="notices">
        {online && online.status !== 'online' && (
          <div className="note warn" role="status">
            {online.status === 'connecting' ? 'Connecting…' : 'Connection lost. Reconnecting…'}
          </div>
        )}
        {online && !over && online.pause && <PauseBanner pause={online.pause} at={online.pauseAt} names={online.offline.map(nameOf)} />}
        {stalledOn !== null && online?.away.includes(stalledOn) && (
          <div className="note" role="status">
            {nameOf(stalledOn)} is away. Their turn is being skipped.
          </div>
        )}
        {online && !over && !paused && online.away.length > 0 && stalledOn === null && (
          <div className="note" role="status">
            {online.away.map(nameOf).join(', ')} {online.away.length === 1 ? 'is' : 'are'} away: turns are skipped until they rejoin.
          </div>
        )}
      </div>

      <section className="tray" style={{ ['--c' as string]: SEAT_COLORS[cur.seat] }}>
        {over ? (
          <AnimatePresence>
            <motion.div className="winner" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}>
              <h2>{online && view.winner === online.mySeat ? 'You win!' : `${nameOf(view.winner!)} wins!`}</h2>
              {!reduced && <Confetti color={SEAT_COLORS[view.winner!]} />}
              {online &&
                (online.isHost ? (
                  <button className="pbtn" onClick={online.onPlayAgain}>
                    Play again
                  </button>
                ) : (
                  <p className="sub">Waiting for the host to start another game…</p>
                ))}
            </motion.div>
          </AnimatePresence>
        ) : (
          <>
            <div className="trayHead">
              <Dice dice={dir.dice} reduced={reduced} canRoll={canRoll} onRoll={() => canRoll && actions.roll()} fallback={view.phase === 'awaitMove' ? view.roll : null} />
              <div className="trayText">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={cur.seat}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18 }}
                  >
                    <div className="who">{who}</div>
                  </motion.div>
                </AnimatePresence>
                <div className="sub">{sub}</div>
                {hintText && <div className="sub small">{hintText}</div>}
              </div>
            </div>
            <div className="trayFoot">
              <div className="status">
                {view.privacy ? (
                  <>
                    <strong>
                      {online && view.privacy.seat === online.mySeat ? 'Hidden' : `${nameOf(view.privacy.seat)} hidden`}
                    </strong>
                    {view.privacy.exposed ? ' · exposed until next turn' : ''} · {view.privacy.turnsLeft} turn
                    {view.privacy.turnsLeft === 1 ? '' : 's'} left
                  </>
                ) : myTurn && cur.hasToken && hidden === null ? (
                  <span>You have a privacy token</span>
                ) : null}
              </div>
              <div className="btns">
                {showPeek && (
                  <button className={peek.toggled ? 'pbtn light on' : 'pbtn light'} aria-pressed={peek.peeking} {...peek.buttonProps}>
                    {peek.peeking ? 'Peeking…' : 'Peek'}
                  </button>
                )}
                {myTurn && cur.hasToken && hidden === null && !view.privacy && (
                  <button className="pbtn light" disabled={!view.canActivate || locked} onClick={() => !locked && actions.activate()}>
                    Go private
                  </button>
                )}
                {view.privacy && (
                  <button className="pbtn" disabled={!view.canCancel || locked || !myTurn} onClick={() => !locked && myTurn && actions.cancel()}>
                    Cancel
                  </button>
                )}
              </div>
            </div>
            {showPeek && <p className="sub small">Hold Space, hold the button (touch) or click it (mouse) to peek.</p>}
            {local && hidden !== null && autoReveal && <p className="sub small">Auto-reveal: you see your coins on your own turn only.</p>}
            {online && hidden !== null && hidden === online.mySeat && <p className="sub small">Only you can see your coins right now (shown faded).</p>}
          </>
        )}
      </section>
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
    <div className="note warn" role="status">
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
      <button className="pbtn light danger" onClick={() => (over ? onLeave() : setSure(true))}>
        Leave game
      </button>
    );
  }
  return (
    <div className="note" role="alertdialog" aria-label="Leave the game?">
      <p style={{ margin: '0 0 8px' }}>Leave for good? Your coins are removed and you cannot come back to this game.</p>
      <div className="row">
        <button className="pbtn" onClick={onLeave}>
          Leave game
        </button>
        <button className="pbtn light" onClick={() => setSure(false)} autoFocus>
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
          initial={{ y: -20, opacity: 1 }}
          animate={{ y: 220, opacity: 0 }}
          transition={{ duration: 2 + (i % 5) * 0.2, delay: (i % 7) * 0.1, ease: (p: number) => Math.floor(p * 12) / 12 }}
        />
      ))}
    </div>
  );
}

function Badge({
  seat,
  view,
  tokenPulse,
  notice,
  nameOf,
  online,
  popups,
  reduced,
}: {
  seat: Seat;
  view: ViewState;
  tokenPulse: { seat: number; n: number } | null;
  notice: { seat?: number } | null;
  nameOf: (s: Seat) => string;
  online?: GameScreenProps['online'];
  /** Reactions from this seat whose yard is off screen: shown here instead. */
  popups: ReactionItem[];
  reduced: boolean;
}) {
  const p = view.players.find((x) => x.seat === seat);
  if (!p) return <div className={`badge empty s${seat}`} aria-hidden />;
  const home = p.coins.filter((c) => c === BOARDS[view.board].finished).length;
  const hid = p.coins.filter((c) => c === 'hidden').length;
  const isTurn = view.players[view.current]!.seat === seat;
  const offline = online?.offline.includes(seat) ?? false;
  const name = nameOf(seat);
  // The countdown waits while another player is hidden: nobody can go private then.
  const paused = view.privacy !== null && view.privacy.seat !== seat;
  return (
    <div style={{ ['--a-line' as string]: SEAT_COLORS[seat] }} className={`badge s${seat}${isTurn ? ' turn' : ''}${notice?.seat === seat ? ' beat' : ''}${offline ? ' off' : ''}`}>
      <span className="avatar" style={{ ['--a' as string]: SEAT_COLORS[seat] }} aria-hidden />
      <span className="info">
        <span className="nm">{name}</span>
        <span className="st">{hid > 0 ? 'Hidden' : `${home} home`}</span>
      </span>
      <span className="tags">
        {online?.mySeat === seat && <span className="tag you">you</span>}
        {offline && <span className="tag away">{online?.away.includes(seat) ? 'away' : 'offline'}</span>}
        <AnimatePresence>
          {p.hasToken && (
            <motion.span
              key={tokenPulse?.seat === seat ? tokenPulse.n : 'token'}
              className="tag star"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 12 }}
              title={`Privacy token: ${p.tokenTurns} of your turns left to use it${paused ? ' (on hold while another player is hidden)' : ''}`}
              aria-label={`Privacy token, ${p.tokenTurns} turns left`}
              style={paused ? { opacity: 0.6 } : undefined}
            >
              ★ {p.tokenTurns}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      {popups.map((r) => (
        <motion.span
          key={r.id}
          className="badgePop"
          aria-hidden
          initial={{ opacity: 0, y: 6 }}
          animate={reduced ? { opacity: [0, 1, 1, 0] } : { opacity: [0, 1, 1, 0], y: [6, -4, -30] }}
          transition={{ duration: REACTION_MS / 1000, ease: 'linear', times: [0, 0.08, 0.85, 1] }}
        >
          <EmojiAnimated id={r.emoji} size={52} reduced={reduced} still={STILL_FRAME[r.emoji]} />
        </motion.span>
      ))}
    </div>
  );
}

/** One small button that opens the six reactions. Always available online, on anyone's turn. */
function EmojiPicker({ react }: { react: (e: EmojiId) => Promise<number> }) {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  const wait = (ms: number) => {
    setWaiting(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setWaiting(false), ms);
  };
  const send = (e: EmojiId) => {
    setOpen(false);
    wait(EMOJI_COOLDOWN_MS); // the server enforces it; this just keeps the buttons honest
    void react(e).then((retry) => retry > 0 && wait(retry));
  };

  return (
    <div className="emojiWrap">
      <button className="roundbtn" aria-label="Send a reaction" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        <EmojiIcon id="laugh" size={22} />
      </button>
      {open && (
        <>
          <div className="emojiScrim" onClick={() => setOpen(false)} aria-hidden />
          <div className="emojiPicker" role="group" aria-label="Reactions">
            {EMOJI_IDS.map((id) => (
              <button key={id} className="emojiBtn" disabled={waiting} aria-label={EMOJI_LABEL[id]} onClick={() => send(id)}>
                <EmojiIcon id={id} size={34} />
              </button>
            ))}
            {waiting && <span className="emojiWait">wait a moment…</span>}
          </div>
        </>
      )}
    </div>
  );
}

/** Phones (and any narrow window) show the ring standing upright; wide windows show it lying down. */
function usePortrait(): boolean {
  const q = '(max-width: 899px)';
  const [p, setP] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setP(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return p;
}
