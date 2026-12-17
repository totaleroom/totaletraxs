const CACHE_NAME = 'totale-traxs-v5';

const IS_DEV_PREVIEW_HOST =
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1' ||
  self.location.hostname.startsWith('ais-dev-');

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => IS_DEV_PREVIEW_HOST || key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(async () => {
        await self.clients.claim();
        if (!IS_DEV_PREVIEW_HOST) return;
        await self.registration.unregister();
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        await Promise.all(
          windowClients.map((client) =>
            'navigate' in client && typeof client.navigate === 'function'
              ? client.navigate(client.url).catch(() => undefined)
              : Promise.resolve()
          )
        );
      })
  );
});

const ASSET_PREFIXES = ['/assets/', '/fonts/', '/src/assets/', '/pwa-'];
const EXACT_ASSETS = new Set(['/icon.svg', '/apple-touch-icon.png', '/manifest.webmanifest']);

function isStaticAsset(pathname) {
  return ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix)) || EXACT_ASSETS.has(pathname);
}

self.addEventListener('fetch', (event) => {
  if (IS_DEV_PREVIEW_HOST) return;

  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/rpc/') ||
    url.pathname.startsWith('/internal/') ||
    url.pathname.startsWith('/__') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/')
  ) {
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok && !response.redirected) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && !response.redirected) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
    );
  }
});
