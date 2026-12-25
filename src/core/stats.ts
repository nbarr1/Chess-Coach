import { type Pace, paceOf } from './clock';
import { mean } from './scoring';
import type { Analysis, Attempt, Color, Game, Phase, Theme, TimeClass } from './types';

export const TREND_GAMES = 20;

export interface GamePoint {
  game: Game;
  accuracy: number;
  mistakes: number;
}

export function analyzedGames(games: Game[], analyses: Map<string, Analysis>): GamePoint[] {
  return games
    .flatMap((game) => {
      const a = analyses.get(game.id);
      return a?.status === 'done' && a.accuracy !== null
        ? [{ game, accuracy: a.accuracy, mistakes: a.mistakes.length }]
        : [];
    })
    .sort((a, b) => a.game.endTime - b.game.endTime);
}

export interface Trend {
  latest: number;
  previous: number;
}

/** Compares the latest 10 values with the 10 before them. */
export function trend(values: number[]): Trend | null {
  if (values.length < TREND_GAMES) return null;
  return { latest: mean(values.slice(-10)), previous: mean(values.slice(-20, -10)) };
}

export function ratings(games: Game[]): Map<TimeClass, { at: number; rating: number }[]> {
  const out = new Map<TimeClass, { at: number; rating: number }[]>();
  for (const g of [...games].sort((a, b) => a.endTime - b.endTime)) {
    if (g.playerRating === undefined || g.timeClass === 'unknown') continue;
    out.set(g.timeClass, [...(out.get(g.timeClass) ?? []), { at: g.endTime, rating: g.playerRating }]);
  }
  return out;
}

/** First-attempt success by week. Each week starts on Monday. */
export function practiceByWeek(attempts: Attempt[]): { week: string; passed: number; total: number }[] {
  const weeks = new Map<string, { passed: number; total: number }>();
  for (const a of attempts) {
    const [y, m, d] = a.day.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    const week = date.toISOString().slice(0, 10);
    const w = weeks.get(week) ?? { passed: 0, total: 0 };
    weeks.set(week, { passed: w.passed + (a.passed ? 1 : 0), total: w.total + 1 });
  }
  return [...weeks].map(([week, w]) => ({ week, ...w })).sort((a, b) => a.week.localeCompare(b.week));
}

export function countMistakes(points: GamePoint[], analyses: Map<string, Analysis>) {
  const themes = new Map<Theme, number>();
  const phases = new Map<Phase, number>();
  for (const { game } of points) {
    for (const m of analyses.get(game.id)!.mistakes) {
      themes.set(m.theme, (themes.get(m.theme) ?? 0) + 1);
      phases.set(m.phase, (phases.get(m.phase) ?? 0) + 1);
    }
  }
  return { themes, phases };
}

export interface OpeningRow {
  opening: string;
  color: Color;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Averages cover analyzed games only, so they can be missing. */
  accuracy: number | null;
  analyzed: number;
  earlyMistakes: number;
}

/** Results for each opening and side, most played first. */
export function openingRows(games: Game[], analyses: Map<string, Analysis>): OpeningRow[] {
  const groups = new Map<string, Game[]>();
  for (const g of games) {
    if (!g.opening) continue;
    const key = `${g.playerColor}${g.opening}`;
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  return [...groups.values()]
    .map((list) => {
      const points = analyzedGames(list, analyses);
      const count = (r: Game['result']) => list.filter((g) => g.result === r).length;
      return {
        opening: list[0].opening!,
        color: list[0].playerColor,
        games: list.length,
        wins: count('win'),
        draws: count('draw'),
        losses: count('loss'),
        accuracy: points.length ? mean(points.map((p) => p.accuracy)) : null,
        analyzed: points.length,
        earlyMistakes: points
          .flatMap((p) => analyses.get(p.game.id)!.mistakes)
          .filter((m) => m.phase === 'opening').length,
      };
    })
    .sort((a, b) => b.games - a.games || b.losses - a.losses || a.opening.localeCompare(b.opening));
}

export interface PaceRow {
  pace: Pace;
  moves: number;
  mistakes: number;
}

/**
 * Counts the player's moves and key mistakes by clock use. The first 10 moves
 * are left out, because quick, familiar moves would hide the effect of rushing.
 */
export function paceRows(points: GamePoint[], analyses: Map<string, Analysis>): { games: number; rows: PaceRow[] } {
  const rows: PaceRow[] = (['low', 'quick', 'steady'] as const).map((pace) => ({ pace, moves: 0, mistakes: 0 }));
  let games = 0;
  for (const { game } of points) {
    const bad = new Set(analyses.get(game.id)!.mistakes.map((m) => m.ply));
    const [, turn, , , , number] = game.initialFen.split(' ');
    const offset = turn === 'b' ? 1 : 0;
    let used = false;
    for (let ply = 0; ply < game.moves.length; ply++) {
      if (((ply + offset) % 2 === 0) !== (game.playerColor === 'w')) continue;
      if (Number(number) + Math.floor((ply + offset) / 2) <= 10) continue;
      const row = rows.find((r) => r.pace === paceOf(game, ply));
      if (!row) continue;
      used = true;
      row.moves++;
      if (bad.has(ply)) row.mistakes++;
    }
    if (used) games++;
  }
  return { games, rows };
}
