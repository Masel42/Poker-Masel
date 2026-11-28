'use strict';
// Each Pages project owns its cache, even when several share one github.io origin.
const SCOPE = self.registration.scope;
const PREFIX = 'poker-masel:' + encodeURIComponent(SCOPE) + ':';
const CACHE = PREFIX + 'v0.7-pwa.4';
const ENTRY = new URL('index.html', SCOPE).href;
const ASSETS = ['index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png']
  .map(path => new URL(path, SCOPE).href);

self.addEventListener('install', event => {
  const requests = ASSETS.map(url => new Request(url, {cache:'reload'}));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      // Migrate v0.7 caches only if they actually contain this project's entry.
      if (key.startsWith('poker-masel-v')) {
        const old = await caches.open(key);
        if (await old.match(ENTRY)) await caches.delete(key);
      }
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        // A missing page or another HTML file must never replace the app shell.
        if (response.ok && [SCOPE, ENTRY].includes(url.origin + url.pathname)
            && (response.headers.get('content-type') || '').includes('text/html')) {
          try { await cache.put(ENTRY, response.clone()); } catch { /* Keep the online response. */ }
        }
        return response;
      } catch {
        return await cache.match(ENTRY) || Response.error();
      }
    })());
  } else if (ASSETS.includes(url.origin + url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => await cache.match(request, {ignoreSearch:true}) || fetch(request)));
  }
});
