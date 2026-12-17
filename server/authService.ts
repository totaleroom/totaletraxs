import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type AccountRole = 'super_admin' | 'member';
export type AccountStatus = 'pending' | 'active' | 'suspended';
export type UniqueCodeStatus = 'active' | 'revoked' | 'expired';

export interface DeviceBindingRecord {
  deviceId: string;
  fingerprintHash: string;
  label: string;
  platform: string;
  boundAtIso: string;
  lastSeenIso: string;
  revokedAtIso?: string | null;
  sessionVersion?: number;
}

export interface AccountRecord {
  id: string;
  email: string;
  displayName: string;
  workspaceLabel: string;
  note: string;
  role: AccountRole;
  status: AccountStatus;
  maxDevices: number;
  devices: DeviceBindingRecord[];
  createdAtIso: string;
  activatedAtIso?: string | null;
  lastLoginAtIso?: string | null;
}

export interface UniqueCodeRecord {
  id: string;
  codeHash: string;
  codeEncrypted: string;
  codePreview: string;
  label: string;
  assignedAccountId: string | null;
  assignedEmail: string | null;
  maxDevices: number;
  usedDeviceIds: string[];
  boundAccountIds: string[];
  status: UniqueCodeStatus;
  expiresAtIso: string | null;
  createdAtIso: string;
  createdBy: string;
}

export interface AdminRecoveryCodeRecord {
  id: string;
  codeHash: string;
  createdAtIso: string;
  usedAtIso: string | null;
}

interface AdminCredentialRecord {
  email: string;
  passwordHash: string;
  updatedAtIso: string;
  recoveryCodes?: AdminRecoveryCodeRecord[];
  recoveryCodesGeneratedAtIso?: string | null;
}

export interface PublicAdminSecurityStatus {
  adminEmail: string;
  passwordUpdatedAtIso: string | null;
  recoveryCodes: {
    total: number;
    remaining: number;
    used: number;
    generatedAtIso: string | null;
    lastUsedAtIso: string | null;
  };
}

interface AuthRegistryFile {
  schemaVersion: number;
  adminCredential: AdminCredentialRecord | null;
  accounts: AccountRecord[];
  codes: UniqueCodeRecord[];
  revokedSessionIds?: Record<string, number>;
}

export interface SessionTokenPayload {
  sid: string;
  accountId: string;
  role: AccountRole;
  deviceId: string;
  fpHash: string;
  sv?: number;
  iat: number;
  exp?: number;
}

export interface PublicDeviceSummary {
  deviceId: string;
  label: string;
  platform: string;
  boundAtIso: string;
  lastSeenIso: string;
  revokedAtIso?: string | null;
  active: boolean;
}

export interface PublicAccountSummary {
  id: string;
  email: string;
  displayName: string;
  workspaceLabel: string;
  note: string;
  role: AccountRole;
  status: AccountStatus;
  maxDevices: number;
  activeDeviceCount: number;
  devices: PublicDeviceSummary[];
  createdAtIso: string;
  activatedAtIso?: string | null;
  lastLoginAtIso?: string | null;
}

export interface PublicCodeSummary {
  id: string;
  codePreview: string;
  label: string;
  assignedAccountId: string | null;
  assignedEmail: string | null;
  maxDevices: number;
  usedDeviceCount: number;
  boundAccountCount: number;
  status: UniqueCodeStatus;
  expiresAtIso: string | null;
  createdAtIso: string;
  createdBy: string;
}

const DATA_DIR = path.resolve(process.cwd(), process.env.AUTH_DATA_DIR || 'data');
const REGISTRY_FILE = path.join(DATA_DIR, 'auth-registry.json');
const SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const DEFAULT_SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'seseruan8@gmail.com')
  .trim()
  .toLowerCase();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Bounded in-memory rate limiter for auth and API endpoints
const MAX_RATE_LIMIT_BUCKETS = 10_000;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneExpiredRateLimitBuckets(now = Date.now()): void {
  for (const [key, entry] of rateLimitBuckets.entries()) {
    if (entry.resetAt <= now) {
      rateLimitBuckets.delete(key);
    }
  }
}

const rateLimitSweepTimer = setInterval(
  () => {
    pruneExpiredRateLimitBuckets();
  },
  5 * 60 * 1000
);
if (typeof rateLimitSweepTimer.unref === 'function') {
  rateLimitSweepTimer.unref();
}

