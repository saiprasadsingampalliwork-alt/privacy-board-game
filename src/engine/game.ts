import { allHomeOn, boardForPlayers, BOARDS, type BoardSpec, CROSS4, isOnTrackOn, isSafeOn, seatsFor, squareOn } from './board';
import {
  type Action,
  BASE,
  type GameEvent,
  type GameState,
  type PlayerState,
  type Restore,
  type ReduceResult,
  type Seat,
} from './types';

export const PRIVACY_TURNS = 3;
/** Own turns a privacy token stays usable after the turn it was earned in. */
export const TOKEN_TURNS = 3;

/** Coins per player: 4 on the 4-player board, 2-4 on the ring (3 is the default there). */
export function coinsAllowed(playerCount: number): number[] {
  return playerCount <= 4 ? [4] : [2, 3, 4];
}
export const defaultCoins = (playerCount: number): number => (playerCount <= 4 ? 4 : 3);

export function createGame(playerCount: number, coins: number = defaultCoins(playerCount)): GameState {
  const spec = boardForPlayers(playerCount);
  if (!coinsAllowed(playerCount).includes(coins)) throw new Error(`${coins} coins is not allowed with ${playerCount} players`);
  const seats = seatsFor(playerCount);
  return {
    board: spec.id,
    players: seats.map((seat) => ({
      seat,
      coins: Array<number>(coins).fill(BASE),
      hasToken: false,
      tokenTurns: 0,
    })),
    current: 0,
    phase: 'awaitRoll',
    roll: null,
    rollsThisTurn: 0,
    consecutiveSixes: 0,
    privacy: null,
    winner: null,
    turnStart: null,
  };
}

export const specOf = (s: GameState): BoardSpec => BOARDS[s.board];

export const currentPlayer = (s: GameState): PlayerState => s.players[s.current]!;

export const getPlayer = (s: GameState, seat: Seat): PlayerState => {
  const p = s.players.find((x) => x.seat === seat);
  if (!p) throw new Error(`No player in seat ${seat}`);
  return p;
};

/** True while this seat's coins are concealed from the other players. */
export const isHidden = (s: GameState, seat: Seat): boolean =>
  s.privacy !== null && s.privacy.seat === seat && !s.privacy.exposed;

const hasCoinOnBoard = (spec: BoardSpec, p: PlayerState): boolean => p.coins.some((c) => isOnTrackOn(spec, c));

/** Coin indices that can legally move with `roll`. */
export function legalMovesFor(player: PlayerState, roll: number, spec: BoardSpec = CROSS4): number[] {
  const out: number[] = [];
  player.coins.forEach((progress, i) => {
    if (progress === BASE) {
      if (roll === 6) out.push(i);
    } else if (progress < spec.finished && progress + roll <= spec.finished) {
      out.push(i);
    }
  });
  return out;
}

/** Legal coin moves for the pending roll (empty unless phase is 'awaitMove'). */
export function legalMoves(s: GameState): number[] {
  if (s.phase !== 'awaitMove' || s.roll === null) return [];
  return legalMovesFor(currentPlayer(s), s.roll, specOf(s));
}

/**
 * Legal moves with interchangeable coins merged: coins at the same progress (all in base,
 * or stacked on one square) are one move. Returns one representative coin (lowest index) each.
 */
export function distinctMoves(s: GameState): number[] {
  const me = currentPlayer(s);
  const seen = new Set<number>();
  const out: number[] = [];
  for (const i of legalMoves(s)) {
    const progress = me.coins[i]!;
    if (!seen.has(progress)) {
      seen.add(progress);
      out.push(i);
    }
  }
  return out;
}

/** The coin to play automatically: set only when there is exactly one meaningfully different move. */
export function autoMoveCoin(s: GameState): number | null {
  const moves = distinctMoves(s);
  return moves.length === 1 ? moves[0]! : null;
}

export function canActivatePrivacy(s: GameState): boolean {
  const me = currentPlayer(s);
  return (
    s.phase === 'awaitRoll' &&
    s.rollsThisTurn === 0 &&
    me.hasToken &&
    s.privacy === null &&
    hasCoinOnBoard(specOf(s), me)
  );
}

