import { useSyncExternalStore } from 'react';

const read = () => window.location.hash.replace(/^#\/?/, '') || 'today';
const subscribe = (fn: () => void) => {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
};

/** The current page and an optional argument, such as a game identifier. */
export function useRoute(): [string, string | undefined] {
  const [page, arg] = useSyncExternalStore(subscribe, read).split('/');
  let decoded: string | undefined;
  try {
    decoded = arg && decodeURIComponent(arg);
  } catch {
    decoded = undefined;
  }
  return [page, decoded];
}

export const href = (page: string, arg?: string) => `#/${page}${arg ? `/${encodeURIComponent(arg)}` : ''}`;
