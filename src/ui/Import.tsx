import { type FormEvent, useState } from 'react';
import { coach, useCoach } from '../app/coach';
import type { ParsedGame } from '../core/pgn';
import type { Color } from '../core/types';
import { validUsername } from '../io/chesscom';
import { plural } from './format';

export function UsernameForm({ label = 'Import my games' }: { label?: string }) {
  const { settings, importing } = useCoach();
  const [name, setName] = useState(settings.username);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const username = name.trim();
    if (!validUsername(username)) {
      setError('Enter a Chess.com username. It can contain letters, numbers, hyphens, and underscores.');
      return;
    }
    await coach.updateSettings({ username });
    await coach.importFromChessCom('new');
  }
  return (
    <form className="username" onSubmit={submit}>
      <label htmlFor="username">Chess.com username</label>
      <div className="row">
        <input
          id="username" value={name} autoComplete="off" autoCapitalize="off" spellCheck={false}
          aria-invalid={!!error} aria-describedby={error ? 'username-error' : undefined}
          onChange={(e) => { setName(e.target.value); setError(''); }}
        />
        <button className="primary" type="submit" disabled={importing}>{importing ? 'Importing…' : label}</button>
      </div>
      {error && <p id="username-error" role="alert" className="error-text">{error}</p>}
    </form>
  );
}

export function PgnImport() {
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState<ParsedGame[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [message, setMessage] = useState('');

  async function load(pgn: string) {
    setMessage('');
    const r = await coach.importPgn(pgn);
    setWaiting(r.unresolved);
    setProblems(r.problems);
    if (!r.problems.length) setText('');
    if (!r.problems.length && !r.unresolved.length && !pgn.trim()) setMessage('Paste at least one game first.');
  }

  const game = waiting[0];
  async function choose(side: Color | null) {
    // One answer covers every game that has the same player name.
    const name = side === 'w' ? game.white : game.black;
    const same = (g: ParsedGame) =>
      side !== null && name !== '?' && (g.white === name ? 'w' : g.black === name ? 'b' : null);
    const chosen = waiting.filter((g, i) => i === 0 || same(g));
    if (side) {
      for (const s of ['w', 'b'] as const) {
        const list = chosen.filter((g) => (g === game ? side : same(g)) === s);
        if (list.length) await coach.resolveSide(list, s);
      }
    }
    setWaiting(waiting.filter((g) => (side ? !chosen.includes(g) : g !== game)));
  }

  return (
    <div className="pgn">
      {game ? (
        <div className="choose-side" role="group" aria-label="Choose your side">
          <p><b>Which player are you?</b> {plural(waiting.length, 'game')} to sort.</p>
          <div className="actions">
            <button type="button" onClick={() => choose('w')}>{game.white === '?' ? 'White' : `${game.white} (White)`}</button>
            <button type="button" onClick={() => choose('b')}>{game.black === '?' ? 'Black' : `${game.black} (Black)`}</button>
            <button type="button" className="plain" onClick={() => choose(null)}>Skip this game</button>
          </div>
        </div>
      ) : (
        <>
          <label htmlFor="pgn-text">Paste one or more games in PGN format</label>
          <textarea id="pgn-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          <div className="actions">
            <button type="button" onClick={() => load(text)}>Import pasted games</button>
            <label className="button file">
              Upload a PGN file
              <input
                type="file" accept=".pgn,.txt"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await load(await file.text());
                }}
              />
            </label>
          </div>
        </>
      )}
      {message && <p role="alert" className="error-text">{message}</p>}
      {problems.length > 0 && (
        <div role="alert" className="error-text">
          <p>{plural(problems.length, 'game')} couldn't be imported:</p>
          <ul>{problems.slice(0, 10).map((p) => <li key={p}>{p}</li>)}</ul>
          {problems.length > 10 && <p>{plural(problems.length - 10, 'more problem')} not shown.</p>}
        </div>
      )}
    </div>
  );
}

export function AnalysisStatus() {
  const { progress, included, analyses, settings, engineError, waitingForTab } = useCoach();
  const left = included.filter((g) => !['done', 'error'].includes(analyses.get(g.id)?.status ?? '')).length;
  if (engineError) {
    return (
      <div className="analysis" role="alert">
        <p className="error-text">{engineError}</p>
        <button type="button" onClick={() => coach.retryAnalysis()}>Try again</button>
      </div>
    );
  }
  if (!left) return null;
  const percent = progress ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  return (
    <div className="analysis">
      <p>
        {settings.paused ? 'Analysis is paused.' : waitingForTab ? 'Analysis is running in another tab.' : `Analyzing your games. This one is ${percent}% done.`}{' '}
        {plural(left, 'game')} left.
      </p>
      {!settings.paused && !waitingForTab && <progress max={100} value={percent} aria-label="Progress on this game" />}
      <button type="button" className="plain" onClick={() => coach.updateSettings({ paused: !settings.paused })}>
        {settings.paused ? 'Resume' : 'Pause'}
      </button>
    </div>
  );
}