export function canCancelPrivacy(s: GameState): boolean {
  return s.phase !== 'over' && s.privacy !== null && s.privacy.seat === currentPlayer(s).seat;
}

const fail = (error: string): ReduceResult => ({ ok: false, error });

/**
 * The whole rules engine: (state, action) → (new state, events).
 * Pure: never mutates `prev`. Invalid actions return { ok: false }.
 */
export function reduce(prev: GameState, action: Action): ReduceResult {
  if (prev.phase === 'over') return fail('The game is over');
  const s = structuredClone(prev);
  const events: GameEvent[] = [];
  const me = currentPlayer(s);
  const spec = specOf(s);

  switch (action.type) {
    case 'ACTIVATE_PRIVACY': {
      if (!canActivatePrivacy(s)) return fail('Privacy cannot be activated now');
      me.hasToken = false;
      me.tokenTurns = 0;
      s.privacy = { seat: me.seat, turnsLeft: PRIVACY_TURNS, exposed: false };
      events.push({ type: 'privacyActivated', seat: me.seat });
      return { ok: true, state: s, events };
    }

    case 'CANCEL_PRIVACY': {
      if (!canCancelPrivacy(s)) return fail('Nothing to cancel');
      s.privacy = null;
      events.push({ type: 'privacyEnded', seat: me.seat, reason: 'cancelled' });
      return { ok: true, state: s, events };
    }

    case 'SKIP_TURN': {
      events.push({ type: 'turnSkipped', seat: me.seat });
      endTurn(s, events);
      return { ok: true, state: s, events };
    }

    case 'ROLL': {
      if (s.phase !== 'awaitRoll') return fail('Not waiting for a roll');
      const v = action.value;
      if (!Number.isInteger(v) || v < 1 || v > 6) return fail('Dice value must be 1–6');
      if (s.rollsThisTurn === 0) {
        s.turnStart = {
          coins: s.players.map((p) => ({ seat: p.seat, coins: [...p.coins] })),
          tokenEarned: false,
          tokenBefore: { hasToken: me.hasToken, tokenTurns: me.tokenTurns },
          othersHidden: s.privacy !== null && s.privacy.seat !== me.seat,
          endedPrivacy: null,
          moves: [],
        };
      }
      s.rollsThisTurn++;
      events.push({ type: 'rolled', seat: me.seat, value: v });

      if (v === 6) {
        s.consecutiveSixes++;
        if (s.consecutiveSixes >= 3) {
          events.push({ type: 'sixVoided', seat: me.seat });
          rollBackTurn(s, events);
          endTurn(s, events);
          return { ok: true, state: s, events };
        }
      } else {
        s.consecutiveSixes = 0;
      }

      if (legalMovesFor(me, v, spec).length === 0) {
        events.push({ type: 'noMoves', seat: me.seat, concealed: isHidden(s, me.seat) });
        if (v === 6) {
          s.roll = null; // extra roll, still awaiting a roll
        } else {
          endTurn(s, events);
        }
        return { ok: true, state: s, events };
      }
      s.roll = v;
      s.phase = 'awaitMove';
      return { ok: true, state: s, events };
    }

    case 'MOVE': {
      if (s.phase !== 'awaitMove' || s.roll === null) return fail('Not waiting for a move');
      if (!legalMovesFor(me, s.roll, spec).includes(action.coin)) return fail('Illegal move');
      const roll = s.roll;
      const concealed = isHidden(s, me.seat);

      const from = me.coins[action.coin]!;
      const to = from === BASE ? 0 : from + roll;
      const path: number[] = [];
      if (from === BASE) path.push(0);
      else for (let p = from + 1; p <= to; p++) path.push(p);
      me.coins[action.coin] = to;
      s.turnStart?.moves.push({ seat: me.seat, coin: action.coin, from, to });
      events.push({ type: 'moved', seat: me.seat, coin: action.coin, from, to, path, concealed });
      if (to === spec.finished) events.push({ type: 'finished', seat: me.seat, coin: action.coin });

      // Kills
      let kills = 0;
      const square = squareOn(spec, me.seat, to);
      if (square !== null && !isSafeOn(spec, square)) {
        for (const other of s.players) {
          if (other.seat === me.seat) continue;
          other.coins.forEach((progress, i) => {
            if (squareOn(spec, other.seat, progress) === square) {
              s.turnStart?.moves.push({ seat: other.seat, coin: i, from: progress, to: BASE });
              other.coins[i] = BASE;
              kills++;
              events.push({
                type: 'killed',
                seat: me.seat,
                victim: other.seat,
                victimCoin: i,
                killerCoin: action.coin,
                square,
              });
            }
          });
        }
      }

      if (kills > 0) {
        const killerHidden = s.privacy?.seat === me.seat;
        if (killerHidden) {
          // Kills while hidden earn no token; the killer is exposed until their next turn.
          if (!s.privacy!.exposed) {
            s.privacy!.exposed = true;
            events.push({ type: 'privacyExposed', seat: me.seat });
          }
        } else {
          // A kill earns a token, or renews the one held back to 3 turns. Never more than one.
          if (!me.hasToken) {
            me.hasToken = true;
            events.push({ type: 'tokenEarned', seat: me.seat });
          }
          me.tokenTurns = TOKEN_TURNS;
          if (s.turnStart) s.turnStart.tokenEarned = true; // the turn it is earned or renewed in does not count
        }
      }

      // Privacy ends once the hidden player has nothing left on the track.
      if (s.privacy) {
        const hp = getPlayer(s, s.privacy.seat);
        if (!hasCoinOnBoard(spec, hp)) {
          events.push({ type: 'privacyEnded', seat: hp.seat, reason: 'noCoins' });
          if (s.turnStart) s.turnStart.endedPrivacy = { ...s.privacy };
          s.privacy = null;
        }
      }

      if (allHomeOn(spec, me.coins)) {
        s.phase = 'over';
        s.winner = me.seat;
        s.roll = null;
        events.push({ type: 'won', seat: me.seat });
        return { ok: true, state: s, events };
      }

      if (roll === 6) {
        s.phase = 'awaitRoll';
        s.roll = null;
      } else {
        endTurn(s, events);
      }
      return { ok: true, state: s, events };
    }
  }
}

