import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const game = (n: number, white: string, black: string, result: string, moves: string) =>
  `[Event "Live Chess"]\n[Date "2026.12.0${n}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[WhiteElo "1${n}00"]\n[BlackElo "1${n}10"]\n[TimeControl "600"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n${moves} ${result}`;
const FOOLS = game(1, 'Tester', 'Ann', '0-1', '1. f3 e5 2. g4 Qh4#');
const SCHOLARS = game(2, 'Ben', 'Tester', '1-0', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#');
const LONG = game(3, 'Tester', 'Cat', '1/2-1/2', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8 14. Ng3 g6 15. a4 c5');

/** Fails the test on page errors and on requests to any other site. */
test.beforeEach(async ({ page, context }) => {
  page.on('pageerror', (e) => { throw e; });
  await context.route(/^https?:\/\/(?!localhost)/, (r) => { throw new Error(`Unexpected request: ${r.request().url()}`); });
});

async function importPgn(page: Page, pgn: string) {
  await page.goto('#/games');
  await page.getByText('Import a PGN file').click();
  await page.getByLabel(/Paste one or more games/).fill(pgn);
  await page.getByRole('button', { name: 'Import pasted games' }).click();
}
const analyzed = (page: Page, opponent: string) =>
  expect(page.getByRole('row').filter({ hasText: opponent })).toContainText(/key mistake/i, { timeout: 90_000 });

async function move(page: Page, san: string) {
  await page.getByLabel('Or type a move').fill(san);
  await page.getByRole('button', { name: 'Play move' }).click();
}

test('import, analyze, review, practice, and see progress @phone', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Practice the positions you got wrong');
  await importPgn(page, `${FOOLS}\n\n${SCHOLARS}`);
  await page.getByRole('button', { name: 'Tester (White)' }).click();
  await expect(page.getByText('Imported 1 game.')).toBeVisible();
  await analyzed(page, 'Ann');
  await analyzed(page, 'Ben');

  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByText('Review your loss to Ben')).toBeVisible();
  await page.getByRole('link', { name: 'Review game' }).click();
  await expect(page.getByText('You played Nf6 here.')).toBeVisible();

  await move(page, 'Ke4');
  await expect(page.getByText("That move isn't legal here.")).toBeVisible();
  await move(page, 'Nf6');
  await expect(page.getByText("It's the move from your game.")).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  // Selecting squares works as well as typing. 3...g6 is a sound defense.
  await page.locator('[data-square="g7"]').click();
  await page.locator('[data-square="g6"]').click();
  await expect(page.getByText('g6 works.')).toBeVisible();
  await expect(page.getByText(/Nf6 let your opponent force checkmate, starting with Qxf7#/)).toBeVisible();
  while (await page.getByRole('button', { name: 'Next mistake' }).isVisible()) {
    await page.getByRole('button', { name: 'Next mistake' }).click();
    await page.getByRole('button', { name: 'Show answer' }).click();
  }
  await page.getByRole('button', { name: 'Finish review' }).click();
  await expect(page.getByText('Review finished')).toBeVisible();

  // The missed position is not due again today, so practice moves to the other game.
  await page.getByRole('link', { name: 'Practice' }).click();
  await expect(page.getByText('From your game against Ann')).toBeVisible();
  while (await page.getByRole('button', { name: 'Show answer' }).isVisible()) {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /Next puzzle|Finish/ }).click();
  }
  await expect(page.getByText('No puzzles are due')).toBeVisible();

  await page.getByRole('link', { name: 'Progress', exact: true }).click();
  await expect(page.getByText(/You have 2 analyzed games. Comparisons/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rapid rating' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Allowed checkmate/ })).toContainText('2');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('import from Chess.com, one month at a time', async ({ page, context }) => {
  const requests: string[] = [];
  let blocked = false;
  await context.route('https://api.chess.com/**', async (route) => {
    const url = route.request().url();
    requests.push(url.split('/pub/player/')[1]);
    const headers = { 'access-control-allow-origin': '*' };
    if (blocked) return route.fulfill({ status: 403, headers, body: 'too heavy' });
    if (url.endsWith('archives')) {
      return route.fulfill({ headers, json: { archives: ['2026/10', '2026/11'].map((m) => `https://api.chess.com/pub/player/tester/games/${m}`) } });
    }
    const pgn = url.endsWith('11') ? FOOLS : SCHOLARS;
    return route.fulfill({ headers, json: { games: [
      { rules: 'chess', time_class: 'rapid', pgn, end_time: 1_796_000_000, url: 'x' }, { rules: 'chess960', pgn: '' },
    ] } });
  });
  await page.goto('');
  await page.getByLabel('Chess.com username').fill('bad name!');
  await page.getByRole('button', { name: 'Import my games' }).click();
  await expect(page.getByText(/Enter a Chess.com username/)).toBeVisible();
  await page.getByLabel('Chess.com username').fill('Tester');
  await page.getByRole('button', { name: 'Import my games' }).click();
  await expect(page.getByText('Imported 1 game. Skipped 1 variant game.')).toBeVisible();
  await page.goto('#/games');
  await page.getByRole('button', { name: 'Import earlier month' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Ben' })).toBeVisible();
  await importPgn(page, FOOLS);
  await expect(page.getByText('These games are already imported.')).toBeVisible();
  expect(requests).toEqual(['tester/games/archives', 'tester/games/2026/11', 'tester/games/archives', 'tester/games/2026/10']);
  blocked = true;
  await page.getByRole('button', { name: 'Check for new games' }).click();
  await expect(page.getByRole('alert')).toContainText('limiting requests');
  expect(requests).toHaveLength(5);
});

test('resume after closing, share work between tabs, and discard work after an erase', async ({ page, context }) => {
  await page.goto('');
  await importPgn(page, LONG);
  await page.getByRole('button', { name: 'Tester (White)' }).click();
  const percent = async (p: Page) => Number(/(\d+)% done/.exec((await p.locator('.analysis').innerText().catch(() => '')) ?? '')?.[1] ?? -1);
  await expect.poll(() => percent(page), { timeout: 60_000 }).toBeGreaterThan(20);
  await page.reload();
  await expect.poll(() => percent(page), { timeout: 5_000 }).toBeGreaterThan(20);

  const second = await context.newPage();
  await second.goto('#/games');
  await expect(second.getByText('Analysis is running in another tab.')).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(second.getByText('Analysis is paused.')).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();

  await second.goto('#/settings');
  await second.getByRole('button', { name: 'Erase everything' }).click();
  await second.getByRole('alertdialog').getByRole('button', { name: 'Erase everything' }).click();
  await expect(second.getByRole('heading', { level: 1 })).toHaveText('Practice the positions you got wrong');
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByText('No games to show yet.')).toBeVisible();
});

test('save, reject, and restore a backup', async ({ page }) => {
  await page.goto('');
  await importPgn(page, FOOLS);
  await page.getByRole('button', { name: 'Tester (White)' }).click();
  await analyzed(page, 'Ann');
  await page.goto('#/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a backup' }).click()]);
  const text = readFileSync(await download.path(), 'utf8');
  const upload = (body: string) =>
    page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(body) });
  await upload(text.replace('"g4"', '"g9"'));
  await expect(page.getByRole('alert')).toContainText('Nothing was changed.');
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase everything' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Practice the positions you got wrong');
  await page.goto('#/settings');
  await upload(text);
  await page.getByRole('button', { name: 'Replace history' }).click();
  await expect(page.getByText('Review your loss to Ann')).toBeVisible();
});
