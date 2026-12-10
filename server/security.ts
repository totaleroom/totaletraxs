import crypto from 'crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';

type ConnInfoFn = (c: Context) => { remote: { address?: string } };
let bunGetConnInfo: ConnInfoFn | null = null;
if (typeof Bun !== 'undefined') {
  const bunAdapter = await import('@hono/bun');
  bunGetConnInfo = bunAdapter.getConnInfo;
}

export type ServerRole = 'full' | 'app' | 'transit';

export function resolveServerRole(): ServerRole {
  const raw = (process.env.SERVER_ROLE || 'full').trim().toLowerCase();
  if (raw === 'transit' || raw === 'app') return raw;
  return 'full';
}

export function getTransitSharedSecret(): string {
  return (process.env.TRANSIT_SHARED_SECRET || '').trim();
}

export function getValidatedTransitBridgeUrl(): string | null {
  const raw = (process.env.TRANSIT_BRIDGE_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function constantTimeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveTrustProxyHops(isProduction: boolean): number {
  const rawTrustProxy = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (rawTrustProxy === 'false' || rawTrustProxy === '0') {
    return 0;
  }
  if (rawTrustProxy && /^\d+$/.test(rawTrustProxy)) {
    return Number(rawTrustProxy);
  }
  return isProduction ? 1 : 0;
}

export function getClientIp(c: Context, trustProxyHops: number): string {
  if (trustProxyHops > 0) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) {
      const parts = xff
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length > 0) {
        return parts[Math.max(0, parts.length - trustProxyHops)];
      }
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) return realIp;
  }

  if (!bunGetConnInfo) return 'unknown';

  try {
    return bunGetConnInfo(c).remote.address || 'unknown';
  } catch {
    return 'unknown';
  }
}

export function extractBearerToken(c: Context): string | undefined {
  const header = c.req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

export function hasValidOperatorSecret(c: Context, transitSharedSecret: string): boolean {
  if (!transitSharedSecret || transitSharedSecret.length < 16) return false;
  const incoming = String(c.req.header('x-transit-secret') || '');
  return constantTimeSecretEqual(incoming, transitSharedSecret);
}

export async function readJsonBody<T extends Record<string, unknown>>(c: Context): Promise<T> {
  try {
    const parsed = await c.req.json();
    if (parsed && typeof parsed === 'object') {
      return parsed as T;
    }
    return {} as T;
  } catch {
    return {} as T;
  }
}

export function sendRateLimitError(c: Context, retryAfterSec: number, error: string): Response {
  c.header('Retry-After', String(retryAfterSec));
  return c.json({ error }, 429);
}

export function createJsonBodyLimitMiddleware(): MiddlewareHandler {
  return bodyLimit({
    maxSize: 28 * 1024 * 1024,
    onError: (c) => c.json({ error: 'Request payload exceeds the 28 MB limit.' }, 413),
  });
}

const DEFAULT_APP_CSP =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'";
const TRANSIT_CSP = "default-src 'none'; frame-ancestors 'none'";

export function createSecurityHeadersMiddleware(
  serverRole: ServerRole,
  isProduction?: boolean
): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const prod = isProduction ?? process.env.NODE_ENV === 'production';
    c.res.headers.set('X-Content-Type-Options', 'nosniff');
    c.res.headers.set('X-Frame-Options', 'DENY');
    c.res.headers.set('Referrer-Policy', 'no-referrer');
    c.res.headers.set(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
    );
    c.res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    if (prod) {
      c.res.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      if (!c.res.headers.has('Content-Security-Policy')) {
        c.res.headers.set(
          'Content-Security-Policy',
          serverRole === 'transit' ? TRANSIT_CSP : DEFAULT_APP_CSP
        );
      }
    }
  };
}
