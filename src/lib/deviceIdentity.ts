/**
 * Cryptographic Device Identity & Persistent VPS Session Helpers.
 *
 * Each browser/PWA installation generates a durable deviceId + 256-bit secret key
 * persisted locally (IndexedDB + localStorage mirror) and derives a stable SHA-256
 * device fingerprint sent to VPS for 1x Unique Code binding and automatic re-login.
 */

export interface LocalDeviceIdentity {
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel: string;
  platform: string;
  createdAtIso: string;
}

export interface PersistedAuthSession {
  token: string;
  accountId: string;
  email: string;
  role: 'super_admin' | 'member';
  deviceId: string;
  savedAtIso: string;
}

const DEVICE_IDENTITY_LS_KEY = 'totale_traxs_device_identity_v1';
const AUTH_SESSION_LS_KEY = 'totale_traxs_auth_session_v1';
const LAST_KNOWN_ACCOUNT_LS_KEY = 'totale_traxs_last_account_hint_v1';

const IDB_NAME = 'totale_traxs_vault_db_v1';
const IDB_STORE = 'kv';
const IDB_DEVICE_KEY = 'device_identity_v1';

interface StoredDeviceRecord {
  deviceId: string;
  deviceSecretHex: string;
  createdAtIso: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(hash));
  }
  // Fallback deterministic hash for non-secure dev origins without SubtleCrypto
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function generateRandomHex(byteLen: number): string {
  const arr = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < byteLen; i += 1) arr[i] = Math.floor(Math.random() * 256);
  }
  return bytesToHex(arr);
}

function detectDeviceMeta(): { label: string; platform: string } {
  if (typeof navigator === 'undefined') {
    return { label: 'Browser Device', platform: 'Web' };
  }
  const ua = navigator.userAgent || '';
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  let os = 'Desktop';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/OPR\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  const mode = isStandalone ? 'PWA' : browser;
  return {
    label: `${mode} on ${os}`,
    platform: os,
  };
}

function openIdentityDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onblocked = () => resolve(null);
      req.addEventListener('error', () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

async function readIdbDeviceRecord(): Promise<StoredDeviceRecord | null> {
  const db = await openIdentityDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_DEVICE_KEY);
      req.onsuccess = () => resolve((req.result as StoredDeviceRecord | undefined) ?? null);
      req.addEventListener('error', () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbDeviceRecord(rec: StoredDeviceRecord): Promise<void> {
  const db = await openIdentityDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(rec, IDB_DEVICE_KEY);
      tx.oncomplete = () => resolve();
      tx.addEventListener('error', () => resolve());
    } catch {
      resolve();
    }
  });
}

function readLsDeviceRecord(): StoredDeviceRecord | null {
  try {
    const raw = localStorage.getItem(DEVICE_IDENTITY_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDeviceRecord>;
    if (parsed.deviceId && parsed.deviceSecretHex) {
      return {
        deviceId: parsed.deviceId,
        deviceSecretHex: parsed.deviceSecretHex,
        createdAtIso: parsed.createdAtIso || new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeLsDeviceRecord(rec: StoredDeviceRecord): void {
  try {
    localStorage.setItem(DEVICE_IDENTITY_LS_KEY, JSON.stringify(rec));
  } catch {
    // ignore storage quota restrictions
  }
}

export async function getOrCreateLocalDeviceIdentity(): Promise<LocalDeviceIdentity> {
  let rec = await readIdbDeviceRecord();
  if (!rec) {
    rec = readLsDeviceRecord();
  }
  if (!rec) {
    rec = {
      deviceId: `dev_${Date.now().toString(36)}_${generateRandomHex(6)}`,
      deviceSecretHex: generateRandomHex(32),
      createdAtIso: new Date().toISOString(),
    };
  }
  // Ensure both IndexedDB and localStorage mirror hold the same durable device secret
  writeLsDeviceRecord(rec);
  await writeIdbDeviceRecord(rec);

  const meta = detectDeviceMeta();
  const hwSignals =
    typeof navigator !== 'undefined'
      ? [
          navigator.platform || '',
          navigator.language || '',
          String(navigator.hardwareConcurrency || 0),
          Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        ].join('|')
      : 'ssr';

  const deviceFingerprint = await sha256Hex(
    `traxs-fp-v1:${rec.deviceId}:${rec.deviceSecretHex}:${hwSignals}`
  );

  return {
    deviceId: rec.deviceId,
    deviceFingerprint,
    deviceLabel: meta.label,
    platform: meta.platform,
    createdAtIso: rec.createdAtIso,
  };
}

export function loadPersistedAuthSession(): PersistedAuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedAuthSession>;
    if (parsed.token && parsed.accountId && parsed.deviceId) {
      return {
        token: parsed.token,
        accountId: parsed.accountId,
        email: parsed.email || '',
        role: parsed.role === 'super_admin' ? 'super_admin' : 'member',
        deviceId: parsed.deviceId,
        savedAtIso: parsed.savedAtIso || new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePersistedAuthSession(session: PersistedAuthSession): void {
  try {
    localStorage.setItem(AUTH_SESSION_LS_KEY, JSON.stringify(session));
    localStorage.setItem(
      LAST_KNOWN_ACCOUNT_LS_KEY,
      JSON.stringify({
        accountId: session.accountId,
        email: session.email,
        role: session.role,
      })
    );
  } catch {
    // ignore
  }
}

export function clearPersistedAuthSession(): void {
  try {
    localStorage.removeItem(AUTH_SESSION_LS_KEY);
  } catch {
    // ignore
  }
}

export function loadLastKnownAccountHint(): {
  accountId: string;
  email: string;
  role: 'super_admin' | 'member';
} | null {
  try {
    const raw = localStorage.getItem(LAST_KNOWN_ACCOUNT_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      accountId?: string;
      email?: string;
      role?: string;
    };
    if (!parsed.accountId || !parsed.email) return null;
    return {
      accountId: parsed.accountId,
      email: parsed.email,
      role: parsed.role === 'super_admin' ? 'super_admin' : 'member',
    };
  } catch {
    return null;
  }
}
