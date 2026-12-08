/* Service Worker – macht die App offline nutzbar.
 * Bei jeder Änderung an App-Dateien VERSION erhöhen, damit alle Geräte die neuen Dateien bekommen. */
'use strict';

const VERSION = 'v8';
const APP_CACHE = 'nk-app-' + VERSION;
const FONT_CACHE = 'nk-fonts-v1';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './pitch.js',
  './store.js',
  './content.js',
  './data/content.json',
  './app.js',
  './exercises.js',
  './haptics.js',
  './recorder.js',
  './progress.js',
  './pwa.js',
  './sync.js',
  './chat.js',
  './vendor/atproto-oauth.js',
  './manifest.webmanifest',
  './assets/logo.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png',
  './assets/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('nk-app-') && k !== APP_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: einmal laden, danach aus dem Cache (ändern sich nie)
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(req, FONT_CACHE));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Seitenaufrufe (auch mit #uebungen usw.) → immer die App-Shell
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, './index.html'));
    return;
  }

  // Inhalte (content.json): immer erst online versuchen, damit neue Wörter/Sätze sofort da sind
  if (url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(req, url.pathname.replace(/^.*\/data\//, './data/')));
    return;
  }

  // App-Dateien: sofort aus dem Cache, im Hintergrund aktualisieren
  event.respondWith(staleWhileRevalidate(req));
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

async function networkFirst(req, fallbackUrl) {
  const cache = await caches.open(APP_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(fallbackUrl, res.clone());
    return res;
  } catch (_) {
    return (await cache.match(fallbackUrl)) || (req.mode === 'navigate' && (await cache.match('./'))) || Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(APP_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const update = fetch(req)
    .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
    .catch(() => null);
  return hit || (await update) || Response.error();
}
