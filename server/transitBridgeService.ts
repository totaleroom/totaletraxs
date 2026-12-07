import crypto from 'crypto';

/**
 * Zero-Storage Ephemeral RAM Drop-Box Transit Bridge.
 *
 * STRICT INVARIANTS:
 * - 100% RAM-only (Map in Node.js process heap). NEVER writes user project data to disk or database.
 * - Accepts ONLY client-encrypted AES-256-GCM ciphertext blobs. The VPS never sees the sync passphrase or plaintext.
 * - Burn-after-read: deleted immediately from RAM upon confirmed decryption (or after max pull attempts / TTL expiry).
 * - Automatic 15-minute TTL eviction + global RAM memory ceiling to protect VPS resources.
 */

export interface TransitDropSummary {
  projectCount: number;
  taskCount: number;
  payloadBytes: number;
  snapshotIso: string;
}

export interface TransitEnvelopePayload {
  ciphertextBase64: string;
  ivBase64: string;
  saltBase64: string;
  iterations: number;
  sha256Ciphertext: string;
  summary: TransitDropSummary;
}

interface RamTransitDropEntry extends TransitEnvelopePayload {
  dropId: string;
  burnToken: string;
  accountId: string;
  senderDeviceId: string;
  senderDeviceLabel: string;
  createdAtIso: string;
  expiresAtMs: number;
  expiresAtIso: string;
  approxBytes: number;
  remainingPulls: number;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const envSingleDropMb = Number(process.env.TRANSIT_MAX_DROP_MB);
const envGlobalRamMb = Number(process.env.TRANSIT_MAX_GLOBAL_MB);
// Measured on ciphertextBase64 bytes (~1.33x plaintext). Default 16 MiB base64 (~12 MiB plaintext); configurable up to 28 MiB (~21 MiB plaintext).
const MAX_SINGLE_DROP_BYTES =
  Math.max(
    2,
    Math.min(28, Number.isFinite(envSingleDropMb) && envSingleDropMb > 0 ? envSingleDropMb : 16)
  ) *
  1024 *
  1024;
const MAX_GLOBAL_RAM_BYTES =
  Math.max(
    16,
    Math.min(2048, Number.isFinite(envGlobalRamMb) && envGlobalRamMb > 0 ? envGlobalRamMb : 128)
  ) *
  1024 *
  1024; // Default 128 MB global transit ceiling (scalable on Instabox)
const MAX_PULL_ATTEMPTS = 6; // Safety ceiling across pull retries before auto-eviction

// Keyed by accountId -> single active ephemeral drop per account
const ramDropBox = new Map<string, RamTransitDropEntry>();
let totalRamBytes = 0;

function deleteDropInternal(accountId: string): boolean {
  const existing = ramDropBox.get(accountId);
  if (!existing) return false;
  totalRamBytes = Math.max(0, totalRamBytes - existing.approxBytes);
  // Overwrite references so GC can reclaim immediately
  existing.ciphertextBase64 = '';
  existing.ivBase64 = '';
  existing.saltBase64 = '';
  ramDropBox.delete(accountId);
  return true;
}

function purgeExpiredDrops(): void {
  const now = Date.now();
  for (const [accountId, entry] of ramDropBox.entries()) {
    if (entry.expiresAtMs <= now) {
      deleteDropInternal(accountId);
    }
  }
}

// Periodic background sweep every 30s
const sweepTimer = setInterval(purgeExpiredDrops, 30_000);
if (typeof sweepTimer.unref === 'function') {
  sweepTimer.unref();
}

export function pushEncryptedTransitDrop(input: {
  accountId: string;
  senderDeviceId: string;
  senderDeviceLabel: string;
  envelope: TransitEnvelopePayload;
  ttlMinutes?: number;
}):
  | {
      ok: true;
      dropId: string;
      expiresAtIso: string;
      ttlSeconds: number;
      byteSize: number;
    }
  | { ok: false; status: number; error: string } {
  purgeExpiredDrops();

  const env = input.envelope;
  if (
    !env ||
    typeof env.ciphertextBase64 !== 'string' ||
    !env.ciphertextBase64.length ||
    typeof env.ivBase64 !== 'string' ||
    typeof env.saltBase64 !== 'string'
  ) {
    return { ok: false, status: 400, error: 'Paket terenkripsi E2EE tidak lengkap.' };
  }

  const approxBytes = Buffer.byteLength(env.ciphertextBase64, 'utf8');
  if (approxBytes > MAX_SINGLE_DROP_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `Ukuran paket transit melebihi batas ${Math.round(MAX_SINGLE_DROP_BYTES / (1024 * 1024))} MB.`,
    };
  }

  // Replace existing drop for the same account cleanly
  deleteDropInternal(input.accountId);

  if (totalRamBytes + approxBytes > MAX_GLOBAL_RAM_BYTES) {
    return {
      ok: false,
      status: 503,
      error: 'Buffer RAM transit VPS sedang penuh. Coba lagi dalam beberapa saat.',
    };
  }

