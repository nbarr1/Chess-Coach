import { useEffect } from 'react';
import { coach, useCoach } from '../app/coach';
import { applyUpdate, useInstall } from '../app/install';
import { GamesPage } from './Games';
import { PracticePage } from './Practice';
import { ProgressPage } from './Progress';
import { ReviewPage } from './Review';
import { href, useRoute } from './route';
import { SettingsPage } from './Settings';
import { TodayPage } from './Today';

const NAV = [['today', 'Today'], ['games', 'Games'], ['practice', 'Practice'], ['progress', 'Progress'], ['settings', 'Settings']];

export function App() {
  const { status, notice } = useCoach();
  const { update } = useInstall();
  const [page, arg] = useRoute();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page, arg]);
  let content;
  if (status === 'loading') content = <p>Loading your games…</p>;
  else if (status === 'failed') {
    content = (
      <div className="empty">
        <h1>Your history can't be opened</h1>
        <p>This app stores your games in the browser. Check that you're not in a private window and that site data is allowed, then reload the page.</p>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  } else if (page === 'games') content = arg ? <ReviewPage key={arg} gameId={arg} /> : <GamesPage />;
  else if (page === 'practice') content = <PracticePage />;
  else if (page === 'progress') content = <ProgressPage />;
  else if (page === 'settings') content = <SettingsPage />;
  else content = <TodayPage />;

  return (
    <>
      <header className="top">
        <a className="brand" href={href('today')}>Chess coach</a>
        <nav aria-label="Main">
          {NAV.map(([id, label]) => (
            <a key={id} href={href(id)} aria-current={page === id ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
      </header>
      <main>
        {update && (
          <div className="notice" role="status">
            <p>A new version of the app is ready.</p>
            <button type="button" className="plain" onClick={applyUpdate}>Reload to update</button>
          </div>
        )}
        {notice && (
          <div className={`notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
            <p>{notice.text}</p>
            <button type="button" className="plain" onClick={coach.dismissNotice}>Dismiss</button>
          </div>
        )}
        {content}
      </main>
    </>
  );
}
