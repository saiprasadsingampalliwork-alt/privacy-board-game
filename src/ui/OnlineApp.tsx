import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { Seat } from '../engine';
import { loadName, saveName } from '../net/session';
import type { RoomInfo } from '../net/protocol';
import { COIN_LABEL, MINUTES } from './coinOptions';
import { GameScreen } from './GameScreen';
import { useOnline } from './useOnline';

const CODE_RE = /^[A-Za-z2-9]{6}$/;

export function inviteLink(code: string, origin = location.origin): string {
  return `${origin}/?room=${code}`;
}

/** Online play: entry (create / join), lobby, then the game. */
export function OnlineApp({ inviteCode, onExit }: { inviteCode: string | null; onExit: () => void }) {
  const o = useOnline();

  if (o.room && o.room.phase !== 'lobby') {
    if (!o.game) return <Centered>Loading the game…</Centered>;
    const me = o.room.players.find((p) => p.you);
    const names: Partial<Record<Seat, string>> = {};
    for (const p of o.room.players) if (p.seat !== null) names[p.seat] = p.name;
    return (
      <GameScreen
        key={o.game.epoch /* a snapshot restarts the screen cleanly, with no animation for missed events */}
        frames={o.game.frames}
        actions={{ roll: o.roll, move: o.move, activate: o.activate, cancel: o.cancel }}
        autoMove={{ pending: o.game.autoMove, play: o.autoMove }}
        online={{
          mySeat: me?.seat ?? 0,
          names,
          offline: o.room.players.filter((p) => !p.connected && p.seat !== null).map((p) => p.seat as Seat),
          away: o.room.players.filter((p) => p.away && p.seat !== null).map((p) => p.seat as Seat),
          pause: o.room.pause,
          pauseAt: o.roomAt,
          isHost: !!me?.isHost,
          onLeave: () => {
            void o.leaveRoom().then((left) => left && onExit());
          },
          onPlayAgain: () => void o.playAgain(),
          sending: o.sending,
          reactions: o.reactions,
          react: o.react,
          status: o.status,
        }}
        onExit={() => {
          o.backToMenu();
          onExit();
        }}
        exitLabel="Back to menu (you can rejoin)"
      />
    );
  }

  if (o.room) return <Lobby room={o.room} o={o} onExit={onExit} />;
  if (o.resuming) return <Centered>{o.status === 'online' ? 'Rejoining your room…' : 'Connecting…'}</Centered>;
  return <Entry o={o} inviteCode={inviteCode} onExit={onExit} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="setup">{children}</main>;
}

