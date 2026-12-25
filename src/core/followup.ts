import { Chess } from 'chess.js';
import { uciToMove } from './tactics';
import type { Mistake } from './types';

export interface Step {
  /** The position in which the player moves. */
  fen: string;
  best: string;
  /** The opponent's move that led here. The first step has none. */
  reply?: string;
}

export const MAX_STEPS = 3;

/**
 * The moves a puzzle asks for. It continues past the first one only while the
 * player's next move is a capture, a check, or a promotion, because quiet
 * follow-ups usually have several good answers.
 */
export function puzzleSteps(m: Pick<Mistake, 'fen' | 'best' | 'bestLine'>): Step[] {
  const chess = new Chess(m.fen);
  const steps: Step[] = [{ fen: m.fen, best: m.best }];
  chess.move(uciToMove(m.best));
  for (let i = 1; steps.length < MAX_STEPS && i + 1 < m.bestLine.length; i += 2) {
    chess.move(uciToMove(m.bestLine[i]));
    const fen = chess.fen();
    const next = chess.move(uciToMove(m.bestLine[i + 1]));
    if (!next.captured && !next.promotion && !chess.inCheck()) break;
    steps.push({ fen, best: m.bestLine[i + 1], reply: m.bestLine[i] });
  }
  return steps;
}
