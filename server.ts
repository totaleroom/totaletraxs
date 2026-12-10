import { serveStatic } from '@hono/bun';
import { Hono } from 'hono';
import path from 'node:path';
import { createSecurityHeadersMiddleware, resolveServerRole } from './server/security.ts';

interface StartServerEntry {
  fetch: (request: Request) => Promise<Response> | Response;
}

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const serverRole = resolveServerRole();
const MAX_REQUEST_BODY_BYTES = 32 * 1024 * 1024;

if (serverRole === 'transit') {
  const { createTransitApp } = await import('./server/transitApp.ts');
  const transitApp = createTransitApp();

  Bun.serve({
    hostname: '0.0.0.0',
    port: PORT,
    maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
    fetch(req, server) {
      return transitApp.fetch(req, server);
    },
  });

  console.log(`Totale Traxs RAM Transit Node listening on http://0.0.0.0:${PORT}`);
} else {
  const { apiApp } = await import('./server/app.ts');
  const serverEntryPath = path.resolve(import.meta.dir, 'dist/server/server.js');
  const startModule = (await import(serverEntryPath)) as { default: StartServerEntry };
  const startEntry = startModule.default;

  const app = new Hono();

  app.use('*', createSecurityHeadersMiddleware(serverRole));
  app.route('/', apiApp);
  app.use('/*', serveStatic({ root: './dist/client' }));
  app.all('/assets/*', (c) => c.text('Asset not found', 404));
  app.all('/fonts/*', (c) => c.text('Font not found', 404));
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));
  app.all('*', (c) => startEntry.fetch(c.req.raw));

  Bun.serve({
    hostname: '0.0.0.0',
    port: PORT,
    maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
    fetch(req, server) {
      return app.fetch(req, server);
    },
  });

  console.log(`Totale Traxs Bun/Hono server (${serverRole}) running on http://0.0.0.0:${PORT}`);
}
