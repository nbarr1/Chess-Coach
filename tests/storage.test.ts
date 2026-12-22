import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeGame } from '../src/core/analyze';
import { assignSide, parsePgn } from '../src/core/pgn';
import { createBackup, readBackup } from '../src/io/backup';
import { Database, DEFAULT_SETTINGS } from '../src/io/db';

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
    expect(await db.addGames([game], 0)).toBe(1);
    expect(await db.addGames([{ ...game, id: 'https://www.chess.com/game/live/1' }, game], 0)).toBe(0);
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
    expect(await db.addGames([game], 0)).toBe(0);
    const { generation, ...d } = await db.load();
    expect(generation).toBe(1);
    expect(d).toEqual({ games: [], analyses: [], puzzles: [], attempts: [], settings: DEFAULT_SETTINGS, months: {} });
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
