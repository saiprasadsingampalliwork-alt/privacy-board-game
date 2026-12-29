export interface ServerConfig {
  port: number;
  maxPlayers: number;
  /** Lobby members who stay disconnected this long are removed. */
  lobbyGraceMs: number;
  /** After a player drops mid-game, everyone waits this long for them before their turns are skipped. */
  gameGraceMs: number;
  /** Pause before an away player's turn is skipped, so the others can see whose turn it was. */
  skipDelayMs: number;
  /** A room with nobody connected for this long is deleted. */
  emptyRoomTtlMs: number;
  sweepIntervalMs: number;
  /** Max recent public log lines kept per room for snapshots. */
  logSize: number;
  rate: {
    createLimit: number;
    createWindowMs: number;
    /** Every join attempt counts here. */
    joinLimit: number;
    joinWindowMs: number;
    /** Failed attempts (unknown code, bad token, full, started) count here: this stops guessing. */
    failLimit: number;
    failWindowMs: number;
  };
}

export const defaultConfig: ServerConfig = {
  port: Number(process.env.PORT ?? 3001),
  maxPlayers: 4,
  lobbyGraceMs: 60_000,
  gameGraceMs: 60_000,
  skipDelayMs: 1500,
  emptyRoomTtlMs: 30 * 60_000,
  sweepIntervalMs: 60_000,
  logSize: 40,
  rate: {
    createLimit: 5,
    createWindowMs: 60_000,
    joinLimit: 30,
    joinWindowMs: 60_000,
    failLimit: 8,
    failWindowMs: 10 * 60_000,
  },
};
