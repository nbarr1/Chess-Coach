import type { Attempt, Puzzle } from './types';

export const INTERVALS = [3, 7, 16, 35, 90];

export function dayOf(time: number | Date): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  // Noon avoids landing on the wrong day when clocks change.
  return dayOf(new Date(y, m - 1, d + n, 12));
}

export const attemptId = (puzzleId: string, day: string) => `${puzzleId}@${day}`;

/** Records the first result of the day. Returns null when that day already has one. */
export function recordAttempt(
  puzzle: Puzzle,
  attempts: Attempt[],
  passed: boolean,
  now: number,
): { puzzle: Puzzle; attempt: Attempt } | null {
  const day = dayOf(now);
  const id = attemptId(puzzle.id, day);
  if (attempts.some((a) => a.id === id)) return null;
  const stage = Math.min(puzzle.stage, INTERVALS.length - 1);
  return {
    attempt: { id, puzzleId: puzzle.id, day, at: now, passed },
    puzzle: passed
      ? { ...puzzle, stage: Math.min(stage + 1, INTERVALS.length - 1), due: addDays(day, INTERVALS[stage]) }
      : { ...puzzle, stage: 0, due: addDays(day, 1) },
  };
}
