import type { Analysis, Game, Mistake, Puzzle, Theme } from './types';

export const SESSION_PUZZLES = 8;

export interface Focus {
  theme: Theme;
  count: number;
  of: number;
}

/** The most common recognized theme in the latest 20 key mistakes. */
export function findFocus(games: Game[], analyses: Map<string, Analysis>): Focus | null {
  const recent: Mistake[] = [];
  for (const g of [...games].sort((a, b) => b.endTime - a.endTime)) {
    recent.push(...(analyses.get(g.id)?.mistakes ?? []));
    if (recent.length >= 20) break;
  }
  const latest = recent.slice(0, 20);
  const counts = new Map<Theme, number>();
  for (const m of latest) if (m.theme !== 'other') counts.set(m.theme, (counts.get(m.theme) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= 2 ? { theme: top[0], count: top[1], of: latest.length } : null;
}

/** The newest analyzed loss with something to review, or another game when there is none. */
export function nextReview(games: Game[], analyses: Map<string, Analysis>): Game | null {
  const open = games
    .filter((g) => {
      const a = analyses.get(g.id);
      return !g.reviewedAt && a?.status === 'done' && a.mistakes.length > 0;
    })
    .sort((a, b) => b.endTime - a.endTime);
  return open.find((g) => g.result === 'loss') ?? open[0] ?? null;
}

export function duePuzzles(
  puzzles: Puzzle[],
  mistakes: Map<string, Mistake>,
  today: string,
  focus: Theme | null,
): Puzzle[] {
  const rank = (p: Puzzle) => (focus && mistakes.get(p.id)?.theme === focus ? 0 : 1);
  return puzzles
    .filter((p) => p.due <= today && mistakes.has(p.id))
    .sort((a, b) => rank(a) - rank(b) || a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}
