import type { Color, Score } from './types';

export const KEY_MISTAKE_LOSS = 15;
export const PUZZLE_PASS_LOSS = 5;
export const MAX_MISTAKES = 5;

/** Winning chance from 0 to 100, using the formula Lichess publishes. */
export function winChance(score: Score, color: Color): number {
  let white: number;
  if (score.final) white = score.final === 'draw' ? 50 : score.final === 'w' ? 100 : 0;
  else if (score.mate !== undefined) white = score.mate > 0 ? 100 : 0;
  else white = 100 / (1 + Math.exp(-0.00368208 * (score.cp ?? 0)));
  return color === 'w' ? white : 100 - white;
}

/** Accuracy of one move from 0 to 100, using the formula Lichess publishes. */
export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * (before - after)) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function isMateFor(score: Score, color: Color): boolean {
  if (score.final) return score.final === color;
  return score.mate !== undefined && score.mate > 0 === (color === 'w');
}
