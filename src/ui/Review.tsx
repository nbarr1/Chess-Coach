import { useMemo, useState } from 'react';
import { coach, useCoach } from '../app/coach';
import { replay } from '../core/analyze';
import { winChance } from '../core/scoring';
import { THEME_LABEL } from '../core/themes';
import type { Analysis, Game } from '../core/types';
import { Board } from './Board';
import { GameGraph } from './charts';
import { formatDate, numbered, opponent, PHASE, plural, RESULT, TIME } from './format';
import { AnalysisStatus } from './Import';
import { href } from './route';
import { Trainer } from './Trainer';

export function ReviewPage({ gameId }: { gameId: string }) {
  const s = useCoach();
  const game = s.games.find((g) => g.id === gameId);
  const analysis = s.analyses.get(gameId);
  const [tab, setTab] = useState<'mistakes' | 'game'>('mistakes');
  if (!game) {
    return <><h1>This game isn't in your history</h1><p><a href={href('games')}>See all games</a></p></>;
  }
  const done = analysis?.status === 'done';
  const showMistakes = done && analysis.mistakes.length > 0 && tab === 'mistakes';
  return (
    <>
      <h1>{RESULT[game.result]} against {opponent(game)}</h1>
      <p className="muted">
        {TIME[game.timeClass]}, {formatDate(game.endTime)}. You played {game.playerColor === 'w' ? 'White' : 'Black'}.{game.opening && ` Opening: ${game.opening}.`}
        {done && analysis.accuracy !== null && ` Estimated accuracy: ${analysis.accuracy.toFixed(0)}%.`}
        {game.url && <>{' '}<a href={game.url} target="_blank" rel="noreferrer">Open on Chess.com</a></>}
      </p>
      {done && analysis.mistakes.length > 0 && (
        <div className="tabs" role="group" aria-label="View">
          <button type="button" aria-pressed={tab === 'mistakes'} onClick={() => setTab('mistakes')}>Key mistakes</button>
          <button type="button" aria-pressed={tab === 'game'} onClick={() => setTab('game')}>Full game</button>
        </div>
      )}
      {analysis?.status === 'error' && (
        <div role="alert"><p>This game couldn't be analyzed. {analysis.error}</p><button type="button" onClick={() => coach.retryAnalysis(gameId)}>Try again</button></div>
      )}
      {!done && analysis?.status !== 'error' && <><p>This game hasn't been analyzed yet. You can look through the moves while you wait.</p><AnalysisStatus /></>}
      {done && !analysis.mistakes.length && <p>No key mistakes. None of your moves cost 15 percentage points of winning chance or more.</p>}
      {showMistakes ? <Mistakes analysis={analysis} /> : <FullGame game={game} analysis={done ? analysis : undefined} />}
    </>
  );
}

function Mistakes({ analysis }: { analysis: Analysis }) {
  const [i, setI] = useState(0);
  const [finished, setFinished] = useState(false);
  const total = analysis.mistakes.length;
  const m = analysis.mistakes[i];
  if (finished) {
    return (
      <div className="empty">
        <h2>Review finished</h2>
        <p>{total === 1 ? 'This position returns' : `These ${total} positions return`} as puzzles. Any you missed come back tomorrow.</p>
        <div className="actions">
          <a className="button primary" href={href('today')}>Back to today</a>
          <button type="button" onClick={() => { setI(0); setFinished(false); }}>Review again</button>
        </div>
      </div>
    );
  }
  const last = i === total - 1;
  return (
    <Trainer
      key={m.id}
      mistake={m}
      heading={<h2>Mistake {i + 1} of {total}</h2>}
      footer={
        <button
          type="button" className="primary"
          onClick={async () => {
            if (!last) return setI(i + 1);
            await coach.markReviewed(analysis.gameId);
            setFinished(true);
          }}
        >
          {last ? 'Finish review' : 'Next mistake'}
        </button>
      }
    />
  );
}

function FullGame({ game, analysis }: { game: Game; analysis?: Analysis }) {
  const { fens, uci } = useMemo(() => replay(game), [game]);
  const [ply, setPly] = useState(0);
  const labels = useMemo(() => numbered(game.initialFen, game.moves), [game]);
  const chances = analysis?.evals.map((e) => winChance(e, game.playerColor));
  const here = analysis?.mistakes.find((m) => m.ply === ply - 1);
  return (
    <div className="study">
      <div>
        <Board fen={fens[ply]} orientation={game.playerColor} marked={ply ? uci[ply - 1] : undefined} />
        {chances && (
          <>
            <GameGraph chances={chances} ply={ply} marks={analysis!.mistakes.map((m) => m.ply + 1)} onSelect={setPly} />
            <p className="muted">Your winning chance here: {Math.round(chances[ply])}%. Red points mark key mistakes.</p>
          </>
        )}
        <div className="actions steps">
          <button type="button" disabled={ply === 0} onClick={() => setPly(0)}>Start</button>
          <button type="button" disabled={ply === 0} onClick={() => setPly(ply - 1)}>Back</button>
          <button type="button" disabled={ply === uci.length} onClick={() => setPly(ply + 1)}>Forward</button>
          <button type="button" disabled={ply === uci.length} onClick={() => setPly(uci.length)}>End</button>
        </div>
      </div>
      <div className="study-text">
        <h2>{plural(Math.ceil(game.moves.length / 2), 'move')}</h2>
        {here && <p className="verdict bad"><b>Key mistake.</b> {THEME_LABEL[here.theme]}, in the {PHASE[here.phase].toLowerCase()}.</p>}
        <p className="moves">
          {labels.map((l, i) => {
            const bad = analysis?.mistakes.some((m) => m.ply === i);
            return (
              <button key={i} type="button" className={`san${bad ? ' bad' : ''}`} aria-pressed={ply === i + 1} onClick={() => setPly(i + 1)}>
                {l.label}{l.san}{bad && <span className="visually-hidden"> key mistake</span>}
              </button>
            );
          })}
        </p>
      </div>
    </div>
  );
}
