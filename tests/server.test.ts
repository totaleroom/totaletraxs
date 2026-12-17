import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { RouterClient } from '@orpc/server';
import { Hono } from 'hono';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppRouter } from '../server/orpc.ts';

let tempDir = '';
const prevEnv = {
  AUTH_DATA_DIR: process.env.AUTH_DATA_DIR,
  NODE_ENV: process.env.NODE_ENV,
  SUPER_ADMIN_EMAIL: process.env.SUPER_ADMIN_EMAIL,
  TRANSIT_SHARED_SECRET: process.env.TRANSIT_SHARED_SECRET,
  TRANSIT_BRIDGE_URL: process.env.TRANSIT_BRIDGE_URL,
  MPP_SIDECAR_URL: process.env.MPP_SIDECAR_URL,
};

let createApiApp: typeof import('../server/app.ts').createApiApp;
let createTransitApp: typeof import('../server/transitApp.ts').createTransitApp;
let createSecurityHeadersMiddleware: typeof import('../server/security.ts').createSecurityHeadersMiddleware;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'traxs-server-test-'));
  process.env.AUTH_DATA_DIR = tempDir;
  process.env.SUPER_ADMIN_EMAIL = 'admin@totale.test';
  process.env.TRANSIT_SHARED_SECRET = 'test-transit-secret-key-0123456789';
  delete process.env.TRANSIT_BRIDGE_URL;
  delete process.env.MPP_SIDECAR_URL;

  const appMod = await import('../server/app.ts');
  const transitMod = await import('../server/transitApp.ts');
  const secMod = await import('../server/security.ts');
  createApiApp = appMod.createApiApp;
  createTransitApp = transitMod.createTransitApp;
  createSecurityHeadersMiddleware = secMod.createSecurityHeadersMiddleware;
});