export function checkAuthRateLimit(
  ipKey: string,
  maxAttempts = 30,
  windowMs = 10 * 60 * 1000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = rateLimitBuckets.get(ipKey);
  if (!existing || existing.resetAt <= now) {
    if (!existing && rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      pruneExpiredRateLimitBuckets(now);
      if (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
        const oldestKey = rateLimitBuckets.keys().next().value;
        if (oldestKey !== undefined) {
          rateLimitBuckets.delete(oldestKey);
        }
      }
    }
    rateLimitBuckets.set(ipKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  existing.count += 1;
  if (existing.count > maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

// Progressive cross-IP global lockout for Super Admin login attempts
const ADMIN_LOCKOUT_THRESHOLD = 5;
const ADMIN_LOCKOUT_IDLE_RESET_MS = 30 * 60 * 1000;
const ADMIN_LOCKOUT_DURATIONS_MS = [5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000];

const adminLockoutState = {
  consecutiveFailures: 0,
  lockedUntilMs: 0,
  lastFailureAtMs: 0,
  escalationLevel: 0,
};

export function checkAdminLoginLockout(): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (now < adminLockoutState.lockedUntilMs) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((adminLockoutState.lockedUntilMs - now) / 1000)),
    };
  }
  if (
    adminLockoutState.lastFailureAtMs > 0 &&
    now - adminLockoutState.lastFailureAtMs > ADMIN_LOCKOUT_IDLE_RESET_MS
  ) {
    adminLockoutState.consecutiveFailures = 0;
    adminLockoutState.escalationLevel = 0;
    adminLockoutState.lockedUntilMs = 0;
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordAdminLoginFailure(clientIp: string): {
  locked: boolean;
  retryAfterSec: number;
  consecutiveFailures: number;
} {
  const now = Date.now();
  if (
    adminLockoutState.lockedUntilMs <= now &&
    adminLockoutState.lastFailureAtMs > 0 &&
    now - adminLockoutState.lastFailureAtMs > ADMIN_LOCKOUT_IDLE_RESET_MS
  ) {
    adminLockoutState.consecutiveFailures = 0;
    adminLockoutState.escalationLevel = 0;
  }

  adminLockoutState.consecutiveFailures += 1;
  adminLockoutState.lastFailureAtMs = now;

  if (adminLockoutState.consecutiveFailures >= ADMIN_LOCKOUT_THRESHOLD) {
    const durationMs =
      ADMIN_LOCKOUT_DURATIONS_MS[
        Math.min(adminLockoutState.escalationLevel, ADMIN_LOCKOUT_DURATIONS_MS.length - 1)
      ];
    adminLockoutState.lockedUntilMs = now + durationMs;
    adminLockoutState.escalationLevel = Math.min(
      adminLockoutState.escalationLevel + 1,
      ADMIN_LOCKOUT_DURATIONS_MS.length - 1
    );
    adminLockoutState.consecutiveFailures = 0;
    console.warn(
      JSON.stringify({
        event: 'admin_login_lockout',
        ip: clientIp,
        lockoutSec: Math.round(durationMs / 1000),
        escalationLevel: adminLockoutState.escalationLevel,
        at: new Date(now).toISOString(),
      })
    );
  } else {
    console.warn(
      JSON.stringify({
        event: 'admin_login_failed',
        ip: clientIp,
        consecutiveFailures: adminLockoutState.consecutiveFailures,
        at: new Date(now).toISOString(),
      })
    );
  }

  const isLocked = adminLockoutState.lockedUntilMs > now;
  return {
    locked: isLocked,
    retryAfterSec: isLocked
      ? Math.max(1, Math.ceil((adminLockoutState.lockedUntilMs - now) / 1000))
      : 0,
    consecutiveFailures: adminLockoutState.consecutiveFailures,
  };
}

export function resetAdminLoginFailures(): void {
  adminLockoutState.consecutiveFailures = 0;
  adminLockoutState.lockedUntilMs = 0;
  adminLockoutState.lastFailureAtMs = 0;
  adminLockoutState.escalationLevel = 0;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

let cachedMasterSecret: Buffer | null = null;
const derivedKeyCache = new Map<string, Buffer>();

type SecretPurpose = 'session_sign' | 'code_hmac' | 'fp_hmac' | 'code_enc';

function getMasterSecret(): Buffer {
  if (cachedMasterSecret) return cachedMasterSecret;
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    cachedMasterSecret = crypto.createHash('sha256').update(envSecret).digest();
    return cachedMasterSecret;
  }
  ensureDataDir();
  if (fs.existsSync(SECRET_FILE)) {
    const raw = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (raw.length >= 32) {
      cachedMasterSecret = Buffer.from(raw, 'hex');
      if (cachedMasterSecret.length === 32) return cachedMasterSecret;
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(SECRET_FILE, generated.toString('hex'), { mode: 0o600 });
  cachedMasterSecret = generated;
  return cachedMasterSecret;
}

/**
 * Domain-separated subkey derivation so session signing, invite code hashing,
 * device fingerprint hashing, and admin code encryption never reuse the same raw key.
 */
function getPurposeKey(purpose: SecretPurpose): Buffer {
  const cached = derivedKeyCache.get(purpose);
  if (cached) return cached;
  const derived = crypto
    .createHmac('sha256', getMasterSecret())
    .update(`traxs:kdf:v2:${purpose}`)
    .digest();
  derivedKeyCache.set(purpose, derived);
  return derived;
}

let cachedDummyScryptHash: string | null = null;

function getDummyScryptHash(): string {
  if (!cachedDummyScryptHash) {
    cachedDummyScryptHash = hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
  }
  return cachedDummyScryptHash;
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function normalizeEmail(raw: string | undefined): string {
  return (raw || '').trim().toLowerCase().slice(0, 160);
}

export function normalizeUniqueCode(raw: string | undefined): string {
  const stripped = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (stripped.startsWith('TRXS') && stripped.length === 16) {
    return `TRXS-${stripped.slice(4, 8)}-${stripped.slice(8, 12)}-${stripped.slice(12, 16)}`;
  }
  return (raw || '').trim().toUpperCase().slice(0, 64);
}

function hashUniqueCode(normalizedCode: string): string {
  return crypto
    .createHmac('sha256', getPurposeKey('code_hmac'))
    .update(`code:${normalizedCode}`)
    .digest('hex');
}

function hashUniqueCodeLegacy(normalizedCode: string): string {
  return crypto
    .createHmac('sha256', getMasterSecret())
    .update(`code:${normalizedCode}`)
    .digest('hex');
}

export function hashDeviceFingerprint(deviceId: string, rawFingerprint: string): string {
  return crypto
    .createHmac('sha256', getPurposeKey('fp_hmac'))
    .update(`fp:${deviceId.trim()}:${rawFingerprint.trim()}`)
    .digest('hex');
}

function hashDeviceFingerprintLegacy(deviceId: string, rawFingerprint: string): string {
  return crypto
    .createHmac('sha256', getMasterSecret())
    .update(`fp:${deviceId.trim()}:${rawFingerprint.trim()}`)
    .digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8');
  const b = Buffer.from(bHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function encryptCodeForAdmin(plainCode: string): string {
  const key = getPurposeKey('code_enc');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainCode, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2.${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptCodeForAdmin(packed: string): string | null {
  try {
    const parts = packed.split('.');
    let key: Buffer;
    let ivB64: string;
    let tagB64: string;
    let dataB64: string;
    if (parts.length === 4 && parts[0] === 'v2') {
      key = getPurposeKey('code_enc');
      [, ivB64, tagB64, dataB64] = parts;
    } else if (parts.length === 3) {
      // Backward compatibility for v1 persisted codes
      key = getMasterSecret();
      [ivB64, tagB64, dataB64] = parts;
    } else {
      return null;
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

function generateFormattedUniqueCode(): string {
  const bytes = crypto.randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i += 1) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `TRXS-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function buildCodePreview(plainCode: string): string {
  const parts = plainCode.split('-');
  if (parts.length === 4) {
    return `${parts[0]}-${parts[1]}-••••-${parts[3]}`;
  }
  return `${plainCode.slice(0, 6)}••••`;
}

const ADMIN_RECOVERY_CODE_COUNT = 8;

export function normalizeAdminRecoveryCode(raw: string | undefined): string {
  const stripped = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (stripped.startsWith('TRXS') && stripped.length === 12) {
    return `TRXS-${stripped.slice(4, 8)}-${stripped.slice(8, 12)}`;
  }
  if (stripped.length === 8) {
    return `TRXS-${stripped.slice(0, 4)}-${stripped.slice(4, 8)}`;
  }
  return (raw || '').trim().toUpperCase().slice(0, 64);
}

function generateAdminRecoveryCode(): string {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `TRXS-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function createAdminRecoveryCodeSet(nowIso: string): {
  records: AdminRecoveryCodeRecord[];
  plainCodes: string[];
} {
  const unique = new Set<string>();
  while (unique.size < ADMIN_RECOVERY_CODE_COUNT) {
    unique.add(generateAdminRecoveryCode());
  }
  const plainCodes = Array.from(unique);
  const records: AdminRecoveryCodeRecord[] = plainCodes.map((plainCode, idx) => ({
    id: `rec_${Date.now().toString(36)}_${idx}_${crypto.randomBytes(3).toString('hex')}`,
    codeHash: hashPasswordScrypt(plainCode),
    createdAtIso: nowIso,
    usedAtIso: null,
  }));
  return { records, plainCodes };
}

function toPublicAdminSecurityStatus(
  cred: AdminCredentialRecord | null
): PublicAdminSecurityStatus {
  const list = Array.isArray(cred?.recoveryCodes) ? cred.recoveryCodes : [];
  const usedList = list.filter((item) => Boolean(item.usedAtIso));
  const lastUsedAtIso =
    usedList
      .map((item) => item.usedAtIso)
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
      .toSorted()
      .at(-1) ?? null;

  return {
    adminEmail: cred?.email || DEFAULT_SUPER_ADMIN_EMAIL,
    passwordUpdatedAtIso: cred?.updatedAtIso || null,
    recoveryCodes: {
      total: list.length,
      remaining: list.length - usedList.length,
      used: usedList.length,
      generatedAtIso: cred?.recoveryCodesGeneratedAtIso || list[0]?.createdAtIso || null,
      lastUsedAtIso,
    },
  };
}

export class AuthRegistryCorruptionError extends Error {
  backupPath: string;
  constructor(message: string, backupPath: string) {
    super(message);
    this.name = 'AuthRegistryCorruptionError';
    this.backupPath = backupPath;
  }
}

function createEmptyRegistry(): AuthRegistryFile {
  return {
    schemaVersion: 2,
    adminCredential: null,
    accounts: [],
    codes: [],
    revokedSessionIds: {},
  };
}

function pruneRevokedSessions(map: Record<string, number>): Record<string, number> {
  const now = Date.now();
  const maxAgeMs = 90 * 24 * 60 * 60 * 1000;
  const entries = Object.entries(map)
    .filter(([, ts]) => typeof ts === 'number' && now - ts < maxAgeMs)
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 2000);
  return Object.fromEntries(entries);
}

function loadRegistry(): AuthRegistryFile {
  ensureDataDir();
  let data: AuthRegistryFile = createEmptyRegistry();
  if (fs.existsSync(REGISTRY_FILE)) {
    try {
      const raw = fs.readFileSync(REGISTRY_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AuthRegistryFile> | null;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.accounts) ||
        !Array.isArray(parsed.codes)
      ) {
        throw new Error('Invalid auth-registry.json schema structure');
      }
      data = {
        schemaVersion: Number(parsed.schemaVersion) || 1,
        adminCredential: parsed.adminCredential ?? null,
        accounts: parsed.accounts,
        codes: parsed.codes,
        revokedSessionIds:
          parsed.revokedSessionIds && typeof parsed.revokedSessionIds === 'object'
            ? parsed.revokedSessionIds
            : {},
      };
    } catch (err) {
      // Fail closed: NEVER silently wipe a corrupted registry into a blank fresh-install state.
      const backupPath = `${REGISTRY_FILE}.corrupt.${Date.now()}`;
      try {
        fs.copyFileSync(REGISTRY_FILE, backupPath);
      } catch {
        // best-effort forensic copy
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new AuthRegistryCorruptionError(
        `auth-registry.json rusak atau tidak valid (${detail}). Salinan forensik disimpan di ${backupPath}. Server menolak reset ke fresh install demi keamanan.`,
        backupPath
      );
    }
  }

  // Ensure bootstrap super admin exists if ADMIN_BOOTSTRAP_SECRET is configured via server env
  const bootstrapSecret = process.env.ADMIN_BOOTSTRAP_SECRET?.trim();
  let dirty = false;

  if (bootstrapSecret && bootstrapSecret.length >= 10 && !data.adminCredential) {
    data.adminCredential = {
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      passwordHash: hashPasswordScrypt(bootstrapSecret),
      updatedAtIso: new Date().toISOString(),
    };
    dirty = true;
  }

  if (data.adminCredential) {
    const adminEmail = normalizeEmail(data.adminCredential.email);
    let adminAcc = data.accounts.find((a) => a.email === adminEmail);
    if (!adminAcc) {
      const nowIso = new Date().toISOString();
      adminAcc = {
        id: 'acc_super_admin',
        email: adminEmail,
        displayName: 'Super Admin',
        workspaceLabel: 'Totale Traxs HQ',
        note: 'System Super Administrator',
        role: 'super_admin',
        status: 'active',
        maxDevices: 10,
        devices: [],
        createdAtIso: nowIso,
        activatedAtIso: nowIso,
        lastLoginAtIso: null,
      };
      data.accounts.unshift(adminAcc);
      dirty = true;
    } else if (adminAcc.role !== 'super_admin' || adminAcc.status !== 'active') {
      adminAcc.role = 'super_admin';
      adminAcc.status = 'active';
      dirty = true;
    }
  }

  if (dirty) {
    saveRegistry(data);
  }
  return data;
}

function saveRegistry(data: AuthRegistryFile): void {
  ensureDataDir();
  data.schemaVersion = 2;
  if (data.revokedSessionIds) {
    data.revokedSessionIds = pruneRevokedSessions(data.revokedSessionIds);
  }
  const tmpFile = `${REGISTRY_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, REGISTRY_FILE);
}

const SUPER_ADMIN_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MEMBER_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function resolveSessionMaxAgeMs(role: AccountRole): number {
  const defaultMaxAge =
    role === 'super_admin' ? SUPER_ADMIN_SESSION_MAX_AGE_MS : MEMBER_SESSION_MAX_AGE_MS;
  if (process.env.NODE_ENV !== 'production' && process.env.SESSION_MAX_AGE_MS) {
    const override = Number(process.env.SESSION_MAX_AGE_MS);
    if (Number.isFinite(override) && override > 0 && override <= MEMBER_SESSION_MAX_AGE_MS) {
      return override;
    }
  }
  return defaultMaxAge;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  const roleMaxAge = resolveSessionMaxAgeMs(payload.role);
  const signedPayload: SessionTokenPayload = {
    ...payload,
    exp: payload.exp ?? payload.iat + roleMaxAge,
  };
  const encoded = Buffer.from(JSON.stringify(signedPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getPurposeKey('session_sign'))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionTokenRaw(token: string | undefined): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getPurposeKey('session_sign'))
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionTokenPayload;
    if (
      !parsed.sid ||
      !parsed.accountId ||
      !parsed.deviceId ||
      !parsed.fpHash ||
      !parsed.role ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat)
    ) {
      return null;
    }
    const now = Date.now();
    if (parsed.iat > now + 60_000) {
      return null;
    }
    const roleMaxAge = resolveSessionMaxAgeMs(parsed.role);
    const maxAllowedExp = parsed.iat + roleMaxAge;
    const effectiveExp =
      typeof parsed.exp === 'number' && Number.isFinite(parsed.exp)
        ? Math.min(parsed.exp, maxAllowedExp)
        : maxAllowedExp;
    if (now > effectiveExp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeAuthenticatedSession(token: string | undefined): { revoked: boolean } {
  const payload = verifySessionTokenRaw(token);
  if (!payload) return { revoked: false };
  const reg = loadRegistry();
  if (!reg.revokedSessionIds) reg.revokedSessionIds = {};
  reg.revokedSessionIds[payload.sid] = Date.now();
  saveRegistry(reg);
  return { revoked: true };
}

export function toPublicAccount(acc: AccountRecord): PublicAccountSummary {
  const devices: PublicDeviceSummary[] = acc.devices.map((d) => ({
    deviceId: d.deviceId,
    label: d.label,
    platform: d.platform,
    boundAtIso: d.boundAtIso,
    lastSeenIso: d.lastSeenIso,
    revokedAtIso: d.revokedAtIso ?? null,
    active: !d.revokedAtIso,
  }));
  return {
    id: acc.id,
    email: acc.email,
    displayName: acc.displayName,
    workspaceLabel: acc.workspaceLabel,
    note: acc.note,
    role: acc.role,
    status: acc.status,
    maxDevices: acc.maxDevices,
    activeDeviceCount: devices.filter((d) => d.active).length,
    devices,
    createdAtIso: acc.createdAtIso,
    activatedAtIso: acc.activatedAtIso ?? null,
    lastLoginAtIso: acc.lastLoginAtIso ?? null,
  };
}

function resolveCodeStatus(code: UniqueCodeRecord): UniqueCodeStatus {
  if (code.status === 'revoked') return 'revoked';
  if (code.expiresAtIso && new Date(code.expiresAtIso).getTime() <= Date.now()) {
    return 'expired';
  }
  return 'active';
}

export function toPublicCode(code: UniqueCodeRecord): PublicCodeSummary {
  return {
    id: code.id,
    codePreview: code.codePreview,
    label: code.label,
    assignedAccountId: code.assignedAccountId,
    assignedEmail: code.assignedEmail,
    maxDevices: code.maxDevices,
    usedDeviceCount: code.usedDeviceIds.length,
    boundAccountCount: code.boundAccountIds.length,
    status: resolveCodeStatus(code),
    expiresAtIso: code.expiresAtIso,
    createdAtIso: code.createdAtIso,
    createdBy: code.createdBy,
  };
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const head = local.slice(0, Math.min(3, local.length));
  return `${head}•••@${domain}`;
}

export function getBootstrapStatus(): {
  adminInitialized: boolean;
  superAdminEmailHint: string;
  inviteOnly: boolean;
  cliBootstrapRequired: boolean;
} {
  const reg = loadRegistry();
  const adminInitialized = Boolean(reg.adminCredential);
  const configuredEmail = reg.adminCredential?.email || DEFAULT_SUPER_ADMIN_EMAIL;
  return {
    adminInitialized,
    superAdminEmailHint: adminInitialized ? '' : maskEmail(configuredEmail),
    inviteOnly: true,
    cliBootstrapRequired: process.env.NODE_ENV === 'production',
  };
}

function upsertDeviceOnAccount(
  acc: AccountRecord,
  input: {
    deviceId: string;
    fingerprintHash: string;
    legacyFingerprintHash?: string;
    deviceLabel: string;
    platform: string;
  },
  effectiveMaxDevices: number,
  options?: { allowRevokedReactivation?: boolean }
): { ok: true; device: DeviceBindingRecord } | { ok: false; error: string } {
  const nowIso = new Date().toISOString();
  const existing = acc.devices.find(
    (d) =>
      d.deviceId === input.deviceId ||
      timingSafeHexEqual(d.fingerprintHash, input.fingerprintHash) ||
      (input.legacyFingerprintHash
        ? timingSafeHexEqual(d.fingerprintHash, input.legacyFingerprintHash)
        : false)
  );

  if (existing && !existing.revokedAtIso) {
    existing.deviceId = input.deviceId;
    existing.fingerprintHash = input.fingerprintHash;
    existing.label = input.deviceLabel || existing.label;
    existing.platform = input.platform || existing.platform;
    existing.lastSeenIso = nowIso;
    if (typeof existing.sessionVersion !== 'number') existing.sessionVersion = 1;
    return { ok: true, device: existing };
  }

  if (existing && existing.revokedAtIso) {
    if (!options?.allowRevokedReactivation) {
      return {
        ok: false,
        error:
          'Perangkat ini telah dicabut oleh Administrator dan tidak dapat diaktifkan ulang memakai kode lama. Hubungi Administrator.',
      };
    }
    const activeDevices = acc.devices.filter((d) => !d.revokedAtIso);
    if (activeDevices.length >= effectiveMaxDevices) {
      return {
        ok: false,
        error: `Batas perangkat untuk akun ini sudah penuh (${activeDevices.length}/${effectiveMaxDevices} perangkat aktif).`,
      };
    }
    existing.revokedAtIso = null;
    existing.deviceId = input.deviceId;
    existing.fingerprintHash = input.fingerprintHash;
    existing.label = input.deviceLabel || existing.label;
    existing.platform = input.platform || existing.platform;
    existing.boundAtIso = nowIso;
    existing.lastSeenIso = nowIso;
    // Always bump sessionVersion so tokens minted before revocation stay permanently invalid
    existing.sessionVersion = (existing.sessionVersion ?? 1) + 1;
    return { ok: true, device: existing };
  }

  const activeDevices = acc.devices.filter((d) => !d.revokedAtIso);
  if (activeDevices.length >= effectiveMaxDevices) {
    return {
      ok: false,
      error: `Batas perangkat untuk akun ini sudah penuh (${activeDevices.length}/${effectiveMaxDevices} perangkat aktif). Hubungi Administrator untuk menambah kuota atau mencabut perangkat lama.`,
    };
  }

  const created: DeviceBindingRecord = {
    deviceId: input.deviceId,
    fingerprintHash: input.fingerprintHash,
    label: input.deviceLabel || 'Browser Device',
    platform: input.platform || 'Web',
    boundAtIso: nowIso,
    lastSeenIso: nowIso,
    revokedAtIso: null,
    sessionVersion: 1,
  };
  acc.devices.push(created);
  return { ok: true, device: created };
}

export function requestMemberAccess(input: {
  displayName: string;
  email: string;
  workspaceLabel?: string;
  note?: string;
}): { ok: boolean; status?: AccountStatus; message: string; error?: string } {
  const email = normalizeEmail(input.email);
  const displayName = (input.displayName || '').trim().slice(0, 80);
  const workspaceLabel = (input.workspaceLabel || 'Personal Studio').trim().slice(0, 80);
  const note = (input.note || '').trim().slice(0, 280);

  if (!displayName || displayName.length < 2) {
    return { ok: false, message: '', error: 'Masukkan nama lengkap Anda (minimal 2 karakter).' };
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: '', error: 'Masukkan alamat email yang valid.' };
  }

  const uniformResponse = {
    ok: true,
    status: 'pending' as AccountStatus,
    message:
      'Permintaan akses telah diterima. Jika disetujui atau akun sudah aktif, ikuti instruksi dan Kode Unik dari Administrator.',
  };

  const reg = loadRegistry();
  const existing = reg.accounts.find((a) => a.email === email);
  if (existing) {
    if (existing.status === 'pending') {
      existing.displayName = displayName;
      existing.workspaceLabel = workspaceLabel || existing.workspaceLabel;
      existing.note = note || existing.note;
      saveRegistry(reg);
    }
    return uniformResponse;
  }

  const nowIso = new Date().toISOString();
  const acc: AccountRecord = {
    id: `acc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    email,
    displayName,
    workspaceLabel,
    note,
    role: 'member',
    status: 'pending',
    maxDevices: 2,
    devices: [],
    createdAtIso: nowIso,
    activatedAtIso: null,
    lastLoginAtIso: null,
  };
  reg.accounts.unshift(acc);
  saveRegistry(reg);

  return uniformResponse;
}

export function activateDeviceWithUniqueCode(input: {
  uniqueCode: string;
  email?: string;
  displayName?: string;
  workspaceLabel?: string;
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel?: string;
  platform?: string;
}):
  | {
      ok: true;
      token: string;
      account: PublicAccountSummary;
      device: PublicDeviceSummary;
    }
  | { ok: false; error: string } {
  const normalizedCode = normalizeUniqueCode(input.uniqueCode);
  if (!normalizedCode || normalizedCode.length < 8) {
    return { ok: false, error: 'Masukkan Kode Unik Aktivasi yang valid.' };
  }
  const deviceId = (input.deviceId || '').trim().slice(0, 128);
  const rawFp = (input.deviceFingerprint || '').trim().slice(0, 256);
  if (!deviceId || !rawFp) {
    return { ok: false, error: 'Identitas perangkat (fingerprint) gagal dibaca oleh browser.' };
  }

  const reg = loadRegistry();
  const targetHash = hashUniqueCode(normalizedCode);
  const legacyTargetHash = hashUniqueCodeLegacy(normalizedCode);
  const codeRec = reg.codes.find(
    (c) =>
      timingSafeHexEqual(c.codeHash, targetHash) || timingSafeHexEqual(c.codeHash, legacyTargetHash)
  );

  if (!codeRec) {
    return { ok: false, error: 'Kode Unik tidak ditemukan atau salah ketik.' };
  }

  const codeStatus = resolveCodeStatus(codeRec);
  if (codeStatus === 'revoked') {
    return { ok: false, error: 'Kode Unik ini telah dicabut oleh Administrator.' };
  }
  if (codeStatus === 'expired') {
    return { ok: false, error: 'Masa berlaku Kode Unik ini telah habis.' };
  }

  const inputEmail = normalizeEmail(input.email);
  let account: AccountRecord | undefined;

  if (codeRec.assignedAccountId) {
    account = reg.accounts.find((a) => a.id === codeRec.assignedAccountId);
    if (!account) {
      return { ok: false, error: 'Akun yang terhubung dengan Kode Unik ini tidak ditemukan.' };
    }
    if (inputEmail && account.email !== inputEmail) {
      return {
        ok: false,
        error: 'Email tidak cocok dengan pemilik Kode Unik ini.',
      };
    }
  } else if (codeRec.assignedEmail) {
    const targetEmail = normalizeEmail(codeRec.assignedEmail);
    if (inputEmail && inputEmail !== targetEmail) {
      return {
        ok: false,
        error: 'Email tidak sesuai dengan email yang ditetapkan pada Kode Unik.',
      };
    }
    account = reg.accounts.find((a) => a.email === targetEmail);
  } else {
    // Open invite code: match by bound account or email
    if (inputEmail) {
      account = reg.accounts.find((a) => a.email === inputEmail);
    } else if (codeRec.boundAccountIds.length === 1) {
      account = reg.accounts.find((a) => a.id === codeRec.boundAccountIds[0]);
    }
    if (!account) {
      if (!inputEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)) {
        return {
          ok: false,
          error: 'Masukkan alamat email dan nama Anda untuk mengaktifkan Kode Unik undangan ini.',
        };
      }
      const nowIso = new Date().toISOString();
      account = {
        id: `acc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        email: inputEmail,
        displayName: (input.displayName || inputEmail.split('@')[0]).trim().slice(0, 80),
        workspaceLabel: (input.workspaceLabel || 'Primary Studio').trim().slice(0, 80),
        note: `Activated via invite code ${codeRec.codePreview}`,
        role: 'member',
        status: 'active',
        maxDevices: codeRec.maxDevices,
        devices: [],
        createdAtIso: nowIso,
        activatedAtIso: nowIso,
        lastLoginAtIso: nowIso,
      };
      reg.accounts.unshift(account);
    }
  }

  if (!account) {
    return { ok: false, error: 'Akun tidak ditemukan. Silakan isi email Anda.' };
  }
  if (account.status === 'suspended') {
    return {
      ok: false,
      error: 'Akun Anda sedang ditangguhkan oleh Administrator. Hubungi Admin untuk pemulihan.',
    };
  }

  const fpHash = hashDeviceFingerprint(deviceId, rawFp);
  const legacyFpHash = hashDeviceFingerprintLegacy(deviceId, rawFp);
  const alreadyUsedOnCode = codeRec.usedDeviceIds.includes(deviceId);
  if (!alreadyUsedOnCode && codeRec.usedDeviceIds.length >= codeRec.maxDevices) {
    return {
      ok: false,
      error: `Kuota perangkat pada Kode Unik ini sudah penuh (${codeRec.usedDeviceIds.length}/${codeRec.maxDevices} perangkat).`,
    };
  }

  const effectiveMaxDevices = Math.max(account.maxDevices, codeRec.maxDevices);
  const bindRes = upsertDeviceOnAccount(
    account,
    {
      deviceId,
      fingerprintHash: fpHash,
      legacyFingerprintHash: legacyFpHash,
      deviceLabel: (input.deviceLabel || 'Browser Device').trim().slice(0, 80),
      platform: (input.platform || 'Web').trim().slice(0, 48),
    },
    effectiveMaxDevices,
    { allowRevokedReactivation: false }
  );

  if (!bindRes.ok) {
    return { ok: false, error: bindRes.error };
  }

  const nowIso = new Date().toISOString();
  account.status = 'active';
  account.maxDevices = effectiveMaxDevices;
  if (!account.activatedAtIso) account.activatedAtIso = nowIso;
  account.lastLoginAtIso = nowIso;
  if (input.displayName?.trim() && account.displayName === account.email.split('@')[0]) {
    account.displayName = input.displayName.trim().slice(0, 80);
  }
  if (input.workspaceLabel?.trim() && !account.workspaceLabel) {
    account.workspaceLabel = input.workspaceLabel.trim().slice(0, 80);
  }

  if (!alreadyUsedOnCode) {
    codeRec.usedDeviceIds.push(deviceId);
  }
  if (!codeRec.boundAccountIds.includes(account.id)) {
    codeRec.boundAccountIds.push(account.id);
  }
  if (!codeRec.assignedAccountId) {
    codeRec.assignedAccountId = account.id;
    codeRec.assignedEmail = account.email;
  }

  saveRegistry(reg);

  const token = signSessionToken({
    sid: crypto.randomBytes(12).toString('hex'),
    accountId: account.id,
    role: account.role,
    deviceId,
    fpHash,
    sv: bindRes.device.sessionVersion ?? 1,
    iat: Date.now(),
  });

  const pubAcc = toPublicAccount(account);
  const pubDev = pubAcc.devices.find((d) => d.deviceId === deviceId)!;
  return { ok: true, token, account: pubAcc, device: pubDev };
}

export function loginByDeviceFingerprint(input: {
  deviceId: string;
  deviceFingerprint: string;
  email?: string;
}):
  | {
      ok: true;
      token: string;
      account: PublicAccountSummary;
      device: PublicDeviceSummary;
    }
  | { ok: false; error: string } {
  const deviceId = (input.deviceId || '').trim().slice(0, 128);
  const rawFp = (input.deviceFingerprint || '').trim().slice(0, 256);
  if (!deviceId || !rawFp) {
    return { ok: false, error: 'Fingerprint perangkat tidak tersedia.' };
  }

  const fpHash = hashDeviceFingerprint(deviceId, rawFp);
  const legacyFpHash = hashDeviceFingerprintLegacy(deviceId, rawFp);
  const targetEmail = normalizeEmail(input.email);
  const reg = loadRegistry();

  const matches = reg.accounts.filter((acc) => {
    if (targetEmail && acc.email !== targetEmail) return false;
    return acc.devices.some(
      (d) =>
        !d.revokedAtIso &&
        (timingSafeHexEqual(d.fingerprintHash, fpHash) ||
          timingSafeHexEqual(d.fingerprintHash, legacyFpHash))
    );
  });

  if (matches.length === 0) {
    return {
      ok: false,
      error:
        'Perangkat ini belum terdaftar. Masukkan Kode Unik Aktivasi dari Administrator untuk mendaftarkan perangkat.',
    };
  }

  const account = matches[0];
  if (account.status !== 'active') {
    return {
      ok: false,
      error:
        account.status === 'suspended'
          ? 'Akun Anda sedang ditangguhkan oleh Administrator.'
          : 'Akun Anda masih menunggu aktivasi Administrator.',
    };
  }

  const device = account.devices.find(
    (d) =>
      !d.revokedAtIso &&
      (timingSafeHexEqual(d.fingerprintHash, fpHash) ||
        timingSafeHexEqual(d.fingerprintHash, legacyFpHash))
  );
  if (!device) {
    return { ok: false, error: 'Izin perangkat ini telah dicabut oleh Administrator.' };
  }

  // Transparently migrate legacy v1 fingerprint hash to domain-separated v2 hash on login
  device.fingerprintHash = fpHash;
  if (typeof device.sessionVersion !== 'number') device.sessionVersion = 1;

  const nowIso = new Date().toISOString();
  device.lastSeenIso = nowIso;
  account.lastLoginAtIso = nowIso;
  saveRegistry(reg);

  const token = signSessionToken({
    sid: crypto.randomBytes(12).toString('hex'),
    accountId: account.id,
    role: account.role,
    deviceId: device.deviceId,
    fpHash,
    sv: device.sessionVersion,
    iat: Date.now(),
  });

  const pubAcc = toPublicAccount(account);
  const pubDev = pubAcc.devices.find((d) => d.deviceId === device.deviceId)!;
  return { ok: true, token, account: pubAcc, device: pubDev };
}

export function verifyAuthenticatedSession(
  token: string | undefined,
  fingerprintCheck?: { deviceId?: string; deviceFingerprint?: string }
):
  | {
      ok: true;
      session: SessionTokenPayload;
      account: PublicAccountSummary;
      device: PublicDeviceSummary;
      pendingAccessRequestsCount: number;
    }
  | { ok: false; status: number; error: string } {
  const payload = verifySessionTokenRaw(token);
  if (!payload) {
    return { ok: false, status: 401, error: 'Sesi tidak valid atau belum login.' };
  }

  const reg = loadRegistry();
  if (reg.revokedSessionIds && reg.revokedSessionIds[payload.sid]) {
    return {
      ok: false,
      status: 401,
      error: 'Sesi ini sudah diakhiri (logout). Silakan masuk kembali.',
    };
  }

  const account = reg.accounts.find((a) => a.id === payload.accountId);
  if (!account) {
    return { ok: false, status: 401, error: 'Akun tidak ditemukan.' };
  }
  if (account.status !== 'active') {
    return {
      ok: false,
      status: 403,
      error:
        account.status === 'suspended'
          ? 'Akun Anda sedang ditangguhkan oleh Administrator.'
          : 'Akun Anda belum aktif.',
    };
  }

  const device = account.devices.find((d) => d.deviceId === payload.deviceId && !d.revokedAtIso);
  if (!device) {
    return {
      ok: false,
      status: 401,
      error: 'Perangkat ini telah dicabut aksesnya oleh Administrator.',
    };
  }

  const expectedSv = device.sessionVersion ?? 1;
  const tokenSv = payload.sv ?? 1;
  if (expectedSv !== tokenSv) {
    return {
      ok: false,
      status: 401,
      error: 'Sesi perangkat ini telah dicabut. Silakan autentikasi ulang.',
    };
  }

  if (!timingSafeHexEqual(device.fingerprintHash, payload.fpHash)) {
    return { ok: false, status: 401, error: 'Fingerprint perangkat tidak cocok.' };
  }

  if (fingerprintCheck?.deviceId && fingerprintCheck?.deviceFingerprint) {
    const incomingHash = hashDeviceFingerprint(
      fingerprintCheck.deviceId,
      fingerprintCheck.deviceFingerprint
    );
    const incomingLegacyHash = hashDeviceFingerprintLegacy(
      fingerprintCheck.deviceId,
      fingerprintCheck.deviceFingerprint
    );
    if (
      !timingSafeHexEqual(incomingHash, device.fingerprintHash) &&
      !timingSafeHexEqual(incomingLegacyHash, device.fingerprintHash)
    ) {
      return {
        ok: false,
        status: 401,
        error: 'Perangkat berubah dari fingerprint terdaftar. Silakan verifikasi ulang.',
      };
    }
  }

  const nowIso = new Date().toISOString();
  device.lastSeenIso = nowIso;
  account.lastLoginAtIso = nowIso;
  saveRegistry(reg);

  const pendingAccessRequestsCount =
    account.role === 'super_admin' ? reg.accounts.filter((a) => a.status === 'pending').length : 0;

  const pubAcc = toPublicAccount(account);
  const pubDev = pubAcc.devices.find((d) => d.deviceId === device.deviceId)!;
  return {
    ok: true,
    session: payload,
    account: pubAcc,
    device: pubDev,
    pendingAccessRequestsCount,
  };
}

/**
 * Local CLI Super Admin initialization / password rotation for production VPS2.
 * Never exposed over HTTP.
 */
export function bootstrapSuperAdminFromCli(input: {
  email?: string;
  password: string;
  displayName?: string;
  forceReset?: boolean;
}):
  | { ok: true; action: 'created' | 'updated'; account: PublicAccountSummary }
  | { ok: false; error: string } {
  const reg = loadRegistry();
  const isUpdate = Boolean(reg.adminCredential);
  if (isUpdate && !input.forceReset) {
    return {
      ok: false,
      error: 'Super Admin sudah dikonfigurasi. Gunakan flag --force untuk memperbarui password.',
    };
  }

  const email = normalizeEmail(
    input.email || reg.adminCredential?.email || DEFAULT_SUPER_ADMIN_EMAIL
  );
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Format email Super Admin tidak valid.' };
  }
  const password = (input.password || '').trim();
  if (password.length < 10) {
    return { ok: false, error: 'Password Super Admin produksi minimal 10 karakter.' };
  }

  const nowIso = new Date().toISOString();
  const prevRecoveryCodes = reg.adminCredential?.recoveryCodes;
  const prevRecoveryGeneratedAt = reg.adminCredential?.recoveryCodesGeneratedAtIso ?? null;
  reg.adminCredential = {
    email,
    passwordHash: hashPasswordScrypt(password),
    updatedAtIso: nowIso,
    ...(prevRecoveryCodes ? { recoveryCodes: prevRecoveryCodes } : {}),
    ...(prevRecoveryGeneratedAt ? { recoveryCodesGeneratedAtIso: prevRecoveryGeneratedAt } : {}),
  };

  let adminAcc = reg.accounts.find((a) => a.role === 'super_admin' || a.email === email);
  if (!adminAcc) {
    adminAcc = {
      id: 'acc_super_admin',
      email,
      displayName: (input.displayName || 'Super Admin').trim().slice(0, 80),
      workspaceLabel: 'Totale Traxs HQ',
      note: 'Primary Super Administrator (CLI Bootstrapped)',
      role: 'super_admin',
      status: 'active',
      maxDevices: 10,
      devices: [],
      createdAtIso: nowIso,
      activatedAtIso: nowIso,
      lastLoginAtIso: null,
    };
    reg.accounts.unshift(adminAcc);
  } else {
    adminAcc.email = email;
    adminAcc.role = 'super_admin';
    adminAcc.status = 'active';
    if (input.displayName?.trim()) {
      adminAcc.displayName = input.displayName.trim().slice(0, 80);
    }
    adminAcc.activatedAtIso = adminAcc.activatedAtIso || nowIso;
    // Rotate session versions on password force-reset to invalidate prior sessions
    if (isUpdate) {
      for (const dev of adminAcc.devices) {
        dev.sessionVersion = (dev.sessionVersion ?? 1) + 1;
      }
    }
  }

  saveRegistry(reg);
  return {
    ok: true,
    action: isUpdate ? 'updated' : 'created',
    account: toPublicAccount(adminAcc),
  };
}

export function setupInitialSuperAdmin(input: {
  email: string;
  password: string;
  displayName?: string;
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel?: string;
  platform?: string;
}):
  | { ok: true; token: string; account: PublicAccountSummary; device: PublicDeviceSummary }
  | { ok: false; status?: number; error: string } {
  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[Traxs Auth] Blocked HTTP /api/auth/admin/setup in production. Use local CLI admin:bootstrap if initialization is needed.'
    );
    return {
      ok: false,
      status: 403,
      error: 'Inisialisasi Super Admin melalui web dinonaktifkan di lingkungan produksi.',
    };
  }

  const reg = loadRegistry();
  if (reg.adminCredential) {
    return {
      ok: false,
      status: 400,
      error: 'Kredensial Super Admin sudah dikonfigurasi. Gunakan tab Masuk Admin.',
    };
  }

  const email = normalizeEmail(input.email);
  if (email !== DEFAULT_SUPER_ADMIN_EMAIL) {
    return {
      ok: false,
      status: 400,
      error: 'Email Super Admin tidak sesuai konfigurasi server.',
    };
  }
  const password = (input.password || '').trim();
  if (password.length < 10) {
    return { ok: false, status: 400, error: 'Password Super Admin minimal 10 karakter.' };
  }
  const deviceId = (input.deviceId || '').trim().slice(0, 128);
  const rawFp = (input.deviceFingerprint || '').trim().slice(0, 256);
  if (!deviceId || !rawFp) {
    return { ok: false, status: 400, error: 'Fingerprint perangkat tidak terbaca.' };
  }

  const nowIso = new Date().toISOString();
  reg.adminCredential = {
    email,
    passwordHash: hashPasswordScrypt(password),
    updatedAtIso: nowIso,
  };

  let adminAcc = reg.accounts.find((a) => a.email === email);
  if (!adminAcc) {
    adminAcc = {
      id: 'acc_super_admin',
      email,
      displayName: (input.displayName || 'Super Admin').trim().slice(0, 80),
      workspaceLabel: 'Totale Traxs HQ',
      note: 'Primary Super Administrator',
      role: 'super_admin',
      status: 'active',
      maxDevices: 10,
      devices: [],
      createdAtIso: nowIso,
      activatedAtIso: nowIso,
      lastLoginAtIso: nowIso,
    };
    reg.accounts.unshift(adminAcc);
  } else {
    adminAcc.role = 'super_admin';
    adminAcc.status = 'active';
    adminAcc.activatedAtIso = adminAcc.activatedAtIso || nowIso;
    adminAcc.lastLoginAtIso = nowIso;
  }

  const fpHash = hashDeviceFingerprint(deviceId, rawFp);
  const bindRes = upsertDeviceOnAccount(
    adminAcc,
    {
      deviceId,
      fingerprintHash: fpHash,
      deviceLabel: (input.deviceLabel || 'Admin Workstation').trim().slice(0, 80),
      platform: (input.platform || 'Web').trim().slice(0, 48),
    },
    10,
    { allowRevokedReactivation: true }
  );
  if (!bindRes.ok) return { ok: false, status: 400, error: bindRes.error };

  saveRegistry(reg);

  const token = signSessionToken({
    sid: crypto.randomBytes(12).toString('hex'),
    accountId: adminAcc.id,
    role: 'super_admin',
    deviceId,
    fpHash,
    sv: bindRes.device.sessionVersion ?? 1,
    iat: Date.now(),
  });

  const pubAcc = toPublicAccount(adminAcc);
  const pubDev = pubAcc.devices.find((d) => d.deviceId === deviceId)!;
  return { ok: true, token, account: pubAcc, device: pubDev };
}

export function loginSuperAdmin(input: {
  email: string;
  password: string;
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel?: string;
  platform?: string;
}):
  | { ok: true; token: string; account: PublicAccountSummary; device: PublicDeviceSummary }
  | { ok: false; error: string } {
  const reg = loadRegistry();
  if (!reg.adminCredential) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[Traxs Auth] Super Admin login attempted before local CLI initialization.');
    }
    return {
      ok: false,
      error:
        process.env.NODE_ENV === 'production'
          ? 'Autentikasi Super Admin belum tersedia. Hubungi administrator sistem.'
          : 'Password Super Admin belum disiapkan. Lakukan inisialisasi Super Admin terlebih dahulu.',
    };
  }

  const email = normalizeEmail(input.email);
  const password = (input.password || '').trim();
  const emailMatches = email === normalizeEmail(reg.adminCredential.email);
  const passwordValid = verifyPasswordScrypt(
    password,
    emailMatches ? reg.adminCredential.passwordHash : getDummyScryptHash()
  );
  if (!emailMatches || !passwordValid) {
    return { ok: false, error: 'Email atau password Super Admin tidak valid.' };
  }

  const deviceId = (input.deviceId || '').trim().slice(0, 128);
  const rawFp = (input.deviceFingerprint || '').trim().slice(0, 256);
  if (!deviceId || !rawFp) {
    return { ok: false, error: 'Fingerprint perangkat tidak terbaca.' };
  }

  const adminAcc = reg.accounts.find((a) => a.email === email && a.role === 'super_admin');
  if (!adminAcc) {
    return { ok: false, error: 'Profil Super Admin tidak ditemukan.' };
  }

  const fpHash = hashDeviceFingerprint(deviceId, rawFp);
  const legacyFpHash = hashDeviceFingerprintLegacy(deviceId, rawFp);
  const bindRes = upsertDeviceOnAccount(
    adminAcc,
    {
      deviceId,
      fingerprintHash: fpHash,
      legacyFingerprintHash: legacyFpHash,
      deviceLabel: (input.deviceLabel || 'Admin Workstation').trim().slice(0, 80),
      platform: (input.platform || 'Web').trim().slice(0, 48),
    },
    Math.max(10, adminAcc.maxDevices),
    { allowRevokedReactivation: true }
  );
  if (!bindRes.ok) return { ok: false, error: bindRes.error };

  adminAcc.lastLoginAtIso = new Date().toISOString();
  saveRegistry(reg);

  const token = signSessionToken({
    sid: crypto.randomBytes(12).toString('hex'),
    accountId: adminAcc.id,
    role: 'super_admin',
    deviceId,
    fpHash,
    sv: bindRes.device.sessionVersion ?? 1,
    iat: Date.now(),
  });

  const pubAcc = toPublicAccount(adminAcc);
  const pubDev = pubAcc.devices.find((d) => d.deviceId === deviceId)!;
  return { ok: true, token, account: pubAcc, device: pubDev };
}

export function getAdminSecurityStatus(): PublicAdminSecurityStatus {
  const reg = loadRegistry();
  return toPublicAdminSecurityStatus(reg.adminCredential);
}

export function adminChangePassword(input: {
  currentPassword: string;
  newPassword: string;
}):
  | { ok: true; security: PublicAdminSecurityStatus }
  | { ok: false; status: number; error: string } {
  const reg = loadRegistry();
  if (!reg.adminCredential) {
    return {
      ok: false,
      status: 400,
      error: 'Kredensial Super Admin belum dikonfigurasi.',
    };
  }

  const currentPassword = (input.currentPassword || '').trim();
  const newPassword = (input.newPassword || '').trim();

  if (!currentPassword) {
    return { ok: false, status: 400, error: 'Masukkan kata sandi saat ini terlebih dahulu.' };
  }
  if (newPassword.length < 10) {
    return { ok: false, status: 400, error: 'Kata sandi baru minimal 10 karakter.' };
  }

  const validCurrent = verifyPasswordScrypt(currentPassword, reg.adminCredential.passwordHash);
  if (!validCurrent) {
    return { ok: false, status: 401, error: 'Kata sandi saat ini tidak sesuai.' };
  }

  if (currentPassword === newPassword) {
    return {
      ok: false,
      status: 400,
      error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.',
    };
  }

  const nowIso = new Date().toISOString();
  reg.adminCredential = {
    ...reg.adminCredential,
    passwordHash: hashPasswordScrypt(newPassword),
    updatedAtIso: nowIso,
  };

  // Preserve existing device sessionVersions so other trusted devices remain signed in.
  saveRegistry(reg);
  return {
    ok: true,
    security: toPublicAdminSecurityStatus(reg.adminCredential),
  };
}

export function adminRegenerateRecoveryCodes(input: {
  currentPassword: string;
}):
  | { ok: true; plainCodes: string[]; security: PublicAdminSecurityStatus }
  | { ok: false; status: number; error: string } {
  const reg = loadRegistry();
  if (!reg.adminCredential) {
    return {
      ok: false,
      status: 400,
      error: 'Kredensial Super Admin belum dikonfigurasi.',
    };
  }

  const currentPassword = (input.currentPassword || '').trim();
  if (!currentPassword) {
    return {
      ok: false,
      status: 400,
      error: 'Konfirmasi kata sandi Super Admin saat ini diperlukan.',
    };
  }

  const validCurrent = verifyPasswordScrypt(currentPassword, reg.adminCredential.passwordHash);
  if (!validCurrent) {
    return { ok: false, status: 401, error: 'Kata sandi Super Admin saat ini tidak sesuai.' };
  }

  const nowIso = new Date().toISOString();
  const { records, plainCodes } = createAdminRecoveryCodeSet(nowIso);
  reg.adminCredential = {
    ...reg.adminCredential,
    recoveryCodes: records,
    recoveryCodesGeneratedAtIso: nowIso,
  };

  saveRegistry(reg);
  return {
    ok: true,
    plainCodes,
    security: toPublicAdminSecurityStatus(reg.adminCredential),
  };
}

export function resetSuperAdminPasswordWithRecoveryCode(input: {
  email: string;
  recoveryCode: string;
  newPassword: string;
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel?: string;
  platform?: string;
}):
  | {
      ok: true;
      token: string;
      account: PublicAccountSummary;
      device: PublicDeviceSummary;
      remainingRecoveryCodes: number;
    }
  | { ok: false; status: number; error: string } {
  const reg = loadRegistry();
  if (!reg.adminCredential) {
    return {
      ok: false,
      status: 400,
      error: 'Autentikasi Super Admin belum tersedia.',
    };
  }

  const newPassword = (input.newPassword || '').trim();
  if (newPassword.length < 10) {
    return {
      ok: false,
      status: 400,
      error: 'Kata sandi baru minimal 10 karakter.',
    };
  }

  const deviceId = (input.deviceId || '').trim().slice(0, 128);
  const rawFp = (input.deviceFingerprint || '').trim().slice(0, 256);
  if (!deviceId || !rawFp) {
    return { ok: false, status: 400, error: 'Fingerprint perangkat tidak terbaca.' };
  }

  const email = normalizeEmail(input.email);
  const normalizedCode = normalizeAdminRecoveryCode(input.recoveryCode);
  const emailMatches = email === normalizeEmail(reg.adminCredential.email);
  const unusedCodes = (reg.adminCredential.recoveryCodes || []).filter((c) => !c.usedAtIso);

  let matchedRecord: AdminRecoveryCodeRecord | null = null;
  if (emailMatches && unusedCodes.length > 0 && normalizedCode.length >= 8) {
    for (const candidate of unusedCodes) {
      if (verifyPasswordScrypt(normalizedCode, candidate.codeHash)) {
        matchedRecord = candidate;
      }
    }
  } else {
    // Perform constant-work dummy verification to reduce timing differences
    verifyPasswordScrypt(normalizedCode || 'TRXS-0000-0000', getDummyScryptHash());
  }

  if (!emailMatches || !matchedRecord) {
    return {
      ok: false,
      status: 401,
      error: 'Email atau Kode Pemulihan tidak valid, atau kode sudah pernah digunakan.',
    };
  }

  const adminAcc = reg.accounts.find((a) => a.email === email && a.role === 'super_admin');
  if (!adminAcc) {
    return { ok: false, status: 401, error: 'Email atau Kode Pemulihan tidak valid.' };
  }

  const nowIso = new Date().toISOString();
  matchedRecord.usedAtIso = nowIso;
  reg.adminCredential = {
    ...reg.adminCredential,
    passwordHash: hashPasswordScrypt(newPassword),
    updatedAtIso: nowIso,
  };

  // Preserve existing device sessionVersions so other trusted devices remain signed in.
  const fpHash = hashDeviceFingerprint(deviceId, rawFp);
  const legacyFpHash = hashDeviceFingerprintLegacy(deviceId, rawFp);
  const bindRes = upsertDeviceOnAccount(
    adminAcc,
    {
      deviceId,
      fingerprintHash: fpHash,
      legacyFingerprintHash: legacyFpHash,
      deviceLabel: (input.deviceLabel || 'Admin Workstation').trim().slice(0, 80),
      platform: (input.platform || 'Web').trim().slice(0, 48),
    },
    Math.max(10, adminAcc.maxDevices),
    { allowRevokedReactivation: true }
  );
  if (!bindRes.ok) return { ok: false, status: 400, error: bindRes.error };

  adminAcc.lastLoginAtIso = nowIso;
  saveRegistry(reg);

  const token = signSessionToken({
    sid: crypto.randomBytes(12).toString('hex'),
    accountId: adminAcc.id,
    role: 'super_admin',
    deviceId,
    fpHash,
    sv: bindRes.device.sessionVersion ?? 1,
    iat: Date.now(),
  });

  const remainingRecoveryCodes = (reg.adminCredential.recoveryCodes || []).filter(
    (c) => !c.usedAtIso
  ).length;

  const pubAcc = toPublicAccount(adminAcc);
  const pubDev = pubAcc.devices.find((d) => d.deviceId === deviceId)!;
  return {
    ok: true,
    token,
    account: pubAcc,
    device: pubDev,
    remainingRecoveryCodes,
  };
}

// === Admin Management Operations ===

export function getAdminOverview(): {
  stats: {
    totalAccounts: number;
    pendingAccounts: number;
    activeAccounts: number;
    suspendedAccounts: number;
    totalBoundDevices: number;
    activeCodes: number;
  };
  accounts: PublicAccountSummary[];
  codes: PublicCodeSummary[];
  security: PublicAdminSecurityStatus;
  serverTimeIso: string;
} {
  const reg = loadRegistry();
  const accounts = reg.accounts.map(toPublicAccount);
  const codes = reg.codes.map(toPublicCode);
  return {
    stats: {
      totalAccounts: accounts.length,
      pendingAccounts: accounts.filter((a) => a.status === 'pending').length,
      activeAccounts: accounts.filter((a) => a.status === 'active').length,
      suspendedAccounts: accounts.filter((a) => a.status === 'suspended').length,
      totalBoundDevices: accounts.reduce((sum, a) => sum + a.activeDeviceCount, 0),
      activeCodes: codes.filter((c) => c.status === 'active').length,
    },
    accounts,
    codes,
    security: toPublicAdminSecurityStatus(reg.adminCredential),
    serverTimeIso: new Date().toISOString(),
  };
}

export function adminCreateUniqueCode(input: {
  createdBy: string;
  label?: string;
  assignedAccountId?: string | null;
  assignedEmail?: string | null;
  maxDevices?: number;
  expiresInDays?: number | null;
}): { ok: true; code: PublicCodeSummary; plainCode: string } | { ok: false; error: string } {
  const reg = loadRegistry();
  const maxDevices = Math.max(1, Math.min(20, Math.round(Number(input.maxDevices) || 2)));
  const plainCode = generateFormattedUniqueCode();
  const now = Date.now();
  const expiresAtIso =
    input.expiresInDays && Number(input.expiresInDays) > 0
      ? new Date(now + Number(input.expiresInDays) * 24 * 60 * 60 * 1000).toISOString()
      : null;

  let assignedAccountId = input.assignedAccountId || null;
  let assignedEmail = input.assignedEmail ? normalizeEmail(input.assignedEmail) : null;

  if (assignedAccountId) {
    const acc = reg.accounts.find((a) => a.id === assignedAccountId);
    if (!acc) return { ok: false, error: 'Akun tujuan tidak ditemukan.' };
    assignedEmail = acc.email;
    acc.maxDevices = Math.max(acc.maxDevices, maxDevices);
  }

  const record: UniqueCodeRecord = {
    id: `code_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    codeHash: hashUniqueCode(plainCode),
    codeEncrypted: encryptCodeForAdmin(plainCode),
    codePreview: buildCodePreview(plainCode),
    label: (input.label || assignedEmail || 'Invite Activation Code').trim().slice(0, 80),
    assignedAccountId,
    assignedEmail,
    maxDevices,
    usedDeviceIds: [],
    boundAccountIds: assignedAccountId ? [assignedAccountId] : [],
    status: 'active',
    expiresAtIso,
    createdAtIso: new Date(now).toISOString(),
    createdBy: input.createdBy,
  };

  reg.codes.unshift(record);
  saveRegistry(reg);
  return { ok: true, code: toPublicCode(record), plainCode };
}

export function adminActivateMemberAndIssueCode(input: {
  accountId: string;
  createdBy: string;
  maxDevices?: number;
  expiresInDays?: number | null;
  issueCode?: boolean;
}):
  | {
      ok: true;
      account: PublicAccountSummary;
      code?: PublicCodeSummary;
      plainCode?: string;
    }
  | { ok: false; error: string } {
  const reg = loadRegistry();
  const acc = reg.accounts.find((a) => a.id === input.accountId);
  if (!acc) return { ok: false, error: 'Akun member tidak ditemukan.' };

  const maxDevices = Math.max(
    1,
    Math.min(20, Math.round(Number(input.maxDevices) || acc.maxDevices || 2))
  );
  const nowIso = new Date().toISOString();
  acc.status = 'active';
  acc.maxDevices = maxDevices;
  acc.activatedAtIso = acc.activatedAtIso || nowIso;

  let codeSummary: PublicCodeSummary | undefined;
  let plainCode: string | undefined;

  if (input.issueCode !== false) {
    plainCode = generateFormattedUniqueCode();
    const expiresAtIso =
      input.expiresInDays && Number(input.expiresInDays) > 0
        ? new Date(Date.now() + Number(input.expiresInDays) * 24 * 60 * 60 * 1000).toISOString()
        : null;
    const codeRec: UniqueCodeRecord = {
      id: `code_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      codeHash: hashUniqueCode(plainCode),
      codeEncrypted: encryptCodeForAdmin(plainCode),
      codePreview: buildCodePreview(plainCode),
      label: `${acc.displayName} (${acc.email})`,
      assignedAccountId: acc.id,
      assignedEmail: acc.email,
      maxDevices,
      usedDeviceIds: [],
      boundAccountIds: [acc.id],
      status: 'active',
      expiresAtIso,
      createdAtIso: nowIso,
      createdBy: input.createdBy,
    };
    reg.codes.unshift(codeRec);
    codeSummary = toPublicCode(codeRec);
  }

  saveRegistry(reg);
  return {
    ok: true,
    account: toPublicAccount(acc),
    code: codeSummary,
    plainCode,
  };
}

export function adminUpdateAccount(
  accountId: string,
  patch: {
    status?: AccountStatus;
    maxDevices?: number;
    displayName?: string;
    workspaceLabel?: string;
  }
): { ok: true; account: PublicAccountSummary } | { ok: false; error: string } {
  const reg = loadRegistry();
  const acc = reg.accounts.find((a) => a.id === accountId);
  if (!acc) return { ok: false, error: 'Akun tidak ditemukan.' };
  if (acc.role === 'super_admin' && patch.status && patch.status !== 'active') {
    return { ok: false, error: 'Akun Super Admin utama tidak dapat ditangguhkan.' };
  }

  if (patch.status && ['pending', 'active', 'suspended'].includes(patch.status)) {
    acc.status = patch.status;
    if (patch.status === 'active' && !acc.activatedAtIso) {
      acc.activatedAtIso = new Date().toISOString();
    }
  }
  if (typeof patch.maxDevices === 'number' && Number.isFinite(patch.maxDevices)) {
    acc.maxDevices = Math.max(1, Math.min(20, Math.round(patch.maxDevices)));
  }
  if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
    acc.displayName = patch.displayName.trim().slice(0, 80);
  }
  if (typeof patch.workspaceLabel === 'string') {
    acc.workspaceLabel = patch.workspaceLabel.trim().slice(0, 80);
  }

  saveRegistry(reg);
  return { ok: true, account: toPublicAccount(acc) };
}

export function adminRevokeDevice(
  accountId: string,
  deviceId: string
): { ok: true; account: PublicAccountSummary } | { ok: false; error: string } {
  const reg = loadRegistry();
  const acc = reg.accounts.find((a) => a.id === accountId);
  if (!acc) return { ok: false, error: 'Akun tidak ditemukan.' };
  const dev = acc.devices.find((d) => d.deviceId === deviceId);
  if (!dev) return { ok: false, error: 'Perangkat tidak ditemukan pada akun tersebut.' };

  dev.revokedAtIso = new Date().toISOString();
  // Bump sessionVersion so any previously copied tokens for this device are permanently invalidated
  dev.sessionVersion = (dev.sessionVersion ?? 1) + 1;
  // Intentionally do NOT free the device slot on previously used invite codes so a revoked device
  // cannot silently re-enroll via an old code; Admin can issue a fresh code for replacement devices.
  saveRegistry(reg);
  return { ok: true, account: toPublicAccount(acc) };
}

export function adminRevokeCode(
  codeId: string
): { ok: true; code: PublicCodeSummary } | { ok: false; error: string } {
  const reg = loadRegistry();
  const code = reg.codes.find((c) => c.id === codeId);
  if (!code) return { ok: false, error: 'Kode Unik tidak ditemukan.' };
  code.status = 'revoked';
  saveRegistry(reg);
  return { ok: true, code: toPublicCode(code) };
}

export function adminRevealCode(
  codeId: string
): { ok: true; plainCode: string } | { ok: false; error: string } {
  const reg = loadRegistry();
  const code = reg.codes.find((c) => c.id === codeId);
  if (!code) return { ok: false, error: 'Kode Unik tidak ditemukan.' };
  const plain = decryptCodeForAdmin(code.codeEncrypted);
  if (!plain) return { ok: false, error: 'Kode tidak dapat didekripsi.' };
  return { ok: true, plainCode: plain };
}

export function adminDeleteAccount(accountId: string):
  | {
      ok: true;
      deletedAccountId: string;
      deletedEmail: string;
      removedDevicesCount: number;
      removedCodesCount: number;
    }
  | { ok: false; status: number; error: string } {
  const reg = loadRegistry();
  const targetIdx = reg.accounts.findIndex((a) => a.id === accountId);
  if (targetIdx === -1) {
    return { ok: false, status: 404, error: 'Akun member tidak ditemukan.' };
  }

  const target = reg.accounts[targetIdx];
  if (target.role === 'super_admin') {
    return {
      ok: false,
      status: 403,
      error: 'Akun Super Administrator utama tidak dapat dihapus.',
    };
  }

  const targetDeviceIds = new Set(target.devices.map((d) => d.deviceId));
  const targetEmail = normalizeEmail(target.email);

  // 1. Remove account and all its bound devices
  reg.accounts.splice(targetIdx, 1);

  // 2. Remove unique codes exclusively assigned to this member, and strip references from shared codes
  let removedCodesCount = 0;
  const remainingCodes: UniqueCodeRecord[] = [];
  for (const code of reg.codes) {
    const assignedToMember =
      code.assignedAccountId === accountId ||
      (code.assignedEmail !== null && normalizeEmail(code.assignedEmail) === targetEmail);
    if (assignedToMember) {
      removedCodesCount += 1;
      continue;
    }
    if (code.boundAccountIds.includes(accountId)) {
      code.boundAccountIds = code.boundAccountIds.filter((id) => id !== accountId);
    }
    if (code.usedDeviceIds.some((id) => targetDeviceIds.has(id))) {
      code.usedDeviceIds = code.usedDeviceIds.filter((id) => !targetDeviceIds.has(id));
    }
    remainingCodes.push(code);
  }
  reg.codes = remainingCodes;

  saveRegistry(reg);
  return {
    ok: true,
    deletedAccountId: target.id,
    deletedEmail: target.email,
    removedDevicesCount: target.devices.length,
    removedCodesCount,
  };
}
