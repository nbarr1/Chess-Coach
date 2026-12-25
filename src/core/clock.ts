import type { Game } from './types';

/** How the player used the clock on one move. */
export type Pace = 'low' | 'quick' | 'steady';

type Timed = Pick<Game, 'clocks' | 'timeControl'>;

/** Seconds spent on a move, and seconds left before it. Correspondence games return null. */
export function moveTime(game: Timed, ply: number): { spent: number; left: number } | null {
  const control = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(game.timeControl ?? '');
  const after = game.clocks?.[ply];
  if (!control || after === null || after === undefined) return null;
  const left = ply < 2 ? Number(control[1]) : game.clocks![ply - 2];
  if (left === null || left === undefined) return null;
  return { left, spent: Math.max(0, left + Number(control[2] ?? 0) - after) };
}

/**
 * Low on time: under 10% of the starting time, or under 20 seconds.
 * Quick: no more than 1% of the starting time, and at least 1 second.
 */
export function paceOf(game: Timed, ply: number): Pace | null {
  const t = moveTime(game, ply);
  if (!t) return null;
  const base = Number.parseInt(game.timeControl!, 10);
  if (t.left < Math.max(20, base * 0.1)) return 'low';
  return t.spent <= Math.max(1, base * 0.01) ? 'quick' : 'steady';
}

export function formatClock(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
