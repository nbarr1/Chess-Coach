import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { Color, Phase } from './types';

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function uciToMove(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

export const toUci = (m: Move) => m.from + m.to + (m.promotion ?? '');

/** Converts a UCI line to SAN, stopping at the first illegal move. */
export function lineToSan(fen: string, line: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of line) {
    try {
      out.push(chess.move(uciToMove(uci)).san);
    } catch {
      break;
    }
  }
  return out;
}

/** The most material the side to move can win by capturing on one square. */
function captureGain(chess: Chess, square: Square): number {
  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.to === square && m.captured)
    .sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  const least = captures[0];
  if (!least) return 0;
  chess.move(least);
  const gain = VALUE[least.captured!] - captureGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** Material won by one capture after the best recaptures on that square. */
export function exchangeGain(fen: string, uci: string): number {
  const chess = new Chess(fen);
  const move = chess.move(uciToMove(uci));
  if (!move.captured) return 0;
  return VALUE[move.captured] - captureGain(chess, move.to);
}

export function capturedPiece(fen: string, uci: string): PieceSymbol | undefined {
  return new Chess(fen).move(uciToMove(uci)).captured;
}

export function capturedValue(fen: string, uci: string): number {
  const piece = capturedPiece(fen, uci);
  return piece ? VALUE[piece] : 0;
}

function material(chess: Chess, color: Color): number {
  let sum = 0;
  for (const p of chess.board().flat()) {
    if (p && p.type !== 'k') sum += p.color === color ? VALUE[p.type] : -VALUE[p.type];
  }
  return sum;
}

/** The squares a move forks, or an empty list when the line wins no material from a fork. */
export function forkTargets(fen: string, line: string[]): Square[] {
  if (line.length < 3) return [];
  const chess = new Chess(fen);
  const side = chess.turn();
  const start = material(chess, side);
  const move = chess.move(uciToMove(line[0]));
  if (move.captured && VALUE[move.captured] >= 3) return [];
  const forker = chess.get(move.to)!;
  const targets = chess
    .board()
    .flat()
    .filter((p) => p && p.color !== side && p.type !== 'p')
    .filter((p) => chess.attackers(p!.square, side).includes(move.to))
    .filter(
      (p) =>
        p!.type === 'k' ||
        VALUE[p!.type] > VALUE[forker.type] ||
        chess.attackers(p!.square, other(side)).length === 0,
    )
    .map((p) => p!.square);
  if (targets.length < 2 || captureGain(chess, move.to) > 0) return [];

  let takesTarget = false;
  for (const [i, uci] of line.slice(1, 4).entries()) {
    const m = uciToMove(uci);
    if (i === 1 && m.from === move.to && targets.includes(m.to as Square)) takesTarget = true;
    try {
      chess.move(m);
    } catch {
      return [];
    }
  }
  return takesTarget && material(chess, side) - start >= 2 ? targets : [];
}

export function phaseOf(fen: string): Phase {
  const chess = new Chess(fen);
  const pieces = { w: 0, b: 0 };
  for (const p of chess.board().flat()) {
    if (p && p.type !== 'p' && p.type !== 'k') pieces[p.color] += VALUE[p.type];
  }
  if (pieces.w <= 13 && pieces.b <= 13) return 'endgame';
  return chess.moveNumber() <= 10 ? 'opening' : 'middlegame';
}
