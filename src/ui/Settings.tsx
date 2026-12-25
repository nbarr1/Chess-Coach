import { useState } from 'react';
import { coach, useCoach } from '../app/coach';
import { install, useInstall } from '../app/install';
import type { Settings, TimeClass } from '../core/types';
import type { Data } from '../io/db';
import { formatDate, plural, TIME } from './format';
import { UsernameForm } from './Import';

const CLASSES: TimeClass[] = ['rapid', 'blitz', 'bullet', 'daily'];

export function SettingsPage() {
  const { settings, games } = useCoach();
  const app = useInstall();
  const [pending, setPending] = useState<Data | 'erase' | null>(null);
  const [error, setError] = useState('');
  const save = (patch: Partial<Settings>) => coach.updateSettings(patch);
  return (
    <div className="settings">
      <h1>Settings</h1>
      <section>
        <h2>Player</h2>
        <UsernameForm label="Save and check for games" />
        {games.length > 0 && <p className="muted">If you change the username, games you already imported stay in your history.</p>}
      </section>
      <section>
        <h2>Games to include</h2>
        <fieldset>
          <legend className="visually-hidden">Time controls</legend>
          {CLASSES.map((t) => (
            <label key={t} className="check">
              <input
                type="checkbox" checked={settings.timeClasses.includes(t)}
                onChange={(e) => save({ timeClasses: e.target.checked ? [...settings.timeClasses, t] : settings.timeClasses.filter((x) => x !== t) })}
              />
              {TIME[t]}
            </label>
          ))}
        </fieldset>
        <p className="muted">Bullet is off by default because time pressure causes many of its mistakes.</p>
      </section>
      <section>
        <h2>Analysis</h2>
        <fieldset>
          <legend className="visually-hidden">Analysis depth</legend>
          <label className="check"><input type="radio" name="depth" checked={settings.depth === 'standard'} onChange={() => save({ depth: 'standard' })} />Standard, up to 1 second per position</label>
          <label className="check"><input type="radio" name="depth" checked={settings.depth === 'deep'} onChange={() => save({ depth: 'deep' })} />Deep, up to 3 seconds per position</label>
        </fieldset>
        <p className="muted">A change applies to games that haven't been analyzed yet.</p>
      </section>
      <section>
        <h2>Your history</h2>
        <p>Your history exists only in this browser. {settings.lastBackupAt ? `Your last backup was on ${formatDate(settings.lastBackupAt)}.` : "You haven't saved a backup."}</p>
        <div className="actions">
          <button type="button" onClick={() => coach.backup()}>Save a backup</button>
          <label className="button file">
            Restore a backup
            <input
              type="file" accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setError('');
                setPending(null);
                try {
                  setPending(coach.readBackup(await file.text()));
                } catch (err) {
                  setError(`${(err as Error).message} Nothing was changed.`);
                }
              }}
            />
          </label>
          <button type="button" className="danger" onClick={() => { setError(''); setPending('erase'); }}>Erase everything</button>
        </div>
        {error && <p role="alert" className="error-text">{error}</p>}
        {pending && (
          <div className="confirm" role="alertdialog" aria-labelledby="confirm-title">
            <p id="confirm-title">
              <b>{pending === 'erase' ? 'Erase your history from this browser?' : `Replace your history with this backup of ${plural(pending.games.length, 'game')}?`}</b>{' '}
              This removes the {plural(games.length, 'game')} stored here, along with their puzzles and results.
            </p>
            <div className="actions">
              <button
                type="button" className="danger" autoFocus
                onClick={async () => {
                  await coach.replaceAll(pending === 'erase' ? null : pending);
                  setPending(null);
                  window.location.hash = '#/today';
                }}
              >
                {pending === 'erase' ? 'Erase everything' : 'Replace history'}
              </button>
              <button type="button" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>
      <section>
        <h2>Install the app</h2>
        {app.installed ? <p>The app is installed on this device.</p> : (
          <>
            <p>Add the coach to your home screen or desktop. In Safari on an iPhone or iPad, choose <b>Share</b>, and then <b>Add to Home Screen</b>.</p>
            {app.prompt && <button type="button" onClick={() => install()}>Install</button>}
          </>
        )}
        <p>{app.offlineReady ? 'The app is ready to use without a connection.' : "The app isn't saved for offline use yet."} Importing from Chess.com always needs one.</p>
        <p className="muted">An installed app can keep its own separate history. If yours looks empty after you install it, use a backup to move it.</p>
      </section>
      <section>
        <h2>About</h2>
        <p>Analysis uses the <a href="https://github.com/nmrugg/stockfish.js">Stockfish chess engine</a>. Stockfish and this app are available under the <a href="./engine/LICENSE.txt">GNU General Public License, version 3</a>.</p>
      </section>
    </div>
  );
}
