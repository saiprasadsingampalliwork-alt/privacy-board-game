/**
 * Phones show the tall ring board in a scrolling page, so the pawns that can move may be off screen.
 * This works out how far to scroll so they are in view. It only ever sees pawns the screen already
 * draws as movable, which exist only on the mover's own screen: a hidden player's pawns are never
 * movable on anyone else's screen, so nobody else's page scrolls because of them.
 */
export function neededScroll(box: { top: number; bottom: number }, view: { top: number; bottom: number }): number {
  const room = view.bottom - view.top;
  if (room <= 0) return 0;
  if (box.bottom - box.top >= room) return box.top - view.top; // too tall to fit: show the top of it
  if (box.top < view.top) return box.top - view.top;
  if (box.bottom > view.bottom) return box.bottom - view.bottom;
  return 0;
}

/** Scrolls the page so the movable pawns inside `root` are visible above the sticky tray. */
export function scrollToMovablePawns(root: Element, smooth: boolean): void {
  const pawns = [...root.querySelectorAll('.coin.movable')];
  if (pawns.length === 0) return;
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of pawns) {
    const r = p.getBoundingClientRect();
    top = Math.min(top, r.top);
    bottom = Math.max(bottom, r.bottom);
  }
  const tray = document.querySelector('.tray')?.getBoundingClientRect();
  const margin = 24;
  const view = { top: margin, bottom: (tray && tray.top > 0 ? tray.top : window.innerHeight) - margin };
  const dy = neededScroll({ top, bottom }, view);
  if (Math.abs(dy) > 2) window.scrollBy({ top: dy, behavior: smooth ? 'smooth' : 'auto' });
}
