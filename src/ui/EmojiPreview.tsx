import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { EMOJI_IDS, type EmojiId } from '../shared/emoji';
import { EMOJI_LABEL, EmojiAnimated, EmojiIcon, STILL_FRAME } from './emojiArt';
import { ANIM_MS } from './emojiAnim';
import { sfx, useMuted } from './sound';

/** Open /?emojis to watch and hear all six reactions without starting a game. */
export function EmojiPreview({ onExit }: { onExit: () => void }) {
  const reduced = useReducedMotion() ?? false;
  const [shown, setShown] = useState<{ id: EmojiId; n: number } | null>(null);
  const [muted, setMuted] = useMuted();
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const play = (id: EmojiId) => {
    sfx.unlock();
    setShown((s) => ({ id, n: (s?.n ?? 0) + 1 }));
    sfx.play(`emoji:${id}`);
  };
  const playAll = () => {
    timers.current.forEach(clearTimeout);
    EMOJI_IDS.forEach((id, i) => timers.current.push(setTimeout(() => play(id), i * (ANIM_MS + 300))));
  };

  return (
    <main className="setup emojiLab">
      <h1>Reactions</h1>
      <p className="tag">Tap one to watch and hear it ({ANIM_MS / 1000} s each)</p>
      <div className="stage">{shown ? <EmojiAnimated key={shown.n} id={shown.id} size={192} reduced={reduced} still={STILL_FRAME[shown.id]} /> : <span className="hint">Pick one below</span>}</div>
      <div className="labRow">
        {EMOJI_IDS.map((id) => (
          <button key={id} className="btn" onClick={() => play(id)} aria-label={`Play ${EMOJI_LABEL[id]}`}>
            <EmojiIcon id={id} size={40} />
            <small>{EMOJI_LABEL[id]}</small>
          </button>
        ))}
      </div>
      <div className="row center">
        <button className="btn primary" onClick={playAll}>Play all six</button>
        <button className="btn" aria-pressed={muted} onClick={() => setMuted(!muted)}>{muted ? 'Sound off' : 'Sound on'}</button>
        <button className="btn ghost" onClick={onExit}>Back</button>
      </div>
    </main>
  );
}
