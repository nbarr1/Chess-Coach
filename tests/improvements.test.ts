import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { formatClock, moveTime, paceOf } from '../src/core/clock';
import { puzzleSteps } from '../src/core/followup';
import { openingOf } from '../src/core/openings';
import { assignSide, parsePgn } from '../src/core/pgn';
import { openingRows, paceRows } from '../src/core/stats';
import { findTactic, lineToSan } from '../src/core/tactics';
import { classify, explain, reclassify } from '../src/core/themes';
import type { Analysis, Game, Mistake } from '../src/core/types';

/** Checks that the test's own line is legal, and then looks for a tactic. */
function tactic(fen: string, ...line: string[]) {
  expect(lineToSan(fen, line)).toHaveLength(line.length);
  return findTactic(fen, line);
}

describe('new mistake types', () => {
  it('recognizes a skewer', () => {
    expect(tactic('7r/8/5k2/8/8/8/3B4/6K1 w - - 0 1', 'd2c3', 'f6f7', 'c3h8', 'f7e6'))
      .toEqual({ kind: 'skewer', front: 'f6', back: 'h8' });
  });
  it('recognizes a pin that wins the pinned piece', () => {
    // The rook pins the knight to the king, and a pawn then attacks it.
    expect(tactic('4k3/8/8/4n3/8/3P4/8/R5K1 w - - 0 1', 'a1e1', 'e8d7', 'e1e5', 'd7d6'))
      .toEqual({ kind: 'pin', front: 'e5', back: 'e8' });
  });
  it('recognizes a discovered attack', () => {
    // The bishop leaves the d-file with check, so the rook wins the queen.
    expect(tactic('3q2k1/5ppp/8/8/8/3B4/8/3R2K1 w - - 0 1', 'd3h7', 'g8h7', 'd1d8', 'g7g6'))
      .toEqual({ kind: 'discovery', attacker: 'd1', target: 'd8' });
  });
  it('recognizes a trapped piece', () => {
    // The g-pawn attacks the knight, and White covers f3, f5, and g2.
    expect(tactic('6k1/5p1p/6p1/8/2B1P2n/7P/5PPK/3Q4 w - - 0 1', 'g2g3', 'g8g7', 'g3h4', 'g7f6'))
      .toEqual({ kind: 'trap', target: 'h4' });
    // Without the queen, the knight escapes to f3.
    expect(tactic('6k1/5p1p/6p1/8/2B1P2n/7P/5PPK/8 w - - 0 1', 'g2g3', 'g8g7', 'g3h4', 'g7f6')).toBeNull();
  });
  it('does not call an existing pin a new one', () => {
    expect(tactic('4k3/8/8/4n3/8/3P4/4R3/6K1 w - - 0 1', 'e2e1', 'e8d7', 'e1e5', 'd7d6')).toBeNull();
  });
  it('claims nothing when the line wins no material', () => {
    expect(tactic('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5', 'e8d7', 'e1e2', 'd7d6')).toBeNull();
  });
  const pin = {
    id: 'g#2', gameId: 'g', ply: 2, color: 'w', phase: 'endgame', winBefore: 90, winAfter: 50, theme: 'other',
    fen: '4k3/8/8/4n3/8/3P4/8/R5K1 w - - 0 1', played: 'g1h1', best: 'a1e1',
    bestLine: ['a1e1', 'e8d7', 'e1e5', 'd7d6'], replyLine: ['e5d3'],
  } as Mistake;
  it('updates a stored mistake, and explains it', () => {
    const updated = reclassify(pin);
    expect(updated.theme).toBe('missed-pin');
    expect(explain(updated)).toBe('Re1 pins the knight on e5 to the king on e8 and wins material.');
    expect(reclassify({ ...pin, theme: 'hanging-piece' }).theme).toBe('hanging-piece');
    expect(classify({ ...pin, before: { cp: 500 }, after: { cp: 0 } })).toBe('missed-pin');
  });
});

