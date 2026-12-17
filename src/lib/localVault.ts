import {
  ActivityLog,
  Project,
  Task,
  TimeEntry,
  UserPreferences,
  VersionCheckpoint,
} from '../types/project';
import { sanitizeId } from './sanitize';

export type VaultStorageMode = 'filesystem' | 'browser_vault' | 'unconfigured';
export type VaultSyncState = 'idle' | 'syncing' | 'synced' | 'needs_permission' | 'error';

export interface LocalOperatorProfile {
  uid: string;
  displayName: string;
  workspaceLabel: string;
  email?: string;
  createdAtIso: string;
  lastEnteredIso: string;
}

export interface VaultMetaRecord {
  configured: boolean;
  mode: VaultStorageMode;
  folderName: string;
  profile: LocalOperatorProfile | null;
  lastDiskSyncIso: string;
  createdAtIso: string;
}

export interface VaultWorkspacePayload {
  projects: Project[];
  tasks: Task[];
  timeEntries: TimeEntry[];
  activityLogs: ActivityLog[];
  preferences: UserPreferences;
  checkpoints: VersionCheckpoint[];
  recentProjectIds: string[];
  savedAtIso: string;
  syncRevision?: number;
  lastDeviceId?: string;
}

export interface StoragePersistenceInfo {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export interface VaultManifestFile {
  app: 'Totale Traxs';
  schemaVersion: number;
  folderName: string;
  profile: LocalOperatorProfile | null;
  projectCount: number;
  taskCount: number;
  lastSyncedIso: string;
}

export interface VaultEnvironmentInfo {
  supportsFileSystemAccess: boolean;
  isEmbeddedIframe: boolean;
  canUseNativeFolderPicker: boolean;
  supportsOPFS: boolean;
}

export interface PickFolderResult {
  ok: boolean;
  cancelled?: boolean;
  iframeBlocked?: boolean;
  error?: string;
  handle?: FileSystemDirectoryHandle;
  folderName?: string;
  existingVault?: {
    manifest: VaultManifestFile;
    workspace: Partial<VaultWorkspacePayload>;
  } | null;
}

const VAULT_DB_NAME = 'totale_traxs_vault_db_v1';
const VAULT_DB_VERSION = 1;
const STORE_KV = 'kv';
const KEY_META = 'vault_meta';
const KEY_HANDLE = 'vault_directory_handle';
const KEY_WORKSPACE = 'vault_workspace';
const KEY_LEGACY_CLAIMED_BY = 'legacy_vault_claimed_by_account';

export const LEGACY_LOCAL_STORAGE_KEY = 'totale_traxs_local_v2';
export const LEGACY_CHECKPOINTS_KEY = 'totale_traxs_checkpoints_v2';
export const LEGACY_RECENT_KEY = 'totale_traxs_recent_v2';

function scopedKey(baseKey: string, accountId?: string | null): string {
  const cleaned = accountId?.trim();
  if (!cleaned || cleaned === 'local_owner') return baseKey;
  return `acct:${cleaned}:${baseKey}`;
}

export async function requestPersistentStorage(): Promise<StoragePersistenceInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false, persisted: false, usageBytes: null, quotaBytes: null };
  }
  let persisted = false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && typeof navigator.storage.persist === 'function') {
      persisted = await navigator.storage.persist();
    }
  } catch {
    persisted = false;
  }
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
    }
  } catch {
    // ignore estimate errors
  }
  return {
    supported: typeof navigator.storage.persist === 'function',
    persisted,
    usageBytes,
    quotaBytes,
  };
}

type PermissionCapableDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
};

type WindowWithDirPicker = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
};

export function getVaultEnvironmentInfo(): VaultEnvironmentInfo {
  if (typeof window === 'undefined') {
    return {
      supportsFileSystemAccess: false,
      isEmbeddedIframe: false,
      canUseNativeFolderPicker: false,
      supportsOPFS: false,
    };
  }
  const win = window as WindowWithDirPicker;
  const supportsFileSystemAccess = typeof win.showDirectoryPicker === 'function';
  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }
  const supportsOPFS =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage) &&
    typeof navigator.storage.getDirectory === 'function';

  return {
    supportsFileSystemAccess,
    isEmbeddedIframe,
    canUseNativeFolderPicker: supportsFileSystemAccess && !isEmbeddedIframe,
    supportsOPFS,
  };
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable in this browser.'));
        return;
      }
      const request = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onblocked = () => reject(new Error('Local Vault database open blocked.'));
      request.addEventListener('error', () =>
        reject(request.error || new Error('Failed to open Local Vault database.'))
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error('IndexedDB access denied.'));
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openVaultDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.addEventListener('error', () => reject(req.error));
    });
  } catch {
    return null;
  }
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.addEventListener('error', () => reject(tx.error));
    });
    return true;
  } catch {
    return false;
  }
}

