import { useCoach } from '../app/coach';
import { analyzedGames, countMistakes, practiceByWeek, ratings, type Trend, trend, TREND_GAMES } from '../core/stats';
import { THEME_LABEL } from '../core/themes';
import type { Phase, Theme } from '../core/types';
import { Chart, Counts } from './charts';
import { formatDate, opponent, PHASE, plural, shortDate, TIME } from './format';
import { AnalysisStatus } from './Import';
import { href } from './route';

const sentence = (t: Trend, unit: string) =>
  `Your latest 10 games average ${t.latest.toFixed(1)}${unit}. The 10 before them average ${t.previous.toFixed(1)}${unit}.`;

export function ProgressPage() {
  const s = useCoach();
  const points = analyzedGames(s.included, s.analyses);
  const byTime = [...ratings(s.included)];
  const weeks = practiceByWeek(s.attempts);
  const { themes, phases } = countMistakes(points, s.analyses);
  const accuracy = trend(points.map((p) => p.accuracy));
  const mistakes = trend(points.map((p) => p.mistakes));
  const games = plural(points.length, 'analyzed game');
  const label = (p: (typeof points)[number]) => `${opponent(p.game)}, ${formatDate(p.game.endTime)}`;

  if (!points.length && !weeks.length && !byTime.length) {
    return (
      <div className="empty">
        <h1>No progress to show yet</h1>
        <p>Charts appear after your first game is analyzed.</p>
        <AnalysisStatus />
        <a className="button" href={href('games')}>See your games</a>
      </div>
    );
  }
  return (
    <>
      <h1>Progress</h1>
      {accuracy && mistakes ? (
        <p className="lead">{sentence(accuracy, '% accuracy')} Key mistakes per game went from {mistakes.previous.toFixed(1)} to {mistakes.latest.toFixed(1)}.</p>
      ) : (
        <p className="lead">You have {games}. Comparisons over time start at {TREND_GAMES}, because fewer games can mislead.</p>
      )}
      <div className="charts">
        {points.length > 0 && (
          <>
            <Chart title="Accuracy" caption={`${games}. This is an estimate, and it differs from the figure on Chess.com.`} kind="line" unit="%" range={[0, 100]} column="Game" data={points.map((p) => ({ value: p.accuracy, tick: shortDate(p.game.endTime), label: label(p) }))} />
            <Chart title="Key mistakes per game" caption={`${games}, with five counted at most in each.`} kind="bar" range={[0, 5]} column="Game" data={points.map((p) => ({ value: p.mistakes, tick: shortDate(p.game.endTime), label: label(p) }))} />
          </>
        )}
        {byTime.map(([tc, list]) => (
          <Chart key={tc} title={`${TIME[tc]} rating`} caption={plural(list.length, 'game')} kind="line" column="Date" data={list.map((r) => ({ value: r.rating, tick: shortDate(r.at), label: formatDate(r.at) }))} />
        ))}
        {weeks.length > 0 && (
          <Chart
            title="Puzzles solved on the first try" caption={`${plural(s.attempts.length, 'attempt')}, grouped by week.`} kind="bar" unit="%" range={[0, 100]} column="Week"
            data={weeks.map((w) => {
              const at = new Date(`${w.week}T12:00`).getTime();
              return { value: Math.round((w.passed / w.total) * 100), tick: shortDate(at), label: `week of ${formatDate(at)}, ${w.passed} of ${w.total}` };
            })}
          />
        )}
        {themes.size > 0 && (
          <>
            <Counts title="Types of mistake" caption={`Key mistakes in ${games}.`} rows={(Object.keys(THEME_LABEL) as Theme[]).map((t) => ({ label: THEME_LABEL[t], count: themes.get(t) ?? 0 })).sort((a, b) => Number(a.label === 'Other') - Number(b.label === 'Other') || b.count - a.count)} />
            <Counts title="When mistakes happen" caption={`Key mistakes in ${games}.`} rows={(Object.keys(PHASE) as Phase[]).map((p) => ({ label: PHASE[p], count: phases.get(p) ?? 0 }))} />
          </>
        )}
      </div>
    </>
  );
}
