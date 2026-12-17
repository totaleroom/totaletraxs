import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Project, Task } from '../src/types/project.ts';
import { interpretNaturalLanguageCommand } from './assistantService.ts';
import {
  type AccountStatus,
  activateDeviceWithUniqueCode,
  adminActivateMemberAndIssueCode,
  adminChangePassword,
  adminCreateUniqueCode,
  adminDeleteAccount,
  adminRegenerateRecoveryCodes,
  adminRevealCode,
  adminRevokeCode,
  adminRevokeDevice,
  adminUpdateAccount,
  AuthRegistryCorruptionError,
  checkAdminLoginLockout,
  checkAuthRateLimit,
  getAdminOverview,
  getAdminSecurityStatus,
  getBootstrapStatus,
  loginByDeviceFingerprint,
  loginSuperAdmin,
  type PublicAccountSummary,
  type PublicDeviceSummary,
  recordAdminLoginFailure,
  requestMemberAccess,
  resetAdminLoginFailures,
  resetSuperAdminPasswordWithRecoveryCode,
  revokeAuthenticatedSession,
  type SessionTokenPayload,
  setupInitialSuperAdmin,
  verifyAuthenticatedSession,
} from './authService.ts';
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
} from './documentEngine.ts';
import { generateOpenApiSpec, rpcHandler } from './orpc.ts';
import {
  createJsonBodyLimitMiddleware,
  extractBearerToken,
  getClientIp,
  getTransitSharedSecret,
  getValidatedTransitBridgeUrl,
  hasValidOperatorSecret,
  readJsonBody,
  resolveServerRole,
  resolveTrustProxyHops,
  sendRateLimitError,
} from './security.ts';
import {
  burnTransitDrop,
  getTransitBridgeStats,
  getTransitDropStatus,
  pullEncryptedTransitDrop,
  pushEncryptedTransitDrop,
  type TransitEnvelopePayload,
} from './transitBridgeService.ts';

interface AuthContextValue {
  session: SessionTokenPayload;
  account: PublicAccountSummary;
  device: PublicDeviceSummary;
  pendingAccessRequestsCount: number;
}

type AppVariables = {
  auth: AuthContextValue;
};

const MAX_UPLOAD_BUFFER_BYTES = 20 * 1024 * 1024;

