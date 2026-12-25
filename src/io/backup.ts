import { z } from 'zod';
import { replay } from '../core/analyze';
import { chessComUrl } from '../core/pgn';
import { attemptId } from '../core/schedule';
import { lineToSan } from '../core/tactics';
import { reclassify } from '../core/themes';
import type { Data } from './db';

const color = z.enum(['w', 'b']);
const timeClass = z.enum(['bullet', 'blitz', 'rapid', 'daily', 'unknown']);
const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const time = z.number().min(0).max(8e15);
const percent = z.number().min(0).max(100);

const schema = z.object({
  format: z.literal('chess-coach-backup'),
  version: z.literal(1),
  games: z.array(z.object({
    id: z.string().min(1),
    fingerprint: z.string(),
    source: z.enum(['chesscom', 'pgn']),
    url: z.string().refine((u) => chessComUrl(u) === u).optional(),
    white: z.string(),
    black: z.string(),
    playerColor: color,
    playerRating: z.number().optional(),
    opponentRating: z.number().optional(),
    result: z.enum(['win', 'loss', 'draw']),
    timeClass,
    endTime: time,
    initialFen: z.string(),
    moves: z.array(z.string()).min(1),
    clocks: z.array(z.number().min(0).nullable()).optional(),
    timeControl: z.string().optional(),
    opening: z.string().optional(),
    reviewedAt: time.optional(),
  })),
  analyses: z.array(z.object({
    gameId: z.string(),
    status: z.enum(['partial', 'done', 'error']),
    evals: z.array(z.object({
      cp: z.number().optional(),
      mate: z.number().optional(),
      final: z.enum(['w', 'b', 'draw']).optional(),
      best: uci.optional(),
    })),
    accuracy: percent.nullable(),
    mistakes: z.array(z.object({
      id: z.string(),
      gameId: z.string(),
      ply: z.number().int().min(0),
      fen: z.string(),
      color,
      played: uci,
      best: uci,
      bestLine: z.array(uci).min(1),
      replyLine: z.array(uci),
      winBefore: percent,
      winAfter: percent,
      theme: z.enum(['allowed-mate', 'missed-mate', 'hanging-piece', 'missed-capture', 'allowed-fork', 'missed-fork', 'allowed-discovery', 'missed-discovery', 'allowed-skewer', 'missed-skewer', 'allowed-pin', 'missed-pin', 'allowed-trap', 'missed-trap', 'other']),
      phase: z.enum(['opening', 'middlegame', 'endgame']),
    })),
    error: z.string().optional(),
  })),
  puzzles: z.array(z.object({ id: z.string(), stage: z.number().int().min(0).max(4), due: day })),
  attempts: z.array(z.object({ id: z.string(), puzzleId: z.string(), day, at: time, passed: z.boolean() })),
  settings: z.object({
    username: z.string().regex(/^[A-Za-z0-9_-]{0,30}$/),
    timeClasses: z.array(timeClass),
    depth: z.enum(['standard', 'deep']),
    paused: z.boolean(),
    lastBackupAt: time.optional(),
    firstImportAt: time.optional(),
  }),
  months: z.record(z.string(), z.record(z.string(), z.boolean())),
});

export class BackupError extends Error {}

export function createBackup(data: Data, now: number): string {
  const { games, analyses, puzzles, attempts, settings, months } = data;
  return JSON.stringify({
    format: 'chess-coach-backup',
    version: 1,
    exportedAt: new Date(now).toISOString(),
    games, analyses, puzzles, attempts, settings, months,
  });
}

/** Reads a backup and checks that every record is usable before anything is replaced. */
export function readBackup(text: string): Data {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not a Chess coach backup.');
  }
  if ((json as { format?: unknown } | null)?.format !== 'chess-coach-backup') {
    throw new BackupError('This file is not a Chess coach backup.');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.');
    throw new BackupError(`This backup is damaged or from a different version${where ? ` (at ${where})` : ''}.`);
  }
  const { format: _f, version: _v, ...data } = parsed.data;
  try {
    check(data);
  } catch (e) {
    throw new BackupError(`This backup is damaged. ${(e as Error).message}`);
  }
  // A backup from an earlier version can hold mistakes that newer rules recognize.
  return { ...data, analyses: data.analyses.map((a) => ({ ...a, mistakes: a.mistakes.map(reclassify) })) };
}

function check(data: Data) {
  const replays = new Map(data.games.map((g) => [g.id, { game: g, ...replay(g) }]));
  const mistakes = new Set<string>();
  for (const a of data.analyses) {
    const r = replays.get(a.gameId);
    if (!r) throw new Error('An analysis has no matching game.');
    const n = a.evals.length;
    if (a.status === 'done' ? n !== r.fens.length : n > r.fens.length) {
      throw new Error('An analysis does not match its game.');
    }
    for (const m of a.mistakes) {
      const legal =
        m.gameId === a.gameId &&
        m.id === `${a.gameId}#${m.ply}` &&
        m.color === r.game.playerColor &&
        r.fens[m.ply] === m.fen &&
        r.uci[m.ply] === m.played &&
        m.bestLine[0] === m.best &&
        lineToSan(m.fen, m.bestLine).length === m.bestLine.length &&
        lineToSan(r.fens[m.ply + 1], m.replyLine).length === m.replyLine.length;
      if (!legal) throw new Error('A key mistake does not match its game.');
      mistakes.add(m.id);
    }
  }
  if (data.puzzles.some((p) => !mistakes.has(p.id))) throw new Error('A puzzle has no matching mistake.');
  if (data.attempts.some((a) => !mistakes.has(a.puzzleId) || a.id !== attemptId(a.puzzleId, a.day))) {
    throw new Error('A practice result has no matching puzzle.');
  }
}
