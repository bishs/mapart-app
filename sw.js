// Build version stamped during `vite build` so every deploy produces a distinct waiting worker
const BUILD_ID = '2026-12-22T17:41:40.877Z';
const CACHE_NAME = `artmap-atelier-${BUILD_ID}`;

const CORE_SHELL = [
  './manifest.webmanifest',
  './favicon.svg',
  './pwa-192.png',
  './pwa-512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // Prompt mode: precache this version's exact index.html and its hashed JS/CSS bundles in the background,
  // and NEVER call self.skipWaiting() here so an active session is never interrupted mid-work.
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const htmlRes = await fetch(
        new Request('./index.html', { cache: 'reload' })
      );
      if (!htmlRes.ok) {
        throw new Error('Failed to precache index.html');
      }

      const htmlText = await htmlRes.clone().text();
      await cache.put('./index.html', htmlRes.clone());
      await cache.put('./', htmlRes);

      // Extract hashed ./assets/*.js and ./assets/*.css referenced by this exact build's index.html
      const assetMatches = htmlText.match(/\.\/assets\/[^"'\s>]+/g) || [];
      const urlsToPrecache = Array.from(
        new Set([...CORE_SHELL, ...assetMatches])
      );

      await Promise.all(
        urlsToPrecache.map(async (url) => {
          const res = await fetch(new Request(url, { cache: 'reload' }));
          if (res.ok) {
            await cache.put(url, res);
          }
        })
      );
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith('artmap-atelier-') && key !== CACHE_NAME
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept or cache sw.js itself so browser update checks always hit the network
  if (url.pathname.endsWith('/sw.js')) {
    return;
  }

  // Skip external live API endpoints from static cache
  if (
    url.hostname.includes('overpass') ||
    url.hostname.includes('open-meteo') ||
    url.hostname.includes('project-osrm')
  ) {
    return;
  }

  // Serve precached index.html locked to THIS active worker's CACHE_NAME so a waiting update
  // never leaks newer HTML/JS before the user taps Update.
  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.match('./index.html'))
        .then((cached) => cached || fetch(req, { cache: 'no-cache' }))
    );
    return;
  }

  // Serve precached assets from this worker's CACHE_NAME first, with runtime cache fallback
  event.respondWith(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req)
            .then((res) => {
              if (res && res.status === 200) {
                cache.put(req, res.clone());
              }
              return res;
            })
            .catch(() => caches.match(req));
        })
      )
  );
});
