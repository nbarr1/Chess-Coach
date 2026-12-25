# Chess coach design

Status: approved on December 22, 2026

## Intent

A personal chess coach for someone who plays on Chess.com. It turns the mistakes in their own games into practice, and shows whether they are improving.

What the player said: they want help practicing, they want to track progress, they play on Chess.com, and they chose a browser app. Everything else here is a proposal.

## Goals

- Import Chess.com games by username, without a password.
- Show the few moments that mattered in each game, with a better move and a plain explanation.
- Turn those moments into puzzles that return on a schedule.
- Show progress across games and practice.
- Suggest one short session each day.

## Non-goals

- Full games against the computer
- Opening courses or a general puzzle library
- Accounts, syncing between devices, or AI chat
- Help during a live game

## Anti-goals

- Reporting progress that the data does not support
- Presenting a guess about a mistake as fact
- Overwhelming the player with every small inaccuracy
- Losing history without warning

## Constraints

- The app is static files, with no server and no running cost.
- History stays in the browser. The only outside service is Chess.com, which receives the username.
- Chess.com's archive list allows cross-origin requests. This was checked on December 22, 2026.
- Downloading a month of games is **unverified**. The one test request, from a cloud machine, returned HTTP 403: "Archive crawl was too heavy for this API. Use If-None-Match, gzip, and a much lower rate."
- Stockfish is GPL-3.0. The repository will use GPL-3.0 as well, so that a public copy can meet the license terms.

## Approaches

| Approach | Trade-off | Outcome |
|---|---|---|
| Browser app | No install or cost. History stays in one browser, and analysis is slower. | **Chosen by the player** for the design that follows |
| Program on a computer | Faster analysis and file storage, but needs setup and works on one computer. | Not chosen |
| Hosted app with sign-in | Works across devices, but needs a database, sign-in, and upkeep. | Not chosen |

## What the player sees

### Today

```
+--------------------------------------------------+
| Today    Games    Practice    Progress  Settings |
+--------------------------------------------------+
| Today's session                      about 10 min|
| 1. Review your loss to opponent42       [Start]  |
| 2. Solve 8 puzzles from your games      [Start]  |
|                                                  |
| Focus: hanging pieces                            |
| 9 of your last 20 key mistakes left a piece      |
| undefended.                                      |
|                                                  |
| [Check for new games]                            |
+--------------------------------------------------+
```

On the first visit, this screen asks for a Chess.com username and offers PGN upload or paste as an alternative.

### Games

- A list shows opponent, result, time control, date, and analysis status.
- A game opens with a board, a move list, an evaluation graph, and up to five key mistakes.
- For each key mistake, the player tries to find a better move before seeing the answer. The app then shows the best move, the continuation, and what the played move allowed.

### Practice

- Each puzzle is a position in which the player made a key mistake.
- A move passes if it is the engine's best move, or if it loses no more than 5 percentage points of winning chance compared with the best move.
- A missed puzzle returns the next day. Solved puzzles return after 3, 7, 16, 35, and then 90 days.
- A puzzle counts once per day in the statistics, using the first attempt.

### Progress

- Rating over time, separated by time control
- Accuracy and key mistakes per game over time
- First-attempt puzzle success over time
- Key mistakes by theme and by phase of the game

Each chart states how many games or attempts it covers. The app describes a trend only with at least 20 analyzed games, comparing the latest 10 with the previous 10. Accuracy is labeled as the app's own estimate, because it will not match Chess.com's figure.

### Settings

Username, time controls to include, analysis depth, backup, restore, and erase. Rapid and blitz are included by default. Bullet is excluded because time pressure causes many of its mistakes. Chess variants are never imported.

## Rules

### Importing

- The first import takes the newest month with games. An "Import earlier month" button adds one month per press.
- Requests run one at a time. Unchanged months use `If-None-Match` where the browser can read the `ETag`, and rely on the browser cache otherwise.
- A 403 or 429 response stops the import. The app shows the reason and the PGN option, and does not retry on its own.
- Games are matched by Chess.com URL, or by a hash of their headers and moves. Importing twice never creates duplicates.
- For a PGN, the app matches the saved username to a player name, and asks for the player's side when neither name matches.

### Analysis

- Stockfish runs in a Web Worker, so the page stays responsive.
- Analysis starts with the five newest games, runs one game at a time, and resumes after the page closes.
- The default limit is depth 14 or 1 second per position, whichever comes first.
- Evaluations become winning chances with Lichess's published formula. Move accuracy uses its published formula too, and game accuracy is the mean over the player's moves.
- A key mistake loses at least 15 percentage points of winning chance. The five largest per game are kept.
- Before a key mistake becomes a puzzle, a deeper search of 3 seconds confirms it.

### Themes

Fixed rules assign one theme, using the first match in this order:

1. Allowed checkmate
2. Missed checkmate
3. Left a piece hanging
4. Missed a free piece
5. Allowed a fork
6. Missed a fork
7. Other

"Other" is an honest result. Its explanation shows the engine line and claims no cause.

The phase is the opening through move 10, the endgame once each side has at most 13 points of pieces excluding pawns, and the middlegame otherwise. The endgame rule takes priority.

### Today's session

The session offers the newest analyzed loss that has not been reviewed, or another unreviewed game if there is no such loss. It adds up to eight due puzzles, with the most common theme from the last 20 key mistakes first. If nothing is ready, the screen shows analysis progress or the import button.

### Storage

Games, analysis, puzzles, attempts, and settings are kept in IndexedDB. The app requests persistent storage and suggests a backup after seven days without one. A backup is a versioned JSON file. Restoring validates the whole file and asks for confirmation before replacing anything.

## Building it

- TypeScript, React, and Vite, with `chess.js` for rules and `react-chessboard` for the board
- `stockfish` 19 lite single-threaded, about 1.7 MB, which needs no special server headers and suits static hosting
- Separate modules for importing, engine control, mistake analysis, themes, scheduling, storage, and screens
- Pure functions for all coaching rules, so they can be tested without a browser

The layout works on phones and computers. Board moves work by dragging, tapping, or typing, and color is never the only signal.

## Checking it

- Unit tests cover formulas, themes, scheduling, imports, and backups.
- Browser tests cover a full path from PGN import through analysis, review, practice, and progress, using the real engine.
- Chess.com responses are simulated in automated tests, so tests put no load on its service.
- The player checks a live import from their own connection. This is the one step that cannot be promised in advance.

## Left to the builder

Visual style, chart drawing, exact wording, and file layout.

## Additions on December 25, 2026

The player asked for five improvements after using the app. Where these differ from the earlier sections, these apply.

- **More types of mistake:** Discovered attacks, skewers, pins, and trapped pieces follow the fork rules, each as allowed or missed. A type is named only when the engine's line takes the piece involved and wins at least two points of material. Stored mistakes labeled "Other" are checked again when the app opens.
- **Clock use:** A move is low on time with under 10% of the starting time, or under 20 seconds, on the clock. A move is quick when it uses 1% of the starting time or less, or up to 1 second. Progress compares mistakes per 100 moves, and leaves out the first 10 moves.
- **Follow-up moves:** A puzzle asks for up to three moves. It continues only while the next move is a capture, a check, or a promotion. It passes when every move is right on the first try.
- **Openings:** Progress lists results by opening and side, for openings with at least three games. It shows patterns and teaches no opening theory.
- **Installing and offline use:** A service worker stores the app's files. A new version waits until the player chooses to reload.
- **Earlier games:** Games stored without clock times or openings are updated from Chess.com, one month at a time, when the player asks. Reviews, puzzles, and results are kept.