function Notice({ text, onClose }: { text: string | null; onClose: () => void }) {
  if (!text) return null;
  return (
    <div className="banner warn" role="alert">
      {text}
      <button className="x" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

function Entry({ o, inviteCode, onExit }: { o: ReturnType<typeof useOnline>; inviteCode: string | null; onExit: () => void }) {
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(inviteCode ?? '');
  const trimmed = name.trim();
  const codeOk = CODE_RE.test(code.trim());
  const connected = o.status === 'online';
  const resume = o.resumable;

  const remember = () => saveName(trimmed);

  return (
    <main className="setup online">
      <h1>Play online</h1>
      <p className="tag">{inviteCode ? 'You were invited to a game' : 'Private rooms with an invite link'}</p>
      <Notice text={o.notice} onClose={o.dismissNotice} />
      {!connected && <div className="banner warn">{o.status === 'connecting' ? 'Connecting to the server…' : 'Cannot reach the server. Retrying…'}</div>}

      <label className="field">
        Your name
        <input value={name} maxLength={20} placeholder="e.g. Sam" onChange={(e) => setName(e.target.value)} autoFocus={!!inviteCode} />
      </label>

      {inviteCode ? null : (
        <button
          className="btn primary big"
          disabled={!connected || o.busy || !trimmed}
          onClick={() => {
            remember();
            void o.create(trimmed);
          }}
        >
          Create a private room
        </button>
      )}

      <div className="or">{inviteCode ? 'Join the room' : 'or join with a code'}</div>
      <div className="row center">
        <input
          className="codeInput"
          value={code}
          maxLength={6}
          placeholder="ABC234"
          aria-label="Room code"
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button
          className="btn primary"
          disabled={!connected || o.busy || !trimmed || !codeOk}
          onClick={() => {
            remember();
            void o.join(code.trim(), trimmed);
          }}
        >
          Join
        </button>
      </div>

      {resume && (
        <button className="btn" disabled={!connected} onClick={() => o.resume(resume)}>
          Rejoin room {resume.code}{resume.name ? ` as ${resume.name}` : ''}
        </button>
      )}
      <button className="btn ghost" onClick={onExit}>
        Back
      </button>
    </main>
  );
}

function Lobby({ room, o, onExit }: { room: RoomInfo; o: ReturnType<typeof useOnline>; onExit: () => void }) {
  const me = room.players.find((p) => p.you)!;
  const link = inviteLink(room.code);
  const [copied, setCopied] = useState<'ok' | 'manual' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('ok');
    } catch {
      // Plain-http addresses (like a phone on your Wi-Fi) have no clipboard API: fall back, then select the text.
      const el = document.getElementById('invite-link') as HTMLInputElement | null;
      el?.select();
      try {
        setCopied(document.execCommand('copy') ? 'ok' : 'manual');
      } catch {
        setCopied('manual');
      }
    }
  };

  const n = room.players.length;
  const allOnline = room.players.every((p) => p.connected);
  const canStart = me.isHost && n >= 2 && allOnline && !o.busy;
  const why = !me.isHost
    ? 'Waiting for the host to start…'
    : n < 2
      ? 'Waiting for at least one more player…'
      : !allOnline
        ? 'Waiting for everyone to be connected…'
        : '';

  return (
    <main className="setup online">
      <h1>{room.closed ? 'Play again' : `Room ${room.code}`}</h1>
      <p className="tag">
        {room.closed ? 'Same players, new game. The host starts when everyone is here.' : 'Share the link. The host starts once 2–6 players have joined.'}
      </p>
      {o.status !== 'online' && <div className="banner warn">Connection lost. Reconnecting…</div>}
      <Notice text={o.notice} onClose={o.dismissNotice} />

      {!room.closed && (
      <div className="inviteRow">
        <input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
        <button className="btn primary" onClick={copy}>
          {copied === 'ok' ? 'Copied!' : 'Copy invite link'}
        </button>
      </div>
      )}
      {copied === 'manual' && <p className="hint small">Could not copy automatically. The link is selected: copy it by hand.</p>}

      <ul className="lobbyList">
        {room.players.map((p, i) => (
          <motion.li key={p.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            <span className="num">{i + 1}</span>
            <span className="pname">{p.name}</span>
            {p.isHost && <span className="pill">host</span>}
            {p.you && <span className="pill you">you</span>}
            {!p.connected && <span className="pill offline">offline</span>}
          </motion.li>
        ))}
        {!room.closed && Array.from({ length: Math.max(0, 2 - n) }, (_, i) => (
          <li key={`empty${i}`} className="empty">
            <span className="num">{n + i + 1}</span>
            <span className="pname">Waiting for a player…</span>
          </li>
        ))}
      </ul>

      {n >= 5 && (
        <div className="coinChoice" role={me.isHost ? 'radiogroup' : undefined} aria-label="Coins each">
          <p className="hint">Coins each{me.isHost ? '' : ' (the host chooses)'}</p>
          <div className="row center">
            {[2, 3, 4].map((c) => (
              <button
                key={c}
                role={me.isHost ? 'radio' : undefined}
                aria-checked={me.isHost ? room.coins === c : undefined}
                disabled={!me.isHost || o.busy}
                className={`btn${room.coins === c ? ' primary' : ' ghost'}`}
                onClick={() => void o.setCoins(c)}
              >
                {c} coins · {COIN_LABEL[c]}
                <small>about {MINUTES[Math.min(n, 6)]![c]} min</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {me.isHost && (
        <button className="btn primary big" disabled={!canStart} onClick={() => void o.start()}>
          Start game ({n} player{n === 1 ? '' : 's'})
        </button>
      )}
      {why && <p className="hint">{why}</p>}

      <button
        className="btn ghost"
        onClick={async () => {
          if (await o.leaveRoom()) onExit();
        }}
      >
        {room.closed ? 'Leave' : 'Leave room'}
      </button>
    </main>
  );
}
