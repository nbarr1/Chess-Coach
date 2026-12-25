import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeGame } from '../src/core/analyze';
import { assignSide, parsePgn } from '../src/core/pgn';
import { createBackup, readBackup } from '../src/io/backup';
import type { Analysis } from '../src/core/types';
import { Database, DEFAULT_SETTINGS, needsDetails } from '../src/io/db';

const NOW = new Date(2026, 11, 22, 10).getTime();
const pgn = '[White "Me"]\n[Black "You"]\n[Date "2026.12.01"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
const game = assignSide(parsePgn(pgn, NOW), 'w');
const done = () => analyzeGame(game, async (fen) => fen.includes(' b ') && fen.endsWith(' 0 2')
  ? { mate: -1, best: 'd8h4', pv: ['d8h4'] }
  : fen.includes(' w ') ? { cp: 0, best: 'e2e4', pv: ['e2e4'] } : { cp: 0, best: 'e7e5', pv: ['e7e5'] }, { limits: { movetime: 1 } });

let db: Database;
let n = 0;
beforeEach(async () => { db = await Database.open(`t${n++}`); });

describe('storage', () => {
  it('stores a game once, whichever source it comes from', async () => {
    expect(await db.addGames([game], 0)).toEqual({ added: 1, updated: 0 });
    expect(await db.addGames([{ ...game, id: 'https://www.chess.com/game/live/1' }, game], 0)).toEqual({ added: 0, updated: 0 });
  });
  it('creates puzzles once and counts the first result of the day', async () => {
    await db.addGames([game], 0);
    const a = await done();
    await db.saveAnalysis(a, 0, NOW);
    const id = a.mistakes[0].id;
    expect(await db.attempt(id, false, NOW)).toBe(true);
    expect(await db.attempt(id, true, NOW)).toBe(false);
    await db.saveAnalysis(a, 0, NOW);
    const d = await db.load();
    expect(d.puzzles).toEqual([{ id, stage: 0, due: '2026-12-23' }]);
    expect(d.attempts).toHaveLength(1);
  });
  it('discards work that started before data was erased or restored', async () => {
    await db.addGames([game], 0);
    await db.replaceAll(null);
    expect(await db.saveAnalysis(await done(), 0, NOW)).toBe(false);
    expect(await db.addGames([game], 0)).toEqual({ added: 0, updated: 0 });
    const { generation, ...d } = await db.load();
    expect(generation).toBe(1);
    expect(d).toEqual({ games: [], analyses: [], puzzles: [], attempts: [], settings: DEFAULT_SETTINGS, months: {} });
  });
});

describe('data from the first version', () => {
  const { clocks: _c, timeControl: _t, opening: _o, ...rest } = game;
  const old = { ...rest, id: 'x', source: 'chesscom' as const, endTime: Date.UTC(2026, 10, 5), reviewedAt: 7 };
  const month = { username: 'me', month: '2026/11', complete: true };

  it('gains clock times and an opening, and keeps its review', async () => {
    await db.addGames([old], 0);
    const found = { ...old, reviewedAt: undefined, clocks: [60, 59, 58, 57], timeControl: '60', opening: 'Barnes Opening' };
    expect(await db.addGames([found], 0, month)).toEqual({ added: 0, updated: 1 });
    expect((await db.load()).games).toEqual([{ ...found, reviewedAt: 7 }]);
    expect(await db.addGames([found], 0, month)).toEqual({ added: 0, updated: 0 });
  });
  it('stops asking for a game that the month no longer lists', async () => {
    await db.addGames([old, { ...old, id: 'y', fingerprint: 'y', endTime: Date.UTC(2026, 9, 5) }], 0);
    expect((await db.load()).games.filter((g) => needsDetails(g, 'Me'))).toHaveLength(2);
    await db.addGames([], 0, month);
    expect((await db.load()).games.filter((g) => needsDetails(g, 'ME')).map((g) => g.id)).toEqual(['y']);
  });
  it('gets the current types of mistake when the app opens', async () => {
    const a: Analysis = { gameId: 'x', status: 'done', accuracy: 50, evals: [], mistakes: [{
      id: 'x#0', gameId: 'x', ply: 0, color: 'w', phase: 'endgame', winBefore: 90, winAfter: 50, theme: 'other',
      fen: '4k3/8/8/4n3/8/3P4/8/R5K1 w - - 0 1', played: 'g1h1', best: 'a1e1',
      bestLine: ['a1e1', 'e8d7', 'e1e5', 'd7d6'], replyLine: ['e5d3'],
    }] };
    const raw = await openDB('first-version', 1, { upgrade(d) {
      d.createObjectStore('games', { keyPath: 'id' });
      d.createObjectStore('analyses', { keyPath: 'gameId' });
      d.createObjectStore('puzzles', { keyPath: 'id' });
      d.createObjectStore('attempts', { keyPath: 'id' });
      d.createObjectStore('meta');
    } });
    await raw.put('analyses', a);
    raw.close();
    const data = await (await Database.open('first-version')).load();
    expect(data.analyses[0].mistakes[0].theme).toBe('missed-pin');
  });
});

describe('backup', () => {
  it('restores everything it saved', async () => {
    await db.addGames([game], 0, { username: 'me', month: '2026/12', complete: false });
    const a = await done();
    await db.saveAnalysis(a, 0, NOW);
    await db.attempt(a.mistakes[0].id, true, NOW);
    await db.updateSettings({ username: 'Me' });
    const { generation: _, ...before } = await db.load();
    const other = await Database.open(`t${n++}`);
    await other.replaceAll(readBackup(createBackup(before, NOW)));
    const { generation: __, ...after } = await other.load();
    expect(after).toEqual(before);
  });
  it('rejects files that are not usable', async () => {
    await db.addGames([game], 0);
    await db.saveAnalysis(await done(), 0, NOW);
    const text = createBackup(await db.load(), NOW);
    expect(() => readBackup('nope')).toThrow(/not a Chess coach backup/);
    expect(() => readBackup('null')).toThrow(/not a Chess coach backup/);
    expect(() => readBackup(text.replace('"version":1', '"version":2'))).toThrow(/different version/);
    expect(() => readBackup(text.replace('"g4"', '"g9"'))).toThrow(/damaged/);
    expect(() => readBackup(text.replace('"played":"g2g4"', '"played":"a2a4"'))).toThrow(/damaged/);
  });
});
