import { Chess } from 'chess.js';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { coach, useCoach } from '../app/coach';
import { finalScore } from '../core/analyze';
import { formatClock, moveTime, paceOf } from '../core/clock';
import { puzzleSteps, type Step } from '../core/followup';
import { PUZZLE_PASS_LOSS, winChance } from '../core/scoring';
import { lineToSan, uciToMove } from '../core/tactics';
import { explain } from '../core/themes';
import type { Game, Mistake } from '../core/types';
import { Board } from './Board';
import { numbered, plural } from './format';

type Stage = 'solve' | 'judging' | 'wrong' | 'solved' | 'shown';

const sanOf = (fen: string, uci: string) => new Chess(fen).move(uciToMove(uci)).san;
const fenAfter = (fen: string, uci: string) => {
  const c = new Chess(fen);
  c.move(uciToMove(uci));
  return c.fen();
};

async function chanceAfter(m: Mistake, fen: string, uci: string): Promise<number> {
  const chess = new Chess(fen);
  chess.move(uciToMove(uci));
  const score = finalScore(chess) ?? (await coach.engine.search(chess.fen(), { movetime: 2000 }, true));
  return winChance(score, m.color);
}

/** Winning chance lost by a move, compared with the best move. */
async function lossOf(m: Mistake, step: Step, uci: string): Promise<number> {
  if (uci === step.best) return 0;
  if (!step.reply) return m.winBefore - (uci === m.played ? m.winAfter : await chanceAfter(m, step.fen, uci));
  const [best, actual] = await Promise.all([chanceAfter(m, step.fen, step.best), chanceAfter(m, step.fen, uci)]);
  return best - actual;
}

interface Props {
  mistake: Mistake;
  heading: ReactNode;
  footer: ReactNode;
}

/**
 * Asks for a better move and any forcing follow-up, then shows the answer. A
 * puzzle passes when every move is right on the first try.
 */
export function Trainer({ mistake: m, heading, footer }: Props) {
  const game = useCoach().games.find((g) => g.id === m.gameId);
  const steps = useMemo(() => puzzleSteps(m), [m]);
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<Stage>('solve');
  const [tried, setTried] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState<{ fen: string; move: string } | null>(null);
  const alive = useRef(true);
  const status = useRef<HTMLDivElement>(null);
  const step = steps[index];
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  useEffect(() => {
    if (stage === 'solved' || stage === 'shown') status.current?.focus();
  }, [stage]);

  async function play(uci: string) {
    setTried(uci);
    setError(false);
    setStage('judging');
    try {
      const passed = (await lossOf(m, step, uci)) <= PUZZLE_PASS_LOSS;
      // Another good move leaves the stored line, so the puzzle ends there.
      const more = passed && uci === step.best && index < steps.length - 1;
      if (!more) await coach.attempt(m.id, passed);
      if (!alive.current) return;
      if (more) {
        setIndex(index + 1);
        setTried(null);
        setStage('solve');
      } else setStage(passed ? 'solved' : 'wrong');
    } catch {
      if (!alive.current) return;
      setTried(null);
      setError(true);
      setStage('solve');
    }
  }

  async function show() {
    await coach.attempt(m.id, false);
    setTried(null);
    setStage('shown');
  }

  const finished = stage === 'solved' || stage === 'shown';
  const triedSan = tried && sanOf(step.fen, tried);
  const fen = view?.fen ?? (tried && stage !== 'solve' ? fenAfter(step.fen, tried) : step.fen);
  const marked = view?.move ?? (stage === 'shown' ? undefined : (tried ?? step.reply));
  const previous = steps[index - 1];

  return (
    <div className="study">
      <Board
        fen={fen}
        orientation={m.color}
        marked={marked}
        arrow={stage === 'shown' && !view ? step.best : undefined}
        onMove={stage === 'solve' ? play : undefined}
      />
      <div className="study-text">
        {heading}
        {!finished && !previous && (
          <p className="prompt">
            {m.color === 'w' ? 'White' : 'Black'} to move. You played <b>{sanOf(m.fen, m.played)}</b> here. Find a better move.
          </p>
        )}
        <div role="status" tabIndex={-1} ref={status}>
          {!finished && previous && (
            <p className="prompt">
              <b>{sanOf(previous.fen, previous.best)} is right.</b> Your opponent replies{' '}
              {sanOf(fenAfter(previous.fen, previous.best), step.reply!)}. Find the next move.
            </p>
          )}
          {stage === 'judging' && <p>Checking {triedSan}…</p>}
          {stage === 'wrong' && (
            <p className="verdict bad">
              <b>{triedSan} isn't the move.</b>{' '}
              {!previous && tried === m.played ? "It's the move from your game." : 'It gives up too much compared with the best move.'}
            </p>
          )}
          {stage === 'solved' && (
            <p className="verdict good">
              <b>{triedSan} works.</b>{' '}
              {tried === step.best ? "It's the engine's first choice." : `The engine's first choice is ${sanOf(step.fen, step.best)}, and yours is about as good.`}
              {index > 0 && ` You found ${plural(index + 1, 'move')} in a row.`}
            </p>
          )}
          {stage === 'shown' && <p className="verdict"><b>The best move is {sanOf(step.fen, step.best)}.</b></p>}
          {error && <p className="error-text">The chess engine couldn't check that move. Try it again.</p>}
        </div>
        {!finished && (
          <div className="actions">
            {stage === 'wrong' && (
              <button type="button" className="primary" onClick={() => { setTried(null); setStage('solve'); }}>Try again</button>
            )}
            <button type="button" disabled={stage === 'judging'} onClick={show}>Show answer</button>
          </div>
        )}
        {finished && (
          <>
            <p>{explain(m)}</p>
            <p>
              Your winning chance went from {Math.round(m.winBefore)}% to {Math.round(m.winAfter)}% after{' '}
              {sanOf(m.fen, m.played)}.
            </p>
            {game && <ClockNote game={game} ply={m.ply} />}
            <Line title="Better line" fen={m.fen} line={m.bestLine} view={view} onView={setView} />
            <Line title="What your move allowed" fen={m.fen} line={[m.played, ...m.replyLine]} view={view} onView={setView} />
            {view && <button type="button" onClick={() => setView(null)}>Back to the position</button>}
            <div className="actions">{footer}</div>
          </>
        )}
      </div>
    </div>
  );
}

function ClockNote({ game, ply }: { game: Game; ply: number }) {
  const t = moveTime(game, ply);
  if (!t) return null;
  const pace = paceOf(game, ply);
  const spent = t.spent < 1 ? 'less than a second' : t.spent < 60 ? plural(Math.round(t.spent), 'second') : formatClock(t.spent);
  return (
    <p>
      You spent {spent} on this move, with {formatClock(t.left)} on your clock.
      {pace === 'low' && ' You were low on time.'}
      {pace === 'quick' && ' That was a quick decision for this time control.'}
    </p>
  );
}

function Line({ title, fen, line, view, onView }: {
  title: string;
  fen: string;
  line: string[];
  view: { fen: string } | null;
  onView: (v: { fen: string; move: string }) => void;
}) {
  const chess = new Chess(fen);
  const steps = numbered(fen, lineToSan(fen, line)).map((s, i) => {
    chess.move(s.san);
    return { ...s, fen: chess.fen(), move: line[i] };
  });
  return (
    <div className="line">
      <h3>{title}</h3>
      <p>
        {steps.map((s, i) => (
          <button key={i} type="button" className="san" aria-pressed={view?.fen === s.fen} onClick={() => onView(s)}>
            {s.label}{s.san}
          </button>
        ))}
      </p>
    </div>
  );
}
