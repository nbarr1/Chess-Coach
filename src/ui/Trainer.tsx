import { Chess } from 'chess.js';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { coach } from '../app/coach';
import { finalScore } from '../core/analyze';
import { PUZZLE_PASS_LOSS, winChance } from '../core/scoring';
import { lineToSan, uciToMove } from '../core/tactics';
import { explain } from '../core/themes';
import type { Mistake } from '../core/types';
import { Board } from './Board';
import { numbered } from './format';

type Stage = 'solve' | 'judging' | 'wrong' | 'solved' | 'shown';

const sanOf = (fen: string, uci: string) => new Chess(fen).move(uciToMove(uci)).san;
const fenAfter = (fen: string, uci: string) => {
  const c = new Chess(fen);
  c.move(uciToMove(uci));
  return c.fen();
};

/** Winning chance lost by a move, compared with the best move. */
async function lossOf(m: Mistake, uci: string): Promise<number> {
  if (uci === m.best) return 0;
  if (uci === m.played) return m.winBefore - m.winAfter;
  const chess = new Chess(m.fen);
  chess.move(uciToMove(uci));
  const score = finalScore(chess) ?? (await coach.engine.search(chess.fen(), { movetime: 2000 }, true));
  return m.winBefore - winChance(score, m.color);
}

interface Props {
  mistake: Mistake;
  heading: ReactNode;
  footer: ReactNode;
}

/** Asks for a better move, then shows the answer. The first result is recorded. */
export function Trainer({ mistake: m, heading, footer }: Props) {
  const [stage, setStage] = useState<Stage>('solve');
  const [tried, setTried] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState<{ fen: string; move: string } | null>(null);
  const alive = useRef(true);
  const status = useRef<HTMLDivElement>(null);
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
      const passed = (await lossOf(m, uci)) <= PUZZLE_PASS_LOSS;
      await coach.attempt(m.id, passed);
      if (alive.current) setStage(passed ? 'solved' : 'wrong');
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
  const triedFen = tried && stage !== 'solve' ? fenAfter(m.fen, tried) : m.fen;
  const triedSan = tried && sanOf(m.fen, tried);
  const fen = view?.fen ?? (stage === 'shown' ? m.fen : triedFen);

  return (
    <div className="study">
      <Board
        fen={fen}
        orientation={m.color}
        marked={view?.move ?? (stage === 'shown' ? undefined : (tried ?? undefined))}
        arrow={stage === 'shown' && !view ? m.best : undefined}
        onMove={stage === 'solve' ? play : undefined}
      />
      <div className="study-text">
        {heading}
        {!finished && (
          <p className="prompt">
            {m.color === 'w' ? 'White' : 'Black'} to move. You played <b>{sanOf(m.fen, m.played)}</b> here. Find a better move.
          </p>
        )}
        <div role="status" tabIndex={-1} ref={status}>
          {stage === 'judging' && <p>Checking {triedSan}…</p>}
          {stage === 'wrong' && (
            <p className="verdict bad">
              <b>{triedSan} isn't the move.</b> {tried === m.played ? "It's the move from your game." : 'It gives up too much compared with the best move.'}
            </p>
          )}
          {stage === 'solved' && (
            <p className="verdict good">
              <b>{triedSan} works.</b>{' '}
              {tried === m.best ? "It's the engine's first choice." : `The engine's first choice is ${sanOf(m.fen, m.best)}, and yours is about as good.`}
            </p>
          )}
          {stage === 'shown' && <p className="verdict"><b>The best move is {sanOf(m.fen, m.best)}.</b></p>}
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
