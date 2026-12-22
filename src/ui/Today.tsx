import { Chess } from 'chess.js';
import { coach, useCoach } from '../app/coach';
import { dayOf } from '../core/schedule';
import { duePuzzles, nextReview, SESSION_PUZZLES } from '../core/session';
import { uciToMove } from '../core/tactics';
import { THEME_LABEL } from '../core/themes';
import { Board } from './Board';
import { formatDate, opponent, plural } from './format';
import { AnalysisStatus, PgnImport, UsernameForm } from './Import';
import { href } from './route';

const OUTCOME = { win: 'win against', loss: 'loss to', draw: 'draw with' };
const WEEK = 7 * 86_400_000;

export function TodayPage() {
  const s = useCoach();
  if (!s.games.length) return <Welcome />;

  const now = Date.now();
  const today = dayOf(now);
  const review = nextReview(s.included, s.analyses);
  const reviewedToday = s.included.some((g) => g.reviewedAt && dayOf(g.reviewedAt) === today);
  const due = duePuzzles(s.puzzles, s.mistakes, today, s.focus?.theme ?? null).filter(
    (p) => !review || reviewedToday || s.mistakes.get(p.id)!.gameId !== review.id,
  );
  const solvedToday = s.attempts.filter((a) => a.day === today).length;
  const goal = Math.min(due.length, Math.max(0, SESSION_PUZZLES - solvedToday));
  const preview =
    review && !reviewedToday ? s.analyses.get(review.id)!.mistakes[0] : due[0] && s.mistakes.get(due[0].id);
  const backupDue = now - (s.settings.lastBackupAt ?? s.settings.firstImportAt ?? now) > WEEK;
  const start = review && !reviewedToday ? href('games', review.id) : href('practice');
  const nothing = (!review || reviewedToday) && !goal;

  return (
    <div className={preview ? 'today' : 'today solo'}>
      {preview && (
        <a className="preview" href={start} aria-label="Start today's session with this position">
          <Board fen={preview.fen} orientation={preview.color} />
          <p>You played <b>{new Chess(preview.fen).move(uciToMove(preview.played)).san}</b> here. What's better?</p>
        </a>
      )}
      <div>
        <h1>{nothing ? (solvedToday || reviewedToday ? "Today's session is done" : 'Nothing to practice yet') : "Today's session"}</h1>
        {nothing && !solvedToday && !reviewedToday && (
          <p>{s.puzzles.length ? 'No puzzles are due today.' : 'Your first review appears here once a game with a key mistake is analyzed.'}</p>
        )}
        <ol className="session">
          {review && !reviewedToday && (
            <li>
              <div><b>Review your {OUTCOME[review.result]} {opponent(review)}</b><span className="muted">{formatDate(review.endTime)}, {plural(s.analyses.get(review.id)!.mistakes.length, 'key mistake')}</span></div>
              <a className="button primary" href={href('games', review.id)}>Review game</a>
            </li>
          )}
          {goal > 0 && (
            <li>
              <div><b>Solve {plural(goal, 'puzzle')} from your games</b><span className="muted">{plural(due.length, 'puzzle')} due</span></div>
              <a className={review && !reviewedToday ? 'button' : 'button primary'} href={href('practice')}>Practice</a>
            </li>
          )}
        </ol>
        {nothing && (due.length > 0 || review) && (
          <p>You can keep going if you like: {due.length > 0 && <a href={href('practice')}>practice more puzzles</a>}{due.length > 0 && review && ' or '}{review && <a href={href('games', review.id)}>review another game</a>}.</p>
        )}
        {s.focus && (
          <section>
            <h2>Focus: {THEME_LABEL[s.focus.theme].toLowerCase()}</h2>
            <p>This came up in {s.focus.count} of your last {s.focus.of} key mistakes. Puzzles of this type come first.</p>
          </section>
        )}
        <section>
          <AnalysisStatus />
          {s.settings.username ? (
            <button type="button" disabled={s.importing} onClick={() => coach.importFromChessCom('new')}>
              {s.importing ? 'Checking Chess.com…' : 'Check for new games'}
            </button>
          ) : <a href={href('games')}>Import more games</a>}
        </section>
        {backupDue && (
          <section>
            <h2>Back up your history</h2>
            <p>Your history exists only in this browser. Save a copy so that clearing site data doesn't erase it.</p>
            <button type="button" onClick={() => coach.backup()}>Save a backup</button>
          </section>
        )}
      </div>
    </div>
  );
}

function Welcome() {
  return (
    <div className="today">
      <div className="preview">
        <Board fen="r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4" orientation="w" />
      </div>
      <div>
        <h1>Practice the positions you got wrong</h1>
        <p>Import your Chess.com games. The coach finds the moves that cost you the most, asks you for a better one, and brings those positions back until you know them.</p>
        <UsernameForm />
        <p className="muted">Your username is sent only to Chess.com, and no password is needed. Your history stays in this browser.</p>
        <details>
          <summary>Use a PGN file instead</summary>
          <PgnImport />
        </details>
      </div>
    </div>
  );
}
