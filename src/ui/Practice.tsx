import { useState } from 'react';
import { useCoach } from '../app/coach';
import { dayOf } from '../core/schedule';
import { duePuzzles } from '../core/session';
import { THEME_LABEL } from '../core/themes';
import { formatDate, opponent, plural } from './format';
import { AnalysisStatus } from './Import';
import { href } from './route';
import { Trainer } from './Trainer';

export function PracticePage() {
  const s = useCoach();
  const today = dayOf(Date.now());
  const due = duePuzzles(s.puzzles, s.mistakes, today, s.focus?.theme ?? null);
  // The current puzzle stays on screen after its result moves it off the due list.
  const [current, setCurrent] = useState<string | null>(null);
  const id = current && s.mistakes.has(current) ? current : due[0]?.id;
  const m = id ? s.mistakes.get(id) : undefined;
  if (id && id !== current) setCurrent(id);

  if (!m) {
    const upcoming = s.puzzles.filter((p) => s.mistakes.has(p.id)).map((p) => p.due).sort()[0];
    const doneToday = s.attempts.filter((a) => a.day === today);
    return (
      <div className="empty">
        <h1>{upcoming ? 'No puzzles are due' : 'No puzzles yet'}</h1>
        {doneToday.length > 0 && <p>Today you solved {doneToday.filter((a) => a.passed).length} of {doneToday.length} on the first try.</p>}
        <p>
          {upcoming
            ? `The next one is due on ${formatDate(new Date(`${upcoming}T12:00`).getTime())}.`
            : 'Puzzles come from the key mistakes in your games. They appear here as games are analyzed.'}
        </p>
        <AnalysisStatus />
        <a className="button" href={href(upcoming ? 'progress' : 'games')}>{upcoming ? 'See your progress' : 'See your games'}</a>
      </div>
    );
  }
  const game = s.games.find((g) => g.id === m.gameId)!;
  const others = due.filter((p) => p.id !== m.id);
  return (
    <>
      <h1 className="visually-hidden">Practice</h1>
      <Trainer
        key={m.id}
        mistake={m}
        heading={<><h2>From your game against {opponent(game)}</h2><p className="muted">{formatDate(game.endTime)}. {others.length ? `${plural(others.length, 'more puzzle')} due.` : 'This is the last puzzle due.'}</p></>}
        footer={
          <>
            <button type="button" className="primary" onClick={() => setCurrent(others[0]?.id ?? null)}>{others.length ? 'Next puzzle' : 'Finish'}</button>
            <span className="muted">Type: {THEME_LABEL[m.theme]}</span>
          </>
        }
      />
    </>
  );
}
