# Chess coach

A browser app that turns the mistakes in your Chess.com games into practice, and tracks your progress.

- **Review:** See up to five key mistakes in each game, and look for a better move before you see the answer.
- **Practice:** Solve positions you misplayed. Missed puzzles return the next day, and solved ones return after longer gaps.
- **Progress:** Track rating, estimated accuracy, key mistakes, and puzzle results.
- **Today:** Start a short session based on your most common type of mistake.

## Run the app

You need [Node.js](https://nodejs.org/) version 22 or later.

1. Install the dependencies: `npm install`
2. Start the app: `npm run dev`
3. Open the address that the command prints.
4. Enter your Chess.com username, or upload a PGN file.

After GitHub Pages is turned on for the repository, each change to `main` that passes the tests is published to [nbarr1.github.io/Chess-Coach](https://nbarr1.github.io/Chess-Coach/). To host the app somewhere else, run `npm run build`, and then upload the `dist` folder to any static web host that uses HTTPS.

## Your data

Games, analysis, and results are stored only in your browser, separately for each web address. Your username is sent only to Chess.com. To protect your history or move it to another browser, use **Save a backup** and **Restore a backup** in **Settings**.

## Limits

- Chess.com sometimes limits requests for games. If an import is refused, wait before you try again, or upload a PGN file.
- Accuracy is an estimate from [Lichess's published formula](https://lichess.org/page/accuracy), and it differs from the figure on Chess.com.
- Fixed rules identify each type of mistake. A mistake that matches no rule is labeled "Other."
- Analysis runs only while the app is open.

## Development

| Command | Purpose |
|---|---|
| `npm test` | Run the unit tests and the engine tests |
| `npm run test:e2e` | Run the browser tests |
| `npm run build` | Check types and create the `dist` folder |

To install the test browser, run `npx playwright install chromium`.

The coaching rules are in `src/core`, the import, engine, and storage code is in `src/io`, and the screens are in `src/ui`. For the reasoning behind them, see the [design](docs/superpowers/specs/2026-12-22-chess-coach-design.md).

## License

This project uses the [GNU General Public License, version 3](LICENSE) or later. It includes [Stockfish.js](https://github.com/nmrugg/stockfish.js), which uses the same license.
