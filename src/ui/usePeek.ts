import { type PointerEvent, useEffect, useRef, useState } from 'react';

/**
 * Peek state for the hidden player.
 *  - Hold Space (anywhere) to peek. While peeking is available Space never activates a focused button
 *    (Enter still does); otherwise Space is left alone so it can press the die.
 *  - The on-screen button: hold on touch/pen, click-to-toggle with a mouse or keyboard.
 * Peek is released whenever `resetKey` changes (turn or privacy change) and when the tab loses focus.
 */
export function usePeek(enabled: boolean, resetKey: string) {
  const [held, setHeld] = useState(false); // Space or touch hold
  const [toggled, setToggled] = useState(false); // mouse toggle
  const lastPointer = useRef<string>('mouse');

  useEffect(() => {
    setHeld(false);
    setToggled(false);
  }, [resetKey]);

  useEffect(() => {
    if (!enabled) {
      setHeld(false);
      setToggled(false);
    }
  }, [enabled]);

  useEffect(() => {
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const onDie = (t: EventTarget | null) => t instanceof HTMLElement && t.closest('[data-roll]') !== null;
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target) || (!enabled && onDie(e.target))) return;
      e.preventDefault(); // keep Space from "clicking" the focused button or scrolling
      if (enabled && !e.repeat) setHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target) || (!enabled && onDie(e.target))) return;
      e.preventDefault(); // buttons fire click on Space keyup
      setHeld(false);
    };
    const release = () => {
      setHeld(false);
      setToggled(false);
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, [enabled]);

  const buttonProps = {
    onPointerDown: (e: PointerEvent) => {
      lastPointer.current = e.pointerType;
      if (e.pointerType !== 'mouse') setHeld(true);
    },
    onPointerUp: () => setHeld(false),
    onPointerCancel: () => setHeld(false),
    onPointerLeave: () => setHeld(false),
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
    onClick: () => {
      if (lastPointer.current !== 'mouse') {
        lastPointer.current = 'mouse'; // the click that follows a touch hold is ignored
        return;
      }
      setToggled((v) => !v);
    },
  };

  return { peeking: enabled && (held || toggled), toggled, buttonProps };
}
