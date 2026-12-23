const CACHE_NAME = 'cytlex-app-shell-__CYTLEX_BUILD_ID__';
const APP_ROOT = new URL('./', self.registration.scope);
const ASSET_PATTERN = /\.(?:js|jsx|mjs|css|woff2?|ttf|svg|webmanifest)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(APP_ROOT, { cache: 'reload' });
      if (response.ok) {
        await cache.put(APP_ROOT, response.clone());
        const html = await response.text();
        const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
          .map((match) => new URL(match[1], APP_ROOT))
          .filter((url) => url.origin === self.location.origin && ASSET_PATTERN.test(url.pathname));
        await Promise.allSettled(assets.map(async (url) => {
          const asset = await fetch(url, { cache: 'reload' });
          if (asset.ok) await cache.put(url, asset);
        }));
      }
    } catch {}
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('cytlex-app-shell-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (
      await caches.match(APP_ROOT) || Response.error()
    )));
    return;
  }

  if (!ASSET_PATTERN.test(url.pathname) && !url.pathname.includes('/src/') && url.pathname !== '/@vite/client') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      return await cache.match(request) || Response.error();
    }
  })());
});
