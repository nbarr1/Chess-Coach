import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { Color, Phase } from './types';

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};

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

export type Tactic =
  | { kind: 'discovery'; attacker: Square; target: Square }
  | { kind: 'skewer' | 'pin'; front: Square; back: Square }
  | { kind: 'trap'; target: Square };

const DIRECTIONS: Partial<Record<PieceSymbol, number[][]>> = {
  r: [[0, 1], [0, -1], [1, 0], [-1, 0]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
DIRECTIONS.q = [...DIRECTIONS.r!, ...DIRECTIONS.b!];

type Piece = { square: Square; type: PieceSymbol; color: Color };

/** The first two pieces on each line that a bishop, rook, or queen controls. */
function rays(chess: Chess, from: Square): Piece[][] {
  const piece = chess.get(from);
  const directions = (piece && DIRECTIONS[piece.type]) ?? [];
  return directions.map(([dx, dy]) => {
    const found: Piece[] = [];
    let x = from.charCodeAt(0) + dx;
    let y = Number(from[1]) + dy;
    while (x >= 97 && x <= 104 && y >= 1 && y <= 8 && found.length < 2) {
      const square = (String.fromCharCode(x) + y) as Square;
      const p = chess.get(square);
      if (p) found.push({ square, type: p.type, color: p.color });
      x += dx;
      y += dy;
    }
    return found;
  });
}

const isUndefended = (chess: Chess, p: Piece) => chess.attackers(p.square, p.color).length === 0;

/** True when a piece loses material wherever it goes, and also if it stays. */
function isTrapped(chess: Chess, target: Piece): boolean {
  if (chess.inCheck()) return false;
  const fields = chess.fen().split(' ');
  fields[1] = other(target.color);
  fields[3] = '-';
  if (captureGain(new Chess(fields.join(' ')), target.square) < 2) return false;
  return chess.moves({ square: target.square, verbose: true }).every((m) => {
    chess.move(m);
    const loss = captureGain(chess, m.to) - (m.captured ? VALUE[m.captured] : 0);
    chess.undo();
    return loss >= 2;
  });
}

/**
 * Finds a discovered attack, skewer, pin, or trapped piece that starts with the
 * first move of a line. Each one counts only when the line goes on to take the
 * piece involved and comes out at least two points ahead.
 */
export function findTactic(fen: string, line: string[]): Tactic | null {
  if (line.length < 3) return null;
  const chess = new Chess(fen);
  const side = chess.turn();
  const start = material(chess, side);
  const moverBefore = chess.get(line[0].slice(0, 2) as Square);
  const slidersBefore = new Map(
    chess.board().flat()
      .filter((p) => p && p.color === side && DIRECTIONS[p.type] && p.square !== line[0].slice(0, 2))
      .map((p) => [p!.square, rays(chess, p!.square).map((r) => r[0]?.square)]),
  );
  const attackedBefore = new Set(
    chess.board().flat().filter((p) => p && p.color !== side && chess.isAttacked(p.square, side)).map((p) => p!.square),
  );
  const linedUp = new Set(rays(chess, line[0].slice(0, 2) as Square).map((r) => r.map((p) => p.square).join()));
  const move = chess.move(uciToMove(line[0]));
  if (!moverBefore || (move.captured && VALUE[move.captured] >= 3)) return null;
  const position = new Chess(chess.fen());

  // Follow the line, noting what each side's captures take and with which piece.
  const taken: { from: Square; origin: Square; victim: Square }[] = [];
  const cameFrom = new Map<Square, Square>();
  let won = false;
  for (const [i, uci] of line.slice(1, 6).entries()) {
    let m: Move;
    try {
      m = chess.move(uciToMove(uci));
    } catch {
      break;
    }
    const origin = cameFrom.get(m.from) ?? m.from;
    if (m.color === side && m.captured) {
      taken.push({ from: m.from, origin, victim: cameFrom.get(m.to) ?? m.to });
    }
    cameFrom.delete(m.from);
    cameFrom.set(m.to, origin);
    // Count material only after the opponent has had a chance to recapture.
    if (i % 2 === 0 && i > 0 && material(chess, side) - start >= 2) won = true;
    if (i === 1 && line.length === 3 && material(chess, side) - start - captureGain(chess, m.to) >= 2) won = true;
  }
  if (!won) return null;
  const takes = (victim: Square, by?: Square) =>
    taken.some((t) => t.victim === victim && (!by || t.origin === by));

  for (const [square, before] of slidersBefore) {
    const type = position.get(square)!.type;
    for (const [target] of rays(position, square)) {
      if (!target || target.color === side || before.includes(target.square)) continue;
      const worthwhile = target.type === 'k' || VALUE[target.type] > VALUE[type] || isUndefended(position, target);
      if (!worthwhile || target.type === 'p') continue;
      if (target.type === 'k' ? taken.some((t) => t.origin === move.to) : takes(target.square, square)) {
        return { kind: 'discovery', attacker: square, target: target.square };
      }
    }
  }

  if (captureGain(new Chess(position.fen()), move.to) > 0) return null;
  for (const [front, back] of rays(position, move.to)) {
    if (!front || !back || front.color === side || back.color === side) continue;
    if (front.type === 'p' || back.type === 'p') continue;
    if (linedUp.has(`${front.square},${back.square}`)) continue;
    if (VALUE[front.type] > VALUE[back.type] && takes(back.square, move.to)) {
      return { kind: 'skewer', front: front.square, back: back.square };
    }
    if (VALUE[back.type] > VALUE[front.type] && takes(front.square)) {
      return { kind: 'pin', front: front.square, back: back.square };
    }
  }

  for (const p of position.board().flat()) {
    if (!p || p.color === side || p.type === 'p' || p.type === 'k' || attackedBefore.has(p.square)) continue;
    if (position.attackers(p.square, side).includes(move.to) && takes(p.square) && isTrapped(position, p)) {
      return { kind: 'trap', target: p.square };
    }
  }
  return null;
}

/** Names the piece on a square, such as "knight on e5". */
export function pieceOn(fen: string, square: Square): string {
  const piece = new Chess(fen).get(square);
  return `${piece ? PIECE_NAME[piece.type] : 'piece'} on ${square}`;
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
