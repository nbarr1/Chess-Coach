# Chess coach implementation plan

**Goal:** Build a browser app that turns a player's Chess.com games into review, scheduled puzzles, and progress charts.

**Architecture:** Pure coaching rules live in `src/core`. Browser services (import, engine, storage) live in `src/io`. One in-memory store in `src/app/coach.ts` connects them to React screens in `src/ui`.

**Tech stack:** TypeScript, React 19, Vite 8, chess.js, react-chessboard 5, Stockfish 19 lite single-threaded, idb, zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-chess-coach-design.md`

**Execution:** In one session, task by task, with a commit after each group of tasks.

## Global constraints

- Static files only. Chess.com is the only outside service, and it receives only the username.
- GPL-3.0 license.
- Key mistake: at least 15 points of winning chance, five per game. Puzzle pass: at most 5 points lost.
- Search limits: depth 14 or 1 second, then a 3-second confirmation.
- Puzzle intervals: 3, 7, 16, 35, and 90 days, or the next day after a miss.
- Trend text needs 20 analyzed games.

## Decisions that refine the spec

- `If-None-Match`: Chess.com does not expose its `ETag` to cross-origin scripts, so the browser's HTTP cache handles revalidation. Months that have ended and are fully imported are never requested again.
- A mistake that fails the 3-second confirmation is dropped from the review as well as from practice.
- An attempt made during review counts as that puzzle's attempt for the day.
- After the five newest games, analysis continues through the rest, and the player can pause it.
- Daily games are excluded by default. PGN games with no time control are always included.

## Review focus

1. Two open tabs: only one analyzes, and both show the same data.
2. The page closes during analysis: finished positions are kept and work resumes.
3. A PGN contains comments, variations, several games, or one broken game: good games import and the broken one is reported.
4. The player erases or restores data during analysis: old results do not reappear.
5. A puzzle is retried, or its answer is shown first: only the first result counts.

## Tasks

- [x] **1. Scaffold and scoring.** `src/core/{types,scoring,phase}.ts`. `winChance(eval, color)`, `moveAccuracy(before, after)`, `phaseOf(fen)`. Tests: 0 cp is 50, mate is 100 or 0, symmetry by color, no loss is 100 accuracy, endgame rule wins over the opening rule.
- [x] **2. Themes.** `src/core/{tactics,themes}.ts`. `exchangeGain(fen, move)`, `classify(input): Theme`, `explain(mistake): string`. Tests: one position per theme, an even trade is not a hanging piece, a fork with no material gain is "Other".
- [x] **3. PGN and Chess.com import.** `src/core/pgn.ts`, `src/io/chesscom.ts`. `splitPgn`, `parsePgn`, `monthsToCheck`, `fetchArchives`, `fetchMonth`. Tests: review focus 3, variants skipped, 403, 404, 429, and network failures give distinct messages, duplicate detection across sources.
- [x] **4. Analysis.** `src/core/analyze.ts`, `src/io/engine.ts`. `analyzeGame(game, search, options)`. Tests with a scripted search: threshold, cap of five, unconfirmed mistakes dropped, resume skips finished positions.
- [x] **5. Practice, session, and statistics.** `src/core/{schedule,session,stats}.ts`. Tests: every interval, review focus 5, unreviewed loss first, focus theme first, no trend at 19 games.
- [x] **6. Storage and store.** `src/io/{db,backup}.ts`, `src/app/coach.ts`. Tests: backup round trip, a corrupt backup changes nothing, review focus 4.
- [x] **7. Screens.** `src/ui/*`: Today, Games, Review, Practice, Progress, and Settings.
- [x] **8. Browser tests and documentation.** Playwright runs PGN import, real analysis, review, practice, progress, backup, and restore, plus a simulated Chess.com import and review focus 1 and 2. README and continuous integration follow.