async function idbDelete(key: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).delete(key);
      tx.oncomplete = () => resolve();
      tx.addEventListener('error', () => reject(tx.error));
    });
  } catch {
    // ignore
  }
}

export async function loadVaultMeta(accountId?: string | null): Promise<VaultMetaRecord | null> {
  const scoped = await idbGet<VaultMetaRecord>(scopedKey(KEY_META, accountId));
  if (scoped) return scoped;
  if (accountId) {
    const claimedBy = await idbGet<string>(KEY_LEGACY_CLAIMED_BY);
    if (!claimedBy || claimedBy === accountId) {
      const legacy = await idbGet<VaultMetaRecord>(KEY_META);
      if (legacy) {
        await idbSet(KEY_LEGACY_CLAIMED_BY, accountId);
        await idbSet(scopedKey(KEY_META, accountId), legacy);
        return legacy;
      }
    }
    return null;
  }
  return idbGet<VaultMetaRecord>(KEY_META);
}

export async function saveVaultMeta(
  meta: VaultMetaRecord,
  accountId?: string | null
): Promise<boolean> {
  return idbSet(scopedKey(KEY_META, accountId), meta);
}

export async function loadPersistedDirectoryHandle(
  accountId?: string | null
): Promise<FileSystemDirectoryHandle | null> {
  const scoped = await idbGet<FileSystemDirectoryHandle>(scopedKey(KEY_HANDLE, accountId));
  if (scoped) return scoped;
  if (accountId) {
    const claimedBy = await idbGet<string>(KEY_LEGACY_CLAIMED_BY);
    if (claimedBy === accountId) {
      return idbGet<FileSystemDirectoryHandle>(KEY_HANDLE);
    }
    return null;
  }
  return idbGet<FileSystemDirectoryHandle>(KEY_HANDLE);
}

export async function savePersistedDirectoryHandle(
  handle: FileSystemDirectoryHandle | null,
  accountId?: string | null
): Promise<boolean> {
  const key = scopedKey(KEY_HANDLE, accountId);
  if (!handle) {
    await idbDelete(key);
    return true;
  }
  return idbSet(key, handle);
}

export async function loadWorkspaceFromIdb(
  accountId?: string | null
): Promise<VaultWorkspacePayload | null> {
  const scoped = await idbGet<VaultWorkspacePayload>(scopedKey(KEY_WORKSPACE, accountId));
  if (scoped) return scoped;
  if (accountId) {
    const claimedBy = await idbGet<string>(KEY_LEGACY_CLAIMED_BY);
    if (!claimedBy || claimedBy === accountId) {
      const legacy = await idbGet<VaultWorkspacePayload>(KEY_WORKSPACE);
      if (legacy) {
        await idbSet(KEY_LEGACY_CLAIMED_BY, accountId);
        await idbSet(scopedKey(KEY_WORKSPACE, accountId), legacy);
        return legacy;
      }
    }
    return null;
  }
  return idbGet<VaultWorkspacePayload>(KEY_WORKSPACE);
}

export async function saveWorkspaceToIdb(
  payload: VaultWorkspacePayload,
  accountId?: string | null
): Promise<boolean> {
  return idbSet(scopedKey(KEY_WORKSPACE, accountId), payload);
}

export function readLegacyLocalStoragePayload(): Partial<VaultWorkspacePayload> | null {
  try {
    const raw =
      localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY) ||
      localStorage.getItem('totale_traxs_local_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VaultWorkspacePayload>;
    if (!parsed || !Array.isArray(parsed.projects)) return null;

    let checkpoints: VersionCheckpoint[] = [];
    let recentProjectIds: string[] = [];
    try {
      const cpRaw = localStorage.getItem(LEGACY_CHECKPOINTS_KEY);
      if (cpRaw) {
        const cpParsed = JSON.parse(cpRaw);
        if (Array.isArray(cpParsed)) checkpoints = cpParsed;
      }
      const recRaw = localStorage.getItem(LEGACY_RECENT_KEY);
      if (recRaw) {
        const recParsed = JSON.parse(recRaw);
        if (Array.isArray(recParsed)) recentProjectIds = recParsed;
      }
    } catch {
      // ignore secondary legacy keys
    }

    return {
      ...parsed,
      checkpoints,
      recentProjectIds,
    };
  } catch {
    return null;
  }
}

