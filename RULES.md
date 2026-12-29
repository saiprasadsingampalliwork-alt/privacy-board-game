# Ludo with Privacy Mode: Rules

Status: **Draft, awaiting approval.** Items marked *(assumption)* are my own defaults, not stated by you. Please correct any you disagree with.

## 1. Basics

- 2–4 players, 4 coins each (5–6 players: see section 5). Each coin starts in its owner's **base** (home yard).
- 2 players sit in opposite corners. 3 players use any three corners.
- Turn order is clockwise. Dice are one standard d6.
- **Six:** a six lets you bring a coin out of base onto your start square, and gives an extra roll.
- **Three sixes in a row:** the third consecutive six cancels the whole turn. The board goes back to how it stood when the turn began, and the turn passes. See "Three sixes" below.
- **Turn:** a turn is one run of rolls. It ends after a non-six roll is resolved, or when a third six cancels it. Extra rolls from sixes are part of the same turn. *(assumption)*
- **Moving:** after rolling, you move one coin forward by the rolled number. If no coin can legally move, the turn passes. A six still gives its extra roll. *(assumption)*
- **Board:** a 52-square shared track. Each player has a private 6-square home column leading to the finish. *(assumption: standard Ludo geometry)*
- **Exact roll to finish:** a coin needs the exact roll to land on the final home square. A roll that overshoots makes that coin's move illegal.
- **Kill:** landing on a square held by an opponent's coin kills it and sends it back to its base.
  - Landing on a stack (2+ coins of one player on a square) kills **every** coin on it.
  - Own coins can share a square. A stack is not a block and has no special protection.
  - Coins in a home column cannot be killed.
- **Safe squares:** no kills happen on them. They are the 4 start squares and the 4 star squares, 8 squares ahead of each start. *(assumption: standard)* Opposing coins may share a safe square.
- **No extra roll** for a kill or for reaching home. Only a six gives one.
- **Win:** the first player to get all 4 coins home wins.

### Three sixes
When the third six of a turn is rolled, everything that happened earlier in that turn is undone:
- Coins moved in that turn return to where they stood when the turn began, and coins brought out of base go back to base.
- Coins killed in that turn come back to the squares they were killed on.
- A privacy token earned in that turn is taken away, and one renewed that turn gets its old countdown back (see Token expiry). A token spent to go private at the start of the turn stays spent.
- Privacy is not undone. If the player went private or cancelled before rolling, that stays. Privacy that ended during the turn only because no coins were left on the track comes back, with the same turns left; if that turn was its last one, it expires as usual when the turn ends. A manual cancel stays cancelled. The turn still counts as one of the hidden player's own turns on the privacy clock.
- If a move on an earlier six already won the game, the win stands: the game is over and there is no third roll.
- Everyone sees the undo happen, but other players are never shown where hidden coins return to. Only the hidden player sees their own coins slide back.

## 2. Privacy mode

### Token
- A player **earns a privacy token** by killing an opponent's coin, but only if they are not currently hidden.
- A player holds at most **1** token. A kill made while holding one earns nothing extra, but renews its countdown.
- Killing a coin that was hidden also earns a token, as long as the killer is not hidden.
- **Kills made while hidden earn no token.**

### Activation
- A player activates privacy at the **start of their turn, before rolling**.
- They need a token and at least one coin out of base and not yet home.
- **Only one player may be hidden at a time.** Activation is unavailable while another player is hidden. The token is kept.
- Activating **consumes the token**.

### Effect
- While hidden, the player's coins on the board are not shown to the other players. This includes coins in the home column. *(assumption)*
- Coins in base and coins already home are always visible.
- **Dice rolls stay visible.** Everyone sees every roll and the roll count.
- Everyone can see that a player is hidden, how many coins they have in base, and how many turns of privacy remain.

### Token expiry
- A token must be **activated within its owner's next 3 turns**, or it expires.
- The turn the token was earned in does not count. Extra rolls from sixes are part of one turn, not new turns.
- A skipped turn (an away player) counts.
- The countdown **pauses while another player is hidden**, since nobody can go private then. It carries on once that player's privacy ends.
- A new kill (while not hidden) **resets the countdown to 3**. A player never holds more than one token.
- Each player's badge shows the turns left next to the token, and everyone can see it.
- **Third six:** the token and its countdown go back to how they stood at the start of that turn, but the turn still counts. If it was the last turn, the token expires as usual.

### Duration
- Privacy lasts **3 of the hidden player's own turns, including the activation turn.** It ends when their 3rd turn ends.
- A turn means a full turn, including extra rolls from sixes.

### Cancel
- A **cancel option is always shown** while hidden.
- Cancelling ends privacy at once. The token is already spent, so there is no refund.

### Interactions
- **An opponent lands on a hidden coin:** it is killed and revealed as it goes home. If it was a stack, **both coins** are killed. The attacker earns a token if they are not hidden.
- **On a safe square**, a hidden coin stays hidden. It can't be killed there.
- **A hidden coin kills:** that player's coins are **visible until the start of their next turn**. They then re-hide, and the 3-turn counter keeps running with no pause. *(assumption: your "visible until your next turn" combined with the answer I took)*
- **Privacy ends immediately** if the hidden player has no coins on the track. That happens when all are killed, or all are home or in base. *(assumption: home-column coins count as being on the track)*

### Hold-to-peek (stage 1, local play only)
- The hidden player has a **hold-to-peek** button that shows their own coins while it is held.
- Local play shares one screen, so peeking relies on the honor system. Other players should look away.

## 3. Out of scope for stage 1
- Online multiplayer. It comes later, and the rules engine will be designed so hidden state can be filtered per player.
- AI players, accounts, saved games.

## 4. Engine clarifications (added during stage 1)
- Cancel is available to the hidden player on their own turn only, at any point, including between rolling and moving.
- Observers see a hidden player's move or "no legal move" only as a bare `hiddenMove` event. It has no coin, squares or path. The two cases look the same, so they are indistinguishable.
- Kills, token earning, privacy start, end, exposure and re-hide, and dice rolls are public.
- A hidden player's kill shows the kill square, which they are exposed at anyway. It does not show the hop path.
- The engine never auto-plays a move. It only auto-passes when no coin can legally move.

## 5. Five and six players (engine and local screen)

- 2-4 players: the 4-player board, 4 coins each, exactly as before.
- 5-6 players: a 6-seat ring of 78 squares (13 per seat). Seats sit clockwise Red, Green, Violet, Yellow, Blue, Orange; five players use the first five. A coin travels 77 shared squares from its start, then 3 home squares, then the finish square (80 steps).
- Every seat has the same distance, spacing between starts (13) and safe squares (its own start, and the star 8 squares after it).
- Coins per player on the ring: 3 by default, or 2 (short) / 4 (long), chosen before the game. A player wins when all of their coins are home. Everything else (sixes, kills, privacy, tokens, three sixes) is unchanged.
- Online: a room holds up to 6 players. When 5 or 6 are in the lobby the host picks the coins (2, 3 or 4; default 3) and everyone sees the choice. 2-4 player rooms always play with 4 coins.