afterAll(() => {
  for (const [key, value] of Object.entries(prevEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('Totale Traxs Hono v5 + oRPC server', () => {
  it('enforces transit node secret, push/status/pull/burn cycle, and strict transit CSP on 404', async () => {
    process.env.NODE_ENV = 'production';
    const transitApp = createTransitApp();

    const publicHealth = await transitApp.request('/api/health');
    expect(publicHealth.status).toBe(200);
    expect(await publicHealth.json()).toEqual({ ok: true });

    const authedHealth = await transitApp.request('/api/health', {
      headers: { 'X-Transit-Secret': process.env.TRANSIT_SHARED_SECRET || '' },
    });
    expect(authedHealth.status).toBe(200);
    const authedBody = (await authedHealth.json()) as {
      ok: boolean;
      serverRole: string;
      transitBridge: { topology: string; secretConfigured: boolean };
    };
    expect(authedBody.serverRole).toBe('transit');
    expect(authedBody.transitBridge.topology).toBe('dedicated_transit_node');
    expect(authedBody.transitBridge.secretConfigured).toBe(true);

    const unauthStatus = await transitApp.request('/internal/transit/status', {
      headers: { 'X-Traxs-Account-Id': 'acc_test_1' },
    });
    expect(unauthStatus.status).toBe(401);

    const secretHeaders = {
      'Content-Type': 'application/json',
      'X-Transit-Secret': process.env.TRANSIT_SHARED_SECRET || '',
      'X-Traxs-Account-Id': 'acc_test_1',
      'X-Traxs-Device-Id': 'dev_1',
      'X-Traxs-Device-Label': 'Test Laptop',
    };

    const pushRes = await transitApp.request('/internal/transit/push', {
      method: 'POST',
      headers: secretHeaders,
      body: JSON.stringify({
        envelope: {
          ciphertextBase64: 'YWJjZGVmZ2hpamtsbW5vcA==',
          ivBase64: 'MTIzNDU2Nzg5MDEy',
          saltBase64: 'c2FsdDEyMzQ1Njc4',
          iterations: 250000,
          sha256Ciphertext: 'abc123',
          summary: {
            projectCount: 1,
            taskCount: 3,
            payloadBytes: 24,
            snapshotIso: '2026-12-10T00:00:00.000Z',
          },
        },
      }),
    });
    expect(pushRes.status).toBe(200);
    const pushed = (await pushRes.json()) as { ok: boolean; dropId: string };
    expect(pushed.ok).toBe(true);

    const statusRes = await transitApp.request('/internal/transit/status', {
      headers: secretHeaders,
    });
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      hasPendingDrop: boolean;
      drop: { dropId: string } | null;
    };
    expect(statusBody.hasPendingDrop).toBe(true);
    expect(statusBody.drop?.dropId).toBe(pushed.dropId);

    const pullRes = await transitApp.request('/internal/transit/pull', {
      method: 'POST',
      headers: secretHeaders,
      body: JSON.stringify({ burnImmediately: false }),
    });
    expect(pullRes.status).toBe(200);
    const pulled = (await pullRes.json()) as {
      ok: boolean;
      dropId: string;
      burnToken: string;
      burned: boolean;
    };
    expect(pulled.burned).toBe(false);

    const burnRes = await transitApp.request('/internal/transit/burn', {
      method: 'POST',
      headers: secretHeaders,
      body: JSON.stringify({ dropId: pulled.dropId, burnToken: pulled.burnToken }),
    });
    expect(burnRes.status).toBe(200);
    expect(await burnRes.json()).toEqual({ ok: true, burned: true });

    const notFoundRes = await transitApp.request('/unknown-page');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );
    expect(notFoundRes.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('serves health, OpenAPI 3.x spec, typed oRPC client, and production auth/MPP guards', async () => {
    process.env.NODE_ENV = 'test';
    const apiApp = createApiApp();
    const wrapped = new Hono();
    wrapped.use('*', createSecurityHeadersMiddleware('app'));
    wrapped.route('/', apiApp);

    const setupRes = await wrapped.request('/api/auth/admin/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@totale.test',
        password: 'StrongTestPassword123!',
        displayName: 'Test Super Admin',
        deviceId: 'dev_admin_1',
        deviceFingerprint: 'fp_admin_0123456789abcdef',
      }),
    });
    expect(setupRes.status).toBe(200);
    const setupBody = (await setupRes.json()) as { ok: boolean; token: string };
    expect(setupBody.ok).toBe(true);
    expect(typeof setupBody.token).toBe('string');

    process.env.NODE_ENV = 'production';

    const healthRes = await wrapped.request('/api/health');
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });
    expect(healthRes.headers.get('x-frame-options')).toBe('DENY');
    expect(healthRes.headers.get('strict-transport-security')).toContain('max-age=31536000');

    const prodSetupRes = await wrapped.request('/api/auth/admin/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'blocked@totale.test',
        password: 'StrongTestPassword123!',
      }),
    });
    expect(prodSetupRes.status).toBe(403);

    const unauthMppRes = await wrapped.request('/api/documents/export-mpp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: { id: 'p1', name: 'Demo' }, tasks: [] }),
    });
    expect(unauthMppRes.status).toBe(401);

    const authedMppRes = await wrapped.request('/api/documents/export-mpp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupBody.token}`,
      },
      body: JSON.stringify({ project: { id: 'p1', name: 'Demo' }, tasks: [] }),
    });
    expect(authedMppRes.status).toBe(501);

    const openApiRes = await wrapped.request('/api/openapi.json');
    expect(openApiRes.status).toBe(200);
    const spec = (await openApiRes.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(spec.openapi).toMatch(/^3\./);
    expect(spec.paths['/health']).toBeDefined();

    const rpcHttpRes = await wrapped.request('/rpc/health', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(rpcHttpRes.status).toBe(200);

    const client: RouterClient<AppRouter> = createORPCClient(
      new RPCLink({
        url: 'http://localhost/rpc',
        fetch: (input, init) => Promise.resolve(wrapped.fetch(new Request(input, init))),
      })
    );
    const rpcHealth = await client.health();
    expect(rpcHealth.ok).toBe(true);
    expect(rpcHealth.version).toBe('3.0.0');

    const bootstrap = await client.auth.bootstrapStatus();
    expect(bootstrap.adminInitialized).toBe(true);
  });

  it('supports Super Admin password change, scrypt-hashed recovery codes, and one-time recovery reset while keeping other devices signed in', async () => {
    process.env.NODE_ENV = 'production';
    const apiApp = createApiApp();

    // Unauthenticated access to admin security endpoints must be rejected
    expect((await apiApp.request('/api/admin/security')).status).toBe(401);
    expect(
      (
        await apiApp.request('/api/admin/security/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: 'x', newPassword: 'NewStrongPassword123!' }),
        })
      ).status
    ).toBe(401);

    // Log in on Device A (existing admin initialized in previous test)
    const loginDevARes = await apiApp.request('/api/auth/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@totale.test',
        password: 'StrongTestPassword123!',
        deviceId: 'dev_admin_laptop_a',
        deviceFingerprint: 'fp_laptop_a_1234567890abcdef',
        deviceLabel: 'Admin Laptop A',
      }),
    });
    expect(loginDevARes.status).toBe(200);
    const loginDevA = (await loginDevARes.json()) as { ok: boolean; token: string };
    expect(loginDevA.ok).toBe(true);

    // Check initial security status (no recovery codes generated yet)
    const initialSecRes = await apiApp.request('/api/admin/security', {
      headers: { Authorization: `Bearer ${loginDevA.token}` },
    });
    expect(initialSecRes.status).toBe(200);
    const initialSec = (await initialSecRes.json()) as {
      ok: boolean;
      security: { recoveryCodes: { total: number; remaining: number } };
    };
    expect(initialSec.security.recoveryCodes.total).toBe(0);
    expect(initialSec.security.recoveryCodes.remaining).toBe(0);

    // Generate 8 recovery codes (requires valid current password)
    const badRegenRes = await apiApp.request('/api/admin/security/recovery-codes/regenerate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginDevA.token}`,
      },
      body: JSON.stringify({ currentPassword: 'WrongPassword123!' }),
    });
    expect(badRegenRes.status).toBe(401);

    const regenRes = await apiApp.request('/api/admin/security/recovery-codes/regenerate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginDevA.token}`,
      },
      body: JSON.stringify({ currentPassword: 'StrongTestPassword123!' }),
    });
    expect(regenRes.status).toBe(200);
    const regenBody = (await regenRes.json()) as {
      ok: boolean;
      plainCodes: string[];
      security: { recoveryCodes: { total: number; remaining: number } };
    };
    expect(regenBody.ok).toBe(true);
    expect(regenBody.plainCodes).toHaveLength(8);
    expect(regenBody.plainCodes[0]).toMatch(/^TRXS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(regenBody.security.recoveryCodes.total).toBe(8);
    expect(regenBody.security.recoveryCodes.remaining).toBe(8);

    // Verify recovery codes are NEVER stored in plaintext on disk
    const registryDiskText = fs.readFileSync(path.join(tempDir, 'auth-registry.json'), 'utf8');
    for (const code of regenBody.plainCodes) {
      expect(registryDiskText).not.toContain(code);
    }

    // Change password in-app (reject wrong current password, accept valid new password)
    const badChangeRes = await apiApp.request('/api/admin/security/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginDevA.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'WrongPassword123!',
        newPassword: 'UpdatedPassword456!',
      }),
    });
    expect(badChangeRes.status).toBe(401);

    const changeRes = await apiApp.request('/api/admin/security/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginDevA.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'StrongTestPassword123!',
        newPassword: 'UpdatedPassword456!',
      }),
    });
    expect(changeRes.status).toBe(200);

    // Device A's existing session must stay signed in after password change
    const verifyAfterChangeRes = await apiApp.request('/api/auth/verify-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginDevA.token}`,
      },
      body: JSON.stringify({
        deviceId: 'dev_admin_laptop_a',
        deviceFingerprint: 'fp_laptop_a_1234567890abcdef',
      }),
    });
    expect(verifyAfterChangeRes.status).toBe(200);

    // Forgot Password flow on Device B: invalid recovery code rejected
    const badResetRes = await apiApp.request('/api/auth/admin/reset-password-with-recovery-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@totale.test',
        recoveryCode: 'TRXS-AAAA-BBBB',
        newPassword: 'RecoveredPassword789!',
        deviceId: 'dev_admin_phone_b',
        deviceFingerprint: 'fp_phone_b_abcdef1234567890',
      }),
    });
    expect(badResetRes.status).toBe(401);

    // Valid one-time recovery code (even typed lowercase without dashes) resets password & signs in Device B
    const firstCodeCompact = regenBody.plainCodes[0].replace(/-/g, '').toLowerCase();
    const okResetRes = await apiApp.request('/api/auth/admin/reset-password-with-recovery-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@totale.test',
        recoveryCode: firstCodeCompact,
        newPassword: 'RecoveredPassword789!',
        deviceId: 'dev_admin_phone_b',
        deviceFingerprint: 'fp_phone_b_abcdef1234567890',
        deviceLabel: 'Admin Phone B',
      }),
    });
    expect(okResetRes.status).toBe(200);
    const okReset = (await okResetRes.json()) as {
      ok: boolean;
      token: string;
      remainingRecoveryCodes: number;
    };
    expect(okReset.ok).toBe(true);
    expect(typeof okReset.token).toBe('string');
    expect(okReset.remainingRecoveryCodes).toBe(7);

    // Reusing the exact same recovery code must fail
    const reuseResetRes = await apiApp.request(
      '/api/auth/admin/reset-password-with-recovery-code',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@totale.test',
          recoveryCode: regenBody.plainCodes[0],
          newPassword: 'AnotherPassword999!',
          deviceId: 'dev_admin_phone_b',
          deviceFingerprint: 'fp_phone_b_abcdef1234567890',
        }),
      }
    );
    expect(reuseResetRes.status).toBe(401);

    // Device A must STILL remain logged in after recovery reset on Device B
    const verifyDevAAfterReset = await apiApp.request('/api/auth/verify-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginDevA.token}`,
      },
      body: JSON.stringify({
        deviceId: 'dev_admin_laptop_a',
        deviceFingerprint: 'fp_laptop_a_1234567890abcdef',
      }),
    });
    expect(verifyDevAAfterReset.status).toBe(200);

    // Logging in with the newly recovered password works
    const loginNewPwRes = await apiApp.request('/api/auth/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@totale.test',
        password: 'RecoveredPassword789!',
        deviceId: 'dev_admin_phone_b',
        deviceFingerprint: 'fp_phone_b_abcdef1234567890',
      }),
    });
    expect(loginNewPwRes.status).toBe(200);

    // Regenerating recovery codes invalidates unused old codes
    const regen2Res = await apiApp.request('/api/admin/security/recovery-codes/regenerate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${okReset.token}`,
      },
      body: JSON.stringify({ currentPassword: 'RecoveredPassword789!' }),
    });
    expect(regen2Res.status).toBe(200);
    const oldUnusedRes = await apiApp.request('/api/auth/admin/reset-password-with-recovery-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@totale.test',
        recoveryCode: regenBody.plainCodes[1],
        newPassword: 'ShouldNotWork1234!',
        deviceId: 'dev_admin_phone_b',
        deviceFingerprint: 'fp_phone_b_abcdef1234567890',
      }),
    });
    expect(oldUnusedRes.status).toBe(401);
  });
});
