import { Hono, type MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  createJsonBodyLimitMiddleware,
  createSecurityHeadersMiddleware,
  getTransitSharedSecret,
  hasValidOperatorSecret,
  readJsonBody,
} from './security.ts';
import {
  burnTransitDrop,
  getTransitBridgeStats,
  getTransitDropStatus,
  pullEncryptedTransitDrop,
  pushEncryptedTransitDrop,
  type TransitEnvelopePayload,
} from './transitBridgeService.ts';

export function createTransitApp(): Hono {
  const app = new Hono();

  app.use('*', createSecurityHeadersMiddleware('transit'));
  app.use('*', createJsonBodyLimitMiddleware());

  const requireTransitSharedSecret: MiddlewareHandler = async (c, next) => {
    const secret = getTransitSharedSecret();
    if (!secret || secret.length < 16) {
      return c.json({ error: 'Layanan transit belum dikonfigurasi.' }, 503);
    }
    if (!hasValidOperatorSecret(c, secret)) {
      return c.json({ error: 'Unauthorized transit relay request.' }, 401);
    }
    await next();
    return;
  };

  app.get('/api/health', (c) => {
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const secret = getTransitSharedSecret();
    if (!hasValidOperatorSecret(c, secret)) {
      return c.json({ ok: true });
    }
    return c.json({
      ok: true,
      serverRole: 'transit',
      serverTimeIso: new Date().toISOString(),
      transitBridge: {
        ...getTransitBridgeStats(),
        topology: 'dedicated_transit_node',
        secretConfigured: secret.length >= 16,
      },
    });
  });

  app.get('/internal/transit/status', requireTransitSharedSecret, (c) => {
    c.header('Cache-Control', 'no-store');
    const accountId = String(c.req.header('x-traxs-account-id') || '').trim();
    if (!accountId) {
      return c.json({ error: 'Missing X-Traxs-Account-Id header.' }, 400);
    }
    return c.json(getTransitDropStatus(accountId));
  });

  app.post('/internal/transit/push', requireTransitSharedSecret, async (c) => {
    const accountId = String(c.req.header('x-traxs-account-id') || '').trim();
    const senderDeviceId = String(c.req.header('x-traxs-device-id') || 'unknown').trim();
    const senderDeviceLabel = String(
      c.req.header('x-traxs-device-label') || 'Perangkat Terdaftar'
    ).trim();
    if (!accountId) {
      return c.json({ error: 'Missing X-Traxs-Account-Id header.' }, 400);
    }
    const { envelope, ttlMinutes } = await readJsonBody<{
      envelope?: TransitEnvelopePayload;
      ttlMinutes?: number;
    }>(c);
    if (!envelope) {
      return c.json({ error: 'Paket terenkripsi diperlukan.' }, 400);
    }
    const result = pushEncryptedTransitDrop({
      accountId,
      senderDeviceId,
      senderDeviceLabel,
      envelope,
      ttlMinutes,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    return c.json(result);
  });

  app.post('/internal/transit/pull', requireTransitSharedSecret, async (c) => {
    const accountId = String(c.req.header('x-traxs-account-id') || '').trim();
    if (!accountId) {
      return c.json({ error: 'Missing X-Traxs-Account-Id header.' }, 400);
    }
    const { burnImmediately } = await readJsonBody<{ burnImmediately?: boolean }>(c);
    const result = pullEncryptedTransitDrop(accountId, Boolean(burnImmediately));
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    return c.json(result);
  });

  app.post('/internal/transit/burn', requireTransitSharedSecret, async (c) => {
    const accountId = String(c.req.header('x-traxs-account-id') || '').trim();
    if (!accountId) {
      return c.json({ error: 'Missing X-Traxs-Account-Id header.' }, 400);
    }
    const { dropId, burnToken } = await readJsonBody<{ dropId?: string; burnToken?: string }>(c);
    return c.json(burnTransitDrop(accountId, dropId, burnToken));
  });

  app.delete('/internal/transit/drop', requireTransitSharedSecret, (c) => {
    const accountId = String(c.req.header('x-traxs-account-id') || '').trim();
    if (!accountId) {
      return c.json({ error: 'Missing X-Traxs-Account-Id header.' }, 400);
    }
    return c.json(burnTransitDrop(accountId));
  });

  app.all('*', (c) => c.json({ error: 'Not found.' }, 404));

  return app;
}
