import { Chess } from 'chess.js';
import { isMateFor } from './scoring';
import { capturedPiece, capturedValue, exchangeGain, findTactic, forkTargets, other, PIECE_NAME, pieceOn, type Tactic, uciToMove } from './tactics';
import type { Color, Mistake, Score, Theme } from './types';

export const THEME_LABEL: Record<Theme, string> = {
  'allowed-mate': 'Allowed checkmate',
  'missed-mate': 'Missed checkmate',
  'hanging-piece': 'Left a piece hanging',
  'missed-capture': 'Missed a free piece',
  'allowed-fork': 'Allowed a fork',
  'missed-fork': 'Missed a fork',
  'allowed-discovery': 'Allowed a discovered attack',
  'missed-discovery': 'Missed a discovered attack',
  'allowed-skewer': 'Allowed a skewer',
  'missed-skewer': 'Missed a skewer',
  'allowed-pin': 'Allowed a pin',
  'missed-pin': 'Missed a pin',
  'allowed-trap': 'Let a piece get trapped',
  'missed-trap': 'Missed trapping a piece',
  other: 'Other',
};

interface ClassifyInput {
  fen: string;
  color: Color;
  played: string;
  before: Score;
  after: Score;
  /** The engine's line from the position before the move, in UCI. */
  bestLine: string[];
  /** The opponent's best line after the move, in UCI. */
  replyLine: string[];
}

const winsPiece = (fen: string, uci: string | undefined, alreadyWon = 0) =>
  uci !== undefined &&
  capturedValue(fen, uci) >= 3 &&
  exchangeGain(fen, uci) - alreadyWon >= 2;

export function classify(x: ClassifyInput): Theme {
  const after = new Chess(x.fen);
  after.move(uciToMove(x.played));
  const afterFen = after.fen();
  const foe = other(x.color);

  if (isMateFor(x.after, foe) && !isMateFor(x.before, foe)) return 'allowed-mate';
  if (isMateFor(x.before, x.color) && !isMateFor(x.after, x.color)) return 'missed-mate';
  if (winsPiece(afterFen, x.replyLine[0], capturedValue(x.fen, x.played))) return 'hanging-piece';
  if (winsPiece(x.fen, x.bestLine[0])) return 'missed-capture';
  if (forkTargets(afterFen, x.replyLine).length) return 'allowed-fork';
  if (forkTargets(x.fen, x.bestLine).length) return 'missed-fork';
  const allowed = findTactic(afterFen, x.replyLine);
  if (allowed) return `allowed-${allowed.kind}`;
  const missed = findTactic(x.fen, x.bestLine);
  if (missed) return `missed-${missed.kind}`;
  return 'other';
}

/**
 * Applies the current rules to a stored mistake that earlier rules labeled
 * "Other." The earlier rules run first, so other labels can't change.
 */
export function reclassify(m: Mistake): Mistake {
  if (m.theme !== 'other') return m;
  const after = new Chess(m.fen);
  after.move(uciToMove(m.played));
  const allowed = findTactic(after.fen(), m.replyLine);
  const missed = allowed ? null : findTactic(m.fen, m.bestLine);
  if (allowed) return { ...m, theme: `allowed-${allowed.kind}` };
  return missed ? { ...m, theme: `missed-${missed.kind}` } : m;
}

function describeTactic(fen: string, t: Tactic): string {
  switch (t.kind) {
    case 'discovery':
      return `opens an attack from the ${pieceOn(fen, t.attacker)} on the ${pieceOn(fen, t.target)}`;
    case 'skewer':
      return `attacks the ${pieceOn(fen, t.front)}, with the ${pieceOn(fen, t.back)} exposed behind it`;
    case 'pin':
      return `pins the ${pieceOn(fen, t.front)} to the ${pieceOn(fen, t.back)}`;
    case 'trap':
      return `traps the ${pieceOn(fen, t.target)}`;
  }
}

function describe(fen: string, uci: string): { piece: string; square: string } {
  const captured = capturedPiece(fen, uci);
  return { piece: captured ? PIECE_NAME[captured] : 'piece', square: uci.slice(2, 4) };
}

/** One or two sentences on what the move played gave up. */
export function explain(m: Mistake): string {
  const start = new Chess(m.fen);
  const playedMove = start.move(uciToMove(m.played));
  const played = playedMove.san;
  const best = new Chess(m.fen).move(uciToMove(m.best)).san;
  let reply = '';
  if (m.replyLine[0]) reply = new Chess(start.fen()).move(uciToMove(m.replyLine[0])).san;

  switch (m.theme) {
    case 'allowed-mate':
      return reply
        ? `${played} let your opponent force checkmate, starting with ${reply}.`
        : `${played} let your opponent force checkmate.`;
    case 'missed-mate':
      return `You had a forced checkmate, starting with ${best}. ${played} let it go.`;
    case 'hanging-piece': {
      const t = describe(start.fen(), m.replyLine[0]);
      return `After ${played}, your opponent can win your ${t.piece} on ${t.square} with ${reply}.`;
    }
    case 'missed-capture': {
      const t = describe(m.fen, m.best);
      return `Your opponent's ${t.piece} on ${t.square} was there to win with ${best}.`;
    }
    case 'allowed-fork':
      return `${played} allowed ${reply}, which attacks ${squares(forkTargets(start.fen(), m.replyLine))} at the same time.`;
    case 'missed-fork':
      return `${best} attacks ${squares(forkTargets(m.fen, m.bestLine))} at the same time and wins material.`;
    case 'allowed-discovery':
    case 'allowed-skewer':
    case 'allowed-pin':
    case 'allowed-trap': {
      const t = findTactic(start.fen(), m.replyLine);
      return `${played} allowed ${reply}, which ${t ? `${describeTactic(start.fen(), t)} and ` : ''}wins material.`;
    }
    case 'missed-discovery':
    case 'missed-skewer':
    case 'missed-pin':
    case 'missed-trap': {
      const t = findTactic(m.fen, m.bestLine);
      return `${best} ${t ? `${describeTactic(m.fen, t)} and ` : ''}wins material.`;
    }
    default:
      return reply
        ? `The engine prefers ${best}. After ${played}, the strongest reply is ${reply}. The rules in this app don't recognize a specific cause here.`
        : `The engine prefers ${best} to ${played}. The rules in this app don't recognize a specific cause here.`;
  }
}

const squares = (list: string[]) =>
  list.length < 3
    ? list.join(' and ')
    : `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}`;
