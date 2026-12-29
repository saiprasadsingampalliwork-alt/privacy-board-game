/** DEV ONLY (dev-test-panel). Lazy-loaded behind `import.meta.env.DEV`; never part of a production build. */
import { useEffect, useState } from 'react';
import './dev.css';
import { trackSquare } from '../engine';
import type { Seat } from '../engine';
import { type DevPatch, parseRolls, PRESETS } from './devState';
import { SEAT_COLORS, SEAT_NAMES } from './geometry';
import type { DevTools } from './useGame';

const parseCoins = (text: string, count: number): number[] | null => {
  const nums = text.split(/[\s,]+/).filter(Boolean).map(Number);
  return nums.length === count && nums.every((n) => Number.isInteger(n)) ? nums : null;
};

export default function DevPanel({ dev }: { dev: DevTools }) {
  const [open, setOpen] = useState(false);
  const snap = dev.snapshot;
  const [coins, setCoins] = useState<Record<number, string>>({});
  const [tokens, setTokens] = useState<Record<number, boolean>>({});
  const [turn, setTurn] = useState<Seat | null>(null);
  const [privSeat, setPrivSeat] = useState<number | 'none' | null>(null);
  const [turnsLeft, setTurnsLeft] = useState(3);
  const [exposed, setExposed] = useState(false);
  const [rollText, setRollText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = (withRolls = true) => {
    setCoins(Object.fromEntries(snap.seats.map((s) => [s, snap.coins[s]!.join(', ')])));
    setTokens({ ...snap.tokens });
    setTurn(snap.turn);
    setPrivSeat(snap.privacy ? snap.privacy.seat : 'none');
    setTurnsLeft(snap.privacy?.turnsLeft ?? 3);
    setExposed(snap.privacy?.exposed ?? false);
    if (withRolls) setRollText(dev.rolls.join(', '));
    setMsg(null);
  };

  // Keep the fields in step with the real state as the game moves.
  const snapKey = JSON.stringify(snap);
  useEffect(() => {
    if (open) load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapKey, open]);

  const apply = () => {
    const c: Partial<Record<Seat, number[]>> = {};
    for (const s of snap.seats) {
      const parsed = parseCoins(coins[s] ?? snap.coins[s]!.join(','), snap.coins[s]!.length);
      if (!parsed) return setMsg(`${SEAT_NAMES[s]}: enter whole numbers, one per coin`);
      c[s] = parsed;
    }
    const sel = privSeat ?? (snap.privacy ? snap.privacy.seat : 'none');
    const patch: DevPatch = {
      coins: c,
      tokens: Object.fromEntries(snap.seats.map((s) => [s, tokens[s] ?? snap.tokens[s]!])),
      privacy: sel === 'none' ? null : { seat: sel as Seat, turnsLeft, exposed },
      turn: turn ?? snap.turn,
    };
    setMsg(dev.apply(patch) ?? 'Applied');
  };

  const setRolls = () => {
    const r = parseRolls(rollText);
    if (!r) return setMsg('Rolls must be numbers 1–6, e.g. 6, 6, 3');
    dev.setRolls(r);
    setMsg(`Queued ${r.length} roll${r.length === 1 ? '' : 's'}`);
  };

  const preset = (i: number) => {
    const p = PRESETS[i]!;
    const err = dev.apply(p.patch);
    if (err) return setMsg(err);
    dev.setRolls(p.rolls);
    setRollText(p.rolls.join(', '));
    setMsg(p.hint);
  };

  if (!open) {
    return (
      <button className="devToggle" data-testid="dev-test-panel-toggle" onClick={() => setOpen(true)}>
        DEV
      </button>
    );
  }

  return (
    <div className="devPanel" data-testid="dev-test-panel">
      <div className="devHead">
        <strong>DEV test panel</strong>
        <span>shows real state, including hidden coins</span>
        <button onClick={() => setOpen(false)}>×</button>
      </div>

      <div className="devSec">Presets (seats Red + Yellow)</div>
      <div className="devPresets">
        {PRESETS.map((p, i) => (
          <button key={p.label} title={p.hint} onClick={() => preset(i)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="devSec">Coins: -1 base · 0–50 track · 51–55 home column · 56 home</div>
      {snap.seats.map((s) => {
        const parsed = parseCoins(coins[s] ?? '', snap.coins[s]!.length) ?? snap.coins[s]!;
        return (
          <div key={s} className="devRow">
            <span className="dot" style={{ background: SEAT_COLORS[s] }} />
            <input
              value={coins[s] ?? snap.coins[s]!.join(', ')}
              onChange={(e) => setCoins({ ...coins, [s]: e.target.value })}
              aria-label={`${SEAT_NAMES[s]} coins`}
            />
            <label>
              <input
                type="checkbox"
                checked={tokens[s] ?? snap.tokens[s]!}
                onChange={(e) => setTokens({ ...tokens, [s]: e.target.checked })}
              />
              token
            </label>
            <span className="sq">
              sq {parsed.map((p) => (trackSquare(s, p) ?? '–')).join(' ')}
            </span>
          </div>
        );
      })}

      <div className="devRow">
        <label>
          turn{' '}
          <select value={turn ?? snap.turn} onChange={(e) => setTurn(Number(e.target.value) as Seat)}>
            {snap.seats.map((s) => (
              <option key={s} value={s}>{SEAT_NAMES[s]}</option>
            ))}
          </select>
        </label>
        <label>
          hidden{' '}
          <select
            value={privSeat ?? (snap.privacy ? snap.privacy.seat : 'none')}
            onChange={(e) => setPrivSeat(e.target.value === 'none' ? 'none' : Number(e.target.value))}
          >
            <option value="none">nobody</option>
            {snap.seats.map((s) => (
              <option key={s} value={s}>{SEAT_NAMES[s]}</option>
            ))}
          </select>
        </label>
        <label>
          turns left{' '}
          <select value={turnsLeft} onChange={(e) => setTurnsLeft(Number(e.target.value))}>
            {[1, 2, 3].map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={exposed} onChange={(e) => setExposed(e.target.checked)} /> exposed
        </label>
      </div>
      <div className="devRow">
        <button onClick={() => load()}>Load current</button>
        <button className="go" onClick={apply}>Apply state</button>
      </div>

      <div className="devSec">Next dice rolls (used in order, then random)</div>
      <div className="devRow">
        <input value={rollText} onChange={(e) => setRollText(e.target.value)} placeholder="6, 6, 3" aria-label="Next rolls" />
        <button className="go" onClick={setRolls}>Set</button>
        <span className="sq">queue: {dev.rolls.length ? dev.rolls.join(', ') : 'empty'}</span>
      </div>
      {msg && <div className="devMsg">{msg}</div>}
    </div>
  );
}
