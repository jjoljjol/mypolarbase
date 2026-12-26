/* MyPolarBase — offline shell service worker (AIorSI)
 * Caches the page shell only. Journal entries, settings and timer totals live in
 * localStorage and are never touched by the service worker.
 *
 * Cache strategy (v42):
 *  - Navigations and index.html / directory requests are ALWAYS network-first
 *    (bypassing the HTTP cache with cache:'no-store'), falling back to the cached
 *    shell only when offline — so a new deploy can never be hidden behind an old
 *    cached index.html (the "theme rolled back" bug).
 *  - Static assets (icons, manifest, cabin skin artwork assets/skins/*.webp) are
 *    stale-while-revalidate: precached on install and refreshed in the background.
 *  - A new worker takes over immediately: skipWaiting() on install + clients.claim().
 */
const CACHE = 'mypolarbase-v42';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './assets/skins/cabin_pixel_desktop.webp',
  './assets/skins/cabin_pixel_mobile.webp',
  './assets/skins/cozy_real_desktop.webp',
  './assets/skins/cozy_real_mobile.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isDocRequest(req, url) {
  if (req.mode === 'navigate') return true;
  const p = url.pathname;
  return p.endsWith('/') || p.endsWith('/index.html');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isDocRequest(req, url)) {
    /* network-first: fresh index.html whenever online, cached shell only offline */
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => {
              cache.put('./index.html', copy.clone()).catch(() => {});
              if (url.pathname.endsWith('/')) cache.put('./', copy).catch(() => {});
            }).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./')))
    );
    return;
  }

  /* static assets: stale-while-revalidate */
  event.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
