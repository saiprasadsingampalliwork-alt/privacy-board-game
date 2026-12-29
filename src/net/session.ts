/**
 * Where a player's room token lives.
 *  - sessionStorage: per browser tab. Survives a reload and keeps several tabs on one computer
 *    separate, so each tab is its own player.
 *  - localStorage "resume": the last room, offered as an explicit "Rejoin" button after the tab
 *    was closed. It is never used automatically, so a second tab cannot steal a seat.
 */
export interface Session {
  code: string;
  token: string;
  /** Shown on the Rejoin button so you can tell which player it is. */
  name?: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const TAB_KEY = 'ludo.session.v1';
const RESUME_KEY = 'ludo.resume.v1';
const NAME_KEY = 'ludo.name';

const read = (s: Store | undefined, key: string): Session | null => {
  try {
    const v = JSON.parse(s?.getItem(key) ?? 'null');
    return v && typeof v.code === 'string' && typeof v.token === 'string'
      ? { code: v.code, token: v.token, ...(typeof v.name === 'string' ? { name: v.name } : {}) }
      : null;
  } catch {
    return null;
  }
};

const tabStore = (): Store | undefined => {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
};
const localStore = (): Store | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function saveSession(s: Session, tab = tabStore(), local = localStore()): void {
  try {
    tab?.setItem(TAB_KEY, JSON.stringify(s));
    local?.setItem(RESUME_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: the session just won't survive a reload */
  }
}

export const loadTabSession = (tab = tabStore()): Session | null => read(tab, TAB_KEY);
export const loadResume = (local = localStore()): Session | null => read(local, RESUME_KEY);

/** Forgets the room in this tab. The resume entry goes too if it is the same room. */
export function clearSession(tab = tabStore(), local = localStore()): void {
  try {
    const mine = read(tab, TAB_KEY);
    tab?.removeItem(TAB_KEY);
    const resume = read(local, RESUME_KEY);
    if (resume && (!mine || mine.code === resume.code)) local?.removeItem(RESUME_KEY);
  } catch {
    /* ignore */
  }
}

/** Drops only the resume entry (for example when the room no longer exists). */
export function clearResume(local = localStore()): void {
  try {
    local?.removeItem(RESUME_KEY);
  } catch {
    /* ignore */
  }
}

export const loadName = (local = localStore()): string => {
  try {
    return local?.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
export const saveName = (name: string, local = localStore()): void => {
  try {
    local?.setItem(NAME_KEY, name);
  } catch {
    /* ignore */
  }
};
