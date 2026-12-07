import type {
  ActivityLog,
  Project,
  Task,
  TimeEntry,
  UserPreferences,
  VersionCheckpoint,
} from '../types/project';
import type { VaultWorkspacePayload } from './localVault';

/**
 * Client-Side End-to-End Encryption (AES-256-GCM + PBKDF2-SHA256) and
 * Conflict Comparison / Merge Engine for Zero-Storage VPS RAM Drop-Box Sync.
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

export interface SyncWorkspaceSnapshot {
  schemaVersion: 2;
  app: 'Totale Traxs';
  exportedAtIso: string;
  sourceDeviceId: string;
  sourceDeviceLabel: string;
  syncRevision: number;
  projects: Project[];
  tasks: Task[];
  timeEntries: TimeEntry[];
  activityLogs: ActivityLog[];
  preferences: UserPreferences;
  checkpoints: VersionCheckpoint[];
  recentProjectIds: string[];
}

export interface ProjectDiffEntry {
  projectId: string;
  projectName: string;
  status: 'added' | 'local_only' | 'conflict' | 'identical';
  localTaskCount: number;
  incomingTaskCount: number;
  localSummaryDate?: string;
  incomingSummaryDate?: string;
  recommendedWinner: 'incoming' | 'local' | 'same';
}

export interface SyncComparisonReport {
  addedProjects: ProjectDiffEntry[];
  localOnlyProjects: ProjectDiffEntry[];
  conflictingProjects: ProjectDiffEntry[];
  identicalProjects: ProjectDiffEntry[];
  totalIncomingProjects: number;
  totalIncomingTasks: number;
  sourceDeviceLabel: string;
  exportedAtIso: string;
}

const PBKDF2_ITERATIONS = 250_000;
export const MIN_SYNC_PASSPHRASE_LENGTH = 10;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const buf = new Uint8Array(bytes).buffer;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWorkspaceForTransit(
  snapshot: SyncWorkspaceSnapshot,
  passphrase: string
): Promise<TransitEnvelopePayload> {
  const cleaned = passphrase.trim();
  if (cleaned.length < MIN_SYNC_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase Sync pribadi minimal ${MIN_SYNC_PASSPHRASE_LENGTH} karakter.`);
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Web Crypto API tidak tersedia pada origin ini (gunakan HTTPS atau localhost).'
    );
  }

  const plaintextBytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKeyFromPassphrase(cleaned, salt, PBKDF2_ITERATIONS);

  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    plaintextBytes
  );
  const cipherBytes = new Uint8Array(encryptedBuf);
  const sha256Ciphertext = await sha256HexBytes(cipherBytes);

  return {
    ciphertextBase64: uint8ToBase64(cipherBytes),
    ivBase64: uint8ToBase64(iv),
    saltBase64: uint8ToBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    sha256Ciphertext,
    summary: {
      projectCount: snapshot.projects.length,
      taskCount: snapshot.tasks.length,
      payloadBytes: plaintextBytes.byteLength,
      snapshotIso: snapshot.exportedAtIso,
    },
  };
}

export async function decryptWorkspaceFromTransit(
  envelope: TransitEnvelopePayload,
  passphrase: string
): Promise<SyncWorkspaceSnapshot> {
  const cleaned = passphrase.trim();
  if (cleaned.length < MIN_SYNC_PASSPHRASE_LENGTH) {
    throw new Error(
      `Masukkan Passphrase Sync pribadi Anda (minimal ${MIN_SYNC_PASSPHRASE_LENGTH} karakter).`
    );
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto API tidak tersedia di browser ini.');
  }

  const cipherBytes = base64ToUint8(envelope.ciphertextBase64);
  if (envelope.sha256Ciphertext) {
    const actualHash = await sha256HexBytes(cipherBytes);
    if (actualHash !== envelope.sha256Ciphertext) {
      throw new Error('Integritas paket terenkripsi tidak cocok (kemungkinan rusak saat transit).');
    }
  }

  const salt = base64ToUint8(envelope.saltBase64);
  const iv = base64ToUint8(envelope.ivBase64);
  const iterations = Math.max(100_000, Number(envelope.iterations) || PBKDF2_ITERATIONS);
  const key = await deriveAesKeyFromPassphrase(cleaned, salt, iterations);

  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv) },
      key,
      new Uint8Array(cipherBytes)
    );
    const jsonText = new TextDecoder().decode(plainBuf);
    const parsed = JSON.parse(jsonText) as SyncWorkspaceSnapshot;
    if (!parsed || parsed.app !== 'Totale Traxs' || !Array.isArray(parsed.projects)) {
      throw new Error('Format isi paket sync tidak valid.');
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Format isi paket')) {
      throw err;
    }
    throw new Error('Passphrase Sync salah atau kunci dekripsi tidak cocok.', { cause: err });
  }
}

function projectFingerprint(project: Project, projectTasks: Task[]): string {
  const normalizedTasks = projectTasks
    .toSorted((a, b) => a.id.localeCompare(b.id))
    .map((t) => ({
      id: t.id,
      name: t.name,
      startDate: t.startDate,
      endDate: t.endDate,
      progress: t.progress,
      status: t.status,
      durationDays: t.durationDays,
      note: t.note || '',
      highlightColor: t.highlightColor || 'none',
      deps: t.dependencies.length,
    }));
  return JSON.stringify({
    name: project.name,
    status: project.status,
    startDate: project.startDate,
    targetEndDate: project.targetEndDate,
    description: project.description,
    coverUrl: project.coverUrl || '',
    tasks: normalizedTasks,
  });
}

export function compareWorkspaceSnapshots(
  local: { projects: Project[]; tasks: Task[]; savedAtIso: string },
  incoming: SyncWorkspaceSnapshot
): SyncComparisonReport {
  const localMap = new Map(local.projects.map((p) => [p.id, p]));
  const incomingMap = new Map(incoming.projects.map((p) => [p.id, p]));

  const addedProjects: ProjectDiffEntry[] = [];
  const localOnlyProjects: ProjectDiffEntry[] = [];
  const conflictingProjects: ProjectDiffEntry[] = [];
  const identicalProjects: ProjectDiffEntry[] = [];

  for (const incProj of incoming.projects) {
    const incTasks = incoming.tasks.filter((t) => t.projectId === incProj.id);
    const locProj = localMap.get(incProj.id);
    if (!locProj) {
      addedProjects.push({
        projectId: incProj.id,
        projectName: incProj.name,
        status: 'added',
        localTaskCount: 0,
        incomingTaskCount: incTasks.length,
        incomingSummaryDate: incProj.targetEndDate,
        recommendedWinner: 'incoming',
      });
      continue;
    }

    const locTasks = local.tasks.filter((t) => t.projectId === locProj.id);
    const locSig = projectFingerprint(locProj, locTasks);
    const incSig = projectFingerprint(incProj, incTasks);

    if (locSig === incSig) {
      identicalProjects.push({
        projectId: incProj.id,
        projectName: incProj.name,
        status: 'identical',
        localTaskCount: locTasks.length,
        incomingTaskCount: incTasks.length,
        localSummaryDate: locProj.targetEndDate,
        incomingSummaryDate: incProj.targetEndDate,
        recommendedWinner: 'same',
      });
    } else {
      const winner: 'incoming' | 'local' =
        incoming.exportedAtIso >= (local.savedAtIso || '') ? 'incoming' : 'local';
      conflictingProjects.push({
        projectId: incProj.id,
        projectName: incProj.name,
        status: 'conflict',
        localTaskCount: locTasks.length,
        incomingTaskCount: incTasks.length,
        localSummaryDate: locProj.targetEndDate,
        incomingSummaryDate: incProj.targetEndDate,
        recommendedWinner: winner,
      });
    }
  }

  for (const locProj of local.projects) {
    if (!incomingMap.has(locProj.id)) {
      const locTasks = local.tasks.filter((t) => t.projectId === locProj.id);
      localOnlyProjects.push({
        projectId: locProj.id,
        projectName: locProj.name,
        status: 'local_only',
        localTaskCount: locTasks.length,
        incomingTaskCount: 0,
        localSummaryDate: locProj.targetEndDate,
        recommendedWinner: 'local',
      });
    }
  }

  return {
    addedProjects,
    localOnlyProjects,
    conflictingProjects,
    identicalProjects,
    totalIncomingProjects: incoming.projects.length,
    totalIncomingTasks: incoming.tasks.length,
    sourceDeviceLabel: incoming.sourceDeviceLabel,
    exportedAtIso: incoming.exportedAtIso,
  };
}

export function mergeWorkspaceSnapshots(
  local: VaultWorkspacePayload,
  incoming: SyncWorkspaceSnapshot,
  mode: 'smart_merge' | 'overwrite_local',
  conflictChoices?: Record<string, 'incoming' | 'local'>
): VaultWorkspacePayload {
  const nowIso = new Date().toISOString();

  if (mode === 'overwrite_local') {
    return {
      projects: incoming.projects,
      tasks: incoming.tasks,
      timeEntries: incoming.timeEntries || [],
      activityLogs: incoming.activityLogs || [],
      preferences: {
        ...local.preferences,
        ...incoming.preferences,
        // Preserve local account identity & device UI preferences safely
        uid: local.preferences.uid,
        email: local.preferences.email,
      },
      checkpoints: incoming.checkpoints || [],
      recentProjectIds: incoming.recentProjectIds || [],
      savedAtIso: nowIso,
      syncRevision: Math.max(local.syncRevision || 1, incoming.syncRevision || 1) + 1,
    };
  }

  // Smart Merge: keep local-only projects, add incoming-only projects, resolve overlaps per choice or newer timestamp
  const mergedProjects: Project[] = [];
  const mergedTasks: Task[] = [];
  const handledProjectIds = new Set<string>();
  const incomingProjectMap = new Map(incoming.projects.map((p) => [p.id, p]));

  for (const locProj of local.projects) {
    handledProjectIds.add(locProj.id);
    const incProj = incomingProjectMap.get(locProj.id);
    if (!incProj) {
      mergedProjects.push(locProj);
      mergedTasks.push(...local.tasks.filter((t) => t.projectId === locProj.id));
      continue;
    }

    const explicitChoice = conflictChoices?.[locProj.id];
    const useIncoming =
      explicitChoice === 'incoming'
        ? true
        : explicitChoice === 'local'
          ? false
          : incoming.exportedAtIso >= (local.savedAtIso || '');

    if (useIncoming) {
      mergedProjects.push(incProj);
      mergedTasks.push(...incoming.tasks.filter((t) => t.projectId === incProj.id));
    } else {
      mergedProjects.push(locProj);
      mergedTasks.push(...local.tasks.filter((t) => t.projectId === locProj.id));
    }
  }

  for (const incProj of incoming.projects) {
    if (!handledProjectIds.has(incProj.id)) {
      mergedProjects.push(incProj);
      mergedTasks.push(...incoming.tasks.filter((t) => t.projectId === incProj.id));
    }
  }

  // Deduplicate time entries & activity logs by id
  const timeMap = new Map<string, TimeEntry>();
  for (const te of local.timeEntries) timeMap.set(te.id, te);
  for (const te of incoming.timeEntries || []) timeMap.set(te.id, te);

  const actMap = new Map<string, ActivityLog>();
  for (const log of local.activityLogs) actMap.set(log.id, log);
  for (const log of incoming.activityLogs || []) actMap.set(log.id, log);

  const cpMap = new Map<string, VersionCheckpoint>();
  for (const cp of local.checkpoints) cpMap.set(cp.id, cp);
  for (const cp of incoming.checkpoints || []) cpMap.set(cp.id, cp);

  const mergedRecent = Array.from(
    new Set([...(incoming.recentProjectIds || []), ...(local.recentProjectIds || [])])
  ).slice(0, 10);

  return {
    projects: mergedProjects,
    tasks: mergedTasks,
    timeEntries: Array.from(timeMap.values()).toSorted((a, b) =>
      b.startTimeIso.localeCompare(a.startTimeIso)
    ),
    activityLogs: Array.from(actMap.values())
      .toSorted((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .slice(0, 150),
    preferences: local.preferences,
    checkpoints: Array.from(cpMap.values())
      .toSorted((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .slice(0, 30),
    recentProjectIds: mergedRecent,
    savedAtIso: nowIso,
    syncRevision: Math.max(local.syncRevision || 1, incoming.syncRevision || 1) + 1,
  };
}
