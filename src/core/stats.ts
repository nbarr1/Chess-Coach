import { mean } from './scoring';
import type { Analysis, Attempt, Game, Phase, Theme, TimeClass } from './types';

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