export function createApiApp(): Hono<{ Variables: AppVariables }> {
  const app = new Hono<{ Variables: AppVariables }>();
  const bodyLimitMiddleware = createJsonBodyLimitMiddleware();

  app.use('/api/*', bodyLimitMiddleware);
  app.use('/rpc/*', bodyLimitMiddleware);

  const clientIpFor = (c: Context): string => {
    const hops = resolveTrustProxyHops(process.env.NODE_ENV === 'production');
    return getClientIp(c, hops);
  };

  const requireAuthenticatedMember: MiddlewareHandler<{ Variables: AppVariables }> = async (
    c,
    next
  ) => {
    const token = extractBearerToken(c);
    const verified = verifyAuthenticatedSession(token);
    if (!verified.ok) {
      return c.json({ error: verified.error }, verified.status as ContentfulStatusCode);
    }
    c.set('auth', {
      session: verified.session,
      account: verified.account,
      device: verified.device,
      pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
    });
    await next();
    return;
  };

  const requireSuperAdmin: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
    const token = extractBearerToken(c);
    const verified = verifyAuthenticatedSession(token);
    if (!verified.ok) {
      return c.json({ error: verified.error }, verified.status as ContentfulStatusCode);
    }
    if (verified.account.role !== 'super_admin') {
      return c.json({ error: 'Akses ditolak. Hanya Super Administrator yang diizinkan.' }, 403);
    }
    c.set('auth', {
      session: verified.session,
      account: verified.account,
      device: verified.device,
      pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
    });
    await next();
    return;
  };

  // Active split-node health probe cache (10s TTL, bypassed with ?probe=1)
  let remoteProbeCache: {
    url: string;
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
    const remoteTransitBridgeUrl = getValidatedTransitBridgeUrl();
    const transitSharedSecret = getTransitSharedSecret();
    if (!remoteTransitBridgeUrl) {
      return { reachable: false, latencyMs: null, status: 'not_configured' };
    }
    const now = Date.now();
    if (
      !forceFresh &&
      remoteProbeCache &&
      remoteProbeCache.url === remoteTransitBridgeUrl &&
      now - remoteProbeCache.checkedAt < 10_000
    ) {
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
        headers:
          transitSharedSecret.length >= 16
            ? { 'X-Transit-Secret': transitSharedSecret }
            : undefined,
        signal: AbortSignal.timeout(2500),
      });
      const latencyMs = Date.now() - started;
      const payload = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        serverRole?: string;
      };
      const ok = resp.ok && payload.ok === true;
      remoteProbeCache = {
        url: remoteTransitBridgeUrl,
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
      remoteProbeCache = {
        url: remoteTransitBridgeUrl,
        checkedAt: now,
        reachable: false,
        latencyMs,
        error: msg,
      };
      return { reachable: false, latencyMs, status: 'unreachable', error: msg };
    }
  }

  // === Core Health & OpenAPI Routes ===

  app.get('/api/health', async (c) => {
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    c.header('Pragma', 'no-cache');
    c.header('Expires', '0');

    const transitSharedSecret = getTransitSharedSecret();
    const remoteTransitBridgeUrl = getValidatedTransitBridgeUrl();
    const serverRole = resolveServerRole();
    const hasOperatorSecret = hasValidOperatorSecret(c, transitSharedSecret);
    const token = extractBearerToken(c);
    const verified = token ? verifyAuthenticatedSession(token) : null;
    const isSuperAdmin = Boolean(verified?.ok && verified.account.role === 'super_admin');
    const isMember = Boolean(verified?.ok);

    const assistantAvailable = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );

    if (hasOperatorSecret || isSuperAdmin) {
      const probeQuery = c.req.query('probe');
      const forceProbe = probeQuery === '1' || probeQuery === 'true';
      const probe = await probeRemoteTransitNode(forceProbe);
      return c.json({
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
        assistantAvailable,
      });
    }

    if (isMember) {
      return c.json({
        ok: true,
        engine: getDocumentEngineStatus(),
        assistantAvailable,
      });
    }

    return c.json({ ok: true });
  });

  app.get('/api/openapi.json', async (c) => {
    const spec = await generateOpenApiSpec();
    return c.json(spec);
  });

  // === Auth, Unique Code & Device Fingerprint Routes ===

  app.get('/api/auth/bootstrap-status', (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      return c.json(getBootstrapStatus());
    } catch (err) {
      console.error(
        '[Traxs Auth] Bootstrap status failure:',
        err instanceof Error ? err.message : err
      );
      if (err instanceof AuthRegistryCorruptionError) {
        return c.json({ error: 'Layanan autentikasi sementara tidak tersedia.' }, 503);
      }
      return c.json({ error: 'Gagal memeriksa status inisialisasi auth.' }, 500);
    }
  });

  app.post('/api/auth/request-access', async (c) => {
    const rl = checkAuthRateLimit(`req:${clientIpFor(c)}`, 15);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak percobaan. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const { displayName, email, workspaceLabel, note } = await readJsonBody<{
      displayName?: string;
      email?: string;
      workspaceLabel?: string;
      note?: string;
    }>(c);
    const result = requestMemberAccess({
      displayName: displayName || '',
      email: email || '',
      workspaceLabel,
      note,
    });
    if (!result.ok) {
      return c.json({ error: result.error, status: result.status }, 400);
    }
    return c.json(result);
  });

  app.post('/api/auth/activate-device', async (c) => {
    const clientIp = clientIpFor(c);
    const ipLimit = checkAuthRateLimit(`act:${clientIp}`, 8, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return sendRateLimitError(
        c,
        ipLimit.retryAfterSec,
        `Terlalu banyak percobaan kode. Coba lagi dalam ${ipLimit.retryAfterSec} detik.`
      );
    }
    const globalLimit = checkAuthRateLimit('act_global', 40, 15 * 60 * 1000);
    if (!globalLimit.allowed) {
      return sendRateLimitError(
        c,
        globalLimit.retryAfterSec,
        `Terlalu banyak percobaan kode. Coba lagi dalam ${globalLimit.retryAfterSec} detik.`
      );
    }
    const body = await readJsonBody<{
      uniqueCode?: string;
      email?: string;
      displayName?: string;
      workspaceLabel?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    }>(c);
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
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  });

  app.post('/api/auth/fingerprint-login', async (c) => {
    const rl = checkAuthRateLimit(`fp:${clientIpFor(c)}`, 15, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak percobaan login. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const body = await readJsonBody<{
      deviceId?: string;
      deviceFingerprint?: string;
      email?: string;
    }>(c);
    const result = loginByDeviceFingerprint({
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      email: body.email,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, 401);
    }
    return c.json(result);
  });

  app.post('/api/auth/verify-session', async (c) => {
    const rl = checkAuthRateLimit(`verify:${clientIpFor(c)}`, 120, 10 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak permintaan verifikasi sesi. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const token = extractBearerToken(c);
    const body = await readJsonBody<{
      deviceId?: string;
      deviceFingerprint?: string;
    }>(c);
    const verified = verifyAuthenticatedSession(token, {
      deviceId: body.deviceId,
      deviceFingerprint: body.deviceFingerprint,
    });
    if (!verified.ok) {
      return c.json({ ok: false, error: verified.error }, verified.status as ContentfulStatusCode);
    }
    return c.json({
      ok: true,
      account: verified.account,
      device: verified.device,
      pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
    });
  });

  app.post('/api/auth/admin/setup', async (c) => {
    const rl = checkAuthRateLimit(`adm_setup:${clientIpFor(c)}`, 10);
    if (!rl.allowed) {
      return sendRateLimitError(c, rl.retryAfterSec, `Coba lagi dalam ${rl.retryAfterSec} detik.`);
    }
    const body = await readJsonBody<{
      email?: string;
      password?: string;
      displayName?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    }>(c);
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
      return c.json({ error: result.error }, (result.status || 400) as ContentfulStatusCode);
    }
    return c.json(result);
  });

  app.post('/api/auth/admin/login', async (c) => {
    const clientIp = clientIpFor(c);
    const rl = checkAuthRateLimit(`adm_login:${clientIp}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak percobaan login Admin. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const lockout = checkAdminLoginLockout();
    if (lockout.locked) {
      return sendRateLimitError(
        c,
        lockout.retryAfterSec,
        `Login Admin dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${lockout.retryAfterSec} detik.`
      );
    }
    const body = await readJsonBody<{
      email?: string;
      password?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    }>(c);
    const result = loginSuperAdmin({
      email: body.email || '',
      password: body.password || '',
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      deviceLabel: body.deviceLabel,
      platform: body.platform,
    });
    if (!result.ok) {
      recordAdminLoginFailure(clientIp);
      return c.json({ error: result.error }, 401);
    }
    resetAdminLoginFailures();
    return c.json(result);
  });

  app.post('/api/auth/admin/reset-password-with-recovery-code', async (c) => {
    c.header('Cache-Control', 'no-store');
    const clientIp = clientIpFor(c);
    const rl = checkAuthRateLimit(`adm_recovery:${clientIp}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak percobaan pemulihan Admin. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const lockout = checkAdminLoginLockout();
    if (lockout.locked) {
      return sendRateLimitError(
        c,
        lockout.retryAfterSec,
        `Pemulihan Admin dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${lockout.retryAfterSec} detik.`
      );
    }
    const body = await readJsonBody<{
      email?: string;
      recoveryCode?: string;
      newPassword?: string;
      deviceId?: string;
      deviceFingerprint?: string;
      deviceLabel?: string;
      platform?: string;
    }>(c);
    const result = resetSuperAdminPasswordWithRecoveryCode({
      email: body.email || '',
      recoveryCode: body.recoveryCode || '',
      newPassword: body.newPassword || '',
      deviceId: body.deviceId || '',
      deviceFingerprint: body.deviceFingerprint || '',
      deviceLabel: body.deviceLabel,
      platform: body.platform,
    });
    if (!result.ok) {
      if (result.status === 401) {
        recordAdminLoginFailure(clientIp);
      }
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    resetAdminLoginFailures();
    return c.json(result);
  });

  app.post('/api/auth/logout', (c) => {
    const rl = checkAuthRateLimit(`logout:${clientIpFor(c)}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak permintaan logout. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const token = extractBearerToken(c);
    const result = revokeAuthenticatedSession(token);
    return c.json({ ok: true, revoked: result.revoked });
  });

  // === Protected Super Administrator Routes ===

  app.get('/api/admin/overview', requireSuperAdmin, (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(getAdminOverview());
  });

  app.post('/api/admin/accounts/:accountId/activate', requireSuperAdmin, async (c) => {
    const auth = c.get('auth');
    const { maxDevices, expiresInDays, issueCode } = await readJsonBody<{
      maxDevices?: number;
      expiresInDays?: number | null;
      issueCode?: boolean;
    }>(c);
    const result = adminActivateMemberAndIssueCode({
      accountId: c.req.param('accountId'),
      createdBy: auth.account.email,
      maxDevices,
      expiresInDays,
      issueCode,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  });

  app.patch('/api/admin/accounts/:accountId', requireSuperAdmin, async (c) => {
    const { status, maxDevices, displayName, workspaceLabel } = await readJsonBody<{
      status?: AccountStatus;
      maxDevices?: number;
      displayName?: string;
      workspaceLabel?: string;
    }>(c);
    const result = adminUpdateAccount(c.req.param('accountId'), {
      status,
      maxDevices,
      displayName,
      workspaceLabel,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  });

  app.delete('/api/admin/accounts/:accountId', requireSuperAdmin, async (c) => {
    const accountId = String(c.req.param('accountId') || '').trim();
    if (!accountId) {
      return c.json({ error: 'Account ID diperlukan.' }, 400);
    }
    const result = adminDeleteAccount(accountId);
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }

    const remoteTransitBridgeUrl = getValidatedTransitBridgeUrl();
    const transitSharedSecret = getTransitSharedSecret();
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
        // Non-blocking: remote drops auto-expire in RAM regardless
      }
    }

    return c.json({
      ...result,
      transitDropBurned,
    });
  });

  app.delete('/api/admin/accounts/:accountId/devices/:deviceId', requireSuperAdmin, (c) => {
    const result = adminRevokeDevice(c.req.param('accountId'), c.req.param('deviceId'));
    if (!result.ok) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  });

  app.post('/api/admin/codes', requireSuperAdmin, async (c) => {
    const auth = c.get('auth');
    const { label, assignedAccountId, assignedEmail, maxDevices, expiresInDays } =
      await readJsonBody<{
        label?: string;
        assignedAccountId?: string | null;
        assignedEmail?: string | null;
        maxDevices?: number;
        expiresInDays?: number | null;
      }>(c);
    const result = adminCreateUniqueCode({
      createdBy: auth.account.email,
      label,
      assignedAccountId,
      assignedEmail,
      maxDevices,
      expiresInDays,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  });

  app.post('/api/admin/codes/:codeId/revoke', requireSuperAdmin, (c) => {
    const result = adminRevokeCode(c.req.param('codeId'));
    if (!result.ok) {
      return c.json({ error: result.error }, 400);
    }
    return c.json(result);
  });

  app.get('/api/admin/codes/:codeId/reveal', requireSuperAdmin, (c) => {
    const result = adminRevealCode(c.req.param('codeId'));
    if (!result.ok) {
      return c.json({ error: result.error }, 404);
    }
    return c.json(result);
  });

  app.get('/api/admin/security', requireSuperAdmin, (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, security: getAdminSecurityStatus() });
  });

  app.post('/api/admin/security/change-password', requireSuperAdmin, async (c) => {
    c.header('Cache-Control', 'no-store');
    const clientIp = clientIpFor(c);
    const rl = checkAuthRateLimit(`adm_sec:${clientIp}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak percobaan perubahan keamanan. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const body = await readJsonBody<{
      currentPassword?: string;
      newPassword?: string;
    }>(c);
    const result = adminChangePassword({
      currentPassword: body.currentPassword || '',
      newPassword: body.newPassword || '',
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    return c.json(result);
  });

  app.post('/api/admin/security/recovery-codes/regenerate', requireSuperAdmin, async (c) => {
    c.header('Cache-Control', 'no-store');
    const clientIp = clientIpFor(c);
    const rl = checkAuthRateLimit(`adm_sec:${clientIp}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak percobaan pembuatan kode pemulihan. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    const body = await readJsonBody<{
      currentPassword?: string;
    }>(c);
    const result = adminRegenerateRecoveryCodes({
      currentPassword: body.currentPassword || '',
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    return c.json(result);
  });

  // === Zero-Storage Ephemeral RAM Drop-Box Transit Bridge ===

  async function proxyToRemoteTransitNode(
    c: Context,
    method: 'GET' | 'POST' | 'DELETE',
    internalPath: string,
    auth: AuthContextValue,
    body?: unknown
  ): Promise<Response | null> {
    const remoteTransitBridgeUrl = getValidatedTransitBridgeUrl();
    if (!remoteTransitBridgeUrl) return null;

    const transitSharedSecret = getTransitSharedSecret();
    if (!transitSharedSecret || transitSharedSecret.length < 16) {
      return c.json(
        { error: 'Layanan sinkronisasi jarak jauh belum dikonfigurasi dengan benar.' },
        503
      );
    }

    try {
      const headers: Record<string, string> = {
        'X-Transit-Secret': transitSharedSecret,
        'X-Traxs-Account-Id': auth.account.id,
        'X-Traxs-Device-Id': auth.device.deviceId,
        'X-Traxs-Device-Label': auth.device.label,
      };
      const init: RequestInit = {
        method,
        headers,
        signal: AbortSignal.timeout(15_000),
      };
      if (body !== undefined && method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }

      const upstream = await fetch(`${remoteTransitBridgeUrl}${internalPath}`, init);
      const payload = await upstream.json().catch(() => ({
        error: 'Respon tidak valid dari node sinkronisasi.',
      }));
      return c.json(payload, upstream.status as ContentfulStatusCode);
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      return c.json(
        {
          error: isTimeout
            ? 'Node sinkronisasi timeout saat memproses paket sync.'
            : 'Node sinkronisasi tidak dapat dijangkau sementara.',
        },
        isTimeout ? 504 : 502
      );
    }
  }

  const requireTransitRateLimit: MiddlewareHandler<{ Variables: AppVariables }> = async (
    c,
    next
  ) => {
    const auth = c.get('auth');
    const rl = checkAuthRateLimit(
      `transit:${auth.account.id}:${clientIpFor(c)}`,
      60,
      10 * 60 * 1000
    );
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak permintaan sinkronisasi. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    await next();
    return;
  };

  app.get('/api/transit/status', requireAuthenticatedMember, requireTransitRateLimit, async (c) => {
    c.header('Cache-Control', 'no-store');
    const auth = c.get('auth');
    const proxied = await proxyToRemoteTransitNode(c, 'GET', '/internal/transit/status', auth);
    if (proxied) return proxied;
    return c.json(getTransitDropStatus(auth.account.id));
  });

  app.post('/api/transit/push', requireAuthenticatedMember, requireTransitRateLimit, async (c) => {
    const auth = c.get('auth');
    const { envelope, ttlMinutes } = await readJsonBody<{
      envelope?: TransitEnvelopePayload;
      ttlMinutes?: number;
    }>(c);
    if (!envelope) {
      return c.json({ error: 'Paket terenkripsi diperlukan.' }, 400);
    }
    const proxied = await proxyToRemoteTransitNode(c, 'POST', '/internal/transit/push', auth, {
      envelope,
      ttlMinutes,
    });
    if (proxied) return proxied;

    const result = pushEncryptedTransitDrop({
      accountId: auth.account.id,
      senderDeviceId: auth.device.deviceId,
      senderDeviceLabel: auth.device.label,
      envelope,
      ttlMinutes,
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    return c.json(result);
  });

  app.post('/api/transit/pull', requireAuthenticatedMember, requireTransitRateLimit, async (c) => {
    const auth = c.get('auth');
    const { burnImmediately } = await readJsonBody<{ burnImmediately?: boolean }>(c);
    const proxied = await proxyToRemoteTransitNode(c, 'POST', '/internal/transit/pull', auth, {
      burnImmediately: Boolean(burnImmediately),
    });
    if (proxied) return proxied;

    const result = pullEncryptedTransitDrop(auth.account.id, Boolean(burnImmediately));
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    }
    return c.json(result);
  });

  app.post('/api/transit/burn', requireAuthenticatedMember, requireTransitRateLimit, async (c) => {
    const auth = c.get('auth');
    const { dropId, burnToken } = await readJsonBody<{ dropId?: string; burnToken?: string }>(c);
    const proxied = await proxyToRemoteTransitNode(c, 'POST', '/internal/transit/burn', auth, {
      dropId,
      burnToken,
    });
    if (proxied) return proxied;
    return c.json(burnTransitDrop(auth.account.id, dropId, burnToken));
  });

  app.delete(
    '/api/transit/drop',
    requireAuthenticatedMember,
    requireTransitRateLimit,
    async (c) => {
      const auth = c.get('auth');
      const proxied = await proxyToRemoteTransitNode(c, 'DELETE', '/internal/transit/drop', auth);
      if (proxied) return proxied;
      return c.json(burnTransitDrop(auth.account.id));
    }
  );

  // === Layer 3 Document-Processing API Routes ===

  const requireDocOpsRateLimit: MiddlewareHandler<{ Variables: AppVariables }> = async (
    c,
    next
  ) => {
    const auth = c.get('auth');
    const rl = checkAuthRateLimit(
      `doc_ops:${auth.account.id}:${clientIpFor(c)}`,
      40,
      10 * 60 * 1000
    );
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak permintaan dokumen. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    await next();
    return;
  };

  app.post('/api/documents/inspect', requireAuthenticatedMember, async (c) => {
    const auth = c.get('auth');
    const rl = checkAuthRateLimit(`doc_inspect:${auth.account.id}:${clientIpFor(c)}`, 40);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak permintaan dokumen. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    try {
      const { fileName, base64Content, xmlContent, projectId } = await readJsonBody<{
        fileName?: string;
        base64Content?: string;
        xmlContent?: string;
        projectId?: string;
      }>(c);

      if (!fileName || typeof fileName !== 'string' || fileName.length > 255) {
        return c.json({ error: 'Valid fileName is required.' }, 400);
      }

      const lower = fileName.toLowerCase();
      const resolvedOwnerId = auth.account.id;

      if (lower.endsWith('.mpp')) {
        if (!base64Content || typeof base64Content !== 'string') {
          return c.json({ error: 'base64Content is required to inspect .mpp binaries.' }, 400);
        }
        const buf = Buffer.from(base64Content, 'base64');
        if (buf.length > MAX_UPLOAD_BUFFER_BYTES) {
          return c.json({ error: 'Uploaded .mpp file exceeds the 20 MB limit.' }, 413);
        }
        const resolvedProjectId =
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_mpp_${Date.now()}`;
        const fallbackName = fileName.replace(/\.mpp$/i, '');
        const inspection = inspectMppBinaryBuffer(buf);

        if (!inspection.isValidOle2) {
          const headText = buf.toString('utf8', 0, Math.min(buf.length, 512)).trimStart();
          if (headText.startsWith('<?xml') || headText.startsWith('<Project')) {
            const parsed = parseMspdiXmlToCanonical(
              buf.toString('utf8'),
              resolvedProjectId,
              resolvedOwnerId,
              fallbackName
            );
            return c.json({
              kind: 'msproject_xml',
              inspection,
              ...parsed,
            });
          }
        }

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
                return c.json({
                  kind: 'mpp_sidecar_parsed',
                  inspection: { ...inspection, sidecarParsed: true },
                  ...parsed,
                });
              }
            }
          } catch {
            // Fall back smoothly to native CFBF extraction below
          }
        }

        if (inspection.isValidOle2) {
          const extracted = extractMppBinaryToCanonical(
            buf,
            resolvedProjectId,
            resolvedOwnerId,
            fallbackName
          );
          if (extracted.tasks.length > 0) {
            return c.json({
              kind: 'mpp_native_extracted',
              inspection: {
                ...inspection,
                nativeExtracted: true,
                extractedTaskCount: extracted.tasks.length,
                extractedResourceCount: extracted.extractedResourceCount,
              },
              ...extracted,
            });
          }
          return c.json({
            kind: 'mpp_inspection',
            inspection,
            issues: extracted.issues,
          });
        }

        return c.json({
          kind: 'mpp_inspection',
          inspection,
        });
      }

      if (lower.endsWith('.pdf')) {
        if (!base64Content || typeof base64Content !== 'string') {
          return c.json({ error: 'base64Content is required to inspect .pdf schedules.' }, 400);
        }
        const buf = Buffer.from(base64Content, 'base64');
        if (buf.length > MAX_UPLOAD_BUFFER_BYTES) {
          return c.json({ error: 'Uploaded .pdf file exceeds the 20 MB limit.' }, 413);
        }
        const resolvedProjectId =
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_pdf_${Date.now()}`;
        const fallbackName = fileName.replace(/\.pdf$/i, '');

        const extracted = await extractMsProjectPdfToCanonical(
          buf,
          resolvedProjectId,
          resolvedOwnerId,
          fallbackName
        );

        if (extracted.isSchedulePdf && extracted.tasks.length > 0) {
          return c.json({
            kind: 'msproject_pdf',
            ...extracted,
          });
        }

        return c.json({
          kind: 'reference_attachment',
          tasks: [],
          issues: extracted.issues,
          unsupportedFeatures: [
            'Automatic Gantt bar extraction from flat or non-schedule PDF files.',
          ],
        });
      }

      if (lower.endsWith('.xml') && typeof xmlContent === 'string') {
        if (Buffer.byteLength(xmlContent, 'utf8') > MAX_UPLOAD_BUFFER_BYTES) {
          return c.json({ error: 'Uploaded .xml file exceeds the 20 MB limit.' }, 413);
        }
        const parsed = parseMspdiXmlToCanonical(
          xmlContent,
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_xml_${Date.now()}`,
          resolvedOwnerId,
          fileName.replace(/\.xml$/i, '')
        );
        return c.json({
          kind: 'msproject_xml',
          ...parsed,
        });
      }

      return c.json({ error: 'Unsupported document payload for backend inspection.' }, 400);
    } catch (err) {
      console.error('[Traxs Docs] Inspection error:', err);
      return c.json({ error: 'Document inspection failed.' }, 500);
    }
  });

  app.post('/api/documents/mpp-diagnostics', requireAuthenticatedMember, async (c) => {
    const auth = c.get('auth');
    const rl = checkAuthRateLimit(`doc_diag:${auth.account.id}:${clientIpFor(c)}`, 30);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Terlalu banyak permintaan diagnostik. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    try {
      const { fileName, base64Content, htmlContent, htmlFileName, projectId } = await readJsonBody<{
        fileName?: string;
        base64Content?: string;
        htmlContent?: string;
        htmlFileName?: string;
        projectId?: string;
      }>(c);

      const hasMpp = typeof base64Content === 'string' && base64Content.length > 0;
      const hasHtml = typeof htmlContent === 'string' && htmlContent.trim().length > 0;

      if (!hasMpp && !hasHtml) {
        return c.json(
          {
            error:
              'Please upload a binary .mpp file and/or an external .html note for diagnostics.',
          },
          400
        );
      }

      const safeFileName =
        typeof fileName === 'string' && fileName.length <= 255 ? fileName : 'uploaded.mpp';
      const safeHtmlFileName =
        typeof htmlFileName === 'string' && htmlFileName.length <= 255
          ? htmlFileName
          : 'reference.html';

      let mppBuffer: Buffer | null = null;
      if (hasMpp) {
        mppBuffer = Buffer.from(base64Content, 'base64');
        if (mppBuffer.length > MAX_UPLOAD_BUFFER_BYTES) {
          return c.json({ error: 'Uploaded .mpp file exceeds the 20 MB limit.' }, 413);
        }
      }

      const MAX_HTML_BYTES = 2 * 1024 * 1024;
      if (hasHtml && Buffer.byteLength(htmlContent, 'utf8') > MAX_HTML_BYTES) {
        return c.json({ error: 'Uploaded .html file exceeds the 2 MB limit.' }, 413);
      }

      const resolvedProjectId =
        typeof projectId === 'string' && projectId.length <= 128
          ? projectId
          : `proj_diag_${Date.now()}`;
      const resolvedOwnerId = auth.account.id;

      const report = inspectMppDiagnostics(
        mppBuffer,
        safeFileName,
        hasHtml ? htmlContent : undefined,
        safeHtmlFileName,
        resolvedProjectId,
        resolvedOwnerId
      );

      return c.json(report);
    } catch (err) {
      console.error('[Traxs Docs] MPP diagnostic error:', err);
      return c.json({ error: 'MPP diagnostic inspection failed.' }, 500);
    }
  });

  app.post(
    '/api/documents/validate-export',
    requireAuthenticatedMember,
    requireDocOpsRateLimit,
    async (c) => {
      try {
        const { project, tasks, format } = await readJsonBody<{
          project?: Project;
          tasks?: Task[];
          format?: string;
        }>(c);
        if (!project || !Array.isArray(tasks)) {
          return c.json({ error: 'project and tasks[] are required.' }, 400);
        }
        const report = validateProjectForExport(project, tasks, format || 'xml');
        return c.json(report);
      } catch (err) {
        console.error('[Traxs Docs] Export validation error:', err);
        return c.json({ error: 'Export validation failed.' }, 500);
      }
    }
  );

  app.post(
    '/api/documents/export-xml',
    requireAuthenticatedMember,
    requireDocOpsRateLimit,
    async (c) => {
      try {
        const { project, tasks } = await readJsonBody<{ project?: Project; tasks?: Task[] }>(c);
        if (!project || !Array.isArray(tasks)) {
          return c.json({ error: 'project and tasks[] are required.' }, 400);
        }
        const validation = validateProjectForExport(project, tasks, 'mspdi_xml');
        const xml = serializeProjectToMspdiXml(project, tasks);
        return c.json({ xml, validation });
      } catch (err) {
        console.error('[Traxs Docs] XML export error:', err);
        return c.json({ error: 'MSPDI XML generation failed.' }, 500);
      }
    }
  );

  app.post(
    '/api/documents/export-mpp',
    requireAuthenticatedMember,
    requireDocOpsRateLimit,
    async (c) => {
      try {
        const { project, tasks } = await readJsonBody<{ project?: Project; tasks?: Task[] }>(c);
        if (!project || !Array.isArray(tasks)) {
          return c.json({ error: 'project and tasks[] are required.' }, 400);
        }
        const sidecarUrl = getValidatedSidecarUrl();
        if (!sidecarUrl) {
          return c.json(
            {
              error: 'NATIVE_MPP_WRITER_NOT_CONFIGURED',
              message:
                'True binary Microsoft Project (.mpp) writing requires an external licensed Aspose.Tasks (.NET) sidecar configured via MPP_SIDECAR_URL. Totale Traxs will never rename an XML file to .mpp.',
              recommendedFallback:
                'Export as validated Microsoft Project XML (.xml), which opens natively in Microsoft Project with calendars, resources, baselines, constraints, and predecessors preserved.',
            },
            501
          );
        }

        const xml = serializeProjectToMspdiXml(project, tasks);
        const sidecarResp = await fetch(`${sidecarUrl}/export-mpp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectName: project.name, mspdiXml: xml }),
        });

        if (!sidecarResp.ok) {
          return c.json(
            {
              error: 'SIDECAR_EXPORT_FAILED',
              message: `MPP sidecar returned HTTP ${sidecarResp.status}.`,
            },
            502
          );
        }

        const arrayBuf = await sidecarResp.arrayBuffer();
        const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        return new Response(new Uint8Array(arrayBuf), {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.ms-project',
            'Content-Disposition': `attachment; filename="${slug}.mpp"`,
          },
        });
      } catch (err) {
        console.error('[Traxs Docs] MPP export error:', err);
        return c.json({ error: 'MPP export request failed.' }, 500);
      }
    }
  );

  app.post(
    '/api/documents/roundtrip-compare',
    requireAuthenticatedMember,
    requireDocOpsRateLimit,
    async (c) => {
      const auth = c.get('auth');
      try {
        const { sourceTasks, targetTasks, sourceLabel, targetLabel, testXmlRoundTrip, project } =
          await readJsonBody<{
            sourceTasks?: Task[];
            targetTasks?: Task[];
            sourceLabel?: string;
            targetLabel?: string;
            testXmlRoundTrip?: boolean;
            project?: Project;
          }>(c);

        if (testXmlRoundTrip && project && Array.isArray(sourceTasks)) {
          const xml = serializeProjectToMspdiXml(project, sourceTasks);
          const reimported = parseMspdiXmlToCanonical(
            xml,
            project.id,
            auth.account.id,
            project.name
          );
          const report = compareProjectsRoundTrip(
            sourceTasks,
            reimported.tasks,
            `${project.name} (Canonical)`,
            `${project.name} (MSPDI XML Round-Trip)`
          );
          return c.json({ report, xmlBytes: Buffer.byteLength(xml, 'utf8') });
        }

        if (!Array.isArray(sourceTasks) || !Array.isArray(targetTasks)) {
          return c.json({ error: 'sourceTasks[] and targetTasks[] are required.' }, 400);
        }

        const report = compareProjectsRoundTrip(
          sourceTasks,
          targetTasks,
          sourceLabel || 'Source Schedule',
          targetLabel || 'Target Schedule'
        );
        return c.json({ report });
      } catch (err) {
        console.error('[Traxs Docs] Round-trip compare error:', err);
        return c.json({ error: 'Round-trip comparison failed.' }, 500);
      }
    }
  );

  // === Intelligent Project Assistant Route ===

  app.post('/api/assistant/command', requireAuthenticatedMember, async (c) => {
    const auth = c.get('auth');
    const rl = checkAuthRateLimit(`assistant:${auth.account.id}:${clientIpFor(c)}`, 25);
    if (!rl.allowed) {
      return sendRateLimitError(
        c,
        rl.retryAfterSec,
        `Batas permintaan asisten tercapai. Coba lagi dalam ${rl.retryAfterSec} detik.`
      );
    }
    try {
      const { command, project, tasks } = await readJsonBody<{
        command?: string;
        project?: Project;
        tasks?: Task[];
      }>(c);

      if (!command || typeof command !== 'string' || !command.trim()) {
        return c.json({ error: 'command text is required.' }, 400);
      }
      if (!project || !Array.isArray(tasks)) {
        return c.json({ error: 'project and tasks[] are required.' }, 400);
      }

      const result = await interpretNaturalLanguageCommand(command.trim(), project, tasks);
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant command failed.';
      if (msg.includes('GEMINI_API_KEY')) {
        return c.json({ error: 'Layanan asisten belum dikonfigurasi.' }, 503);
      }
      console.error('[Traxs Assistant] Command error:', err);
      return c.json({ error: 'Assistant command failed.' }, 500);
    }
  });

  // === oRPC Mount (/rpc/*) ===

  app.all('/rpc/*', async (c, next) => {
    const bearerToken = extractBearerToken(c);
    const transitSecret = c.req.header('x-transit-secret');
    const { matched, response } = await rpcHandler.handle(c.req.raw, {
      prefix: '/rpc',
      context: { bearerToken, transitSecret },
    });

    if (matched) {
      return c.newResponse(response.body, response);
    }

    return next();
  });

  return app;
}

export const apiApp = createApiApp();
