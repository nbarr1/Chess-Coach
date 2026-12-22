import { afterEach, expect, it, vi } from 'vitest';
import { earlierMonth, fetchArchives, fetchMonth, monthIsComplete, monthsToCheck, validUsername } from '../src/io/chesscom';
import { parseInfo } from '../src/io/engine';

const reply = (status: number, body: unknown = {}) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

it('reads the list of months', async () => {
  reply(200, { archives: ['https://api.chess.com/pub/player/x/games/2026/12', 'https://api.chess.com/pub/player/x/games/2026/09'] });
  expect(await fetchArchives('X')).toEqual(['2026/09', '2026/12']);
});
it('explains each kind of failure', async () => {
  reply(404);
  await expect(fetchArchives('x')).rejects.toThrow(/no public player/);
  reply(403);
  await expect(fetchArchives('x')).rejects.toThrow(/limiting requests/);
  reply(429);
  await expect(fetchArchives('x')).rejects.toThrow(/limiting requests/);
  reply(500);
  await expect(fetchArchives('x')).rejects.toThrow(/500/);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError(); }));
  await expect(fetchArchives('x')).rejects.toThrow(/connection/);
});
it('imports standard games and counts the rest', async () => {
  const pgn = '[White "Me"]\n[Black "You"]\n[Result "1-0"]\n[Link "https://www.chess.com/game/live/1"]\n\n1. e4 e5 1-0';
  reply(200, { games: [
    { rules: 'chess', pgn, time_class: 'blitz', end_time: 1000 },
    { rules: 'chess960', pgn }, { rules: 'chess', pgn: '1. e9' },
  ] });
  const r = await fetchMonth('me', '2026/12');
  expect(r).toMatchObject({ variants: 1, unreadable: 1 });
  expect(r.games).toMatchObject([{ playerColor: 'w', result: 'win', timeClass: 'blitz', endTime: 1_000_000 }]);
});
it('chooses which months to request', () => {
  const list = ['2026/09', '2026/11', '2026/12'];
  expect(monthsToCheck(list, {})).toEqual(['2026/12']);
  expect(monthsToCheck(list, { '2026/11': false })).toEqual(['2026/12', '2026/11']);
  expect(monthsToCheck(list, { '2026/12': true })).toEqual([]);
  expect(earlierMonth(list, { '2026/12': false })).toBe('2026/11');
  expect(monthIsComplete('2026/12', Date.UTC(2026, 11, 31))).toBe(false);
  expect(monthIsComplete('2026/12', Date.UTC(2027, 0, 4))).toBe(true);
});
it('accepts only usernames that are safe in a URL', () => {
  expect(validUsername('good_name-1')).toBe(true);
  expect(validUsername('../x')).toBe(false);
});
it('converts engine scores to the point of view of White', () => {
  expect(parseInfo('info depth 3 score cp 25 nodes 1 pv e7e5 g1f3', false)).toEqual({ cp: -25, best: 'e7e5', pv: ['e7e5', 'g1f3'] });
  expect(parseInfo('info depth 3 score mate -2 pv e2e4', true)).toMatchObject({ mate: -2 });
  expect(parseInfo('info depth 3 score cp 25 lowerbound pv e2e4', true)).toBeNull();
});
