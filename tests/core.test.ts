import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { analyzeGame, type Search } from '../src/core/analyze';
import { assignSide, chessComUrl, parsePgn, parsePgnFile, timeClassOf } from '../src/core/pgn';
import { addDays, dayOf, recordAttempt } from '../src/core/schedule';
import { moveAccuracy, winChance } from '../src/core/scoring';
import { duePuzzles, findFocus, nextReview } from '../src/core/session';
import { practiceByWeek, trend } from '../src/core/stats';
import { exchangeGain, forkTargets, phaseOf } from '../src/core/tactics';
import { classify, explain } from '../src/core/themes';
import type { Analysis, Attempt, Game, Mistake, Puzzle } from '../src/core/types';

const START = new Chess().fen();
const NOW = new Date(2026, 11, 22, 10).getTime();

describe('scoring', () => {
  it('converts engine scores to winning chances', () => {
    expect(winChance({ cp: 0 }, 'w')).toBe(50);
    expect(winChance({ mate: 2 }, 'w')).toBe(100);
    expect(winChance({ mate: -2 }, 'w')).toBe(0);
    expect(winChance({ final: 'b' }, 'b')).toBe(100);
    expect(winChance({ final: 'draw' }, 'b')).toBe(50);
    expect(winChance({ cp: 150 }, 'w') + winChance({ cp: 150 }, 'b')).toBeCloseTo(100);
    expect(winChance({ cp: 100 }, 'w')).toBeCloseTo(59.1, 1);
  });
  it('scores move accuracy between 0 and 100', () => {
    expect(moveAccuracy(50, 50)).toBe(100);
    expect(moveAccuracy(50, 60)).toBe(100);
    expect(moveAccuracy(100, 0)).toBe(0);
    expect(moveAccuracy(60, 50)).toBeCloseTo(63.6, 0);
  });
});

describe('phases', () => {
  it('uses move number and remaining pieces', () => {
    expect(phaseOf(START)).toBe('opening');
    expect(phaseOf(START.replace('0 1', '0 11'))).toBe('middlegame');
    expect(phaseOf('4k3/8/8/8/8/8/4R3/4K3 w - - 0 5')).toBe('endgame');
  });
});

describe('themes', () => {
  const base = { color: 'w' as const, before: { cp: 0 }, after: { cp: -400 }, bestLine: ['e1d1'], replyLine: [] as string[] };
  it('recognizes allowed and missed checkmates', () => {
    expect(classify({ ...base, fen: START, played: 'g2g4', bestLine: ['e2e4'], after: { mate: -2 } })).toBe('allowed-mate');
    expect(classify({ ...base, fen: START, played: 'g2g4', bestLine: ['e2e4'], before: { mate: 2 } })).toBe('missed-mate');
  });
  it('recognizes a hanging piece but not an even trade', () => {
    // The white knight moves to a square attacked by the d-pawn.
    expect(classify({ ...base, fen: '4k3/8/3p4/8/8/3N4/8/4K3 w - - 0 1', played: 'd3e5', replyLine: ['d6e5'] })).toBe('hanging-piece');
    // White takes a knight, and Black takes the knight back.
    expect(classify({ ...base, fen: '4k3/8/3p4/4n3/8/3N4/8/4K3 w - - 0 1', played: 'd3e5', replyLine: ['d6e5'] })).toBe('other');
  });
  it('recognizes a missed free piece', () => {
    expect(classify({ ...base, fen: '4k3/8/8/4n3/8/3N4/8/4K3 w - - 0 1', played: 'e1d1', bestLine: ['d3e5'] })).toBe('missed-capture');
  });
  const forkFen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  it('recognizes allowed and missed forks', () => {
    const line = ['b5c7', 'e8d7', 'c7a8'];
    expect(forkTargets(forkFen, line).sort()).toEqual(['a8', 'e8']);
    expect(classify({ ...base, fen: forkFen, played: 'e1d1', bestLine: line })).toBe('missed-fork');
    expect(classify({ ...base, color: 'b', fen: 'r3k3/7p/8/1N6/8/8/8/4K3 b - - 0 1', played: 'h7h6', bestLine: ['e8d7'], replyLine: line, before: { cp: 0 }, after: { cp: 500 } })).toBe('allowed-fork');
  });
  it('does not claim a fork that wins nothing', () => {
    expect(classify({ ...base, fen: forkFen, played: 'e1d1', bestLine: ['b5c7', 'e8d7', 'c7b5'] })).toBe('other');
  });
  it('counts recaptures in an exchange', () => {
    expect(exchangeGain('4k3/8/3p4/4n3/8/3N4/8/4K3 w - - 0 1', 'd3e5')).toBe(0);
  });
  it('explains a mistake in words', () => {
    const m = { fen: '4k3/8/3p4/8/8/3N4/8/4K3 w - - 0 1', played: 'd3e5', best: 'd3f4', bestLine: ['d3f4'], replyLine: ['d6e5'], theme: 'hanging-piece' } as Mistake;
    expect(explain(m)).toBe('After Ne5, your opponent can win your knight on e5 with dxe5.');
  });
});

const PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.12.01"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]
[WhiteElo "1200"]
[BlackElo "1210"]
[TimeControl "600"]
[Link "https://www.chess.com/game/live/123"]

1. f3 {[%clk 0:09:59]
[Not "a tag"]} 1... e5 (1... d5 2. d4) 2. g4 $4 Qh4# 0-1`;

describe('PGN import', () => {
  it('reads comments, variations, ratings, and the result', () => {
    const g = assignSide(parsePgn(PGN, NOW), 'w');
    expect(g).toMatchObject({ id: 'https://www.chess.com/game/live/123', moves: ['f3', 'e5', 'g4', 'Qh4#'], playerRating: 1200, opponentRating: 1210, result: 'loss', timeClass: 'rapid' });
  });
  it('imports good games and reports a broken one', () => {
    const broken = PGN.replace('2. g4 $4', '2. Qxh8');
    const other = PGN.replace(/\[Link.*\n/, '').replace('Alice', 'Carol');
    const file = parsePgnFile(`\uFEFF${PGN}\r\n\r\n${broken}\n\n${other}`, NOW);
    expect(file.games.map((g) => g.white)).toEqual(['Alice', 'Carol']);
    expect(file.problems).toHaveLength(1);
    expect(file.problems[0]).toMatch(/^Game 2:/);
  });
  it('gives the same fingerprint with or without a link', () => {
    expect(parsePgn(PGN, NOW).fingerprint).toBe(parsePgn(PGN.replace(/\[Link.*\n/, ''), NOW).fingerprint);
  });
  it('rejects variants, empty games, and unfinished games', () => {
    expect(parsePgnFile(PGN.replace('[Date', '[Variant "Chess960"]\n[Date'), NOW).problems[0]).toMatch(/variant/);
    expect(parsePgnFile('hello', NOW).games).toHaveLength(0);
    expect(parsePgnFile('1. e4 e5 *', NOW).problems[0]).toMatch(/no result/);
  });
  it('accepts moves with no tags', () => {
    expect(parsePgnFile('1. e4 e5 1-0', NOW).games[0]).toMatchObject({ white: '?', timeClass: 'unknown', winner: 'w' });
  });
  it('classifies time controls and links', () => {
    expect(['60', '120+1', '180', '300+5', '600', '1/86400', '-', undefined].map(timeClassOf)).toEqual(['bullet', 'bullet', 'blitz', 'blitz', 'rapid', 'daily', 'unknown', 'unknown']);
    expect(chessComUrl('javascript:alert(1)')).toBeUndefined();
    expect(chessComUrl('https://www.chess.com/live/game/9')).toBe('https://www.chess.com/game/live/9');
  });
});

describe('game analysis', () => {
  const game = assignSide(parsePgn(PGN, NOW), 'w');
  const scripted: Search = async (fen) =>
    fen.includes(' b ') && fen.endsWith(' 0 2') ? { mate: -1, best: 'd8h4', pv: ['d8h4'] }
      : fen.includes(' w ') ? { cp: 0, best: 'e2e4', pv: ['e2e4'] } : { cp: 0, best: 'e7e5', pv: ['e7e5'] };

  it('keeps confirmed mistakes and scores the final position without a search', async () => {
    const seen: string[] = [];
    const a = await analyzeGame(game, (f, l) => (seen.push(f), scripted(f, l)), { limits: { movetime: 1 } });
    expect(a.evals).toHaveLength(5);
    expect(a.evals[4]).toEqual({ final: 'b' });
    expect(a.mistakes).toHaveLength(1);
    expect(a.mistakes[0]).toMatchObject({ ply: 2, theme: 'allowed-mate', winBefore: 50, winAfter: 0 });
    expect(seen).toHaveLength(6);
  });
  it('drops a mistake that the longer search does not confirm', async () => {
    const search: Search = async (fen, l) => (l.movetime === 3000 ? { cp: 0, best: 'a2a3', pv: ['a2a3'] } : scripted(fen, l));
    expect((await analyzeGame(game, search, { limits: { movetime: 1 } })).mistakes).toHaveLength(0);
  });
  it('resumes after the last finished position', async () => {
    let calls = 0;
    await analyzeGame(game, (f, l) => (calls++, scripted(f, l)), { limits: { movetime: 1 }, resume: [{ cp: 0 }, { cp: 0 }] });
    expect(calls).toBe(4);
  });
  it('keeps the five largest mistakes in game order', async () => {
    const moves = 'Nf3 Nf6 Ng1 Ng8 '.repeat(4).trim().split(' ');
    const long: Game = { ...game, moves: moves.slice(0, 15) };
    // White's chances alternate between good before each move and bad after it.
    const search: Search = async (fen) => ({ cp: fen.includes(' w ') ? 300 : -100 * Number(fen.split(' ')[5]), best: fen.includes(' w ') ? 'a2a3' : 'a7a6', pv: [] });
    const a = await analyzeGame(long, search, { limits: { movetime: 1 } });
    expect(a.mistakes.map((m) => m.ply)).toEqual([4, 6, 8, 10, 12]);
  });
});

describe('practice schedule', () => {
  it('moves through every interval and stays at 90 days', () => {
    let p: Puzzle = { id: 'x', stage: 0, due: '2026-12-22' };
    let now = NOW;
    const gaps = [];
    for (let i = 0; i < 6; i++) {
      p = recordAttempt(p, [], true, now)!.puzzle;
      gaps.push(Math.round((new Date(`${p.due}T12:00`).getTime() - new Date(`${dayOf(now)}T12:00`).getTime()) / 86_400_000));
      now = new Date(`${p.due}T12:00`).getTime();
    }
    expect(gaps).toEqual([3, 7, 16, 35, 90, 90]);
  });
  it('returns a missed puzzle the next day from the start', () => {
    expect(recordAttempt({ id: 'x', stage: 4, due: '' }, [], false, NOW)!.puzzle).toMatchObject({ stage: 0, due: '2026-12-23' });
  });
  it('counts only the first result of the day', () => {
    const p = { id: 'x', stage: 0, due: '2026-12-22' };
    const first = recordAttempt(p, [], false, NOW)!;
    expect(recordAttempt(first.puzzle, [first.attempt], true, NOW + 1000)).toBeNull();
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

const mk = (id: string, endTime: number, result: Game['result'], theme: Mistake['theme'], reviewedAt?: number) => {
  const game = { ...assignSide(parsePgn(PGN, NOW), 'w'), id, endTime, result, reviewedAt };
  const analysis = { gameId: id, status: 'done', evals: [], accuracy: 80, mistakes: [{ id: `${id}#1`, theme }] } as unknown as Analysis;
  return { game, analysis };
};

describe('session and statistics', () => {
  const set = [mk('a', 1, 'loss', 'other'), mk('b', 2, 'loss', 'missed-fork'), mk('c', 3, 'win', 'missed-fork'), mk('d', 4, 'loss', 'other', 1)];
  const games = set.map((s) => s.game);
  const analyses = new Map(set.map((s) => [s.game.id, s.analysis]));
  const mistakes = new Map(set.flatMap((s) => s.analysis.mistakes.map((m) => [m.id, m] as const)));

  it('offers the newest unreviewed loss, then another game', () => {
    expect(nextReview(games, analyses)?.id).toBe('b');
    expect(nextReview([games[2], games[3]], analyses)?.id).toBe('c');
    expect(nextReview([games[3]], analyses)).toBeNull();
  });
  it('finds the focus theme and puts its puzzles first', () => {
    expect(findFocus(games, analyses)).toEqual({ theme: 'missed-fork', count: 2, of: 4 });
    const puzzles = [...mistakes.keys()].map((id) => ({ id, stage: 0, due: id === 'd#1' ? '2027-01-01' : '2026-12-22' }));
    expect(duePuzzles(puzzles, mistakes, '2026-12-22', 'missed-fork').map((p) => p.id)).toEqual(['b#1', 'c#1', 'a#1']);
  });
  it('describes a trend only from 20 games', () => {
    expect(trend(Array(19).fill(1))).toBeNull();
    expect(trend([...Array(10).fill(70), ...Array(10).fill(80)])).toEqual({ latest: 80, previous: 70 });
  });
  it('groups practice by week', () => {
    const at = (day: string, passed: boolean) => ({ day, passed }) as Attempt;
    expect(practiceByWeek([at('2026-12-20', true), at('2026-12-21', false), at('2026-12-27', true)])).toEqual([
      { week: '2026-12-14', passed: 1, total: 1 }, { week: '2026-12-21', passed: 1, total: 2 },
    ]);
  });
});