describe('clock times', () => {
  const pgn = `[White "Me"]
[Black "You"]
[TimeControl "180+2"]
[Result "1-0"]
[ECOUrl "https://www.chess.com/openings/Kings-Pawn-Opening-1...e5"]

1. e4 {[%clk 0:03:00.5]} 1... e5 {[%clk 0:02:58]} 2. Nf3 {[%clk 0:02:32.5]} 2... Nc6 {[%clk 0:02:50]} 3. Bc4 {no clock} 1-0`;
  const game = assignSide(parsePgn(pgn, 0), 'w');
  it('reads them and works out the time spent', () => {
    expect(game.clocks).toEqual([180.5, 178, 152.5, 170, null]);
    expect(moveTime(game, 0)).toEqual({ left: 180, spent: 1.5 });
    expect(moveTime(game, 2)).toEqual({ left: 180.5, spent: 30 });
    expect(moveTime(game, 4)).toBeNull();
    expect(game.opening).toBe("King's Pawn Opening");
  });
  it('marks a source with no clock times, and ignores correspondence games', () => {
    expect(parsePgn('1. e4 e5 1-0', 0).clocks).toEqual([]);
    expect(moveTime({ timeControl: '1/86400', clocks: [80000] }, 0)).toBeNull();
  });
  it('sorts moves by clock use', () => {
    const at = (left: number, spent: number) => paceOf({ timeControl: '600', clocks: [left, null, left - spent] }, 2);
    expect(at(300, 6)).toBe('quick');
    expect(at(300, 7)).toBe('steady');
    expect(at(59, 1)).toBe('low');
    expect(formatClock(61.9)).toBe('1:01');
    expect(formatClock(3725)).toBe('1:02:05');
  });
  it('counts moves after move 10 by clock use', () => {
    const moves = 'Nf3 Nf6 Ng1 Ng8 '.repeat(7).trim().split(' ').slice(0, 26);
    const long: Game = { ...game, moves, timeControl: '600', clocks: moves.map((_, i) => 600 - i * 10) };
    const a = { status: 'done', accuracy: 80, mistakes: [{ ply: 22 }, { ply: 2 }] } as unknown as Analysis;
    const { games, rows } = paceRows([{ game: long, accuracy: 80, mistakes: 2 }], new Map([[long.id, a]]));
    expect(games).toBe(1);
    expect(rows).toEqual([
      { pace: 'low', moves: 0, mistakes: 0 }, { pace: 'quick', moves: 0, mistakes: 0 }, { pace: 'steady', moves: 3, mistakes: 1 },
    ]);
  });
});

describe('openings', () => {
  it('names the opening without its variation', () => {
    const name = (slug: string) => openingOf({ ECOUrl: `https://www.chess.com/openings/${slug}` });
    expect(name('Sicilian-Defense-Open-Najdorf-Variation-6.Be3')).toBe('Sicilian Defense');
    expect(name('Queens-Pawn-Opening-Accelerated-London-System')).toBe("Queen's Pawn Opening");
    expect(name('Caro-Kann-Defense-Advance-Variation')).toBe('Caro-Kann Defense');
    expect(name('Italian-Game-Two-Knights-Defense')).toBe('Italian Game');
    expect(name('Undefined')).toBeUndefined();
    expect(openingOf({ Opening: 'French Defense: Exchange Variation' })).toBe('French Defense');
    expect(openingOf({ Opening: '?' })).toBeUndefined();
  });
  it('groups results by opening and side', () => {
    const base = { ...assignSide(parsePgn('1. e4 e5 1-0', 0), 'w'), opening: 'Italian Game' };
    const games = [base, { ...base, id: 'b', result: 'loss' as const }, { ...base, id: 'c', playerColor: 'b' as const }, { ...base, id: 'd', opening: undefined }];
    const a = { status: 'done', accuracy: 70, mistakes: [{ phase: 'opening' }, { phase: 'endgame' }] } as unknown as Analysis;
    expect(openingRows(games, new Map([['b', a]]))).toMatchObject([
      { color: 'w', games: 2, wins: 1, losses: 1, accuracy: 70, analyzed: 1, earlyMistakes: 1 },
      { color: 'b', games: 1, accuracy: null },
    ]);
  });
});

describe('puzzle follow-ups', () => {
  const steps = (fen: string, bestLine: string[]) => {
    expect(lineToSan(fen, bestLine)).toHaveLength(bestLine.length);
    return puzzleSteps({ fen, best: bestLine[0], bestLine });
  };
  it('continues through captures and stops at a quiet move', () => {
    const s = steps('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', ['b5c7', 'e8d7', 'c7a8', 'd7c8', 'e1e2']);
    expect(s.map((x) => x.best)).toEqual(['b5c7', 'c7a8']);
    expect(s[1].reply).toBe('e8d7');
    expect(new Chess(s[1].fen).turn()).toBe('w');
  });
  it('asks for one move when the follow-up is quiet or missing', () => {
    const start = new Chess().fen();
    expect(steps(start, ['e2e4', 'e7e5', 'g1f3'])).toHaveLength(1);
    expect(steps(start, ['e2e4'])).toHaveLength(1);
  });
});
