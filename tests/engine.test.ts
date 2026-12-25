import { createRequire } from 'node:module';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { analyzeGame, type Search } from '../src/core/analyze';
import { assignSide, parsePgn } from '../src/core/pgn';
import { explain } from '../src/core/themes';
import type { SearchResult } from '../src/core/types';
import { parseInfo } from '../src/io/engine';

// Checks the themes against the real engine's lines, at a fixed depth so results repeat.
interface NodeEngine { processCommand(c: string): void; terminate(): void }
let engine: NodeEngine;
let onLine = (_: string) => {};
beforeAll(async () => {
  const load = createRequire(import.meta.url)('stockfish');
  engine = await load('lite-single', (line: string) => onLine(line));
});
afterAll(() => engine.terminate());

const search: Search = (fen) =>
  new Promise((resolve) => {
    let last: SearchResult | null = null;
    onLine = (line) => {
      if (line.startsWith('info')) last = parseInfo(line, fen.split(' ')[1] === 'w') ?? last;
      if (line.startsWith('bestmove')) resolve(last!);
    };
    engine.processCommand(`position fen ${fen}`);
    engine.processCommand('go depth 11');
  });

const analyze = (moves: string, side: 'w' | 'b') =>
  analyzeGame(assignSide(parsePgn(`${moves} 1-0`, 0), side), search, { limits: { movetime: 1 } });

it.each([
  ['a hanging queen', '1. e4 e5 2. Nf3 d6 3. Bc4 Qg5 4. Nxg5', 'b', 5, 'hanging-piece', 'After Qg5, your opponent can win your queen on g5 with Nxg5.'],
  ['a fork', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 h6 5. Nxf7', 'b', 7, 'allowed-fork', 'h6 allowed Nxf7, which attacks d8 and h8 at the same time.'],
  ['a free piece', '1. e4 e5 2. Nf3 d6 3. Bc4 Qg5 4. O-O Qd8', 'w', 6, 'missed-capture', "Your opponent's queen on g5 was there to win with Nxg5."],
  ['a missed checkmate', '1. f3 e5 2. g4 Nc6 3. e4', 'b', 3, 'missed-mate', 'You had a forced checkmate, starting with Qh4#. Nc6 let it go.'],
  ['a discovered attack', '1. e4 e5 2. Nf3 Nf6 3. Nxe5 Nxe4 4. Qe2 Nf6 5. Nc6+', 'b', 7, 'allowed-discovery', 'Nf6 allowed Nc6+, which opens an attack from the queen on e2 on the king on e8 and wins material.'],
] as const)('recognizes %s', async (_, moves, side, ply, theme, text) => {
  const { mistakes } = await analyze(moves, side);
  const m = mistakes.find((x) => x.ply === ply);
  expect(m?.theme).toBe(theme);
  expect(explain(m!)).toBe(text);
}, 60_000);
