import handler, { createServerEntry } from '@tanstack/react-start/server-entry';
import { apiApp } from '../server/app.ts';

const LEGACY_DEV_SW_PATHS = new Set(['/dev-sw.js', '/service-worker.js']);

const LEGACY_DEV_SW_CLEANUP_JS = `
self.addEventListener('install', () => {
  void self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(async () => {
        await self.clients.claim();
        await self.registration.unregister();
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        await Promise.all(
          clients.map((client) =>
            'navigate' in client && typeof client.navigate === 'function'
              ? client.navigate(client.url).catch(() => undefined)
              : Promise.resolve()
          )
        );
      })
  );
});
`.trim();

export default createServerEntry({
  async fetch(request, opts) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/rpc/')) {
      return apiApp.fetch(request);
    }

    if (process.env.NODE_ENV !== 'production' && LEGACY_DEV_SW_PATHS.has(url.pathname)) {
      return new Response(LEGACY_DEV_SW_CLEANUP_JS, {
        status: 200,
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Service-Worker-Allowed': '/',
        },
      });
    }

    const response = await handler.fetch(request, opts);

    if (process.env.NODE_ENV !== 'production') {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }
    }

    return response;
  },
});
