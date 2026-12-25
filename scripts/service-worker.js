// The build replaces both constants. See scripts/offline-plugin.mjs.
const VERSION = '__VERSION__';
const FILES = __FILES__;

const PREFIX = `chess-coach:${self.registration.scope}:`;
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
});

// A new version waits until the player chooses to reload, so one page never mixes two versions.
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const stored = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (stored) return stored;
      const page = request.mode === 'navigate' && (await cache.match('./index.html', { ignoreVary: true }));
      return page || fetch(request);
    }),
  );
});
