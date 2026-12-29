import { useRef } from 'react';
import { GameScreen } from './GameScreen';
import { useGame } from './useGame';

/** Hot-seat play on one screen. Everything online is absent here. */
export function LocalGame({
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
  const revealRef = useRef(false);
  const g = useGame(players, revealRef);
  return (
    <GameScreen
      frames={g.frames}
      actions={{ roll: g.roll, move: g.move, activate: g.activate, cancel: g.cancel }}
      autoMove={{ pending: g.autoMovePending, play: g.autoMove }}
      local={{ autoReveal, setAutoReveal, revealRef, dev: g.dev }}
      onExit={onExit}
      exitLabel="New game"
    />
  );
}
