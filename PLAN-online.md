# Online multiplayer: plan (stage 3)

Status: **approved with changes. Milestones 1–2 built; stopping for review before milestone 3.**

### Approved changes to the draft below
1. **Disconnects:** the game pauses for 60 s. If the player is not back, their turns are skipped, and they can rejoin at any time with their coins intact. They are removed only if they choose "Leave game". (Replaces the "remove after grace" policy and the "no skip" default.)
2. **A skipped turn counts toward the 3-turn privacy clock**, so nobody stays hidden while away.
3. **If only one player is connected, the game pauses.** Rooms are deleted after 30 minutes with nobody connected.
4. **The host starts the game once 2–6 players have joined (the host also picks 2, 3 or 4 coins when 5–6 play).** Nobody new can join after that (returning players re-bind by token).
5. **Joins are rate-limited** so codes cannot be guessed.

Engine work this implies (milestone 4): a server-only `SKIP_TURN` action that ends the turn and ticks the privacy clock, and `removePlayer`.

## Goals
- Private rooms with invite links, 2–6 players, Node.js + Socket.IO.
- The server owns the real state, rolls the dice and runs the existing engine.
- Each client gets only its own filtered state and events.
- A player always sees their own hidden coins. Opponents never learn where they are.
- Reconnects and mid-game leavers are handled.
- Local play keeps working unchanged.

## What we already have (and reuse as-is)
- `src/engine` is pure TypeScript: `reduce`, `visibleStateFor(state, seat)`, `visibleEventsFor(events, seat)`, `autoMoveCoin`. It already supports a per-seat viewer, so the server calls it once per recipient.
- The client already renders from filtered views and animates from filtered events (frames + director).
- The engine takes the dice value as input, so the server can roll with a secure RNG.

## Architecture

```
browser ──Socket.IO──▶ server (Node)
  views + events only     rooms, sessions, real GameState
  (never raw state)       reduce() → per-seat visibleStateFor / visibleEventsFor
```

- One Node process serves the built client and the socket on the same origin. No CORS in production.
- New folders: `server/` (rooms, sessions, protocol, handlers) and `src/net/` (socket client, remote game source). The engine is shared via a path alias with no copying.
- **Game source abstraction.** Today `useGame` owns raw state. We split it into one interface with two implementations:
  - `LocalSource`: today's behaviour, unchanged, with hot-seat reveal rules and the dev panel.
  - `RemoteSource`: receives `{view, events}` from the server and turns them into the same `Frame`s. The board, director, animations and log do not change.
- Online, the viewer is always your own seat, so the screen-reveal logic is not used. Your own hidden coins show faded with the dashed ring, always.
- "Auto-reveal on own turn" and the Peek button are local-only and are hidden online.

## Server rules (authoritative)
- Clients send intents only: `ROLL` (no value), `MOVE coin`, `ACTIVATE_PRIVACY`, `CANCEL_PRIVACY`. The server maps the socket to a seat via its session token and rejects any action that is not that seat's turn.
- Dice: `crypto.randomInt(1, 7)` on the server.
- After each accepted action the server sends each recipient their own frame: `visibleStateFor(state, seat)` plus `visibleEventsFor(events, seat)` with a sequence number. The raw state never leaves the server.
- Auto-move: the server tells only the current player (a private message) that exactly one move is waiting. That player's client runs the same pause as local play and then sends `MOVE`. Opponents receive no extra signal, so timing and notice stay identical to any hidden move. The server verifies the move is legal as usual.
- Public log lines are built from `visibleEventsFor(events, null)`, so they are identical for everyone and never show hidden moves.
- Input validation on every message, length-limited sanitized names, per-socket rate limits, and a cap on rooms and sockets.

## Rooms and invite links
- The host creates a room and gets a 6-character unguessable code plus an invite link, `https://host/?room=CODE`. Opening the link shows a name prompt, then the lobby.
- Lobby: player list with names and colours, a copy-link button, and "Start" for the host once at least 2 players are in. Max 4 seats. The seat layout follows the engine (2 players sit opposite).
- No accounts. Identity is a random session token kept in `localStorage`, scoped to the room.
- Host leaves the lobby: the host role passes to the next player. An empty room is deleted after 10 minutes, and a room with no activity is deleted after 2 hours.
- After a game: "Play again" returns everyone to the lobby in the same room.
- State is in memory only. A server restart ends all rooms (see open question 4).

## Reconnects
- Each socket authenticates with `{room, token}`. A known token re-binds to its seat, even if the old socket is still open (the old one is dropped).
- On reconnect the server sends a snapshot: your filtered view, whose turn it is, the privacy state, the pending roll and the recent public log. Missed events are not replayed, so the client jumps to the snapshot without animation. Frames carry sequence numbers so late or duplicate messages are ignored.
- Everyone sees a presence indicator ("Blue reconnecting…").
- Connection banner on the client with automatic retry and backoff.

## Players leaving mid-game
Needs a small, tested engine addition: `removePlayer(state, seat)` as a pure function that emits events.
- Their coins leave the board and their token is gone.
- If they were hidden, privacy ends.
- The turn passes if it was theirs.
- If one player is left, that player wins.
- The kill and safe-square rules are untouched.

Proposed policy (see open question 1): a dropped connection gets a **60-second grace window** during which the game pauses for everyone. After it expires, the player is removed as above. Pressing "Leave game" removes them immediately, after a confirmation. If all players leave, the room closes.

## Testing
- **Engine:** new tests for `removePlayer`, including leaving while hidden, leaving mid-turn, and leaving down to one player.
- **Server integration (socket.io-client against a real server):**
  - Create, join, start; a full game played by scripted clients.
  - Wrong-seat actions, wrong-phase actions and malformed payloads are rejected.
  - **Leak fuzz:** run seeded random games, serialise every payload sent to each client, and assert that no opponent's hidden coin position and no concealed move appears. This is the core security test.
  - Reconnect: a snapshot equals the state a never-disconnected client would have.
  - Leave and grace-timeout flows.
- **Client:** frame building from server messages. Existing tests stay green, and a test checks that local play still works.
- `verify:prod` stays, and the dev panel remains excluded from production and unavailable online.

## Milestones (I stop for your review after 2 and 3)
1. Server skeleton: rooms, sessions, lobby protocol, invite links, tests.
2. Authoritative game: engine on the server, per-seat filtered frames, auto-move signal, leak-fuzz tests.
3. Client: game-source abstraction, lobby UI, online board, connection banner. Local play regression-checked.
4. Reconnect, grace window, leave flow (`removePlayer`), play again.
5. Hardening (limits, validation), one-origin build and start script, deploy notes.

## Open questions (my recommended default in bold)
1. **Leaver policy.** **Remove the player after a 60 s grace and continue**, versus replacing them with a simple bot, or ending the game.
2. **Absent players.** **Pause the game during the grace window, with no turn timer.** The alternative is a per-turn timer (for example 45 s) that auto-passes, which would need another engine action.
3. **Hosting.** **A single Node process on one origin (Render, Fly or Railway-style), no scaling out in v1.** Tell me if you already have a target or domain.
4. **Persistence.** **In-memory only; a server restart drops rooms.** A Redis-backed store would let rooms survive restarts, at the cost of complexity.
5. **Seats and colours.** **Assigned by join order.** The alternative is letting players pick a colour in the lobby.
6. **Spectators and chat.** **None in v1.**
7. **Dice.** **Plain server RNG, same as local.** There is no commit-reveal fairness scheme.
8. **Dev panel and forced dice.** **Local play only.** The server never accepts forced rolls.
