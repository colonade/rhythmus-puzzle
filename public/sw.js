// Service Worker: macht die App offline nutzbar.
// Mit Netz kommt immer die aktuelle Fassung vom Server (und landet im Cache),
// ohne Netz die zuletzt geladene. Jede Fassung hat ihren eigenen Cache, damit
// sich alte und neue Dateien nie mischen.

const CACHE = 'rhythmus-puzzle-0.16';
const ASSETS = [
  './',
  'index.html',
  'css/app.css',
  'fonts/atkinson-next.woff2',
  'fonts/atkinson-mono.woff2',
  'js/boot.js',
  'js/app.js',
  'js/audio.js',
  'js/judge.js',
  'js/mic.js',
  'js/onset-worklet.js',
  'js/pieces.js',
  'js/store.js',
  'manifest.webmanifest',
  'favicon.ico',
  'favicon.svg',
  'icons/favicon-32.png',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' holt jede Datei wirklich vom Server, nicht aus dem Browser-Cache.
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // Immer beim Server nachfragen, ob es Neues gibt. Wichtig dort, wo der Server Dateien
      // minutenlang zwischenspeichern lässt (GitHub Pages).
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      // Kein Netz: die zuletzt geladene Fassung. Die Versionsangabe in der Adresse spielt dabei keine Rolle.
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      throw err;
    }
  })());
});
