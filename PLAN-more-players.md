# Plan: up to 8 players, local and online

Status: **proposal, no code written.** Mockups: [design/mockups/more-players.html](design/mockups/more-players.html) (open in a browser) and [more-players.jpg](design/mockups/more-players.jpg).

## 1. Approach in one paragraph

Today the board is hard-wired: 4 seats, 52 squares, progress 0–56. I would turn those numbers into a **board spec** chosen from the player count. The 2–4 spec is exactly today's numbers, so the 2–4 board, rules, tests and look do not change. 5–6 players get a six-arm board, 7–8 get an eight-arm board. Everything else (rules, privacy, tokens, sounds, online) stays the same code, parameterised by seat count.

## 2. Board layouts

| | 2–4 (today) | 5–6: hex star | 7–8: octagon star |
|---|---|---|---|
| Arms | 4 | 6 | 8 |
| Arm length (squares each side) | 6 | 4 | 3 |
| Track squares in the loop | 52 | 60 (6 × 9 + 6 junction squares) | 64 (8 × 7 + 8 junction squares) |
| Home column | 5 | 3 | 2 |
| Steps a coin travels, base to home | 56 | 62 | 65 |
| Safe squares | 8 of 52 (15%) | 12 of 60 (20%): every start and one star per arm | 12 of 64 (19%): every start, a star on every second arm |
| Unused seats (5 or 7 players) | faded, as now | one arm faded, turn order skips it | same |

- Each arm is the same 3-wide lane players know: side squares, a tip, a coloured home column. Yards sit in the gaps between arms. The centre is a hub with one triangle per seat.
- **Why these arm lengths:** longer arms would make one lap far longer than today. These keep a coin's trip within +11% (6 players) and +16% (8 players) of today's.
- **Safe squares:** with 8 arms, safe starts plus a star on every arm would be 25% of the loop and kills would get rare. Stars on alternate arms keep it near today's feel.
- **Risk to know about:** arms at 60° and 45° are not on a pixel grid. The 4-player board keeps its crisp pixel squares, but the rotated boards need anti-aliased edges. I would draw them with thin ink outlines so they still read as the same style. Alternative B, if that bothers you: a rectangular ring track with yards outside it. It stays on the grid but loses the "each seat is an arm" shape that players know. I recommend the star.

### Phone and desktop
- **Desktop:** the board fills the window height as today, badges split into two side columns, tray bottom right. About 33 px per square (6 players) and 31 px (8) at 800 px high, versus 49 px today.
- **Phone (390 px wide):** about **17 px per square (6)** and **16 px (8)**, versus 24 px today. Badges become a strip of 3 or 4 chips above the board.
- **Tapping pawns on a phone gets hard at this size.** Mitigations, in order:
  1. A larger invisible tap area around movable pawns (already 1.3 squares; would grow).
  2. A "pick a coin" row in the tray listing the movable coins by number, so you never have to hit a 12 px pawn. I would build this for 5–6 and make it the main way to choose for 7–8.
  3. For 7–8, the board zooms gently to the mover's coins while a move is being chosen.
  4. Online, rotate the view so your own arm is at the bottom (cosmetic, no rules change).
  5. Suggest landscape for 7–8 on a phone.

## 3. Colours and symbols

Seats 0–3 keep today's colours. Four new ones, each with a **shape**, so nobody relies on colour alone. The shape appears on the badge, the start square, the yard slots and the log, and each pawn gets a different head shape in the pixel bitmap.

| Seat | Colour | Shape | | Seat | Colour | Shape |
|---|---|---|---|---|---|---|
| 0 | Red `#7a1f2e` | circle | | 4 | Violet `#6b3f8f` | star |
| 1 | Green `#7d8a35` | triangle | | 5 | Orange `#c2602a` | plus |
| 2 | Yellow `#d19a2b` | square | | 6 | Rose `#c77d9b` | hexagon |
| 3 | Blue `#1d5468` | diamond | | 7 | Slate `#7f8a99` | cross |

- **Seating order** around the 6- and 8-boards puts contrasting colours next to each other (Red, Green, Violet, Yellow, then Blue and Orange for 6; with Rose and Slate added for 8). Red/Orange and Blue/Slate are the closest pairs, so they never sit side by side.
- Names are always shown ("Violet's turn"), and a high-contrast pattern mode (stripes per seat) is easy to add later if you want it.
- Needs checking on screen: Rose and Slate against the cream tiles and the dark background.

## 4. Coins per player and game length

I measured today's game with a bot (300 seeded games per size): a player takes **74–85 of their own turns** to win, and a whole game is about **180 / 290 / 400 dice rolls** for 2 / 3 / 4 players. At roughly 4 s per roll with animations, that is about 12 / 19 / 27 minutes.

Projection (not measured yet; I would re-measure with the real boards before release):

