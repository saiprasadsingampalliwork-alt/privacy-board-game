import type { ViewEvent } from '../engine';

export const SEAT_NAMES = ['Red', 'Green', 'Yellow', 'Blue', 'Violet', 'Orange'] as const;

/** Text for the public log. Shared by the local UI and the server so both phrase it the same way. Returns null for events not worth logging. */
export function describeEvent(e: ViewEvent): string | null {
  const n = (s: number) => SEAT_NAMES[s]!;
  switch (e.type) {
    case 'rolled':
      return `${n(e.seat)} rolled a ${e.value}`;
    case 'sixVoided':
      return `${n(e.seat)} rolled a third six`;
    case 'turnRolledBack':
      return `${n(e.seat)}'s turn was undone${e.tokenLost ? ' (token taken back)' : ''}`;
    case 'turnSkipped':
      return `${n(e.seat)} is away: turn skipped`;
    case 'playerLeft':
      return `${n(e.seat)} left the game`;
    case 'noMoves':
      return `${n(e.seat)} has no legal move`;
    case 'hiddenMove':
      return `${n(e.seat)} made a hidden move`;
    case 'moved':
      return `${n(e.seat)} moved coin ${e.coin + 1}`;
    case 'killed':
      return `${n(e.seat)} killed a ${n(e.victim)} coin`;
    case 'tokenEarned':
      return `${n(e.seat)} earned a privacy token`;
    case 'tokenExpired':
      return `${n(e.seat)}'s privacy token expired`;
    case 'finished':
      return `${n(e.seat)} got a coin home`;
    case 'privacyActivated':
      return `${n(e.seat)} went private`;
    case 'privacyEnded':
      return `${n(e.seat)}'s privacy ended (${e.reason === 'noCoins' ? 'no coins on track' : e.reason === 'left' ? 'left the game' : e.reason})`;
    case 'privacyExposed':
      return `${n(e.seat)} is exposed until their next turn`;
    case 'privacyRehidden':
      return `${n(e.seat)} is hidden again`;
    case 'privacyRestored':
      return `${n(e.seat)}'s privacy is back`;
    case 'won':
      return `${n(e.seat)} wins!`;
    default:
      return null;
  }
}
