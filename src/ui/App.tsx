import { MotionConfig, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { sfx } from './sound';
import { PawnIcon } from './Board';
import { LocalGame } from './LocalGame';
import { OnlineApp } from './OnlineApp';

type Screen = { kind: 'home' } | { kind: 'localSetup' } | { kind: 'local'; players: number } | { kind: 'online' };

/** An invite link looks like /?room=ABC234. */
function inviteFromUrl(): string | null {
  const code = new URLSearchParams(location.search).get('room');
  return code && /^[A-Za-z2-9]{6}$/.test(code) ? code.toUpperCase() : null;
}

export function App() {
  const invite = inviteFromUrl();
  // Opening an invite link goes straight to the online join screen.
  const [screen, setScreen] = useState<Screen>(invite ? { kind: 'online' } : { kind: 'home' });
  const [autoReveal, setAutoReveal] = useAutoReveal();
  useMenuBlips();

  const home = () => {
    if (invite) history.replaceState(null, '', location.pathname); // the link is used up
    setScreen({ kind: 'home' });
  };

  return (
    <MotionConfig reducedMotion="user">
      {screen.kind === 'home' && <Home onLocal={() => setScreen({ kind: 'localSetup' })} onOnline={() => setScreen({ kind: 'online' })} />}
      {screen.kind === 'localSetup' && (
        <LocalSetup onStart={(players) => setScreen({ kind: 'local', players })} onBack={() => setScreen({ kind: 'home' })} />
      )}
      {screen.kind === 'local' && (
        <LocalGame
          key={screen.players}
          players={screen.players}
          autoReveal={autoReveal}
          setAutoReveal={setAutoReveal}
          onExit={() => setScreen({ kind: 'localSetup' })}
        />
      )}
      {screen.kind === 'online' && <OnlineApp inviteCode={invite} onExit={home} />}
    </MotionConfig>
  );
}

/** "Auto-reveal on own turn" setting (local play only): on by default, remembered between visits. */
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

function Home({ onLocal, onOnline }: { onLocal: () => void; onOnline: () => void }) {
  return (
    <main className="setup">
      <div className="pawnRow" aria-hidden>
        {([0, 1, 2, 3] as const).map((s) => (
          <PawnIcon key={s} seat={s} size={46} />
        ))}
      </div>
      <motion.h1 initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        Privacy Ludo
      </motion.h1>
      <p className="tag">Ludo with a hidden-move mode</p>
      <div className="modes">
        <button className="mode" onClick={onLocal}>
          <strong>Local</strong>
          <span>Everyone on this screen, passing it around</span>
        </button>
        <button className="mode" onClick={onOnline}>
          <strong>Online</strong>
          <span>Private room, each player on their own device</span>
        </button>
      </div>
    </main>
  );
}

function LocalSetup({ onStart, onBack }: { onStart: (n: number) => void; onBack: () => void }) {
  return (
    <main className="setup">
      <h1>Local game</h1>
      <p className="tag">How many players?</p>
      <div className="row center">
        {[2, 3, 4].map((n) => (
          <button key={n} className="btn primary" onClick={() => onStart(n)}>
            {n} players
          </button>
        ))}
      </div>
      <button className="btn ghost" onClick={onBack}>
        Back
      </button>
    </main>
  );
}

/**
 * Menu blips: one soft tick for any button press (the die and the pawns have their own sounds).
 * It reacts only to this player's own click, so it says nothing about anyone else's move.
 */
function useMenuBlips() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      const b = t.closest('button');
      if (!b || b.disabled || b.hasAttribute('data-roll')) return;
      sfx.unlock();
      sfx.play('blip');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
}