| Players | Coins | Rolls (about) | Time at 4 s/roll | Wait between your turns |
|---|---|---|---|---|
| 4 | 4 | 400 | 27 min | 16 s |
| 6 | 4 | 650 | 43 min | 24 s |
| 8 | 4 | 900 | 60 min | 32 s |
| 8 | 3 | 680 | 45 min | 32 s |
| 8 | 2 | 450 | 30 min | 32 s |

**Recommendation:** 4 coins for 2–6 players, **3 coins for 7–8**, and a host option "Short game" (2 coins) for any size. The coin count is a game setting, so the engine takes it as a parameter. The lobby shows the estimated length before the host starts.

## 5. Privacy with more players

**Keep one hidden player at a time, for every size.**
- It is already the rule, and token expiry already pauses while someone is hidden, so waiting for your turn at privacy does not cost you a token.
- Two hidden players at once would mean per-player masking, two exposure states, and hidden coins that can kill each other unseen. That is a big new leak surface for the one rule this game exists to get right.
- Contention is mild: a privacy window is 3 of the hidden player's own turns, about 24 rolls with 8 players, around 100 seconds.
- If playtests show 8-player tokens waiting too long, "up to 2 hidden" for 7–8 is a later, separate stage. I would not do it first.

## 6. What changes in the code

- **Engine:** `Seat` becomes 0–7. A `BoardSpec` (arms, arm length, lap, home column, safe squares, finish value) is picked from the player count and stored in the game state. The constants `52`, `13`, `50` and `56` become spec values. `seatsFor` handles 2–8. The 2–4 spec is today's numbers, and the existing tests stay as they are.
- **New engine tests:** the random-game simulation and invariant checks run for every spec, including all privacy and leak checks with 6 and 8 seats.
- **Server:** `maxPlayers` 8, lobby seat assignment for 8, the coin count in the start message. Rate limits, pause and skip, leave and rematch work per player count already. Per-recipient frames just have more recipients. The leak test gets an 8-client run.
- **UI:** a board built from the spec (the 4-board keeps its current component), seat colours and shapes for 8, pawn head variants, badge strips, the coin chooser, lobby list for 8, and "2–8 players" wording. The going-private animation, sounds, dice and token badges already work per seat.
- **Not touched:** hold-to-peek, auto-move, the dev panel (which gets presets for 6 and 8).

## 7. Staging, and should 6 ship before 8?

**Yes, ship 6 first.**
- A six-arm board is a known layout, and 6 players on a phone are playable with the coin chooser. 8 on a phone is the real risk, and I would rather learn from 6 first.
- 4 to 6 players is a sensible length with 4 coins. 8 needs the 3-coin rule and playtesting.
- 6 forces the general engine work (board spec, 6 seats, the server change). 8 afterwards is mostly data and art: a spec, two colours, the board drawing.

Suggested stops, each ending in your review before anything is pushed:
1. **Engine:** board spec, 5–6 players, simulations and leak tests. 2–4 unchanged (existing tests untouched and passing).
2. **Local 5–6:** hex board, colours and shapes, badges, coin chooser, screenshots at phone and desktop.
3. **Online 5–6:** lobby, server limit, 6-client leak test, then you decide on a push (a push redeploys Render and ends games in progress).
4. **7–8:** octagon board, new colours, 3-coin default, phone zoom, measured game length.
5. **Optional:** two hidden players for 7–8, only if playtests ask for it.

## 8. Decisions I need from you

1. Star boards with rotated arms (recommended), or the grid-aligned ring (Alternative B)?
2. 3 coins by default for 7–8, with a host "Short game" option?
3. One hidden player at a time at every size?
4. The colours and shapes for seats 4–7 (Violet star, Orange plus, Rose hexagon, Slate cross)?
5. Ship 6 first, then 8?

## 9. Revision: two 6-player boards to compare

Revised mockups: [design/mockups/six-player-boards.html](design/mockups/six-player-boards.html) and the four images `six-A-hex-phone.jpg`, `six-A-hex-desktop.jpg`, `six-B-ring-phone.jpg`, `six-B-ring-desktop.jpg` in the same folder. Both draw one connected board on a solid base with yards filling the gaps, and mark every start square, home entry and the direction of travel (clockwise).

| | A: connected hex star | B: grid-aligned ring |
|---|---|---|
| Squares on a 390 px phone | about 25 px (today 24) | about 32 px |
| Squares on a 1280×800 desktop | about 41 px | about 39 px |
| Loop | 60 squares | 70 squares (a longer game, about +15% over A) |
| Home column | 3, then a shared centre | 3, then each seat's own finish square |
| Look | angled edges with thin outlines | crisp pixel squares, like today |
| Seats | six identical arms | left and right arms differ in shape from the four corner arms |
| Phone orientation | turned point-up | turned to stand upright |

Safe squares are start plus one star per arm in both. Choosing between them is the decision that blocks the engine work: both need the same board spec (arms, lane lengths, loop, home column), so the engine stage does not depend on the choice, but the UI stage does.