export async function verifyDirectoryPermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded: boolean
): Promise<'granted' | 'prompt' | 'denied'> {
  const cap = handle as PermissionCapableDirectoryHandle;
  try {
    if (typeof cap.queryPermission === 'function') {
      const state = await cap.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return 'granted';
      if (!requestIfNeeded) return state;
    }
    if (requestIfNeeded && typeof cap.requestPermission === 'function') {
      const requested = await cap.requestPermission({ mode: 'readwrite' });
      return requested;
    }
    return 'granted';
  } catch {
    return 'denied';
  }
}

async function writeJsonToDir(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  data: unknown
): Promise<void> {
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(data, null, 2));
  await writable.close();
}

async function readJsonFromDir<T>(
  dir: FileSystemDirectoryHandle,
  fileName: string
): Promise<T | null> {
  try {
    const fileHandle = await dir.getFileHandle(fileName);
    const file = await fileHandle.getFile();
    const text = await file.text();
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function getOrCreateOpfsVaultDirectory(
  folderName: string
): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    const safeName = folderName.trim().replace(/[^a-zA-Z0-9._ -]/g, '_') || 'TotaleTraxs-Vault';
    return await root.getDirectoryHandle(safeName, { create: true });
  } catch {
    return null;
  }
}

export async function readVaultFromDirectory(
  dir: FileSystemDirectoryHandle
): Promise<{ manifest: VaultManifestFile; workspace: Partial<VaultWorkspacePayload> } | null> {
  const manifest = await readJsonFromDir<VaultManifestFile>(dir, 'vault.manifest.json');
  if (!manifest || manifest.app !== 'Totale Traxs') return null;

  const projects: Project[] = [];
  const tasks: Task[] = [];

  try {
    const projDir = (await dir.getDirectoryHandle('projects')) as PermissionCapableDirectoryHandle;
    if (typeof projDir.entries === 'function') {
      for await (const [entryName, handle] of projDir.entries()) {
        if (handle.kind === 'file' && entryName.endsWith('.traxs.json')) {
          const parsed = await readJsonFromDir<{ project?: Project; tasks?: Task[] }>(
            projDir,
            entryName
          );
          if (parsed?.project) {
            projects.push(parsed.project);
            if (Array.isArray(parsed.tasks)) {
              tasks.push(...parsed.tasks);
            }
          }
        }
      }
    }
  } catch {
    // projects directory may not exist yet
  }

  let preferences: UserPreferences | undefined;
  let timeEntries: TimeEntry[] | undefined;
  let activityLogs: ActivityLog[] | undefined;
  let checkpoints: VersionCheckpoint[] | undefined;
  let recentProjectIds: string[] | undefined;

  try {
    const wsDir = await dir.getDirectoryHandle('workspace');
    preferences = (await readJsonFromDir<UserPreferences>(wsDir, 'preferences.json')) ?? undefined;
    timeEntries = (await readJsonFromDir<TimeEntry[]>(wsDir, 'time-entries.json')) ?? undefined;
    activityLogs = (await readJsonFromDir<ActivityLog[]>(wsDir, 'activity-logs.json')) ?? undefined;
    checkpoints =
      (await readJsonFromDir<VersionCheckpoint[]>(wsDir, 'checkpoints.json')) ?? undefined;
    recentProjectIds =
      (await readJsonFromDir<string[]>(wsDir, 'recent-projects.json')) ?? undefined;
  } catch {
    // workspace directory may not exist yet
  }

  return {
    manifest,
    workspace: {
      ...(projects.length > 0 ? { projects, tasks } : {}),
      ...(preferences ? { preferences } : {}),
      ...(timeEntries ? { timeEntries } : {}),
      ...(activityLogs ? { activityLogs } : {}),
      ...(checkpoints ? { checkpoints } : {}),
      ...(recentProjectIds ? { recentProjectIds } : {}),
      savedAtIso: manifest.lastSyncedIso || new Date().toISOString(),
    },
  };
}

