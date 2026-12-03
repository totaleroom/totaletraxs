import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  compareProjectsRoundTrip,
  extractMppBinaryToCanonical,
  extractMsProjectPdfToCanonical,
  getDocumentEngineStatus,
  getValidatedSidecarUrl,
  inspectMppBinaryBuffer,
  inspectMppDiagnostics,
  parseMspdiXmlToCanonical,
  serializeProjectToMspdiXml,
  validateProjectForExport,
} from './server/documentEngine.ts';
import { interpretNaturalLanguageCommand } from './server/assistantService.ts';
import {
  type AccountStatus,
  activateDeviceWithUniqueCode,
  adminActivateMemberAndIssueCode,
  adminCreateUniqueCode,
  adminDeleteAccount,
  adminRevealCode,
  adminRevokeCode,
  adminRevokeDevice,
  adminUpdateAccount,
  AuthRegistryCorruptionError,
  checkAuthRateLimit,
  getAdminOverview,
  getBootstrapStatus,
  loginByDeviceFingerprint,
  loginSuperAdmin,
  type PublicAccountSummary,
  type PublicDeviceSummary,
  requestMemberAccess,
  revokeAuthenticatedSession,
  type SessionTokenPayload,
  setupInitialSuperAdmin,
  verifyAuthenticatedSession,
} from './server/authService.ts';
import {
  burnTransitDrop,
  getTransitBridgeStats,
  getTransitDropStatus,
  pullEncryptedTransitDrop,
  pushEncryptedTransitDrop,
  type TransitEnvelopePayload,
} from './server/transitBridgeService.ts';
import type { Project, Task } from './src/types/project.ts';

