import { useSyncExternalStore } from 'react';
import type { Seat } from '../engine';
import type { EmojiId } from '../shared/emoji';

/** One reaction on its way across the screen. Lives for about 1.5 seconds. */
export interface ReactionItem {
  id: number;
  seat: Seat;
  emoji: EmojiId;
}

/** How long a reaction stays on screen (its animation is exactly this long: see emojiAnim.ts). */
export const REACTION_MS = 2000;

const KEY = 'ludo.hideEmoji';
const listeners = new Set<() => void>();
let hidden = (() => {
  try {
    return globalThis.localStorage?.getItem(KEY) === '1';
  } catch {
    return false;
  }
})();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** "Hide emojis": turns every reaction (and its sound) off on this device, and hides the button. */
export function useHideEmojis(): [boolean, (v: boolean) => void] {
  const v = useSyncExternalStore(subscribe, () => hidden, () => false);
  return [
    v,
    (next) => {
      hidden = next;
      try {
        globalThis.localStorage?.setItem(KEY, next ? '1' : '0');
      } catch {
        /* just not remembered */
      }
      listeners.forEach((l) => l());
    },
  ];
}

/**
 * Whether a point (the middle of a yard) can be seen right now: inside the window and not under the
 * sticky tray. If not, the reaction is shown on the sender's badge instead. Never scrolls anything.
 */
export function pointVisible(x: number, y: number, viewH: number, viewW: number, trayTop: number | null): boolean {
  const limit = trayTop !== null && trayTop > 0 ? Math.min(trayTop, viewH) : viewH;
  return x >= 0 && x <= viewW && y >= 0 && y <= limit;
}
