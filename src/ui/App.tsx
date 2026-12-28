import { useState } from 'react';
import type { ViewState } from '../engine';
import { Board } from './Board';
import { SEAT_COLORS, SEAT_NAMES } from './geometry';
import { useGame } from './useGame';
import { usePeek } from './usePeek';

export function App() {
  const [players, setPlayers] = useState<number | null>(null);
  if (players === null) return <Setup onStart={setPlayers} />;
  return <Game key={players} players={players} onExit={() => setPlayers(null)} />;
}

function Setup({ onStart }: { onStart: (n: number) => void }) {
  return (
    <main className="setup">
      <h1>Ludo</h1>
      <p className="tag">with privacy mode</p>
      <p>How many players?</p>
      <div className="row">
        {[2, 3, 4].map((n) => (
          <button key={n} className="btn primary" onClick={() => onStart(n)}>
            {n} players
          </button>
        ))}
      </div>
    </main>
  );
}

function lastRoll(log: { text: string }[]): string | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const m = /^(\w+) rolled a (\d)$/.exec(log[i]!.text);
    if (m) return m[2]!;
  }
  return null;
}

function Game({ players, onExit }: { players: number; onExit: () => void }) {
  // Peek needs to know whether anyone is hidden, which comes from the public view.
  const [peekKey, setPeekKey] = useState('');
  const [peekEnabled, setPeekEnabled] = useState(false);
  const peek = usePeek(peekEnabled, peekKey);
  const g = useGame(players, peek.peeking);
  const { view } = g;

  // Keep the peek hook in sync with public facts only.
  const enabled = g.hiddenSeat !== null;
  const key = `${view.current}|${view.privacy?.seat ?? '-'}|${view.privacy?.exposed ?? '-'}`;
  if (enabled !== peekEnabled) setPeekEnabled(enabled);
  if (key !== peekKey) setPeekKey(key);

  const cur = view.players[view.current]!;
  const over = view.phase === 'over';
  const roll = lastRoll(g.log);
  const hidden = g.hiddenSeat;
  const myHiddenTurn = hidden !== null && hidden === cur.seat;

  return (
    <main className="game">
      <section className="boardWrap">
        <Board view={view} peeking={peek.peeking} onMove={g.move} />
        {hidden !== null && !peek.peeking && <div className="veilNote">{SEAT_NAMES[hidden]}'s coins are hidden</div>}
      </section>

      <aside className="panel">
        <TurnCard view={view} roll={roll} />

        {!over && (
          <div className="controls">
            <button className="btn primary big" disabled={view.phase !== 'awaitRoll'} onClick={g.roll}>
              Roll dice
            </button>
            {view.phase === 'awaitMove' && (
              <p className="hint">
                {view.legalMoves.length > 0
                  ? 'Click a highlighted coin to move it.'
                  : myHiddenTurn
                    ? 'Peek (hold Space), then click the coin you want to move.'
                    : ''}
              </p>
            )}

            {cur.hasToken && hidden === null && (
              <button className="btn" disabled={!view.canActivate} onClick={g.activate}>
                Go private (use token)
              </button>
            )}

            {view.privacy && (
              <div className="privacyBox">
                <div>
                  <strong>{SEAT_NAMES[view.privacy.seat]}</strong>{' '}
                  {view.privacy.exposed ? 'is exposed until their next turn' : 'is hidden'} ·{' '}
                  {view.privacy.turnsLeft} turn{view.privacy.turnsLeft === 1 ? '' : 's'} left
                </div>
                <div className="row">
                  <button className="btn danger" disabled={!view.canCancel} onClick={g.cancel}>
                    Cancel privacy
                  </button>
                  {hidden !== null && (
                    <button
                      className={peek.toggled ? 'btn peek on' : 'btn peek'}
                      aria-pressed={peek.peeking}
                      {...peek.buttonProps}
                    >
                      {peek.peeking ? 'Peeking…' : 'Peek'}
                    </button>
                  )}
                </div>
                {hidden !== null && <p className="hint small">Hold Space, hold the button (touch) or click it (mouse) to peek.</p>}
              </div>
            )}
          </div>
        )}

        {over && (
          <div className="winner">
            <h2 style={{ color: SEAT_COLORS[view.winner!] }}>{SEAT_NAMES[view.winner!]} wins!</h2>
          </div>
        )}

        <Scoreboard view={view} />
        <ol className="log">
          {[...g.log].reverse().slice(0, 12).map((l) => (
            <li key={l.id}>{l.text}</li>
          ))}
        </ol>
        <button className="btn ghost" onClick={onExit}>
          New game
        </button>
      </aside>
    </main>
  );
}

function TurnCard({ view, roll }: { view: ViewState; roll: string | null }) {
  const cur = view.players[view.current]!;
  return (
    <div className="turn" style={{ borderColor: SEAT_COLORS[cur.seat] }}>
      <div className="dot" style={{ background: SEAT_COLORS[cur.seat] }} />
      <div>
        <div className="who">{SEAT_NAMES[cur.seat]}'s turn</div>
        <div className="sub">{view.phase === 'awaitMove' ? `Rolled ${view.roll}` : 'Roll the dice'}</div>
      </div>
      <div className="die" aria-label="last roll">
        {roll ?? '–'}
      </div>
    </div>
  );
}

function Scoreboard({ view }: { view: ViewState }) {
  return (
    <ul className="score">
      {view.players.map((p) => {
        const base = p.coins.filter((c) => c === -1).length;
        const home = p.coins.filter((c) => c === 56).length;
        const hid = p.coins.filter((c) => c === 'hidden').length;
        return (
          <li key={p.seat}>
            <span className="dot" style={{ background: SEAT_COLORS[p.seat] }} />
            <span className="name">{SEAT_NAMES[p.seat]}</span>
            <span>base {base}</span>
            <span>home {home}</span>
            {hid > 0 && <span className="pill">{hid} hidden</span>}
            {p.hasToken && <span className="pill token">token</span>}
          </li>
        );
      })}
    </ul>
  );
}