interface AuthenticatedRequest extends express.Request {
  auth?: {
    session: SessionTokenPayload;
    account: PublicAccountSummary;
    device: PublicDeviceSummary;
    pendingAccessRequestsCount: number;
  };
}

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function getClientIp(req: express.Request): string {
  // Relies on Express `trust proxy` configuration rather than blindly trusting raw X-Forwarded-For[0]
  return req.ip || req.socket.remoteAddress || 'unknown';
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_UPLOAD_BUFFER_BYTES = 20 * 1024 * 1024;

type ServerRole = 'full' | 'app' | 'transit';

function resolveServerRole(): ServerRole {
  const raw = (process.env.SERVER_ROLE || 'full').trim().toLowerCase();
  if (raw === 'transit' || raw === 'app') return raw;
  return 'full';
}

function getValidatedTransitBridgeUrl(): string | null {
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

function constantTimeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;
  const serverRole = resolveServerRole();
  const remoteTransitBridgeUrl = getValidatedTransitBridgeUrl();
  const transitSharedSecret = (process.env.TRANSIT_SHARED_SECRET || '').trim();

  // Configure proxy trust explicitly (default 1 hop for Traefik/Nginx in production; false in local direct dev)
  const rawTrustProxy = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (rawTrustProxy === 'false' || rawTrustProxy === '0') {
    app.set('trust proxy', false);
  } else if (rawTrustProxy && /^\d+$/.test(rawTrustProxy)) {
    app.set('trust proxy', Number(rawTrustProxy));
  } else if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(express.json({ limit: '28mb' }));

  // === Dedicated Instabox Transit Node Mode (SERVER_ROLE=transit) ===
  // Stateless, 100% RAM-only E2EE ciphertext drop-box; exposes zero SPA or auth storage.
  if (serverRole === 'transit') {
    const requireTransitSharedSecret: express.RequestHandler = (req, res, next) => {
      if (!transitSharedSecret || transitSharedSecret.length < 16) {
        res.status(503).json({
          error:
            'TRANSIT_SHARED_SECRET (>= 16 chars) belum dikonfigurasi pada node Instabox Transit.',
        });
        return;
      }
      const incoming = String(req.headers['x-transit-secret'] || '');
      if (!constantTimeSecretEqual(incoming, transitSharedSecret)) {
        res.status(401).json({ error: 'Unauthorized transit relay request.' });
        return;
      }
      next();
    };

    app.get('/api/health', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.json({
        ok: true,
        serverRole: 'transit',
        serverTimeIso: new Date().toISOString(),
        transitBridge: {
          ...getTransitBridgeStats(),
          topology: 'dedicated_transit_node',
          secretConfigured: transitSharedSecret.length >= 16,
        },
      });
    });

    app.get('/internal/transit/status', requireTransitSharedSecret, (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const accountId = String(req.headers['x-traxs-account-id'] || '').trim();
      if (!accountId) {
        res.status(400).json({ error: 'Missing X-Traxs-Account-Id header.' });
        return;
      }
      res.json(getTransitDropStatus(accountId));
    });

    app.post('/internal/transit/push', requireTransitSharedSecret, (req, res) => {
      const accountId = String(req.headers['x-traxs-account-id'] || '').trim();
      const senderDeviceId = String(req.headers['x-traxs-device-id'] || 'unknown').trim();
      const senderDeviceLabel = String(
        req.headers['x-traxs-device-label'] || 'Perangkat Terdaftar'
      ).trim();
      if (!accountId) {
        res.status(400).json({ error: 'Missing X-Traxs-Account-Id header.' });
        return;
      }
      const { envelope, ttlMinutes } = (req.body || {}) as {
        envelope?: TransitEnvelopePayload;
        ttlMinutes?: number;
      };
      if (!envelope) {
        res.status(400).json({ error: 'Paket terenkripsi diperlukan.' });
        return;
      }
      const result = pushEncryptedTransitDrop({
        accountId,
        senderDeviceId,
        senderDeviceLabel,
        envelope,
        ttlMinutes,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    });

    app.post('/internal/transit/pull', requireTransitSharedSecret, (req, res) => {
      const accountId = String(req.headers['x-traxs-account-id'] || '').trim();
      if (!accountId) {
        res.status(400).json({ error: 'Missing X-Traxs-Account-Id header.' });
        return;
      }
      const { burnImmediately } = (req.body || {}) as { burnImmediately?: boolean };
      const result = pullEncryptedTransitDrop(accountId, Boolean(burnImmediately));
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    });

    app.post('/internal/transit/burn', requireTransitSharedSecret, (req, res) => {
      const accountId = String(req.headers['x-traxs-account-id'] || '').trim();
      if (!accountId) {
        res.status(400).json({ error: 'Missing X-Traxs-Account-Id header.' });
        return;
      }
      const { dropId, burnToken } = (req.body || {}) as { dropId?: string; burnToken?: string };
      res.json(burnTransitDrop(accountId, dropId, burnToken));
    });

    app.delete('/internal/transit/drop', requireTransitSharedSecret, (req, res) => {
      const accountId = String(req.headers['x-traxs-account-id'] || '').trim();
      if (!accountId) {
        res.status(400).json({ error: 'Missing X-Traxs-Account-Id header.' });
        return;
      }
      res.json(burnTransitDrop(accountId));
    });

    app.use((_req, res) => {
      res.status(404).json({ error: 'Instabox transit node serves /api/health and /internal/transit/* only.' });
    });

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`Totale Traxs Instabox RAM Transit Node listening on http://0.0.0.0:${PORT}`);
    });
    return;
  }

  const requireAuthenticatedMember: express.RequestHandler = (req, res, next) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthenticatedSession(token);
    if (!verified.ok) {
      res.status(verified.status).json({ error: verified.error });
      return;
    }
    (req as AuthenticatedRequest).auth = {
      session: verified.session,
      account: verified.account,
      device: verified.device,
      pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
    };
    next();
  };

  const requireSuperAdmin: express.RequestHandler = (req, res, next) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthenticatedSession(token);
    if (!verified.ok) {
      res.status(verified.status).json({ error: verified.error });
      return;
    }
    if (verified.account.role !== 'super_admin') {
      res.status(403).json({ error: 'Akses ditolak. Hanya Super Administrator yang diizinkan.' });
      return;
    }
    (req as AuthenticatedRequest).auth = {
      session: verified.session,
      account: verified.account,
      device: verified.device,
      pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
    };
    next();
  };

  // Active split-node health probe cache (10s TTL, bypassed with ?probe=1)
  let remoteProbeCache: {
    checkedAt: number;
    reachable: boolean;
    latencyMs: number | null;
    error?: string;
  } | null = null;

  async function probeRemoteTransitNode(forceFresh = false): Promise<{
    reachable: boolean;
    latencyMs: number | null;
    status: 'healthy' | 'unreachable' | 'not_configured';
    error?: string;
  }> {
    if (!remoteTransitBridgeUrl) {
      return { reachable: false, latencyMs: null, status: 'not_configured' };
    }
    const now = Date.now();
    if (!forceFresh && remoteProbeCache && now - remoteProbeCache.checkedAt < 10_000) {
      return {
        reachable: remoteProbeCache.reachable,
        latencyMs: remoteProbeCache.latencyMs,
        status: remoteProbeCache.reachable ? 'healthy' : 'unreachable',
        error: remoteProbeCache.error,
      };
    }
    const started = Date.now();
    try {
      const resp = await fetch(`${remoteTransitBridgeUrl}/api/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(2500),
      });
      const latencyMs = Date.now() - started;
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; serverRole?: string };
      const ok = resp.ok && payload.ok === true;
      remoteProbeCache = {
        checkedAt: now,
        reachable: ok,
        latencyMs,
        error: ok ? undefined : `HTTP ${resp.status}`,
      };
      return {
        reachable: ok,
        latencyMs,
        status: ok ? 'healthy' : 'unreachable',
        error: remoteProbeCache.error,
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : 'Connection failed';
      remoteProbeCache = { checkedAt: now, reachable: false, latencyMs, error: msg };
      return { reachable: false, latencyMs, status: 'unreachable', error: msg };
    }
  }

  // === Core Health Route ===

  app.get('/api/health', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const forceProbe = req.query.probe === '1' || req.query.probe === 'true';
    const probe = await probeRemoteTransitNode(forceProbe);
    res.json({
      ok: true,
      serverRole,
      serverTimeIso: new Date().toISOString(),
      engine: getDocumentEngineStatus(),
      transitBridge: {
        ...getTransitBridgeStats(),
        topology: remoteTransitBridgeUrl ? 'split_remote_relay' : 'local_ram_only',
        remoteRelayConfigured: Boolean(remoteTransitBridgeUrl),
        remoteRelayReachable: remoteTransitBridgeUrl ? probe.reachable : null,
        remoteRelayStatus: probe.status,
        remoteRelayLatencyMs: probe.latencyMs,
        ...(probe.error ? { remoteRelayError: probe.error } : {}),
      },
      assistantAvailable: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  // === Auth, Unique Code & Device Fingerprint Routes ===

  app.get('/api/auth/bootstrap-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      res.json(getBootstrapStatus());
    } catch (err) {
      if (err instanceof AuthRegistryCorruptionError) {
        res.status(503).json({
          error: 'Auth registry rusak dan ditolak reset otomatis demi keamanan. Periksa backup forensik di volume VPS2.',
        });
        return;
      }
      res.status(500).json({ error: 'Gagal memeriksa status inisialisasi auth.' });
    }
  });

  app.post('/api/auth/request-access', (req, res) => {
    const rl = checkAuthRateLimit(`req:${getClientIp(req)}`, 15);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan. Coba lagi dalam ${rl.retryAfterSec} detik.`,
      });
      return;
    }
    const { displayName, email, workspaceLabel, note } = (req.body || {}) as {
      displayName?: string;
      email?: string;
      workspaceLabel?: string;
      note?: string;
    };
    const result = requestMemberAccess({
      displayName: displayName || '',
      email: email || '',
      workspaceLabel,
      note,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error, status: result.status });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/activate-device', (req, res) => {
    const rl = checkAuthRateLimit(`act:${getClientIp(req)}`, 20);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan kode. Coba lagi dalam ${rl.retryAfterSec} detik.`,
      });
      return;
    }
    const body = (req.body || {}) as {
      uniqueCode?: string;
      email?: string;
      displayName?: string;
      workspaceLabel?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    };
    const result = activateDeviceWithUniqueCode({
      uniqueCode: body.uniqueCode || '',
      email: body.email,
      displayName: body.displayName,
      workspaceLabel: body.workspaceLabel,
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      deviceLabel: body.deviceLabel,
      platform: body.platform,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/fingerprint-login', (req, res) => {
    const rl = checkAuthRateLimit(`fp:${getClientIp(req)}`, 25);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan login. Coba lagi dalam ${rl.retryAfterSec} detik.`,
      });
      return;
    }
    const body = (req.body || {}) as {
      deviceId?: string;
      deviceFingerprint?: string;
      email?: string;
    };
    const result = loginByDeviceFingerprint({
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      email: body.email,
    });
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/verify-session', (req, res) => {
    const token = extractBearerToken(req);
    const body = (req.body || {}) as {
      deviceId?: string;
      deviceFingerprint?: string;
    };
    const verified = verifyAuthenticatedSession(token, {
      deviceId: body.deviceId,
      deviceFingerprint: body.deviceFingerprint,
    });
    if (!verified.ok) {
      res.status(verified.status).json({ ok: false, error: verified.error });
      return;
    }
    res.json({
      ok: true,
      account: verified.account,
      device: verified.device,
      pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
    });
  });

  app.post('/api/auth/admin/setup', (req, res) => {
    const rl = checkAuthRateLimit(`adm_setup:${getClientIp(req)}`, 10);
    if (!rl.allowed) {
      res.status(429).json({ error: `Coba lagi dalam ${rl.retryAfterSec} detik.` });
      return;
    }
    const body = (req.body || {}) as {
      email?: string;
      password?: string;
      displayName?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    };
    const result = setupInitialSuperAdmin({
      email: body.email || '',
      password: body.password || '',
      displayName: body.displayName,
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      deviceLabel: body.deviceLabel,
      platform: body.platform,
    });
    if (!result.ok) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/admin/login', (req, res) => {
    const rl = checkAuthRateLimit(`adm_login:${getClientIp(req)}`, 15);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan login Admin. Coba lagi dalam ${rl.retryAfterSec} detik.`,
      });
      return;
    }
    const body = (req.body || {}) as {
      email?: string;
      password?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    };
    const result = loginSuperAdmin({
      email: body.email || '',
      password: body.password || '',
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      deviceLabel: body.deviceLabel,
      platform: body.platform,
    });
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    const result = revokeAuthenticatedSession(token);
    res.json({ ok: true, revoked: result.revoked });
  });

  // === Protected Super Administrator Routes ===

  app.get('/api/admin/overview', requireSuperAdmin, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getAdminOverview());
  });

  app.post('/api/admin/accounts/:accountId/activate', requireSuperAdmin, (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const { maxDevices, expiresInDays, issueCode } = (req.body || {}) as {
      maxDevices?: number;
      expiresInDays?: number | null;
      issueCode?: boolean;
    };
    const result = adminActivateMemberAndIssueCode({
      accountId: req.params.accountId,
      createdBy: auth.account.email,
      maxDevices,
      expiresInDays,
      issueCode,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.patch('/api/admin/accounts/:accountId', requireSuperAdmin, (req, res) => {
    const { status, maxDevices, displayName, workspaceLabel } = (req.body || {}) as {
      status?: AccountStatus;
      maxDevices?: number;
      displayName?: string;
      workspaceLabel?: string;
    };
    const result = adminUpdateAccount(req.params.accountId, {
      status,
      maxDevices,
      displayName,
      workspaceLabel,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.delete('/api/admin/accounts/:accountId', requireSuperAdmin, async (req, res) => {
    const accountId = String(req.params.accountId || '').trim();
    if (!accountId) {
      res.status(400).json({ error: 'Account ID diperlukan.' });
      return;
    }
    const result = adminDeleteAccount(accountId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    // Burn any active ephemeral RAM drop for this account locally and on Instabox if split-node is active
    let transitDropBurned = burnTransitDrop(accountId).burned;
    if (remoteTransitBridgeUrl && transitSharedSecret.length >= 16) {
      try {
        const upstream = await fetch(`${remoteTransitBridgeUrl}/internal/transit/drop`, {
          method: 'DELETE',
          headers: {
            'X-Transit-Secret': transitSharedSecret,
            'X-Traxs-Account-Id': accountId,
          },
          signal: AbortSignal.timeout(5_000),
        });
        if (upstream.ok) {
          const body = (await upstream.json().catch(() => ({}))) as { burned?: boolean };
          if (body.burned) transitDropBurned = true;
        }
      } catch {
        // Non-blocking: Instabox drops auto-expire in RAM regardless
      }
    }

    res.json({
      ...result,
      transitDropBurned,
    });
  });

  app.delete('/api/admin/accounts/:accountId/devices/:deviceId', requireSuperAdmin, (req, res) => {
    const result = adminRevokeDevice(req.params.accountId, req.params.deviceId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/codes', requireSuperAdmin, (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const { label, assignedAccountId, assignedEmail, maxDevices, expiresInDays } = (req.body ||
      {}) as {
      label?: string;
      assignedAccountId?: string | null;
      assignedEmail?: string | null;
      maxDevices?: number;
      expiresInDays?: number | null;
    };
    const result = adminCreateUniqueCode({
      createdBy: auth.account.email,
      label,
      assignedAccountId,
      assignedEmail,
      maxDevices,
      expiresInDays,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/codes/:codeId/revoke', requireSuperAdmin, (req, res) => {
    const result = adminRevokeCode(req.params.codeId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/admin/codes/:codeId/reveal', requireSuperAdmin, (req, res) => {
    const result = adminRevealCode(req.params.codeId);
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // === Zero-Storage Ephemeral RAM Drop-Box Transit Bridge (E2EE Cross-Device Sync) ===
  // When TRANSIT_BRIDGE_URL is configured (VPS #2 Instabox), VPS #1 verifies the member session
  // first and transparently forwards the encrypted payload over an authenticated server-to-server hop.

  async function proxyToRemoteTransitNode(
    res: express.Response,
    method: 'GET' | 'POST' | 'DELETE',
    internalPath: string,
    auth: NonNullable<AuthenticatedRequest['auth']>,
    body?: unknown
  ): Promise<boolean> {
    if (!remoteTransitBridgeUrl) return false;
    if (!transitSharedSecret || transitSharedSecret.length < 16) {
      res.status(503).json({
        error: 'TRANSIT_SHARED_SECRET (>= 16 chars) wajib diisi saat TRANSIT_BRIDGE_URL aktif.',
      });
      return true;
    }

    try {
      const headers: Record<string, string> = {
        'X-Transit-Secret': transitSharedSecret,
        'X-Traxs-Account-Id': auth.account.id,
        'X-Traxs-Device-Id': auth.device.deviceId,
        'X-Traxs-Device-Label': auth.device.label,
      };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const upstream = await fetch(`${remoteTransitBridgeUrl}${internalPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });

      const payload = await upstream.json().catch(() => ({
        error: 'Respon tidak valid dari node Instabox Transit.',
      }));
      res.status(upstream.status).json(payload);
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? 'Node Instabox Transit timeout saat memproses paket sync.'
          : 'Node Instabox Transit tidak dapat dijangkau dari VPS utama.',
      });
    }
    return true;
  }

  app.get('/api/transit/status', requireAuthenticatedMember, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = (req as AuthenticatedRequest).auth!;
    if (await proxyToRemoteTransitNode(res, 'GET', '/internal/transit/status', auth)) return;
    res.json(getTransitDropStatus(auth.account.id));
  });

  app.post('/api/transit/push', requireAuthenticatedMember, async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const { envelope, ttlMinutes } = (req.body || {}) as {
      envelope?: TransitEnvelopePayload;
      ttlMinutes?: number;
    };
    if (!envelope) {
      res.status(400).json({ error: 'Paket terenkripsi diperlukan.' });
      return;
    }
    if (
      await proxyToRemoteTransitNode(res, 'POST', '/internal/transit/push', auth, {
        envelope,
        ttlMinutes,
      })
    ) {
      return;
    }
    const result = pushEncryptedTransitDrop({
      accountId: auth.account.id,
      senderDeviceId: auth.device.deviceId,
      senderDeviceLabel: auth.device.label,
      envelope,
      ttlMinutes,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/transit/pull', requireAuthenticatedMember, async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const { burnImmediately } = (req.body || {}) as { burnImmediately?: boolean };
    if (
      await proxyToRemoteTransitNode(res, 'POST', '/internal/transit/pull', auth, {
        burnImmediately: Boolean(burnImmediately),
      })
    ) {
      return;
    }
    const result = pullEncryptedTransitDrop(auth.account.id, Boolean(burnImmediately));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/transit/burn', requireAuthenticatedMember, async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const { dropId, burnToken } = (req.body || {}) as { dropId?: string; burnToken?: string };
    if (
      await proxyToRemoteTransitNode(res, 'POST', '/internal/transit/burn', auth, {
        dropId,
        burnToken,
      })
    ) {
      return;
    }
    res.json(burnTransitDrop(auth.account.id, dropId, burnToken));
  });

  app.delete('/api/transit/drop', requireAuthenticatedMember, async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    if (await proxyToRemoteTransitNode(res, 'DELETE', '/internal/transit/drop', auth)) return;
    res.json(burnTransitDrop(auth.account.id));
  });

  // === Layer 3 Document-Processing API Routes ===

  /**
   * Inspect uploaded .mpp (base64), .pdf (base64), or .xml (text) via Layer 3 Document Engine.
   * For .mpp: runs real OLE2 CFBF inspection, tries optional sidecar if configured,
   * and automatically runs native CFBF binary extraction so tasks appear directly in Gantt.
   * For .pdf: runs deterministic coordinate-aware MS Project table extraction; falls back to reference_attachment for non-schedule PDFs.
   */
  app.post('/api/documents/inspect', requireAuthenticatedMember, async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const rl = checkAuthRateLimit(`doc_inspect:${auth.account.id}:${getClientIp(req)}`, 40);
    if (!rl.allowed) {
      res.status(429).json({ error: `Terlalu banyak permintaan dokumen. Coba lagi dalam ${rl.retryAfterSec} detik.` });
      return;
    }
    try {
      const { fileName, base64Content, xmlContent, projectId, ownerId } = req.body as {
        fileName?: string;
        base64Content?: string;
        xmlContent?: string;
        projectId?: string;
        ownerId?: string;
      };

      if (!fileName || typeof fileName !== 'string' || fileName.length > 255) {
        res.status(400).json({ error: 'Valid fileName is required.' });
        return;
      }

      const lower = fileName.toLowerCase();

      if (lower.endsWith('.mpp')) {
        if (!base64Content || typeof base64Content !== 'string') {
          res.status(400).json({ error: 'base64Content is required to inspect .mpp binaries.' });
          return;
        }
        const buf = Buffer.from(base64Content, 'base64');
        if (buf.length > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .mpp file exceeds the 20 MB limit.' });
          return;
        }
        const resolvedProjectId =
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_mpp_${Date.now()}`;
        const resolvedOwnerId =
          typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner';
        const fallbackName = fileName.replace(/\.mpp$/i, '');
        const inspection = inspectMppBinaryBuffer(buf);

        // Handle MSPDI XML mistakenly saved with a .mpp extension
        if (!inspection.isValidOle2) {
          const headText = buf.toString('utf8', 0, Math.min(buf.length, 512)).trimStart();
          if (headText.startsWith('<?xml') || headText.startsWith('<Project')) {
            const parsed = parseMspdiXmlToCanonical(
              buf.toString('utf8'),
              resolvedProjectId,
              resolvedOwnerId,
              fallbackName
            );
            res.json({
              kind: 'msproject_xml',
              inspection,
              ...parsed,
            });
            return;
          }
        }

        // Try optional configured sidecar first for highest fidelity
        const sidecarUrl = getValidatedSidecarUrl();
        if (sidecarUrl && inspection.isValidOle2) {
          try {
            const sidecarResp = await fetch(`${sidecarUrl}/parse-mpp`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fileName, base64Content }),
            });
            if (sidecarResp.ok) {
              const sidecarData = (await sidecarResp.json()) as { xml?: string };
              if (sidecarData.xml) {
                const parsed = parseMspdiXmlToCanonical(
                  sidecarData.xml,
                  resolvedProjectId,
                  resolvedOwnerId,
                  fallbackName
                );
                res.json({
                  kind: 'mpp_sidecar_parsed',
                  inspection: { ...inspection, sidecarParsed: true },
                  ...parsed,
                });
                return;
              }
            }
          } catch {
            // Fall back smoothly to native CFBF extraction below
          }
        }

        // Native OLE2 CFBF automatic extraction
        if (inspection.isValidOle2) {
          const extracted = extractMppBinaryToCanonical(
            buf,
            resolvedProjectId,
            resolvedOwnerId,
            fallbackName
          );
          if (extracted.tasks.length > 0) {
            res.json({
              kind: 'mpp_native_extracted',
              inspection: {
                ...inspection,
                nativeExtracted: true,
                extractedTaskCount: extracted.tasks.length,
                extractedResourceCount: extracted.extractedResourceCount,
              },
              ...extracted,
            });
            return;
          }
          res.json({
            kind: 'mpp_inspection',
            inspection,
            issues: extracted.issues,
          });
          return;
        }

        res.json({
          kind: 'mpp_inspection',
          inspection,
        });
        return;
      }

      if (lower.endsWith('.pdf')) {
        if (!base64Content || typeof base64Content !== 'string') {
          res.status(400).json({ error: 'base64Content is required to inspect .pdf schedules.' });
          return;
        }
        const buf = Buffer.from(base64Content, 'base64');
        if (buf.length > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .pdf file exceeds the 20 MB limit.' });
          return;
        }
        const resolvedProjectId =
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_pdf_${Date.now()}`;
        const resolvedOwnerId =
          typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner';
        const fallbackName = fileName.replace(/\.pdf$/i, '');

        const extracted = await extractMsProjectPdfToCanonical(
          buf,
          resolvedProjectId,
          resolvedOwnerId,
          fallbackName
        );

        if (extracted.isSchedulePdf && extracted.tasks.length > 0) {
          res.json({
            kind: 'msproject_pdf',
            ...extracted,
          });
          return;
        }

        res.json({
          kind: 'reference_attachment',
          tasks: [],
          issues: extracted.issues,
          unsupportedFeatures: ['Automatic Gantt bar extraction from flat or non-schedule PDF files.'],
        });
        return;
      }

      if (lower.endsWith('.xml') && typeof xmlContent === 'string') {
        if (Buffer.byteLength(xmlContent, 'utf8') > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .xml file exceeds the 20 MB limit.' });
          return;
        }
        const parsed = parseMspdiXmlToCanonical(
          xmlContent,
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_xml_${Date.now()}`,
          typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner',
          fileName.replace(/\.xml$/i, '')
        );
        res.json({
          kind: 'msproject_xml',
          ...parsed,
        });
        return;
      }

      res.status(400).json({ error: 'Unsupported document payload for backend inspection.' });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Document inspection failed.',
      });
    }
  });

  app.post('/api/documents/mpp-diagnostics', requireAuthenticatedMember, (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const rl = checkAuthRateLimit(`doc_diag:${auth.account.id}:${getClientIp(req)}`, 30);
    if (!rl.allowed) {
      res.status(429).json({ error: `Terlalu banyak permintaan diagnostik. Coba lagi dalam ${rl.retryAfterSec} detik.` });
      return;
    }
    try {
      const { fileName, base64Content, htmlContent, htmlFileName, projectId, ownerId } =
        req.body as {
          fileName?: string;
          base64Content?: string;
          htmlContent?: string;
          htmlFileName?: string;
          projectId?: string;
          ownerId?: string;
        };

      const hasMpp = typeof base64Content === 'string' && base64Content.length > 0;
      const hasHtml = typeof htmlContent === 'string' && htmlContent.trim().length > 0;

      if (!hasMpp && !hasHtml) {
        res.status(400).json({
          error: 'Please upload a binary .mpp file and/or an external .html note for diagnostics.',
        });
        return;
      }

      const safeFileName =
        typeof fileName === 'string' && fileName.length <= 255 ? fileName : 'uploaded.mpp';
      const safeHtmlFileName =
        typeof htmlFileName === 'string' && htmlFileName.length <= 255
          ? htmlFileName
          : 'reference.html';

      let mppBuffer: Buffer | null = null;
      if (hasMpp) {
        mppBuffer = Buffer.from(base64Content!, 'base64');
        if (mppBuffer.length > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .mpp file exceeds the 20 MB limit.' });
          return;
        }
      }

      const MAX_HTML_BYTES = 2 * 1024 * 1024;
      if (hasHtml && Buffer.byteLength(htmlContent!, 'utf8') > MAX_HTML_BYTES) {
        res.status(413).json({ error: 'Uploaded .html file exceeds the 2 MB limit.' });
        return;
      }

      const resolvedProjectId =
        typeof projectId === 'string' && projectId.length <= 128
          ? projectId
          : `proj_diag_${Date.now()}`;
      const resolvedOwnerId =
        typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner';

      const report = inspectMppDiagnostics(
        mppBuffer,
        safeFileName,
        hasHtml ? htmlContent : undefined,
        safeHtmlFileName,
        resolvedProjectId,
        resolvedOwnerId
      );

      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MPP diagnostic inspection failed.',
      });
    }
  });

  app.post('/api/documents/validate-export', requireAuthenticatedMember, (req, res) => {
    try {
      const { project, tasks, format } = req.body as {
        project?: Project;
        tasks?: Task[];
        format?: string;
      };
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }
      const report = validateProjectForExport(project, tasks, format || 'xml');
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Export validation failed.',
      });
    }
  });

  app.post('/api/documents/export-xml', requireAuthenticatedMember, (req, res) => {
    try {
      const { project, tasks } = req.body as { project?: Project; tasks?: Task[] };
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }
      const validation = validateProjectForExport(project, tasks, 'mspdi_xml');
      const xml = serializeProjectToMspdiXml(project, tasks);
      res.json({ xml, validation });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MSPDI XML generation failed.',
      });
    }
  });

  /**
   * Native binary .mpp export endpoint.
   * Explicitly NEVER renames XML to .mpp. Requires a licensed external Aspose.Tasks sidecar via MPP_SIDECAR_URL.
   */
  app.post('/api/documents/export-mpp', requireAuthenticatedMember, async (req, res) => {
    try {
      const { project, tasks } = req.body as { project?: Project; tasks?: Task[] };
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }
      const sidecarUrl = getValidatedSidecarUrl();
      if (!sidecarUrl) {
        res.status(501).json({
          error: 'NATIVE_MPP_WRITER_NOT_CONFIGURED',
          message:
            'True binary Microsoft Project (.mpp) writing requires an external licensed Aspose.Tasks (.NET) sidecar configured via MPP_SIDECAR_URL. Totale Traxs will never rename an XML file to .mpp.',
          recommendedFallback:
            'Export as validated Microsoft Project XML (.xml), which opens natively in Microsoft Project with calendars, resources, baselines, constraints, and predecessors preserved.',
        });
        return;
      }

      const xml = serializeProjectToMspdiXml(project, tasks);
      const sidecarResp = await fetch(`${sidecarUrl}/export-mpp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectName: project.name, mspdiXml: xml }),
      });

      if (!sidecarResp.ok) {
        res.status(502).json({
          error: 'SIDECAR_EXPORT_FAILED',
          message: `MPP sidecar returned HTTP ${sidecarResp.status}.`,
        });
        return;
      }

      const arrayBuf = await sidecarResp.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      res.setHeader('Content-Type', 'application/vnd.ms-project');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.mpp"`);
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MPP export request failed.',
      });
    }
  });

  app.post('/api/documents/roundtrip-compare', requireAuthenticatedMember, (req, res) => {
    try {
      const { sourceTasks, targetTasks, sourceLabel, targetLabel, testXmlRoundTrip, project } =
        req.body as {
          sourceTasks?: Task[];
          targetTasks?: Task[];
          sourceLabel?: string;
          targetLabel?: string;
          testXmlRoundTrip?: boolean;
          project?: Project;
        };

      if (testXmlRoundTrip && project && Array.isArray(sourceTasks)) {
        const xml = serializeProjectToMspdiXml(project, sourceTasks);
        const reimported = parseMspdiXmlToCanonical(
          xml,
          project.id,
          project.ownerId,
          project.name
        );
        const report = compareProjectsRoundTrip(
          sourceTasks,
          reimported.tasks,
          `${project.name} (Canonical)`,
          `${project.name} (MSPDI XML Round-Trip)`
        );
        res.json({ report, xmlBytes: Buffer.byteLength(xml, 'utf8') });
        return;
      }

      if (!Array.isArray(sourceTasks) || !Array.isArray(targetTasks)) {
        res.status(400).json({ error: 'sourceTasks[] and targetTasks[] are required.' });
        return;
      }

      const report = compareProjectsRoundTrip(
        sourceTasks,
        targetTasks,
        sourceLabel || 'Source Schedule',
        targetLabel || 'Target Schedule'
      );
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Round-trip comparison failed.',
      });
    }
  });

  // === Intelligent Project Assistant Route (Server-side Gemini API) ===

  app.post('/api/assistant/command', requireAuthenticatedMember, async (req, res) => {
    const auth = (req as AuthenticatedRequest).auth!;
    const rl = checkAuthRateLimit(`assistant:${auth.account.id}:${getClientIp(req)}`, 25);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Batas permintaan asisten tercapai. Coba lagi dalam ${rl.retryAfterSec} detik.`,
      });
      return;
    }
    try {
      const { command, project, tasks } = req.body as {
        command?: string;
        project?: Project;
        tasks?: Task[];
      };

      if (!command || typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'command text is required.' });
        return;
      }
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }

      const result = await interpretNaturalLanguageCommand(command.trim(), project, tasks);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant command failed.';
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  // === Vite Dev Middleware or Static Production Build ===

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      const disabledHmrViteClient = `
const sheetsMap = new Map();
let lastInsertedStyle;

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}

export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(disabledHmrViteClient);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : true,
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Totale Traxs server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
