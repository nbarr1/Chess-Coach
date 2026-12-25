import { useState } from 'react';
import { coach, useCoach } from '../app/coach';
import type { Analysis, Game } from '../core/types';
import { formatDate, opponent, plural, RESULT, TIME } from './format';
import { AnalysisStatus, PgnImport, UsernameForm } from './Import';
import { href } from './route';

function statusOf(g: Game, a: Analysis | undefined, active: boolean): string {
  if (active) return 'Analyzing';
  if (a?.status === 'error') return "Couldn't be analyzed";
  if (a?.status !== 'done') return 'Waiting';
  if (!a.mistakes.length) return 'No key mistakes';
  return `${plural(a.mistakes.length, 'key mistake')}${g.reviewedAt ? ', reviewed' : ''}`;
}

export function GamesPage() {
  const s = useCoach();
  const [limit, setLimit] = useState(50);
  const missing = coach.monthsMissingDetails().length;
  const hidden = s.games.length - s.included.length;
  return (
    <>
      <h1>Games</h1>
      {s.settings.username ? (
        <div className="actions">
          <button type="button" className="primary" disabled={s.importing} onClick={() => coach.importFromChessCom('new')}>
            {s.importing ? 'Importing…' : 'Check for new games'}
          </button>
          <button type="button" disabled={s.importing} onClick={() => coach.importFromChessCom('earlier')}>Import earlier month</button>
        </div>
      ) : <UsernameForm />}
      {missing > 0 && (
        <div className="spaced">
          <p>Games you imported before clock times were supported don't have clock times or openings yet. {missing === 1 ? 'One month is' : `${missing} months are`} left to update.</p>
          <div className="actions">
            <button type="button" disabled={s.importing} onClick={() => coach.importFromChessCom('details')}>Add missing details for one month</button>
          </div>
        </div>
      )}
      <details className="spaced"><summary>Import a PGN file</summary><PgnImport /></details>
      <AnalysisStatus />
      {s.included.length > 0 ? (
        <div className="table-scroll">
          <table className="games">
            <thead><tr><th scope="col">Opponent</th><th scope="col">Result</th><th scope="col">Time control</th><th scope="col">Date</th><th scope="col">Accuracy</th><th scope="col">Review</th></tr></thead>
            <tbody>
              {s.included.slice(0, limit).map((g) => {
                const a = s.analyses.get(g.id);
                return (
                  <tr key={g.id}>
                    <th scope="row"><a href={href('games', g.id)}>{opponent(g)}</a>{g.opponentRating ? <span className="muted"> {g.opponentRating}</span> : null}</th>
                    <td>{RESULT[g.result]}</td>
                    <td>{TIME[g.timeClass]}</td>
                    <td>{formatDate(g.endTime)}</td>
                    <td>{a?.status === 'done' && a.accuracy !== null ? `${a.accuracy.toFixed(0)}%` : ''}</td>
                    <td>{statusOf(g, a, s.progress?.gameId === g.id)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p>No games to show yet.</p>}
      {s.included.length > limit && <button type="button" onClick={() => setLimit(limit + 50)}>Show more games</button>}
      {hidden > 0 && <p className="muted">{plural(hidden, 'game')} hidden by your time control settings. <a href={href('settings')}>Change settings</a></p>}
    </>
  );
}
