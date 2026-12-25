import '@fontsource-variable/bricolage-grotesque/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { coach } from './app/coach';
import { startOffline } from './app/install';
import { App } from './ui/App';
import './ui/style.css';

startOffline();
void coach.start();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