export async function writeVaultToDirectory(
  dir: FileSystemDirectoryHandle,
  payload: VaultWorkspacePayload,
  meta: VaultMetaRecord
): Promise<{ ok: boolean; syncedAtIso: string; error?: string }> {
  const syncedAtIso = new Date().toISOString();
  try {
    const projDir = (await dir.getDirectoryHandle('projects', {
      create: true,
    })) as PermissionCapableDirectoryHandle;
    const wsDir = await dir.getDirectoryHandle('workspace', { create: true });
    await dir.getDirectoryHandle('backups', { create: true });

    const expectedFileNames = new Set<string>();
    for (const project of payload.projects) {
      const safeFileName = `${sanitizeId(project.id, 'proj')}.traxs.json`;
      expectedFileNames.add(safeFileName);
      const projectTasks = payload.tasks.filter((t) => t.projectId === project.id);
      await writeJsonToDir(projDir, safeFileName, {
        schemaVersion: 2,
        project,
        tasks: projectTasks,
        syncedAtIso,
      });
    }

    // Prune deleted project files cleanly
    if (typeof projDir.entries === 'function') {
      const staleFiles: string[] = [];
      for await (const [entryName, handle] of projDir.entries()) {
        if (
          handle.kind === 'file' &&
          entryName.endsWith('.traxs.json') &&
          !expectedFileNames.has(entryName)
        ) {
          staleFiles.push(entryName);
        }
      }
      for (const stale of staleFiles) {
        try {
          await projDir.removeEntry(stale);
        } catch {
          // ignore remove error
        }
      }
    }

    await Promise.all([
      writeJsonToDir(wsDir, 'preferences.json', payload.preferences),
      writeJsonToDir(wsDir, 'time-entries.json', payload.timeEntries),
      writeJsonToDir(wsDir, 'activity-logs.json', payload.activityLogs),
      writeJsonToDir(wsDir, 'checkpoints.json', payload.checkpoints),
      writeJsonToDir(wsDir, 'recent-projects.json', payload.recentProjectIds),
    ]);

    const manifest: VaultManifestFile = {
      app: 'Totale Traxs',
      schemaVersion: 2,
      folderName: meta.folderName || dir.name || 'TotaleTraxs-Vault',
      profile: meta.profile,
      projectCount: payload.projects.length,
      taskCount: payload.tasks.length,
      lastSyncedIso: syncedAtIso,
    };
    await writeJsonToDir(dir, 'vault.manifest.json', manifest);

    return { ok: true, syncedAtIso };
  } catch (err) {
    return {
      ok: false,
      syncedAtIso,
      error: err instanceof Error ? err.message : 'Unable to write to local vault folder.',
    };
  }
}

export async function writeSnapshotBackupToDirectory(
  dir: FileSystemDirectoryHandle,
  payload: VaultWorkspacePayload,
  label?: string
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  try {
    const backupsDir = await dir.getDirectoryHandle('backups', { create: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const slug = label
      ? `-${label
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 24)}`
      : '';
    const fileName = `snapshot-${stamp}${slug}.traxs.json`;
    await writeJsonToDir(backupsDir, fileName, {
      app: 'Totale Traxs',
      schemaVersion: 2,
      exportedAtIso: new Date().toISOString(),
      projects: payload.projects,
      tasks: payload.tasks,
      timeEntries: payload.timeEntries,
      activityLogs: payload.activityLogs,
      preferences: payload.preferences,
    });
    return { ok: true, fileName };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to write backup snapshot.',
    };
  }
}

export async function pickNativeVaultFolder(): Promise<PickFolderResult> {
  const win = window as WindowWithDirPicker;
  if (typeof win.showDirectoryPicker !== 'function') {
    return {
      ok: false,
      error: 'Browser ini belum mendukung File System Access API untuk memilih folder OS langsung.',
    };
  }

  try {
    const handle = await win.showDirectoryPicker({
      id: 'totale-traxs-vault',
      mode: 'readwrite',
      startIn: 'documents',
    });
    const perm = await verifyDirectoryPermission(handle, true);
    if (perm !== 'granted') {
      return {
        ok: false,
        error: 'Izin baca-tulis folder ditolak. Pilih folder lain atau izinkan akses tulis.',
      };
    }

    const existingVault = await readVaultFromDirectory(handle);
    return {
      ok: true,
      handle,
      folderName: handle.name || 'TotaleTraxs-Vault',
      existingVault,
    };
  } catch (err) {
    if (err instanceof DOMException) {
      if (err.name === 'AbortError') {
        return { ok: false, cancelled: true };
      }
      if (err.name === 'SecurityError') {
        return {
          ok: false,
          iframeBlocked: true,
          error:
            'Browser membatasi dialog folder OS di dalam preview iframe. Gunakan Managed Browser Vault atau buka di tab penuh / PWA Desktop.',
        };
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal mengakses folder lokal.',
    };
  }
}

export function estimatePayloadBytes(payload: Partial<VaultWorkspacePayload>): number {
  try {
    return new Blob([JSON.stringify(payload)]).size;
  } catch {
    return 0;
  }
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
