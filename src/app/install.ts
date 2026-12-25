import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

interface InstallState {
  /** Set when the browser can show its own install prompt. */
  prompt: InstallPrompt | null;
  installed: boolean;
  /** A new version that is downloaded and waiting. */
  update: ServiceWorker | null;
  offlineReady: boolean;
}

let state: InstallState = {
  prompt: null,
  installed: window.matchMedia('(display-mode: standalone)').matches,
  update: null,
  offlineReady: false,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<InstallState>) => {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
};

export const useInstall = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );

export async function install() {
  const { prompt } = state;
  // A browser accepts each prompt only once.
  set({ prompt: null });
  await prompt?.prompt();
}

export function applyUpdate() {
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  state.update?.postMessage('activate');
}

export function startOffline() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    set({ prompt: e as InstallPrompt });
  });
  window.addEventListener('appinstalled', () => set({ installed: true, prompt: null }));
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  void navigator.serviceWorker
    .register('./sw.js')
    .then((registration) => {
      const check = () => {
        if (registration.waiting && navigator.serviceWorker.controller) set({ update: registration.waiting });
        if (registration.active) set({ offlineReady: true });
      };
      check();
      registration.addEventListener('updatefound', () => {
        registration.installing?.addEventListener('statechange', check);
      });
      registration.installing?.addEventListener('statechange', check);
      // An installed app can stay open for days, so look for updates when it returns to view.
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) void registration.update().catch(() => {});
      });
    })
    .catch(() => {
      // The app still works online when offline storage is unavailable.
    });
}