/**
 * Removes a player for good (they chose to leave). Their coins and token leave the board.
 * If it was their turn, the next player starts a fresh turn. With one player left, that player wins.
 * Not a normal action: only the server calls it, and never from a client request.
 */
export function removePlayer(prev: GameState, seat: Seat): ReduceResult {
  if (prev.phase === 'over') return fail('The game is over');
  const index = prev.players.findIndex((p) => p.seat === seat);
  if (index < 0) return fail('No such player');
  const s = structuredClone(prev);
  const events: GameEvent[] = [{ type: 'playerLeft', seat }];
  const wasCurrent = index === s.current;

  s.players.splice(index, 1);
  if (s.privacy?.seat === seat) {
    s.privacy = null;
    events.push({ type: 'privacyEnded', seat, reason: 'left' });
  }

  if (s.players.length === 1) {
    const winner = s.players[0]!;
    s.current = 0;
    s.phase = 'over';
    s.winner = winner.seat;
    s.roll = null;
    events.push({ type: 'won', seat: winner.seat });
    return { ok: true, state: s, events };
  }

  if (index < s.current) s.current--;
  if (wasCurrent) {
    // The next player slid into this index. Start their turn from scratch.
    s.current %= s.players.length;
    s.phase = 'awaitRoll';
    s.roll = null;
    s.rollsThisTurn = 0;
    s.consecutiveSixes = 0;
    s.turnStart = null;
    const next = currentPlayer(s).seat;
    events.push({ type: 'turnStarted', seat: next });
    if (s.privacy && s.privacy.seat === next && s.privacy.exposed) {
      s.privacy.exposed = false;
      events.push({ type: 'privacyRehidden', seat: next });
    }
  }
  return { ok: true, state: s, events };
}

