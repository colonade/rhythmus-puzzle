// SPDX-License-Identifier: GPL-3.0-or-later
// Service Worker: macht die App offline nutzbar.
// Mit Netz kommt immer die aktuelle Fassung vom Server (und landet im Cache),
// ohne Netz die zuletzt geladene. Jede Fassung hat ihren eigenen Cache, damit
// sich alte und neue Dateien nie mischen.
// Läuft die App neben anderen Seiten auf derselben Domain (etwa unter /rhythmus/), fasst
// der Service Worker nur ihre eigenen Adressen und ihre eigenen Caches an.

const PREFIX = 'rhythmus-puzzle-';
const CACHE = 'rhythmus-puzzle-0.66.0';
const ASSETS = [
  './',
  'index.html',
  'css/app.css',
  'fonts/atkinson-next.woff2',
  'fonts/atkinson-mono.woff2',
  'fonts/bravura-rhythm.woff2',
  'fonts/harmonie-vorzeichen.woff2',
  'fonts/harmonie-noten.woff2',
  'js/boot.js',
  'js/app.js',
  'js/audio.js',
  'js/calib.js',
  'js/game.js',
  'js/learn.js',
  'js/loopback.js',
  'js/judge.js',
  'js/mic.js',
  'js/notation.js',
  'js/onset-worklet.js',
  'js/pieces.js',
  'js/sensitivity.js',
  'js/store.js',
  'harmonie/',
  'harmonie/index.html',
  'harmonie/harmonie.css',
  'harmonie/app.js',
  'harmonie/theorie.js',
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Unter dieser Adresse wird eine Antwort gespeichert: ohne den Zusatz ?neu=…, den „Neu laden"
// anhängt. Sonst sammelte jeder Klick darauf einen weiteren Eintrag an.
function cacheKey(url) {
  const u = new URL(url);
  u.searchParams.delete('neu');
  return u.href;
}

const NET_WAIT = 3000; // ms

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = cacheKey(req.url);
    // Immer beim Server nachfragen, ob es Neues gibt. Wichtig dort, wo der Server Dateien
    // minutenlang zwischenspeichern lässt (GitHub Pages). Die Antwort kommt auch dann in den
    // Speicher, wenn sie zu spät kommt.
    const net = fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok) cache.put(key, res.clone()).catch(() => { /* Speicher voll: ohne Cache weiter */ });
      return res;
    });
    event.waitUntil(net.catch(() => { /* kein Netz */ }));
    try {
      // Schlechtes Netz (Proberaum, Keller): nicht ewig warten, sondern nach NET_WAIT die gespeicherte Fassung
      return await Promise.race([net, new Promise((_, reject) => setTimeout(() => reject(new Error('langsam')), NET_WAIT))]);
    } catch (err) {
      // Kein oder langsames Netz: die zuletzt geladene Fassung. Zuerst genau diese Adresse (mit
      // Versionsangabe), sonst dieselbe Datei aus der vorinstallierten Fassung.
      const cached = (await cache.match(key)) || (await cache.match(req, { ignoreSearch: true }));
      if (cached) return cached;
      return net; // nichts gespeichert: weiter aufs Netz warten
    }
  })());
});
