import type { Game } from '../core/types';

export const formatDate = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
export const shortDate = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const opponent = (g: Game) => (g.playerColor === 'w' ? g.black : g.white);
export const RESULT = { win: 'Win', loss: 'Loss', draw: 'Draw' } as const;
export const TIME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily', unknown: 'No time control' } as const;
export const PHASE = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' } as const;
export const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
export const PACE = { low: 'Low on time', quick: 'Quick decision', steady: 'Took more time' } as const;

/** Adds move numbers to a line of SAN moves. */
export function numbered(fen: string, sans: string[]): { label: string; san: string }[] {
  const parts = fen.split(' ');
  let white = parts[1] === 'w';
  let n = Number(parts[5]);
  return sans.map((san, i) => {
    const label = white ? `${n}. ` : i === 0 ? `${n}... ` : '';
    if (!white) n++;
    white = !white;
    return { label, san };
  });
}