/** Ends the current turn, ticks the privacy clock, and starts the next player's turn. */
function endTurn(s: GameState, events: GameEvent[]): void {
  const ender = currentPlayer(s);
  const ending = ender.seat;
  events.push({ type: 'turnEnded', seat: ending });

  // Token countdown: every own turn counts (skipped ones too), except the turn the token was earned
  // or renewed in, and turns where another player was hidden (nobody can activate then).
  if (ender.hasToken) {
    const paused = s.turnStart ? s.turnStart.othersHidden : s.privacy !== null && s.privacy.seat !== ending;
    const fresh = s.turnStart?.tokenEarned ?? false;
    if (!paused && !fresh) {
      ender.tokenTurns--;
      if (ender.tokenTurns <= 0) {
        ender.hasToken = false;
        ender.tokenTurns = 0;
        events.push({ type: 'tokenExpired', seat: ending });
      }
    }
  }

  if (s.privacy && s.privacy.seat === ending) {
    s.privacy.turnsLeft--;
    if (s.privacy.turnsLeft <= 0) {
      s.privacy = null;
      events.push({ type: 'privacyEnded', seat: ending, reason: 'expired' });
    }
  }

  s.current = (s.current + 1) % s.players.length;
  s.phase = 'awaitRoll';
  s.roll = null;
  s.rollsThisTurn = 0;
  s.consecutiveSixes = 0;
  s.turnStart = null;
  const next = currentPlayer(s).seat;
  events.push({ type: 'turnStarted', seat: next });

  if (s.privacy && s.privacy.seat === next && s.privacy.exposed) {
    s.privacy.exposed = false;
    events.push({ type: 'privacyRehidden', seat: next });
  }
}

/**
 * Third six: put every coin back where it stood at the start of the turn and take back any token
 * earned this turn. Privacy is left alone (activated, cancelled or ended stays that way), and the
 * caller ends the turn, so it still counts on the privacy clock. Coins of players who have since
 * left are ignored.
 */
function rollBackTurn(s: GameState, events: GameEvent[]): void {
  const start = s.turnStart;
  const restores: Restore[] = [];
  let tokenLost = false;
  if (start) {
    // Privacy that ended only because no coins were left on the track comes back first, so the
    // restored coins are treated (and hidden from observers) like the hidden player's other coins.
    // Nobody else can have activated meanwhile: that is only possible before the first roll.
    if (start.endedPrivacy && s.privacy === null) {
      s.privacy = { ...start.endedPrivacy };
      events.push({ type: 'privacyRestored', seat: s.privacy.seat });
    }
    // Undo every movement newest first, so each pawn retraces its own route: a pawn that came out goes
    // back to its yard, a killed pawn returns from its yard to where it was captured.
    for (let i = start.moves.length - 1; i >= 0; i--) {
      const m = start.moves[i]!;
      const p = s.players.find((x) => x.seat === m.seat);
      if (!p || p.coins[m.coin] !== m.to) continue; // (a player who left has nothing to restore)
      restores.push({ seat: p.seat, coin: m.coin, from: m.to, to: m.from, concealed: isHidden(s, p.seat) });
      p.coins[m.coin] = m.from;
    }
    // Safety net: whatever is still different from the start of the turn is put back.
    for (const snap of start.coins) {
      const p = s.players.find((x) => x.seat === snap.seat);
      if (!p) continue;
      snap.coins.forEach((to, coin) => {
        const from = p.coins[coin]!;
        if (from === to) return;
        restores.push({ seat: p.seat, coin, from, to, concealed: isHidden(s, p.seat) });
        p.coins[coin] = to;
      });
    }
    // The token and its countdown go back to how they stood at the first roll. The turn still counts.
    const me = currentPlayer(s);
    tokenLost = me.hasToken && !start.tokenBefore.hasToken;
    me.hasToken = start.tokenBefore.hasToken;
    me.tokenTurns = start.tokenBefore.tokenTurns;
    start.tokenEarned = false;
  }
  events.push({ type: 'turnRolledBack', seat: currentPlayer(s).seat, restores, tokenLost });
}
