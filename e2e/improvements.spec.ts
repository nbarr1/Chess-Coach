import { expect, test } from '@playwright/test';
import { Chess } from 'chess.js';

test.beforeEach(async ({ page, context }) => {
  page.on('pageerror', (e) => { throw e; });
  await context.route(/^https?:\/\/(?!localhost)/, (r) => { throw new Error(`Unexpected request: ${r.request().url()}`); });
});

const MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'h6', 'O-O', 'hxg5'];
const URL = 'https://www.chess.com/game/live/77';

/** A backup from the first version of the app, which stored no clock times or openings. */
function firstVersionBackup(): string {
  const chess = new Chess();
  const uci: string[] = [];
  const fens = [chess.fen()];
  for (const san of MOVES) {
    const m = chess.move(san);
    uci.push(m.from + m.to);
    fens.push(chess.fen());
  }
  const id = `${URL}#8`;
  return JSON.stringify({
    format: 'chess-coach-backup', version: 1,
    games: [{
      id: URL, url: URL, fingerprint: 'old', source: 'chesscom', white: 'Tester', black: 'Dee', playerColor: 'w', playerRating: 1200,
      result: 'loss', timeClass: 'rapid', endTime: Date.UTC(2026, 10, 5), initialFen: fens[0], moves: MOVES,
    }],
    analyses: [{
      gameId: URL, status: 'done', accuracy: 71, evals: fens.map(() => ({ cp: 0 })),
      mistakes: [{
        id, gameId: URL, ply: 8, fen: fens[8], color: 'w', played: uci[8], best: 'g5f7', bestLine: ['g5f7', 'd8e7', 'f7h8', 'd7d5'],
        replyLine: ['h6g5'], winBefore: 88, winAfter: 20, theme: 'missed-fork', phase: 'opening',
      }],
    }],
    puzzles: [{ id, stage: 0, due: '2026-12-01' }], attempts: [], months: { tester: { '2026/11': true } },
    settings: { username: 'Tester', timeClasses: ['blitz', 'rapid'], depth: 'standard', paused: false },
  });
}

test('update first-version data, follow up a puzzle, and see clock and opening results @phone', async ({ page, context }) => {
  const seconds = [595, 598, 590, 590, 580, 580, 570, 560, 567, 550];
  const clk = (s: number) => `{[%clk 0:0${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}]}`;
  const text = MOVES.map((m, i) => `${i % 2 ? `${(i + 1) / 2}...` : `${i / 2 + 1}.`} ${m} ${clk(seconds[i])}`).join(' ');
  const pgn = `[White "Tester"]\n[Black "Dee"]\n[Result "0-1"]\n[TimeControl "600"]\n[ECOUrl "https://www.chess.com/openings/Italian-Game-Two-Knights-Defense"]\n[Link "${URL}"]\n\n${text} 0-1`;
  await context.route('https://api.chess.com/pub/player/tester/games/2026/11', (r) =>
    r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { games: [{ rules: 'chess', time_class: 'rapid', pgn, end_time: Date.UTC(2026, 10, 5) / 1000 }] } }));

  await page.goto('#/settings');
  await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(firstVersionBackup()) });
  await page.getByRole('button', { name: 'Replace history' }).click();
  await expect(page.getByText('Review your loss to Dee')).toBeVisible();
  await page.goto('#/games');
  await page.getByRole('button', { name: 'Add missing details for one month' }).click();
  await expect(page.getByText('Added clock times and openings to 1 game.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add missing details' })).toBeHidden();

  await page.getByRole('link', { name: 'Dee' }).click();
  await expect(page.getByText('Opening: Italian Game.')).toBeVisible();
  const play = async (san: string) => {
    await page.getByLabel('Or type a move').fill(san);
    await page.getByRole('button', { name: 'Play move' }).click();
  };
  await play('Nxf7');
  await expect(page.getByText('Nxf7 is right. Your opponent replies Qe7. Find the next move.')).toBeVisible();
  await play('Nxh8');
  await expect(page.getByText('You found 2 moves in a row.')).toBeVisible();
  await expect(page.getByText('You spent 3 seconds on this move, with 9:30 on your clock. That was a quick decision')).toBeVisible();
  await page.getByRole('button', { name: 'Finish review' }).click();

  await page.goto('#/progress');
  await expect(page.getByRole('heading', { name: 'Openings' })).toBeVisible();
  await expect(page.getByText("Openings with fewer than 3 games aren't listed (1).")).toBeVisible();
  // The only attempt passed, so the week shows 100%.
  await expect(page.getByRole('img', { name: /Puzzles solved on the first try.*Latest value: 100%/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('a wrong follow-up counts as a miss', async ({ page }) => {
  await page.goto('#/settings');
  await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(firstVersionBackup()) });
  await page.getByRole('button', { name: 'Replace history' }).click();
  await expect(page.getByText('Review your loss to Dee')).toBeVisible();
  await page.goto('#/practice');
  const play = async (san: string) => {
    await page.getByLabel('Or type a move').fill(san);
    await page.getByRole('button', { name: 'Play move' }).click();
  };
  await play('Nxf7');
  await expect(page.getByText('Find the next move.')).toBeVisible();
  await play('a3');
  await expect(page.getByText("a3 isn't the move.")).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Try again' }).click();
  await play('Nxh8');
  await expect(page.getByText('Nxh8 works.')).toBeVisible();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('Today you solved 0 of 1 on the first try.')).toBeVisible();
});

test('open, import, and analyze without a connection', async ({ page, context }) => {
  await page.goto('#/settings');
  await expect(page.getByText('The app is ready to use without a connection.')).toBeVisible({ timeout: 20_000 });
  await context.route('https://api.chess.com/**', (r) => r.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.reload();
  await page.goto('#/games');
  await page.getByText('Import a PGN file').click();
  await page.getByLabel(/Paste one or more games/).fill('1. f3 e5 2. g4 Qh4# 0-1');
  await page.getByRole('button', { name: 'Import pasted games' }).click();
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await expect(page.getByRole('cell', { name: /key mistake/ })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Chess.com username').fill('Tester');
  await page.getByRole('button', { name: 'Import my games' }).click();
  await expect(page.getByRole('alert')).toContainText('Check your connection');
  await page.goto('./engine/LICENSE.txt');
  await expect(page.getByText('GNU GENERAL PUBLIC LICENSE').first()).toBeVisible();
});