  const ttlMs = Math.max(
    2 * 60 * 1000,
    Math.min(30 * 60 * 1000, (Number(input.ttlMinutes) || 15) * 60 * 1000)
  );
  const now = Date.now();
  const dropId = `drop_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const burnToken = crypto.randomBytes(16).toString('hex');

  const entry: RamTransitDropEntry = {
    dropId,
    burnToken,
    accountId: input.accountId,
    senderDeviceId: input.senderDeviceId,
    senderDeviceLabel: (input.senderDeviceLabel || 'Perangkat Terdaftar').slice(0, 80),
    createdAtIso: new Date(now).toISOString(),
    expiresAtMs: now + ttlMs,
    expiresAtIso: new Date(now + ttlMs).toISOString(),
    ciphertextBase64: env.ciphertextBase64,
    ivBase64: env.ivBase64,
    saltBase64: env.saltBase64,
    iterations: Number(env.iterations) || 250000,
    sha256Ciphertext: String(env.sha256Ciphertext || '').slice(0, 128),
    summary: {
      projectCount: Number(env.summary?.projectCount) || 0,
      taskCount: Number(env.summary?.taskCount) || 0,
      payloadBytes: Number(env.summary?.payloadBytes) || approxBytes,
      snapshotIso: env.summary?.snapshotIso || new Date(now).toISOString(),
    },
    approxBytes,
    remainingPulls: MAX_PULL_ATTEMPTS,
  };

  ramDropBox.set(input.accountId, entry);
  totalRamBytes += approxBytes;

  return {
    ok: true,
    dropId,
    expiresAtIso: entry.expiresAtIso,
    ttlSeconds: Math.round(ttlMs / 1000),
    byteSize: approxBytes,
  };
}

export function getTransitDropStatus(accountId: string): {
  hasPendingDrop: boolean;
  drop: {
    dropId: string;
    senderDeviceId: string;
    senderDeviceLabel: string;
    createdAtIso: string;
    expiresAtIso: string;
    remainingSeconds: number;
    remainingPulls: number;
    summary: TransitDropSummary;
  } | null;
} {
  purgeExpiredDrops();
  const entry = ramDropBox.get(accountId);
  if (!entry) return { hasPendingDrop: false, drop: null };
  return {
    hasPendingDrop: true,
    drop: {
      dropId: entry.dropId,
      senderDeviceId: entry.senderDeviceId,
      senderDeviceLabel: entry.senderDeviceLabel,
      createdAtIso: entry.createdAtIso,
      expiresAtIso: entry.expiresAtIso,
      remainingSeconds: Math.max(0, Math.round((entry.expiresAtMs - Date.now()) / 1000)),
      remainingPulls: entry.remainingPulls,
      summary: entry.summary,
    },
  };
}

export function pullEncryptedTransitDrop(
  accountId: string,
  burnImmediately = false
):
  | {
      ok: true;
      dropId: string;
      burnToken: string;
      burned: boolean;
      remainingPulls: number;
      senderDeviceId: string;
      senderDeviceLabel: string;
      createdAtIso: string;
      expiresAtIso: string;
      envelope: TransitEnvelopePayload;
    }
  | { ok: false; status: number; error: string } {
  purgeExpiredDrops();
  const entry = ramDropBox.get(accountId);
  if (!entry) {
    return {
      ok: false,
      status: 404,
      error:
        'Tidak ada paket transit aktif di RAM VPS. Kirim paket dari perangkat asal terlebih dahulu.',
    };
  }

  const envelope: TransitEnvelopePayload = {
    ciphertextBase64: entry.ciphertextBase64,
    ivBase64: entry.ivBase64,
    saltBase64: entry.saltBase64,
    iterations: entry.iterations,
    sha256Ciphertext: entry.sha256Ciphertext,
    summary: entry.summary,
  };

  const responseBase = {
    ok: true as const,
    dropId: entry.dropId,
    burnToken: entry.burnToken,
    senderDeviceId: entry.senderDeviceId,
    senderDeviceLabel: entry.senderDeviceLabel,
    createdAtIso: entry.createdAtIso,
    expiresAtIso: entry.expiresAtIso,
    envelope,
  };

  entry.remainingPulls = Math.max(0, entry.remainingPulls - 1);
  const shouldBurnNow = burnImmediately || entry.remainingPulls <= 0;
  if (shouldBurnNow) {
    deleteDropInternal(accountId);
  }

  return {
    ...responseBase,
    burned: shouldBurnNow,
    remainingPulls: shouldBurnNow ? 0 : entry.remainingPulls,
  };
}

export function burnTransitDrop(
  accountId: string,
  dropId?: string,
  burnToken?: string
): { ok: true; burned: boolean } {
  const existing = ramDropBox.get(accountId);
  if (!existing) return { ok: true, burned: false };
  if (dropId && existing.dropId !== dropId) return { ok: true, burned: false };
  if (burnToken && existing.burnToken !== burnToken) return { ok: true, burned: false };
  return { ok: true, burned: deleteDropInternal(accountId) };
}

export function getTransitBridgeStats(): {
  mode: 'ram_only_burn_after_read';
  activeDropsCount: number;
  ramBytesUsed: number;
  maxGlobalBytes: number;
  maxSingleDropBytes: number;
  ttlMinutesDefault: number;
} {
  purgeExpiredDrops();
  return {
    mode: 'ram_only_burn_after_read',
    activeDropsCount: ramDropBox.size,
    ramBytesUsed: totalRamBytes,
    maxGlobalBytes: MAX_GLOBAL_RAM_BYTES,
    maxSingleDropBytes: MAX_SINGLE_DROP_BYTES,
    ttlMinutesDefault: Math.round(DEFAULT_TTL_MS / 60000),
  };
}
