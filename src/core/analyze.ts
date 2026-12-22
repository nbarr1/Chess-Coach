import { Chess } from 'chess.js';
import { KEY_MISTAKE_LOSS, MAX_MISTAKES, mean, moveAccuracy, winChance } from './scoring';
import { phaseOf, toUci } from './tactics';
import { classify } from './themes';
import type { Analysis, Evaluation, Game, Mistake, SearchResult } from './types';

export interface Limits {
  depth?: number;
  movetime: number;
}

export const LIMITS: Record<'standard' | 'deep', Limits> = {
  standard: { depth: 14, movetime: 1000 },
  deep: { depth: 18, movetime: 3000 },
};
export const CONFIRM: Limits = { movetime: 3000 };

export type Search = (fen: string, limits: Limits) => Promise<SearchResult>;

export interface Replay {
  fens: string[];
  uci: string[];
  final?: Evaluation;
}

export function replay(game: Pick<Game, 'initialFen' | 'moves'>): Replay {
  const chess = new Chess(game.initialFen);
  const fens = [chess.fen()];
  const uci: string[] = [];
  for (const san of game.moves) {
    uci.push(toUci(chess.move(san)));
    fens.push(chess.fen());
  }
  // The complete history is needed here to recognize a draw by repetition.
  return { fens, uci, final: finalScore(chess) };
}

export function finalScore(chess: Chess): Evaluation | undefined {
  if (chess.isCheckmate()) return { final: chess.turn() === 'w' ? 'b' : 'w' };
  if (chess.isDraw()) return { final: 'draw' };
  return undefined;
}

interface Options {
  limits: Limits;
  resume?: Evaluation[];
  onProgress?: (evals: Evaluation[]) => Promise<void> | void;
}

export async function analyzeGame(game: Game, search: Search, opts: Options): Promise<Analysis> {
  const { fens, uci, final } = replay(game);
  const evals = (opts.resume ?? []).slice(0, fens.length);
  for (let i = evals.length; i < fens.length; i++) {
    if (i === fens.length - 1 && final) evals.push(final);
    else {
      const { pv: _pv, ...evaluation } = await search(fens[i], opts.limits);
      evals.push(evaluation);
    }
    await opts.onProgress?.([...evals]);
  }

  const me = game.playerColor;
  const accuracies: number[] = [];
  const candidates: { ply: number; loss: number }[] = [];
  uci.forEach((played, ply) => {
    if (fens[ply].split(' ')[1] !== me) return;
    const before = winChance(evals[ply], me);
    const after = winChance(evals[ply + 1], me);
    accuracies.push(moveAccuracy(before, after));
    if (before - after >= KEY_MISTAKE_LOSS && evals[ply].best !== played) {
      candidates.push({ ply, loss: before - after });
    }
  });
  candidates.sort((a, b) => b.loss - a.loss);

  const mistakes: Mistake[] = [];
  for (const { ply } of candidates) {
    if (mistakes.length === MAX_MISTAKES) break;
    const isLast = ply + 1 === fens.length - 1;
    const before = await search(fens[ply], CONFIRM);
    const after: SearchResult =
      isLast && final ? { ...final, pv: [] } : await search(fens[ply + 1], CONFIRM);
    const winBefore = winChance(before, me);
    const winAfter = winChance(after, me);
    if (!before.best || before.best === uci[ply] || winBefore - winAfter < KEY_MISTAKE_LOSS) continue;
    const bestLine = before.pv.length ? before.pv : [before.best];
    mistakes.push({
      id: `${game.id}#${ply}`,
      gameId: game.id,
      ply,
      fen: fens[ply],
      color: me,
      played: uci[ply],
      best: before.best,
      bestLine: bestLine.slice(0, 8),
      replyLine: after.pv.slice(0, 8),
      winBefore,
      winAfter,
      theme: classify({
        fen: fens[ply], color: me, played: uci[ply], before, after, bestLine, replyLine: after.pv,
      }),
      phase: phaseOf(fens[ply]),
    });
  }
  mistakes.sort((a, b) => a.ply - b.ply);

  return {
    gameId: game.id,
    status: 'done',
    evals,
    accuracy: accuracies.length ? mean(accuracies) : null,
    mistakes,
  };
}
