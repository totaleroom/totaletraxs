import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityActionType,
  ActivityLog,
  BaselineSnapshot,
  DependencyLink,
  Project,
  ProjectHealthMetrics,
  SaveStatus,
  ScheduledTaskAnalysis,
  Task,
  TimeEntry,
  UserPreferences,
  VersionCheckpoint,
} from '../types/project';
import { createSampleWorkspaceData } from '../data/sampleData';
import {
  analyzeProjectSchedule,
  computeDurationDays,
  getProjectCalendar,
  indentTaskInList,
  moveTaskInOrder,
  outdentTaskInList,
  propagateScheduleChanges,
  recalculateWbsAndOrder,
  reorderOrNestTaskInList,
  TaskDropPlacement,
  validateNewDependency,
} from '../lib/scheduler';
import { PortableWorkspaceBackup } from '../lib/importers';
import {
  DEFAULT_PRIMARY_PROJECT_TABS,
  DEFAULT_PROJECT_TAB_ORDER,
  normalizeProjectTabOrder,
} from '../lib/i18n';
import {
  DEFAULT_DISPLAY_OPTIONS,
  normalizeDisplayOptions,
} from '../components/ui/DisplayOptionsPopover';
import { clampString, sanitizeId } from '../lib/sanitize';
import {
  estimatePayloadBytes,
  getOrCreateOpfsVaultDirectory,
  getVaultEnvironmentInfo,
  LEGACY_CHECKPOINTS_KEY,
  LEGACY_LOCAL_STORAGE_KEY,
  LEGACY_RECENT_KEY,
  loadPersistedDirectoryHandle,
  loadVaultMeta,
  loadWorkspaceFromIdb,
  LocalOperatorProfile,
  pickNativeVaultFolder,
  readLegacyLocalStoragePayload,
  readVaultFromDirectory,
  requestPersistentStorage,
  savePersistedDirectoryHandle,
  saveVaultMeta,
  saveWorkspaceToIdb,
  StoragePersistenceInfo,
  VaultEnvironmentInfo,
  VaultMetaRecord,
  VaultSyncState,
  VaultWorkspacePayload,
  verifyDirectoryPermission,
  writeSnapshotBackupToDirectory,
  writeVaultToDirectory,
} from '../lib/localVault';
import {
  mergeWorkspaceSnapshots,
  SyncWorkspaceSnapshot,
} from '../lib/e2eeSync';
import { useAuth } from './AuthContext';
import { TimerClockProvider } from './TimerClockContext';

interface HistoryEntry {
  label: string;
  projects: Project[];
  tasks: Task[];
}

const DEFAULT_PREFS = (
  uid: string,
  name: string,
  email: string,
  photoURL: string
): UserPreferences => ({
  uid,
  displayName: name || 'Workspace Owner',
  email: email || 'local@totaletraxs.app',
  photoURL: photoURL || '',
  allowConcurrentTimers: false,
  progressRollupMode: 'weighted',
  workingDays: [1, 2, 3, 4, 5],
  notificationPrefs: {
    deadlineReminders: true,
    overdueAlerts: true,
    milestoneAlerts: true,
    dependencyBlockedAlerts: true,
    timerCompletionAlerts: true,
  },
  language: 'en',
  themeMode: 'light',
  peekMode: 'side',
  displayOptions: { ...DEFAULT_DISPLAY_OPTIONS },
  pinnedProjectTabs: [...DEFAULT_PRIMARY_PROJECT_TABS],
  sidebarCollapsed: false,
  projectTabOrder: [...DEFAULT_PROJECT_TAB_ORDER],
  ganttThemeId: 'astryx_ink',
  showTooltips: true,
  touchMode: 'auto',
  calendarDefaultView: 'week',
  calendarSnapMinutes: 30,
  defaultHiddenResourceColumns: [],
  defaultCustomResourceTypes: [],
  defaultCustomResourceColumns: [],
});

function mergeWithDefaultPrefs(raw: Partial<UserPreferences> | undefined): UserPreferences {
  const base = DEFAULT_PREFS(
    raw?.uid || 'local_owner',
    raw?.displayName || 'Workspace Owner',
    raw?.email || 'local@totaletraxs.app',
    raw?.photoURL || ''
  );
  return {
    ...base,
    ...raw,
    notificationPrefs: {
      ...base.notificationPrefs,
      ...raw?.notificationPrefs,
    },
    language: raw?.language === 'id' ? 'id' : 'en',
    themeMode:
      raw?.themeMode === 'dark' || raw?.themeMode === 'system' ? raw.themeMode : 'light',
    peekMode: raw?.peekMode === 'modal' || raw?.peekMode === 'full' ? raw.peekMode : 'side',
    displayOptions: normalizeDisplayOptions(raw?.displayOptions),
    pinnedProjectTabs:
      Array.isArray(raw?.pinnedProjectTabs) && raw.pinnedProjectTabs.length > 0
        ? raw.pinnedProjectTabs
        : [...DEFAULT_PRIMARY_PROJECT_TABS],
    sidebarCollapsed: Boolean(raw?.sidebarCollapsed),
    projectTabOrder: normalizeProjectTabOrder(raw?.projectTabOrder),
    ganttThemeId: raw?.ganttThemeId || 'astryx_ink',
    showTooltips: raw?.showTooltips !== false,
    touchMode: raw?.touchMode === 'comfortable' ? 'comfortable' : 'auto',
    calendarDefaultView: raw?.calendarDefaultView || 'week',
    calendarSnapMinutes:
      raw?.calendarSnapMinutes === 15 || raw?.calendarSnapMinutes === 60
        ? raw.calendarSnapMinutes
        : 30,
    defaultHiddenResourceColumns: Array.isArray(raw?.defaultHiddenResourceColumns)
      ? raw.defaultHiddenResourceColumns
      : [],
    defaultCustomResourceTypes: Array.isArray(raw?.defaultCustomResourceTypes)
      ? raw.defaultCustomResourceTypes
      : [],
    defaultCustomResourceColumns: Array.isArray(raw?.defaultCustomResourceColumns)
      ? raw.defaultCustomResourceColumns
      : [],
  };
}

const WORKSPACE_CLEARED_KEY = 'totale_traxs_cleared_empty_v1';
const CALENDAR_EVENTS_KEY = 'totale_traxs_calendar_events_v2';
const LEGACY_CALENDAR_REMINDERS_KEY = 'totale_traxs_reminders_v1';

function clearedFlagKey(accountId?: string | null): string {
  return accountId && accountId !== 'local_owner'
    ? `${WORKSPACE_CLEARED_KEY}_${accountId}`
    : WORKSPACE_CLEARED_KEY;
}

function isWorkspaceExplicitlyCleared(accountId?: string | null): boolean {
  try {
    return localStorage.getItem(clearedFlagKey(accountId)) === '1';
  } catch {
    return false;
  }
}

function createInitialSeedSnapshot(): VaultWorkspacePayload {
  const legacy = readLegacyLocalStoragePayload();
  if (legacy && Array.isArray(legacy.projects) && legacy.projects.length > 0) {
    return {
      projects: legacy.projects,
      tasks: Array.isArray(legacy.tasks) ? legacy.tasks : [],
      timeEntries: Array.isArray(legacy.timeEntries) ? legacy.timeEntries : [],
      activityLogs: Array.isArray(legacy.activityLogs) ? legacy.activityLogs : [],
      preferences: mergeWithDefaultPrefs(legacy.preferences),
      checkpoints: Array.isArray(legacy.checkpoints) ? legacy.checkpoints : [],
      recentProjectIds: Array.isArray(legacy.recentProjectIds) ? legacy.recentProjectIds : [],
      savedAtIso: legacy.savedAtIso || new Date().toISOString(),
    };
  }
  if (isWorkspaceExplicitlyCleared()) {
    return {
      projects: [],
      tasks: [],
      timeEntries: [],
      activityLogs: [],
      preferences: mergeWithDefaultPrefs(legacy?.preferences),
      checkpoints: [],
      recentProjectIds: [],
      savedAtIso: legacy?.savedAtIso || new Date().toISOString(),
    };
  }
  const seeded = createSampleWorkspaceData('local_owner', 'Alex Rivera');
  return {
    projects: seeded.projects,
    tasks: seeded.tasks,
    timeEntries: seeded.timeEntries,
    activityLogs: seeded.activityLogs,
    preferences: DEFAULT_PREFS('local_owner', 'Alex Rivera', 'local@totaletraxs.app', ''),
    checkpoints: seeded.checkpoints,
    recentProjectIds: seeded.projects[0] ? [seeded.projects[0].id] : [],
    savedAtIso: new Date().toISOString(),
  };
}

function mirrorLightLocalStorage(payload: VaultWorkspacePayload): void {
  try {
    const serialized = JSON.stringify({
      projects: payload.projects,
      tasks: payload.tasks,
      timeEntries: payload.timeEntries,
      activityLogs: payload.activityLogs,
      preferences: payload.preferences,
      savedAtIso: payload.savedAtIso,
    });
    // Avoid QuotaExceeded errors for large .mpp schedules — IndexedDB + Local Folder hold the full store
    if (serialized.length < 3_200_000) {
      localStorage.setItem(LEGACY_LOCAL_STORAGE_KEY, serialized);
    }
    localStorage.setItem(LEGACY_CHECKPOINTS_KEY, JSON.stringify(payload.checkpoints.slice(0, 30)));
    localStorage.setItem(LEGACY_RECENT_KEY, JSON.stringify(payload.recentProjectIds.slice(0, 10)));
  } catch {
    // IndexedDB + Local Vault folder remain authoritative
  }
}

export interface ToastNotice {
  id: string;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'accent' | 'warning';
  actionLabel?: string;
  onAction?: () => void;
}

interface WorkspaceContextValue {
  user: LocalOperatorProfile | null;
  authReady: boolean;
  isLoading: boolean;
  saveStatus: SaveStatus;
  lastSavedIso: string;
  // Local Device Folder Vault state
  vaultMeta: VaultMetaRecord | null;
  vaultSyncState: VaultSyncState;
  vaultEnv: VaultEnvironmentInfo;
  vaultStorageBytes: number;
  lastDiskSyncIso: string;
  vaultPermissionState: 'granted' | 'prompt' | 'denied' | 'browser_vault';
  storagePersistence: StoragePersistenceInfo;
  syncRevision: number;
  refreshStoragePersistence: () => Promise<StoragePersistenceInfo>;
  buildSyncSnapshot: () => SyncWorkspaceSnapshot;
  applySyncedWorkspaceSnapshot: (
    incoming: SyncWorkspaceSnapshot,
    mode: 'smart_merge' | 'overwrite_local',
    conflictChoices?: Record<string, 'incoming' | 'local'>
  ) => Promise<void>;
  // Workspace data
  projects: Project[];
  tasks: Task[];
  timeEntries: TimeEntry[];
  activityLogs: ActivityLog[];
  preferences: UserPreferences;
  projectHealthMap: Map<string, ProjectHealthMetrics>;
  taskAnalysisByProject: Map<string, Map<string, ScheduledTaskAnalysis>>;
  activeTimers: TimeEntry[];
  toasts: ToastNotice[];
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string;
  redoLabel: string;
  checkpoints: VersionCheckpoint[];
  recentProjectIds: string[];
  // Local Vault & Profile actions
  updateLocalProfile: (profile: {
    displayName: string;
    workspaceLabel: string;
    email?: string;
  }) => Promise<LocalOperatorProfile>;
  connectNativeVaultFolder: (profileOverride?: {
    displayName: string;
    workspaceLabel: string;
    email?: string;
  }) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    iframeBlocked?: boolean;
    folderName?: string;
    loadedExisting?: boolean;
    error?: string;
  }>;
  connectBrowserVault: (
    folderName: string,
    profileOverride?: {
      displayName: string;
      workspaceLabel: string;
      email?: string;
    }
  ) => Promise<{ ok: boolean; folderName: string; error?: string }>;
  unlockPersistedVaultFolder: () => Promise<{
    ok: boolean;
    needsRepick?: boolean;
    error?: string;
  }>;
  syncVaultFolderNow: () => Promise<boolean>;
  createDiskBackupSnapshot: (
    label?: string
  ) => Promise<{ ok: boolean; fileName?: string; error?: string }>;
  // Existing workspace actions
  markProjectOpened: (projectId: string) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  manualSaveNow: () => Promise<void>;
  revertToLastSaved: (projectId?: string) => Promise<void>;
  saveCheckpoint: (projectId: string, label: string) => void;
  restoreCheckpoint: (checkpointId: string) => Promise<void>;
  dismissToast: (id: string) => void;
  pushToast: (
    title: string,
    detail?: string,
    tone?: ToastNotice['tone'],
    action?: { label: string; onAction: () => void }
  ) => void;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  createProject: (
    project: Omit<Project, 'id' | 'ownerId'>,
    initialTasks?: Task[]
  ) => Promise<Project>;
  duplicateProject: (projectId: string, newName?: string) => Promise<Project | null>;
  updateProject: (projectId: string, patch: Partial<Project>) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  saveBaselineSnapshot: (projectId: string, baselineName: string) => Promise<void>;
  createTask: (
    projectId: string,
    task: Omit<Task, 'id' | 'projectId' | 'ownerId'>
  ) => Promise<Task>;
  updateTask: (
    projectId: string,
    taskId: string,
    patch: Partial<Task>,
    options?: { cascadeDependencies?: boolean; skipHistory?: boolean }
  ) => Promise<{ affectedCount: number; slippedDays: number }>;
  bulkUpdateTasks: (projectId: string, taskIds: string[], patch: Partial<Task>) => Promise<void>;
  indentTask: (projectId: string, taskId: string) => Promise<boolean>;
  outdentTask: (projectId: string, taskId: string) => Promise<boolean>;
  moveTaskOrder: (
    projectId: string,
    taskId: string,
    direction: 'up' | 'down'
  ) => Promise<boolean>;
  reorderTask: (
    projectId: string,
    sourceTaskId: string,
    targetTaskId: string,
    placement: TaskDropPlacement
  ) => Promise<boolean>;
  applyProjectTasksBatch: (
    projectId: string,
    nextProjectTasks: Task[],
    label: string
  ) => Promise<void>;
  duplicateTask: (projectId: string, taskId: string) => Promise<Task | null>;
  deleteTask: (projectId: string, taskId: string) => Promise<void>;
  bulkDeleteTasks: (projectId: string, taskIds: string[]) => Promise<number>;
  addDependency: (
    projectId: string,
    successorId: string,
    link: DependencyLink,
    autoSchedule?: boolean
  ) => Promise<{ ok: boolean; error?: string; affectedCount?: number }>;
  removeDependency: (
    projectId: string,
    successorId: string,
    predecessorId: string
  ) => Promise<void>;
  startTimer: (projectId: string, taskId: string) => Promise<void>;
  pauseTimer: (entryId: string) => Promise<void>;
  resumeTimer: (entryId: string) => Promise<void>;
  stopTimer: (entryId: string, note?: string) => Promise<void>;
  addManualTimeEntry: (
    projectId: string,
    taskId: string,
    minutes: number,
    note: string
  ) => Promise<void>;
  markActivityRead: (logId: string) => Promise<void>;
  markAllActivitiesRead: () => Promise<void>;
  restoreFromBackup: (backup: PortableWorkspaceBackup) => Promise<void>;
  loadShowcaseTemplate: (mode?: 'replace' | 'add') => Promise<void>;
  resetDemoWorkspace: () => Promise<void>;
  clearAllWorkspaceData: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { account, deviceIdentity } = useAuth();
  const activeAccountId = account?.id ?? null;
  const initialSeed = useMemo(() => createInitialSeedSnapshot(), []);
  const vaultEnv = useMemo(() => getVaultEnvironmentInfo(), []);

  const [authReady, setAuthReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [lastSavedIso, setLastSavedIso] = useState<string>(initialSeed.savedAtIso);
  const [syncRevision, setSyncRevision] = useState<number>(1);
  const [storagePersistence, setStoragePersistence] = useState<StoragePersistenceInfo>({
    supported: false,
    persisted: false,
    usageBytes: null,
    quotaBytes: null,
  });

  // Local Vault & Operator Profile State
  const [vaultMeta, setVaultMeta] = useState<VaultMetaRecord | null>(null);
  const [vaultSyncState, setVaultSyncState] = useState<VaultSyncState>('idle');
  const [lastDiskSyncIso, setLastDiskSyncIso] = useState<string>('');
  const [vaultPermissionState, setVaultPermissionState] = useState<
    'granted' | 'prompt' | 'denied' | 'browser_vault'
  >('browser_vault');

  const [projects, setProjects] = useState<Project[]>(initialSeed.projects);
  const [tasks, setTasks] = useState<Task[]>(initialSeed.tasks);
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>(initialSeed.timeEntries);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(initialSeed.activityLogs);
  const [preferences, setPreferences] = useState<UserPreferences>(initialSeed.preferences);
  const [checkpoints, setCheckpoints] = useState<VersionCheckpoint[]>(initialSeed.checkpoints);
  const [recentProjectIds, setRecentProjectIds] = useState<string[]>(initialSeed.recentProjectIds);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);

  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const hydratedRef = useRef(false);
  const hydratedAccountIdRef = useRef<string | null | undefined>(undefined);
  const lastCommittedRef = useRef<{ projects: Project[]; tasks: Task[] }>({
    projects: initialSeed.projects,
    tasks: initialSeed.tasks,
  });

  const user = vaultMeta?.profile ?? null;

  const currentPayload = useCallback(
    (overrides?: Partial<VaultWorkspacePayload>): VaultWorkspacePayload => ({
      projects: overrides?.projects ?? projects,
      tasks: overrides?.tasks ?? tasks,
      timeEntries: overrides?.timeEntries ?? timeEntries,
      activityLogs: overrides?.activityLogs ?? activityLogs,
      preferences: overrides?.preferences ?? preferences,
      checkpoints: overrides?.checkpoints ?? checkpoints,
      recentProjectIds: overrides?.recentProjectIds ?? recentProjectIds,
      savedAtIso: overrides?.savedAtIso ?? new Date().toISOString(),
      syncRevision: overrides?.syncRevision ?? syncRevision,
      lastDeviceId: deviceIdentity?.deviceId || 'local',
    }),
    [
      projects,
      tasks,
      timeEntries,
      activityLogs,
      preferences,
      checkpoints,
      recentProjectIds,
      syncRevision,
      deviceIdentity?.deviceId,
    ]
  );

  const vaultStorageBytes = useMemo(
    () =>
      estimatePayloadBytes({
        projects,
        tasks,
        timeEntries,
        activityLogs,
        preferences,
        checkpoints,
      }),
    [projects, tasks, timeEntries, activityLogs, preferences, checkpoints]
  );

  const pushToast = useCallback(
    (
      title: string,
      detail?: string,
      tone: ToastNotice['tone'] = 'neutral',
      action?: { label: string; onAction: () => void }
    ) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, title, detail, tone, actionLabel: action?.label, onAction: action?.onAction },
      ]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, action ? 7000 : 4600);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshStoragePersistence = useCallback(async (): Promise<StoragePersistenceInfo> => {
    const info = await requestPersistentStorage();
    setStoragePersistence(info);
    return info;
  }, []);

  // Hydrate per-account Local Vault metadata, Persistent Storage, DirectoryHandle, and IndexedDB workspace
  useEffect(() => {
    let cancelled = false;
    hydratedRef.current = false;
    dirHandleRef.current = null;

    async function hydrateVault() {
      setIsLoading(true);
      try {
        const [storedMeta, storedWorkspace, storedHandle, persistInfo] = await Promise.all([
          loadVaultMeta(activeAccountId),
          loadWorkspaceFromIdb(activeAccountId),
          loadPersistedDirectoryHandle(activeAccountId),
          requestPersistentStorage(),
        ]);

        if (cancelled) return;
        setStoragePersistence(persistInfo);

        const defaultName = account?.displayName || 'Workspace Owner';
        const defaultWorkspaceLabel = account?.workspaceLabel || 'Primary Studio';
        const defaultEmail = account?.email || 'local@totaletraxs.app';

        if (storedWorkspace && Array.isArray(storedWorkspace.projects)) {
          const mergedPrefs = mergeWithDefaultPrefs({
            ...storedWorkspace.preferences,
            uid: activeAccountId || storedWorkspace.preferences?.uid || 'local_owner',
            displayName: storedWorkspace.preferences?.displayName || defaultName,
            email: account?.email || storedWorkspace.preferences?.email || defaultEmail,
          });
          setProjects(storedWorkspace.projects);
          setTasks(Array.isArray(storedWorkspace.tasks) ? storedWorkspace.tasks : []);
          setTimeEntries(
            Array.isArray(storedWorkspace.timeEntries) ? storedWorkspace.timeEntries : []
          );
          setActivityLogs(
            Array.isArray(storedWorkspace.activityLogs) ? storedWorkspace.activityLogs : []
          );
          setPreferences(mergedPrefs);
          setCheckpoints(
            Array.isArray(storedWorkspace.checkpoints) ? storedWorkspace.checkpoints : []
          );
          setRecentProjectIds(
            Array.isArray(storedWorkspace.recentProjectIds)
              ? storedWorkspace.recentProjectIds
              : []
          );
          setLastSavedIso(storedWorkspace.savedAtIso || new Date().toISOString());
          setSyncRevision(storedWorkspace.syncRevision || 1);
          lastCommittedRef.current = {
            projects: storedWorkspace.projects,
            tasks: Array.isArray(storedWorkspace.tasks) ? storedWorkspace.tasks : [],
          };
        } else if (activeAccountId) {
          // Brand-new isolated vault for this account
          const cleared = isWorkspaceExplicitlyCleared(activeAccountId);
          const freshSeed = cleared
            ? { projects: [], tasks: [], timeEntries: [], activityLogs: [], checkpoints: [] }
            : createSampleWorkspaceData(activeAccountId, defaultName);
          const freshPrefs = DEFAULT_PREFS(activeAccountId, defaultName, defaultEmail, '');
          const nowIso = new Date().toISOString();
          setProjects(freshSeed.projects);
          setTasks(freshSeed.tasks);
          setTimeEntries(freshSeed.timeEntries);
          setActivityLogs(freshSeed.activityLogs);
          setPreferences(freshPrefs);
          setCheckpoints(freshSeed.checkpoints);
          setRecentProjectIds(freshSeed.projects[0] ? [freshSeed.projects[0].id] : []);
          setLastSavedIso(nowIso);
          setSyncRevision(1);
          lastCommittedRef.current = { projects: freshSeed.projects, tasks: freshSeed.tasks };
        }

        if (storedMeta) {
          const syncedMeta: VaultMetaRecord = account
            ? {
                ...storedMeta,
                profile: {
                  uid: account.id,
                  displayName: storedMeta.profile?.displayName || account.displayName,
                  workspaceLabel: storedMeta.profile?.workspaceLabel || account.workspaceLabel,
                  email: account.email,
                  createdAtIso: storedMeta.profile?.createdAtIso || account.createdAtIso,
                  lastEnteredIso: new Date().toISOString(),
                },
              }
            : storedMeta;
          setVaultMeta(syncedMeta);
          setLastDiskSyncIso(syncedMeta.lastDiskSyncIso || '');
          if (syncedMeta.mode === 'browser_vault') {
            setVaultPermissionState('browser_vault');
            const accountOpfsSlug = `Traxs-Vault-${(activeAccountId || 'default').replace(/[^a-zA-Z0-9_-]/g, '')}`;
            const opfsDir = await getOrCreateOpfsVaultDirectory(
              syncedMeta.folderName || accountOpfsSlug
            );
            if (!cancelled && opfsDir) {
              dirHandleRef.current = opfsDir;
              setVaultSyncState('synced');
            }
          } else if (syncedMeta.mode === 'filesystem' && storedHandle) {
            dirHandleRef.current = storedHandle;
            const perm = await verifyDirectoryPermission(storedHandle, false);
            if (!cancelled) {
              setVaultPermissionState(perm);
              setVaultSyncState(perm === 'granted' ? 'synced' : 'needs_permission');
              if (perm === 'granted') {
                const diskData = await readVaultFromDirectory(storedHandle);
                if (!cancelled && diskData?.workspace?.projects?.length) {
                  const diskTs = diskData.workspace.savedAtIso || '';
                  const idbTs = storedWorkspace?.savedAtIso || '';
                  if (!storedWorkspace || diskTs > idbTs) {
                    setProjects(diskData.workspace.projects);
                    if (diskData.workspace.tasks) setTasks(diskData.workspace.tasks);
                    if (diskData.workspace.timeEntries) {
                      setTimeEntries(diskData.workspace.timeEntries);
                    }
                    if (diskData.workspace.activityLogs) {
                      setActivityLogs(diskData.workspace.activityLogs);
                    }
                    if (diskData.workspace.preferences) {
                      setPreferences(mergeWithDefaultPrefs(diskData.workspace.preferences));
                    }
                    if (diskData.workspace.checkpoints) {
                      setCheckpoints(diskData.workspace.checkpoints);
                    }
                    if (diskData.workspace.recentProjectIds) {
                      setRecentProjectIds(diskData.workspace.recentProjectIds);
                    }
                  }
                }
              }
            }
          }
        } else if (account) {
          // Auto-provision instant Browser Vault (OPFS + IndexedDB) for authenticated account; OS folder stays optional
          const nowIso = new Date().toISOString();
          const folderSlug = `Traxs-Vault-${account.id.replace(/[^a-zA-Z0-9_-]/g, '') || 'default'}`;
          const autoMeta: VaultMetaRecord = {
            configured: true,
            mode: 'browser_vault',
            folderName: folderSlug,
            profile: {
              uid: account.id,
              displayName: defaultName,
              workspaceLabel: defaultWorkspaceLabel,
              email: account.email,
              createdAtIso: account.createdAtIso || nowIso,
              lastEnteredIso: nowIso,
            },
            lastDiskSyncIso: nowIso,
            createdAtIso: nowIso,
          };
          const opfsDir = await getOrCreateOpfsVaultDirectory(folderSlug);
          if (!cancelled) {
            dirHandleRef.current = opfsDir;
            setVaultPermissionState('browser_vault');
            setVaultSyncState('synced');
            setVaultMeta(autoMeta);
            setLastDiskSyncIso(nowIso);
            await saveVaultMeta(autoMeta, activeAccountId);
          }
        } else {
          setVaultMeta(null);
        }
      } catch {
        // Fallback smoothly to state already present
      } finally {
        if (!cancelled) {
          hydratedAccountIdRef.current = activeAccountId;
          hydratedRef.current = true;
          setAuthReady(true);
          setIsLoading(false);
        }
      }
    }

    void hydrateVault();
    return () => {
      cancelled = true;
    };
  }, [activeAccountId, account?.email, account?.displayName, account?.workspaceLabel, account?.createdAtIso]);

  // Track browser online/offline state for honest SaveStatus
  useEffect(() => {
    const onOffline = () => setSaveStatus('offline');
    const onOnline = () => setSaveStatus('saved');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Light / Dark / System Theme Engine
  useEffect(() => {
    const mode = preferences.themeMode || 'light';
    const root = document.documentElement;
    const mediaQuery = window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

    const applyTheme = () => {
      const shouldBeDark = mode === 'dark' || (mode === 'system' && Boolean(mediaQuery?.matches));
      root.classList.toggle('dark', shouldBeDark);
      try {
        localStorage.setItem('totale_traxs_theme', mode);
      } catch {
        // ignore storage restrictions
      }
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', shouldBeDark ? '#111010' : '#F6F3EC');
      }
    };

    applyTheme();
    if (mode === 'system' && mediaQuery) {
      mediaQuery.addEventListener('change', applyTheme);
      return () => mediaQuery.removeEventListener('change', applyTheme);
    }
    return undefined;
  }, [preferences.themeMode]);

  // Dual-Layer Autosave: Per-account IndexedDB persistence + debounced Local Vault Folder disk flush
  useEffect(() => {
    if (!authReady || !hydratedRef.current) return undefined;
    if (hydratedAccountIdRef.current !== activeAccountId) return undefined;

    const idbTimer = window.setTimeout(async () => {
      const payload = currentPayload();
      const ok = await saveWorkspaceToIdb(payload, activeAccountId);
      if (!activeAccountId) {
        mirrorLightLocalStorage(payload);
      }
      setSaveStatus(ok ? (navigator.onLine ? 'saved' : 'offline') : 'failed');
      if (ok) setLastSavedIso(payload.savedAtIso);
    }, 180);

    let diskTimer: number | undefined;
    if (
      vaultMeta?.configured &&
      dirHandleRef.current &&
      (vaultPermissionState === 'granted' || vaultPermissionState === 'browser_vault')
    ) {
      diskTimer = window.setTimeout(async () => {
        const handle = dirHandleRef.current;
        if (!handle || !vaultMeta) return;
        setVaultSyncState('syncing');
        const payload = currentPayload();
        const res = await writeVaultToDirectory(handle, payload, vaultMeta);
        if (res.ok) {
          setVaultSyncState('synced');
          setLastDiskSyncIso(res.syncedAtIso);
          const nextMeta: VaultMetaRecord = { ...vaultMeta, lastDiskSyncIso: res.syncedAtIso };
          await saveVaultMeta(nextMeta, activeAccountId);
        } else {
          setVaultSyncState('error');
        }
      }, 480);
    }

    return () => {
      window.clearTimeout(idbTimer);
      if (diskTimer) window.clearTimeout(diskTimer);
    };
  }, [
    authReady,
    activeAccountId,
    projects,
    tasks,
    timeEntries,
    activityLogs,
    preferences,
    checkpoints,
    recentProjectIds,
    vaultMeta,
    vaultPermissionState,
    currentPayload,
  ]);

  // === Local Profile & Vault Folder Management ===

  const buildProfileRecord = useCallback(
    (input: { displayName: string; workspaceLabel: string; email?: string }): LocalOperatorProfile => {
      const nowIso = new Date().toISOString();
      const existing = vaultMeta?.profile;
      return {
        uid: existing?.uid || sanitizeId(`op_${Date.now()}`),
        displayName: clampString(input.displayName, 80) || 'Workspace Owner',
        workspaceLabel: clampString(input.workspaceLabel, 80) || 'Primary Studio',
        email: clampString(input.email || existing?.email || '', 160),
        createdAtIso: existing?.createdAtIso || nowIso,
        lastEnteredIso: nowIso,
      };
    },
    [vaultMeta]
  );

  const updateLocalProfile = useCallback(
    async (input: {
      displayName: string;
      workspaceLabel: string;
      email?: string;
    }): Promise<LocalOperatorProfile> => {
      const profile = buildProfileRecord(input);
      const nowIso = new Date().toISOString();
      const nextMeta: VaultMetaRecord = vaultMeta
        ? { ...vaultMeta, profile }
        : {
            configured: false,
            mode: 'unconfigured',
            folderName: '',
            profile,
            lastDiskSyncIso: '',
            createdAtIso: nowIso,
          };

      setVaultMeta(nextMeta);
      setPreferences((prev) => ({
        ...prev,
        uid: profile.uid,
        displayName: profile.displayName,
        email: profile.email || prev.email,
      }));
      await saveVaultMeta(nextMeta, activeAccountId);
      return profile;
    },
    [vaultMeta, buildProfileRecord, activeAccountId]
  );

  const connectNativeVaultFolder = useCallback(
    async (profileOverride?: {
      displayName: string;
      workspaceLabel: string;
      email?: string;
    }) => {
      const picked = await pickNativeVaultFolder();
      if (!picked.ok || !picked.handle) {
        return {
          ok: false,
          cancelled: picked.cancelled,
          iframeBlocked: picked.iframeBlocked,
          error: picked.error,
        };
      }

      const nowIso = new Date().toISOString();
      const resolvedProfile = profileOverride
        ? buildProfileRecord(profileOverride)
        : picked.existingVault?.manifest.profile ||
          vaultMeta?.profile ||
          buildProfileRecord({
            displayName: preferences.displayName || 'Workspace Owner',
            workspaceLabel: 'Primary Studio',
            email: preferences.email,
          });

      const folderName = picked.folderName || picked.handle.name || 'TotaleTraxs-Vault';
      const nextMeta: VaultMetaRecord = {
        configured: true,
        mode: 'filesystem',
        folderName,
        profile: resolvedProfile,
        lastDiskSyncIso: nowIso,
        createdAtIso: vaultMeta?.createdAtIso || nowIso,
      };

      dirHandleRef.current = picked.handle;
      setVaultPermissionState('granted');
      await savePersistedDirectoryHandle(picked.handle, activeAccountId);

      let loadedExisting = false;
      let payloadToSave = currentPayload({
        preferences: {
          ...preferences,
          uid: resolvedProfile.uid,
          displayName: resolvedProfile.displayName,
          email: resolvedProfile.email || preferences.email,
        },
      });

      if (picked.existingVault?.workspace?.projects?.length) {
        loadedExisting = true;
        const w = picked.existingVault.workspace;
        const nextProjects = w.projects || projects;
        const nextTasks = w.tasks || tasks;
        const nextTime = w.timeEntries || timeEntries;
        const nextAct = w.activityLogs || activityLogs;
        const nextPrefs = mergeWithDefaultPrefs({
          ...w.preferences,
          uid: resolvedProfile.uid,
          displayName: resolvedProfile.displayName,
          email: resolvedProfile.email || w.preferences?.email || preferences.email,
        });
        const nextCp = w.checkpoints || checkpoints;
        const nextRec = w.recentProjectIds || recentProjectIds;

        setProjects(nextProjects);
        setTasks(nextTasks);
        setTimeEntries(nextTime);
        setActivityLogs(nextAct);
        setPreferences(nextPrefs);
        setCheckpoints(nextCp);
        setRecentProjectIds(nextRec);
        lastCommittedRef.current = { projects: nextProjects, tasks: nextTasks };

        payloadToSave = {
          projects: nextProjects,
          tasks: nextTasks,
          timeEntries: nextTime,
          activityLogs: nextAct,
          preferences: nextPrefs,
          checkpoints: nextCp,
          recentProjectIds: nextRec,
          savedAtIso: nowIso,
          syncRevision,
        };
      } else {
        setPreferences(payloadToSave.preferences);
      }

      setVaultSyncState('syncing');
      const writeRes = await writeVaultToDirectory(picked.handle, payloadToSave, nextMeta);
      const finalizedMeta: VaultMetaRecord = {
        ...nextMeta,
        lastDiskSyncIso: writeRes.syncedAtIso,
      };

      setVaultMeta(finalizedMeta);
      setLastDiskSyncIso(writeRes.syncedAtIso);
      setVaultSyncState(writeRes.ok ? 'synced' : 'error');
      await Promise.all([
        saveVaultMeta(finalizedMeta, activeAccountId),
        saveWorkspaceToIdb(payloadToSave, activeAccountId),
      ]);

      pushToast(
        loadedExisting ? 'Local Vault Loaded' : 'Local Vault Folder Linked',
        `Folder "${folderName}" aktif menyimpan proyek Anda di perangkat ini.`,
        'accent'
      );

      return {
        ok: true,
        folderName,
        loadedExisting,
      };
    },
    [
      buildProfileRecord,
      vaultMeta,
      preferences,
      currentPayload,
      projects,
      tasks,
      timeEntries,
      activityLogs,
      checkpoints,
      recentProjectIds,
      pushToast,
    ]
  );

  const connectBrowserVault = useCallback(
    async (
      folderNameInput: string,
      profileOverride?: {
        displayName: string;
        workspaceLabel: string;
        email?: string;
      }
    ) => {
      const defaultAccountFolder = `Traxs-Vault-${(activeAccountId || 'default').replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const sanitizedInput = folderNameInput.trim().replace(/[^a-zA-Z0-9._ -]/g, '');
      const folderName =
        !sanitizedInput || sanitizedInput === 'TotaleTraxs-Vault'
          ? defaultAccountFolder
          : sanitizedInput;
      const nowIso = new Date().toISOString();
      const resolvedProfile = profileOverride
        ? buildProfileRecord(profileOverride)
        : vaultMeta?.profile ||
          buildProfileRecord({
            displayName: preferences.displayName || 'Workspace Owner',
            workspaceLabel: 'Primary Studio',
            email: preferences.email,
          });

      const nextMeta: VaultMetaRecord = {
        configured: true,
        mode: 'browser_vault',
        folderName,
        profile: resolvedProfile,
        lastDiskSyncIso: nowIso,
        createdAtIso: vaultMeta?.createdAtIso || nowIso,
      };

      const nextPrefs: UserPreferences = {
        ...preferences,
        uid: resolvedProfile.uid,
        displayName: resolvedProfile.displayName,
        email: resolvedProfile.email || preferences.email,
      };
      setPreferences(nextPrefs);

      const payloadToSave = currentPayload({ preferences: nextPrefs, savedAtIso: nowIso });
      const opfsDir = await getOrCreateOpfsVaultDirectory(folderName);
      dirHandleRef.current = opfsDir;
      await savePersistedDirectoryHandle(null, activeAccountId);
      setVaultPermissionState('browser_vault');

      if (opfsDir) {
        setVaultSyncState('syncing');
        const res = await writeVaultToDirectory(opfsDir, payloadToSave, nextMeta);
        nextMeta.lastDiskSyncIso = res.syncedAtIso;
        setLastDiskSyncIso(res.syncedAtIso);
        setVaultSyncState(res.ok ? 'synced' : 'error');
      } else {
        setLastDiskSyncIso(nowIso);
        setVaultSyncState('synced');
      }

      setVaultMeta(nextMeta);
      await Promise.all([
        saveVaultMeta(nextMeta, activeAccountId),
        saveWorkspaceToIdb(payloadToSave, activeAccountId),
      ]);

      pushToast(
        'Browser Device Vault Ready',
        `Vault "${folderName}" aktif tersimpan di penyimpanan perangkat browser Anda.`,
        'accent'
      );
      return { ok: true, folderName };
    },
    [buildProfileRecord, vaultMeta, preferences, currentPayload, pushToast, activeAccountId]
  );

  const unlockPersistedVaultFolder = useCallback(async () => {
    if (!vaultMeta?.configured) {
      return { ok: false, needsRepick: true, error: 'Local Vault belum dikonfigurasi.' };
    }

    if (vaultMeta.mode === 'browser_vault') {
      const defaultAccountFolder = `Traxs-Vault-${(activeAccountId || 'default').replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const opfsDir = await getOrCreateOpfsVaultDirectory(
        vaultMeta.folderName || defaultAccountFolder
      );
      dirHandleRef.current = opfsDir;
      setVaultPermissionState('browser_vault');
      setVaultSyncState('synced');
      const nowIso = new Date().toISOString();
      if (vaultMeta.profile) {
        const nextMeta: VaultMetaRecord = {
          ...vaultMeta,
          profile: { ...vaultMeta.profile, lastEnteredIso: nowIso },
        };
        setVaultMeta(nextMeta);
        await saveVaultMeta(nextMeta, activeAccountId);
      }
      return { ok: true };
    }

    const handle = dirHandleRef.current || (await loadPersistedDirectoryHandle(activeAccountId));
    if (!handle) {
      return {
        ok: false,
        needsRepick: true,
        error: 'Referensi folder lokal tidak ditemukan. Silakan pilih ulang folder Anda.',
      };
    }

    const perm = await verifyDirectoryPermission(handle, true);
    setVaultPermissionState(perm);
    if (perm !== 'granted') {
      setVaultSyncState('needs_permission');
      return {
        ok: false,
        needsRepick: false,
        error: 'Izin baca-tulis folder diperlukan untuk membuka Local Vault Anda.',
      };
    }

    dirHandleRef.current = handle;
    // Check if disk folder has newer data than IndexedDB
    const diskData = await readVaultFromDirectory(handle);
    if (diskData?.workspace?.projects?.length) {
      const diskTs = diskData.workspace.savedAtIso || '';
      if (diskTs > lastSavedIso) {
        setProjects(diskData.workspace.projects);
        if (diskData.workspace.tasks) setTasks(diskData.workspace.tasks);
        if (diskData.workspace.timeEntries) setTimeEntries(diskData.workspace.timeEntries);
        if (diskData.workspace.activityLogs) setActivityLogs(diskData.workspace.activityLogs);
        if (diskData.workspace.preferences) {
          setPreferences(mergeWithDefaultPrefs(diskData.workspace.preferences));
        }
        if (diskData.workspace.checkpoints) setCheckpoints(diskData.workspace.checkpoints);
        if (diskData.workspace.recentProjectIds) {
          setRecentProjectIds(diskData.workspace.recentProjectIds);
        }
      }
    }

    const nowIso = new Date().toISOString();
    const nextMeta: VaultMetaRecord = {
      ...vaultMeta,
      profile: vaultMeta.profile
        ? { ...vaultMeta.profile, lastEnteredIso: nowIso }
        : vaultMeta.profile,
    };
    setVaultMeta(nextMeta);
    setVaultSyncState('synced');
    await saveVaultMeta(nextMeta, activeAccountId);
    return { ok: true };
  }, [vaultMeta, lastSavedIso, activeAccountId]);

  const syncVaultFolderNow = useCallback(async (): Promise<boolean> => {
    const payload = currentPayload();
    await saveWorkspaceToIdb(payload, activeAccountId);
    if (!activeAccountId) mirrorLightLocalStorage(payload);
    setLastSavedIso(payload.savedAtIso);

    if (!vaultMeta?.configured) return true;
    const handle = dirHandleRef.current;
    if (!handle) {
      if (vaultMeta.mode === 'browser_vault') {
        setVaultSyncState('synced');
        return true;
      }
      setVaultSyncState('needs_permission');
      return false;
    }

    if (vaultMeta.mode === 'filesystem') {
      const perm = await verifyDirectoryPermission(handle, true);
      setVaultPermissionState(perm);
      if (perm !== 'granted') {
        setVaultSyncState('needs_permission');
        pushToast('Izin folder diperlukan', 'Klik Relink Folder untuk menulis ke disk.', 'warning');
        return false;
      }
    }

    setVaultSyncState('syncing');
    const res = await writeVaultToDirectory(handle, payload, vaultMeta);
    if (res.ok) {
      setVaultSyncState('synced');
      setLastDiskSyncIso(res.syncedAtIso);
      const nextMeta: VaultMetaRecord = { ...vaultMeta, lastDiskSyncIso: res.syncedAtIso };
      setVaultMeta(nextMeta);
      await saveVaultMeta(nextMeta, activeAccountId);
      pushToast(
        'Synced to Local Vault',
        `Tersimpan ke folder "${vaultMeta.folderName}".`,
        'accent'
      );
      return true;
    }
    setVaultSyncState('error');
    pushToast('Disk sync error', res.error || 'Gagal menulis ke folder lokal.', 'warning');
    return false;
  }, [currentPayload, vaultMeta, pushToast, activeAccountId]);

  const buildSyncSnapshot = useCallback((): SyncWorkspaceSnapshot => {
    return {
      schemaVersion: 2,
      app: 'Totale Traxs',
      exportedAtIso: new Date().toISOString(),
      sourceDeviceId: deviceIdentity?.deviceId || 'local',
      sourceDeviceLabel: deviceIdentity?.deviceLabel || 'Perangkat Terdaftar',
      syncRevision,
      projects,
      tasks,
      timeEntries,
      activityLogs,
      preferences,
      checkpoints,
      recentProjectIds,
    };
  }, [
    deviceIdentity?.deviceId,
    deviceIdentity?.deviceLabel,
    syncRevision,
    projects,
    tasks,
    timeEntries,
    activityLogs,
    preferences,
    checkpoints,
    recentProjectIds,
  ]);

  const applySyncedWorkspaceSnapshot = useCallback(
    async (
      incoming: SyncWorkspaceSnapshot,
      mode: 'smart_merge' | 'overwrite_local',
      conflictChoices?: Record<string, 'incoming' | 'local'>
    ) => {
      const localNow = currentPayload();
      const merged = mergeWorkspaceSnapshots(localNow, incoming, mode, conflictChoices);

      setProjects(merged.projects);
      setTasks(merged.tasks);
      setTimeEntries(merged.timeEntries);
      setActivityLogs(merged.activityLogs);
      setPreferences(mergeWithDefaultPrefs(merged.preferences));
      setCheckpoints(merged.checkpoints);
      setRecentProjectIds(merged.recentProjectIds);
      setSyncRevision(merged.syncRevision || syncRevision + 1);
      setLastSavedIso(merged.savedAtIso);
      lastCommittedRef.current = { projects: merged.projects, tasks: merged.tasks };

      await saveWorkspaceToIdb(merged, activeAccountId);
      if (
        vaultMeta?.configured &&
        dirHandleRef.current &&
        (vaultPermissionState === 'granted' || vaultPermissionState === 'browser_vault')
      ) {
        const res = await writeVaultToDirectory(dirHandleRef.current, merged, vaultMeta);
        if (res.ok) {
          setLastDiskSyncIso(res.syncedAtIso);
          const nextMeta: VaultMetaRecord = { ...vaultMeta, lastDiskSyncIso: res.syncedAtIso };
          setVaultMeta(nextMeta);
          await saveVaultMeta(nextMeta, activeAccountId);
        }
      }

      pushToast(
        preferences.language === 'id' ? 'Sinkronisasi perangkat berhasil' : 'Cross-device sync applied',
        preferences.language === 'id'
          ? `${merged.projects.length} proyek & ${merged.tasks.length} aktivitas aktif di perangkat ini.`
          : `${merged.projects.length} projects & ${merged.tasks.length} activities are now active on this device.`,
        'accent'
      );
    },
    [
      currentPayload,
      syncRevision,
      activeAccountId,
      vaultMeta,
      vaultPermissionState,
      preferences.language,
      pushToast,
    ]
  );

  const createDiskBackupSnapshot = useCallback(
    async (label?: string): Promise<{ ok: boolean; fileName?: string; error?: string }> => {
      const handle = dirHandleRef.current;
      const payload = currentPayload();
      if (!handle) {
        return {
          ok: false,
          error: 'Folder lokal belum terhubung aktif. Gunakan tombol Download Full Backup (.json).',
        };
      }
      if (vaultMeta?.mode === 'filesystem') {
        const perm = await verifyDirectoryPermission(handle, true);
        if (perm !== 'granted') {
          return { ok: false, error: 'Izin tulis folder ditolak.' };
        }
      }
      const res = await writeSnapshotBackupToDirectory(handle, payload, label);
      if (res.ok) {
        pushToast(
          'Snapshot written to disk',
          `Tersimpan di ${vaultMeta?.folderName || 'Vault'}/backups/${res.fileName}`,
          'accent'
        );
      } else {
        pushToast('Backup snapshot failed', res.error, 'warning');
      }
      return res;
    },
    [currentPayload, vaultMeta, pushToast]
  );

  // === Workspace Helpers ===

  const pushUndoSnapshot = useCallback(
    (label: string) => {
      setUndoStack((prev) => [...prev.slice(-24), { label, projects, tasks }]);
      setRedoStack([]);
    },
    [projects, tasks]
  );

  const markProjectOpened = useCallback((projectId: string) => {
    setRecentProjectIds((prev) => [projectId, ...prev.filter((id) => id !== projectId)].slice(0, 10));
  }, []);

  const activeTimers = useMemo(() => timeEntries.filter((e) => e.isRunning), [timeEntries]);

  const logActivity = useCallback(
    async (actionType: ActivityActionType, summary: string, projectId = '', taskId = '') => {
      const uid = user?.uid || 'local_owner';
      const actorName = user?.displayName || preferences.displayName || 'Workspace Owner';
      const id = sanitizeId(`act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const entry: ActivityLog = {
        id,
        ownerId: uid,
        projectId,
        taskId,
        actorName,
        actionType,
        summary: clampString(summary, 400),
        isRead: false,
        createdAtIso: new Date().toISOString(),
      };
      setActivityLogs((prev) => [entry, ...prev].slice(0, 150));
    },
    [user, preferences.displayName]
  );

  const persistProjectTasksSnapshot = useCallback(
    async (projectId: string, nextProjectTasks: Task[]) => {
      setSaveStatus('saving');
      setTasks((prev) => [...prev.filter((t) => t.projectId !== projectId), ...nextProjectTasks]);
      setSaveStatus(navigator.onLine ? 'saved' : 'offline');
      setLastSavedIso(new Date().toISOString());
    },
    []
  );

  // Real-time Calendar-Aware CPM across every project (100% client CPU speed)
  const { projectHealthMap, taskAnalysisByProject } = useMemo(() => {
    const healthMap = new Map<string, ProjectHealthMetrics>();
    const analysisByProj = new Map<string, Map<string, ScheduledTaskAnalysis>>();
    for (const p of projects) {
      const pTasks = tasks.filter((t) => t.projectId === p.id);
      const { analysisMap, health } = analyzeProjectSchedule(p, pTasks);
      healthMap.set(p.id, health);
      analysisByProj.set(p.id, analysisMap);
    }
    return { projectHealthMap: healthMap, taskAnalysisByProject: analysisByProj };
  }, [projects, tasks]);

  // === Undo / Redo / Save / Checkpoints ===

  const undo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const prevEntry = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r.slice(-24), { label: prevEntry.label, projects, tasks }]);
    setUndoStack((u) => u.slice(0, -1));
    setProjects(prevEntry.projects);
    setTasks(prevEntry.tasks);
    pushToast('Undone', `Reverted: ${prevEntry.label}`);
  }, [undoStack, projects, tasks, pushToast]);

  const redo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const nextEntry = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u.slice(-24), { label: nextEntry.label, projects, tasks }]);
    setRedoStack((r) => r.slice(0, -1));
    setProjects(nextEntry.projects);
    setTasks(nextEntry.tasks);
    pushToast('Redone', `Re-applied: ${nextEntry.label}`);
  }, [redoStack, projects, tasks, pushToast]);

  const manualSaveNow = useCallback(async () => {
    setSaveStatus('saving');
    lastCommittedRef.current = { projects, tasks };
    const ok = await syncVaultFolderNow();
    setSaveStatus(ok ? (navigator.onLine ? 'saved' : 'offline') : 'failed');
  }, [projects, tasks, syncVaultFolderNow]);

  const revertToLastSaved = useCallback(
    async (projectId?: string) => {
      const committed = lastCommittedRef.current;
      if (projectId) {
        const origProj = committed.projects.find((p) => p.id === projectId);
        const origTasks = committed.tasks.filter((t) => t.projectId === projectId);
        if (!origProj) return;
        pushUndoSnapshot('Revert project to saved');
        setProjects((prev) => prev.map((p) => (p.id === projectId ? origProj : p)));
        await persistProjectTasksSnapshot(projectId, origTasks);
        pushToast('Reverted', `Restored "${origProj.name}" to last saved point.`);
      } else {
        pushUndoSnapshot('Revert workspace');
        setProjects(committed.projects);
        setTasks(committed.tasks);
        pushToast('Reverted', 'Workspace restored to last saved snapshot.');
      }
    },
    [pushUndoSnapshot, persistProjectTasksSnapshot, pushToast]
  );

  const saveCheckpoint = useCallback(
    (projectId: string, label: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj) return;
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const cp: VersionCheckpoint = {
        id: `cp_${Date.now()}`,
        projectId,
        label: label.trim() || `Checkpoint ${new Date().toLocaleTimeString()}`,
        createdAtIso: new Date().toISOString(),
        authorName: user?.displayName || preferences.displayName || 'Workspace Owner',
        taskCount: projTasks.length,
        projectSnapshot: JSON.parse(JSON.stringify(proj)),
        tasksSnapshot: JSON.parse(JSON.stringify(projTasks)),
      };
      setCheckpoints((prev) => [cp, ...prev].slice(0, 30));
      pushToast('Checkpoint saved', `"${cp.label}" (${projTasks.length} tasks).`, 'accent');
    },
    [projects, tasks, user, preferences.displayName, pushToast]
  );

  const restoreCheckpoint = useCallback(
    async (checkpointId: string) => {
      const cp = checkpoints.find((c) => c.id === checkpointId);
      if (!cp) return;
      pushUndoSnapshot(`Restore checkpoint "${cp.label}"`);
      setProjects((prev) => prev.map((p) => (p.id === cp.projectId ? cp.projectSnapshot : p)));
      await persistProjectTasksSnapshot(cp.projectId, cp.tasksSnapshot);
      pushToast('Version restored', `Restored "${cp.label}".`, 'accent');
    },
    [checkpoints, pushUndoSnapshot, persistProjectTasksSnapshot, pushToast]
  );

  // === Preferences ===

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => ({
        ...prev,
        ...patch,
        notificationPrefs: {
          ...prev.notificationPrefs,
          ...patch.notificationPrefs,
        },
      }));
    },
    []
  );

  // === Project CRUD ===

  const createProject = useCallback(
    async (
      projInput: Omit<Project, 'id' | 'ownerId'>,
      initialTasks: Task[] = []
    ): Promise<Project> => {
      const uid = user?.uid || 'local_owner';
      const id = sanitizeId(`proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const project: Project = {
        ...projInput,
        hiddenResourceColumns:
          projInput.hiddenResourceColumns ?? preferences.defaultHiddenResourceColumns ?? [],
        customResourceTypes:
          projInput.customResourceTypes ?? preferences.defaultCustomResourceTypes ?? [],
        customResourceColumns:
          projInput.customResourceColumns ?? preferences.defaultCustomResourceColumns ?? [],
        id,
        ownerId: uid,
      };

      const normalizedTasks = initialTasks.map((t, i) => ({
        ...t,
        uid: t.uid || i + 1,
        id: sanitizeId(t.id.startsWith(id) ? t.id : `${id}_t_${i + 1}`),
        projectId: id,
        ownerId: uid,
      }));

      const idRemap = new Map<string, string>();
      initialTasks.forEach((orig, i) => idRemap.set(orig.id, normalizedTasks[i].id));
      const finalTasks = normalizedTasks.map((t) => ({
        ...t,
        parentId: t.parentId ? idRemap.get(t.parentId) || '' : '',
        dependencies: t.dependencies
          .map((d) => ({
            ...d,
            predecessorId: idRemap.get(d.predecessorId) || d.predecessorId,
          }))
          .filter((d) => d.predecessorId !== t.id),
      }));

      if (project.baselines && project.baselines.length > 0) {
        project.baselines = project.baselines.map((b) => ({
          ...b,
          tasks: b.tasks.map((bt) => ({ ...bt, taskId: idRemap.get(bt.taskId) || bt.taskId })),
        }));
      }

      setProjects((prev) => [project, ...prev]);
      if (finalTasks.length > 0) setTasks((prev) => [...prev, ...finalTasks]);
      await logActivity(
        finalTasks.length > 0 ? 'import' : 'project',
        `Created project "${project.name}"${
          finalTasks.length > 0 ? ` with ${finalTasks.length} scheduled activities` : ''
        }.`,
        project.id
      );
      return project;
    },
    [
      user,
      preferences.defaultHiddenResourceColumns,
      preferences.defaultCustomResourceTypes,
      preferences.defaultCustomResourceColumns,
      logActivity,
    ]
  );

  const duplicateProject = useCallback(
    async (projectId: string, newName?: string): Promise<Project | null> => {
      const source = projects.find((p) => p.id === projectId);
      if (!source) return null;
      const sourceTasks = tasks.filter((t) => t.projectId === projectId);
      const { id: _id, ownerId: _oid, ...rest } = source;
      const created = await createProject(
        {
          ...rest,
          name: (newName || `${source.name} (Copy)`).slice(0, 160),
        },
        sourceTasks
      );
      pushToast('Saved a copy', `Created "${created.name}".`, 'accent');
      return created;
    },
    [projects, tasks, createProject, pushToast]
  );

  const updateProject = useCallback(
    async (projectId: string, patch: Partial<Project>) => {
      setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, ...patch } : p)));
    },
    []
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      setTasks((prev) => prev.filter((t) => t.projectId !== projectId));
      setTimeEntries((prev) => prev.filter((e) => e.projectId !== projectId));
      if (target) pushToast('Project deleted', `"${target.name}" was removed.`);
    },
    [projects, pushToast]
  );

  const saveBaselineSnapshot = useCallback(
    async (projectId: string, baselineName: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj) return;
      const projTasks = tasks.filter((t) => t.projectId === projectId && t.status !== 'archived');
      const snapshot: BaselineSnapshot = {
        id: sanitizeId(`base_${Date.now()}`),
        name: baselineName.trim() || `Baseline ${(proj.baselines?.length || 0) + 1}`,
        createdAtIso: new Date().toISOString(),
        projectStartDate: proj.startDate,
        projectEndDate: projTasks.reduce(
          (m, t) => (t.endDate > m ? t.endDate : m),
          proj.targetEndDate
        ),
        tasks: projTasks.map((t) => ({
          taskId: t.id,
          startDate: t.startDate,
          endDate: t.endDate,
          durationDays: t.durationDays,
          estimatedHours: t.estimatedHours,
          cost: t.estimatedHours * 100,
        })),
      };
      const nextBaselines = [...(proj.baselines || []).slice(-9), snapshot];
      await updateProject(projectId, {
        baselines: nextBaselines,
        activeBaselineId: snapshot.id,
        baselineEndDate: snapshot.projectEndDate,
      });
      await logActivity('baseline', `Saved baseline snapshot "${snapshot.name}".`, projectId);
      pushToast(
        'Baseline saved',
        `Captured "${snapshot.name}" across ${projTasks.length} activities.`,
        'accent'
      );
    },
    [projects, tasks, updateProject, logActivity, pushToast]
  );

  // === Task CRUD, Hierarchy & Predecessor Engine ===

  const createTask = useCallback(
    async (
      projectId: string,
      taskInput: Omit<Task, 'id' | 'projectId' | 'ownerId'>
    ): Promise<Task> => {
      pushUndoSnapshot(`Add "${taskInput.name}"`);
      const uid = user?.uid || 'local_owner';
      const proj = projects.find((p) => p.id === projectId);
      const calendar = getProjectCalendar(proj);
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const maxUid = projTasks.reduce((m, t) => Math.max(m, t.uid || 0), 0);

      const id = sanitizeId(`task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const dur = computeDurationDays(
        taskInput.startDate,
        taskInput.endDate,
        taskInput.isMilestone,
        calendar,
        taskInput.durationUnit === 'elapsed_days'
      );
      const task: Task = {
        ...taskInput,
        uid: taskInput.uid || maxUid + 1,
        schedulingMode: taskInput.schedulingMode || 'auto',
        constraintType: taskInput.constraintType || 'ASAP',
        durationUnit: taskInput.durationUnit || 'days',
        id,
        projectId,
        ownerId: uid,
        durationDays: dur,
      };

      setTasks((prev) => [...prev, task]);
      await logActivity('task', `Added "${task.name}" (${task.wbsCode}).`, projectId, id);
      return task;
    },
    [user, projects, tasks, pushUndoSnapshot, logActivity]
  );

  const updateTask = useCallback(
    async (
      projectId: string,
      taskId: string,
      patch: Partial<Task>,
      options?: { cascadeDependencies?: boolean; skipHistory?: boolean }
    ): Promise<{ affectedCount: number; slippedDays: number }> => {
      const existing = tasks.find((t) => t.id === taskId && t.projectId === projectId);
      if (!existing) return { affectedCount: 0, slippedDays: 0 };

      if (!options?.skipHistory) {
        pushUndoSnapshot(`Update "${existing.name}"`);
      }

      const proj = projects.find((p) => p.id === projectId);
      const calendar = getProjectCalendar(proj);
      const nextStart = patch.startDate ?? existing.startDate;
      let nextEnd = patch.endDate ?? existing.endDate;
      const isMs = patch.isMilestone ?? existing.isMilestone;
      if (isMs) nextEnd = nextStart;
      else if (nextEnd < nextStart) nextEnd = nextStart;

      const isElapsed = (patch.durationUnit ?? existing.durationUnit) === 'elapsed_days';
      const nextDuration = computeDurationDays(nextStart, nextEnd, isMs, calendar, isElapsed);
      let nextStatus = patch.status ?? existing.status;
      let nextProgress = patch.progress ?? existing.progress;

      if (patch.status === 'completed' && patch.progress === undefined) {
        nextProgress = 100;
      } else if (
        patch.progress === 100 &&
        patch.status === undefined &&
        existing.status !== 'completed'
      ) {
        nextStatus = 'completed';
      } else if (
        patch.progress !== undefined &&
        patch.progress > 0 &&
        patch.progress < 100 &&
        existing.status === 'not_started' &&
        patch.status === undefined
      ) {
        nextStatus = 'in_progress';
      }

      const updatedPrimary: Task = {
        ...existing,
        ...patch,
        startDate: nextStart,
        endDate: nextEnd,
        durationDays: nextDuration,
        status: nextStatus,
        progress: nextProgress,
      };

      const projectTasks = tasks
        .filter((t) => t.projectId === projectId)
        .map((t) => (t.id === taskId ? updatedPrimary : t));

      const datesChanged = nextStart !== existing.startDate || nextEnd !== existing.endDate;
      let tasksToPersist: Task[] = [updatedPrimary];
      let affectedCount = 0;
      let slippedDays = 0;

      if (datesChanged && options?.cascadeDependencies !== false) {
        const cascade = propagateScheduleChanges(projectTasks, taskId, calendar);
        if (cascade.affectedTaskIds.length > 0) {
          affectedCount = cascade.affectedTaskIds.length;
          slippedDays = cascade.projectEndSlippedDays;
          const affectedSet = new Set([taskId, ...cascade.affectedTaskIds]);
          tasksToPersist = cascade.updatedTasks.filter((t) => affectedSet.has(t.id));
        }
      }

      const byId = new Map(tasksToPersist.map((t) => [t.id, t]));
      setTasks((prev) => prev.map((t) => byId.get(t.id) || t));

      if (affectedCount > 0) {
        pushToast(
          `Rescheduled ${affectedCount} dependent ${affectedCount === 1 ? 'activity' : 'activities'}`,
          slippedDays > 0
            ? `Project completion shifted by +${slippedDays}d.`
            : 'Dependent dates stayed within target completion.',
          slippedDays > 0 ? 'warning' : 'accent',
          {
            label: 'Undo',
            onAction: () => {
              void undo();
            },
          }
        );
        await logActivity(
          'schedule',
          `Schedule shift on "${updatedPrimary.name}" cascaded to ${affectedCount} dependent activities.`,
          projectId,
          taskId
        );
      }
      return { affectedCount, slippedDays };
    },
    [tasks, projects, pushUndoSnapshot, pushToast, logActivity, undo]
  );

  const bulkUpdateTasks = useCallback(
    async (projectId: string, taskIds: string[], patch: Partial<Task>) => {
      if (taskIds.length === 0) return;
      pushUndoSnapshot(`Bulk edit ${taskIds.length} activities`);
      const idSet = new Set(taskIds);
      const nextProjTasks = tasks
        .filter((t) => t.projectId === projectId)
        .map((t) => (idSet.has(t.id) ? { ...t, ...patch } : t));
      await persistProjectTasksSnapshot(projectId, nextProjTasks);
      pushToast('Bulk update applied', `Updated ${taskIds.length} activities.`, 'accent');
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot, pushToast]
  );

  const indentTask = useCallback(
    async (projectId: string, taskId: string): Promise<boolean> => {
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const next = indentTaskInList(projTasks, taskId);
      if (!next) return false;
      pushUndoSnapshot('Indent activity');
      await persistProjectTasksSnapshot(projectId, next);
      return true;
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot]
  );

  const outdentTask = useCallback(
    async (projectId: string, taskId: string): Promise<boolean> => {
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const next = outdentTaskInList(projTasks, taskId);
      if (!next) return false;
      pushUndoSnapshot('Outdent activity');
      await persistProjectTasksSnapshot(projectId, next);
      return true;
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot]
  );

  const moveTaskOrder = useCallback(
    async (projectId: string, taskId: string, direction: 'up' | 'down'): Promise<boolean> => {
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const next = moveTaskInOrder(projTasks, taskId, direction);
      if (!next) return false;
      pushUndoSnapshot(`Move activity ${direction}`);
      await persistProjectTasksSnapshot(projectId, next);
      return true;
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot]
  );

  const reorderTask = useCallback(
    async (
      projectId: string,
      sourceTaskId: string,
      targetTaskId: string,
      placement: TaskDropPlacement
    ): Promise<boolean> => {
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const next = reorderOrNestTaskInList(projTasks, sourceTaskId, targetTaskId, placement);
      if (!next) return false;
      const src = projTasks.find((t) => t.id === sourceTaskId);
      const tgt = projTasks.find((t) => t.id === targetTaskId);
      pushUndoSnapshot(
        placement === 'inside'
          ? `Nest "${src?.name || 'task'}" under "${tgt?.name || 'task'}"`
          : `Reorder "${src?.name || 'task'}"`
      );
      await persistProjectTasksSnapshot(projectId, next);
      return true;
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot]
  );

  const applyProjectTasksBatch = useCallback(
    async (projectId: string, nextProjectTasks: Task[], label: string) => {
      pushUndoSnapshot(label);
      const renumbered = recalculateWbsAndOrder(nextProjectTasks);
      await persistProjectTasksSnapshot(projectId, renumbered);
      await logActivity('assistant', label, projectId);
      pushToast('Schedule updated', label, 'accent', {
        label: 'Undo',
        onAction: () => {
          void undo();
        },
      });
    },
    [pushUndoSnapshot, persistProjectTasksSnapshot, logActivity, pushToast, undo]
  );

  const duplicateTask = useCallback(
    async (projectId: string, taskId: string): Promise<Task | null> => {
      const source = tasks.find((t) => t.id === taskId && t.projectId === projectId);
      if (!source) return null;
      const { id: _id, projectId: _pid, ownerId: _oid, ...rest } = source;
      const created = await createTask(projectId, {
        ...rest,
        name: `${source.name} (Copy)`.slice(0, 200),
        orderIndex: source.orderIndex + 1,
        progress: 0,
        status: 'not_started',
        actualHours: 0,
        comments: [],
      });
      pushToast('Activity duplicated', `Created "${created.name}".`);
      return created;
    },
    [tasks, createTask, pushToast]
  );

  const deleteTask = useCallback(
    async (projectId: string, taskId: string) => {
      const target = tasks.find((t) => t.id === taskId && t.projectId === projectId);
      pushUndoSnapshot(`Delete "${target?.name || 'activity'}"`);
      const projTasks = tasks.filter((t) => t.projectId === projectId && t.id !== taskId);
      const cleaned = projTasks.map((t) => ({
        ...t,
        parentId: t.parentId === taskId ? '' : t.parentId,
        dependencies: t.dependencies.filter((d) => d.predecessorId !== taskId),
      }));
      await persistProjectTasksSnapshot(projectId, recalculateWbsAndOrder(cleaned));
      if (target) pushToast('Activity deleted', `"${target.name}" removed.`);
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot, pushToast]
  );

  const bulkDeleteTasks = useCallback(
    async (projectId: string, taskIds: string[]): Promise<number> => {
      if (taskIds.length === 0) return 0;
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const idSet = new Set(taskIds);
      // Include descendant subtasks of selected summary items so no orphaned broken subtrees linger
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const t of projTasks) {
          if (t.parentId && idSet.has(t.parentId) && !idSet.has(t.id)) {
            idSet.add(t.id);
            expanded = true;
          }
        }
      }
      const deletedCount = projTasks.filter((t) => idSet.has(t.id)).length;
      if (deletedCount === 0) return 0;

      pushUndoSnapshot(`Delete ${deletedCount} work item${deletedCount > 1 ? 's' : ''}`);
      const remaining = projTasks
        .filter((t) => !idSet.has(t.id))
        .map((t) => ({
          ...t,
          parentId: idSet.has(t.parentId) ? '' : t.parentId,
          dependencies: t.dependencies.filter((d) => !idSet.has(d.predecessorId)),
        }));
      await persistProjectTasksSnapshot(projectId, recalculateWbsAndOrder(remaining));
      pushToast(
        `${deletedCount} work item${deletedCount > 1 ? 's' : ''} deleted`,
        'Use Undo (Ctrl+Z) to restore if needed.',
        'warning'
      );
      return deletedCount;
    },
    [tasks, pushUndoSnapshot, persistProjectTasksSnapshot, pushToast]
  );

  const addDependency = useCallback(
    async (
      projectId: string,
      successorId: string,
      link: DependencyLink,
      autoSchedule = true
    ): Promise<{ ok: boolean; error?: string; affectedCount?: number }> => {
      const projTasks = tasks.filter((t) => t.projectId === projectId);
      const check = validateNewDependency(projTasks, successorId, link.predecessorId);
      if (!check.valid) return { ok: false, error: check.reason };

      const succ = projTasks.find((t) => t.id === successorId);
      const pred = projTasks.find((t) => t.id === link.predecessorId);
      if (!succ || !pred) return { ok: false, error: 'Activity not found.' };

      const proj = projects.find((p) => p.id === projectId);
      const calendar = getProjectCalendar(proj);
      const deduped = succ.dependencies.filter((d) => d.predecessorId !== link.predecessorId);
      const nextDeps = [...deduped, link];

      const res = await updateTask(
        projectId,
        successorId,
        { dependencies: nextDeps },
        { cascadeDependencies: false }
      );

      if (autoSchedule && succ.schedulingMode !== 'manual') {
        const updatedProjTasks = projTasks.map((t) =>
          t.id === successorId ? { ...t, dependencies: nextDeps } : t
        );
        const cascade = propagateScheduleChanges(updatedProjTasks, link.predecessorId, calendar);
        const adjustedSucc = cascade.updatedTasks.find((t) => t.id === successorId);
        if (
          adjustedSucc &&
          (adjustedSucc.startDate !== succ.startDate || adjustedSucc.endDate !== succ.endDate)
        ) {
          await updateTask(
            projectId,
            successorId,
            {
              startDate: adjustedSucc.startDate,
              endDate: adjustedSucc.endDate,
              dependencies: nextDeps,
            },
            { cascadeDependencies: true, skipHistory: true }
          );
        }
      }

      await logActivity(
        'dependency',
        `Linked "${pred.name}" → "${succ.name}" (${link.type}${
          link.lagDays ? (link.lagDays > 0 ? ` +${link.lagDays}d` : ` ${link.lagDays}d`) : ''
        }).`,
        projectId,
        successorId
      );

      return { ok: true, affectedCount: res.affectedCount };
    },
    [tasks, projects, updateTask, logActivity]
  );

  const removeDependency = useCallback(
    async (projectId: string, successorId: string, predecessorId: string) => {
      const succ = tasks.find((t) => t.id === successorId && t.projectId === projectId);
      if (!succ) return;
      const nextDeps = succ.dependencies.filter((d) => d.predecessorId !== predecessorId);
      await updateTask(
        projectId,
        successorId,
        { dependencies: nextDeps },
        { cascadeDependencies: false }
      );
      pushToast('Dependency removed', 'Predecessor link has been disconnected.');
    },
    [tasks, updateTask, pushToast]
  );

  // === Time Tracking ===
  const computeLiveSeconds = (entry: TimeEntry, atMs: number): number => {
    if (!entry.isRunning) return entry.durationSeconds;
    const elapsed = Math.max(0, Math.floor((atMs - new Date(entry.startTimeIso).getTime()) / 1000));
    return entry.durationSeconds + elapsed;
  };

  const pauseTimer = useCallback(
    async (entryId: string) => {
      const entry = timeEntries.find((e) => e.id === entryId);
      if (!entry || !entry.isRunning) return;
      const nowIso = new Date().toISOString();
      const totalSec = computeLiveSeconds(entry, Date.now());
      setTimeEntries((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? { ...e, isRunning: false, endTimeIso: nowIso, durationSeconds: totalSec }
            : e
        )
      );
    },
    [timeEntries]
  );

  const startTimer = useCallback(
    async (projectId: string, taskId: string) => {
      const task = tasks.find((t) => t.id === taskId && t.projectId === projectId);
      const proj = projects.find((p) => p.id === projectId);
      if (!task || !proj) return;

      if (!preferences.allowConcurrentTimers) {
        for (const running of activeTimers) {
          await pauseTimer(running.id);
        }
      }

      const uid = user?.uid || 'local_owner';
      const id = sanitizeId(`te_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const nowIso = new Date().toISOString();
      const entry: TimeEntry = {
        id,
        ownerId: uid,
        projectId,
        taskId,
        projectName: proj.name,
        taskName: task.name,
        startTimeIso: nowIso,
        endTimeIso: '',
        durationSeconds: 0,
        isRunning: true,
        note: '',
        entryType: 'timer',
      };

      setTimeEntries((prev) => [entry, ...prev]);
      pushToast('Timer started', `${task.name}`);
    },
    [tasks, projects, preferences.allowConcurrentTimers, activeTimers, pauseTimer, user, pushToast]
  );

  const resumeTimer = useCallback(
    async (entryId: string) => {
      const entry = timeEntries.find((e) => e.id === entryId);
      if (!entry || entry.isRunning) return;
      await startTimer(entry.projectId, entry.taskId);
    },
    [timeEntries, startTimer]
  );

  const stopTimer = useCallback(
    async (entryId: string, note = '') => {
      const entry = timeEntries.find((e) => e.id === entryId);
      if (!entry) return;
      const nowIso = new Date().toISOString();
      const totalSec = computeLiveSeconds(entry, Date.now());
      const addedHours = Math.round((totalSec / 3600) * 100) / 100;

      setTimeEntries((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? {
                ...e,
                isRunning: false,
                endTimeIso: nowIso,
                durationSeconds: totalSec,
                note: note || e.note,
              }
            : e
        )
      );

      const task = tasks.find((t) => t.id === entry.taskId && t.projectId === entry.projectId);
      if (task && addedHours > 0) {
        await updateTask(
          entry.projectId,
          entry.taskId,
          { actualHours: Math.round((task.actualHours + addedHours) * 100) / 100 },
          { cascadeDependencies: false, skipHistory: true }
        );
      }
      await logActivity(
        'timer',
        `Logged ${addedHours.toFixed(2)}h on "${entry.taskName}".`,
        entry.projectId,
        entry.taskId
      );
      pushToast('Time logged', `Added ${addedHours.toFixed(2)}h to "${entry.taskName}".`, 'accent');
    },
    [timeEntries, tasks, updateTask, logActivity, pushToast]
  );

  const addManualTimeEntry = useCallback(
    async (projectId: string, taskId: string, minutes: number, note: string) => {
      const task = tasks.find((t) => t.id === taskId && t.projectId === projectId);
      const proj = projects.find((p) => p.id === projectId);
      if (!task || !proj || minutes <= 0) return;

      const uid = user?.uid || 'local_owner';
      const id = sanitizeId(`te_man_${Date.now()}`);
      const durSec = Math.round(minutes * 60);
      const nowIso = new Date().toISOString();
      const startIso = new Date(Date.now() - durSec * 1000).toISOString();
      const entry: TimeEntry = {
        id,
        ownerId: uid,
        projectId,
        taskId,
        projectName: proj.name,
        taskName: task.name,
        startTimeIso: startIso,
        endTimeIso: nowIso,
        durationSeconds: durSec,
        isRunning: false,
        note: clampString(note, 500),
        entryType: 'manual',
      };

      setTimeEntries((prev) => [entry, ...prev]);

      const addedHours = Math.round((minutes / 60) * 100) / 100;
      await updateTask(
        projectId,
        taskId,
        { actualHours: Math.round((task.actualHours + addedHours) * 100) / 100 },
        { cascadeDependencies: false, skipHistory: true }
      );
      pushToast('Manual time added', `Logged ${minutes}m on "${task.name}".`);
    },
    [tasks, projects, user, updateTask, pushToast]
  );

  const markActivityRead = useCallback(async (logId: string) => {
    setActivityLogs((prev) => prev.map((a) => (a.id === logId ? { ...a, isRead: true } : a)));
  }, []);

  const markAllActivitiesRead = useCallback(async () => {
    setActivityLogs((prev) => prev.map((a) => ({ ...a, isRead: true })));
  }, []);

  const restoreFromBackup = useCallback(
    async (backup: PortableWorkspaceBackup) => {
      if (!backup || !Array.isArray(backup.projects)) return;
      for (const p of backup.projects) {
        const pTasks = (backup.tasks || []).filter((t) => t.projectId === p.id);
        const { id: _id, ownerId: _oid, ...rest } = p;
        await createProject(rest, pTasks);
      }
      pushToast(
        'Backup restored',
        `Imported ${backup.projects.length} project(s) into your Local Vault.`,
        'accent'
      );
    },
    [createProject, pushToast]
  );

  const loadShowcaseTemplate = useCallback(
    async (mode: 'replace' | 'add' = 'replace') => {
      const nowIso = new Date().toISOString();
      try {
        localStorage.removeItem(clearedFlagKey(activeAccountId));
      } catch {
        // ignore storage errors
      }
      const uid = activeAccountId || user?.uid || 'local_owner';
      const ownerDisplay = user?.displayName || preferences.displayName || 'Workspace Owner';
      const sample = createSampleWorkspaceData(uid, ownerDisplay);

      let nextProjects: Project[];
      let nextTasks: Task[];
      let nextTimeEntries: TimeEntry[];
      let nextActivityLogs: ActivityLog[];
      let nextCheckpoints: VersionCheckpoint[];
      let nextRecentIds: string[];

      if (mode === 'add' && projects.length > 0) {
        const suffix = Date.now().toString(36).slice(-5);
        const rawProject = sample.projects[0];
        const newProjectId = projects.some((p) => p.id === rawProject.id)
          ? `${rawProject.id}_${suffix}`
          : rawProject.id;
        const remap = (id: string) =>
          newProjectId === rawProject.id ? id : `${id}_${suffix}`;

        const clonedTasks: Task[] = sample.tasks.map((t) => ({
          ...t,
          id: remap(t.id),
          projectId: newProjectId,
          parentId: t.parentId ? remap(t.parentId) : '',
          dependencies: t.dependencies.map((dep) => ({
            ...dep,
            predecessorId: remap(dep.predecessorId),
          })),
        }));
        const clonedProject: Project = {
          ...rawProject,
          id: newProjectId,
          assignments: (rawProject.assignments || []).map((a) => ({
            ...a,
            id: remap(a.id),
            taskId: remap(a.taskId),
          })),
          baselines: (rawProject.baselines || []).map((b) => ({
            ...b,
            id: remap(b.id),
            tasks: b.tasks.map((bt) => ({ ...bt, taskId: remap(bt.taskId) })),
          })),
          activeBaselineId: rawProject.activeBaselineId
            ? remap(rawProject.activeBaselineId)
            : undefined,
        };
        const clonedTimeEntries: TimeEntry[] = sample.timeEntries.map((te) => ({
          ...te,
          id: remap(te.id),
          projectId: newProjectId,
          taskId: remap(te.taskId),
        }));
        const clonedLogs: ActivityLog[] = sample.activityLogs.map((al) => ({
          ...al,
          id: remap(al.id),
          projectId: newProjectId,
          taskId: remap(al.taskId),
        }));
        const clonedCheckpoints: VersionCheckpoint[] = sample.checkpoints.map((cp) => ({
          ...cp,
          id: remap(cp.id),
          projectId: newProjectId,
          projectSnapshot: clonedProject,
          tasksSnapshot: clonedTasks,
        }));

        nextProjects = [clonedProject, ...projects];
        nextTasks = [...clonedTasks, ...tasks];
        nextTimeEntries = [...clonedTimeEntries, ...timeEntries];
        nextActivityLogs = [...clonedLogs, ...activityLogs];
        nextCheckpoints = [...clonedCheckpoints, ...checkpoints].slice(0, 30);
        nextRecentIds = [newProjectId, ...recentProjectIds.filter((id) => id !== newProjectId)].slice(
          0,
          8
        );
      } else {
        nextProjects = sample.projects;
        nextTasks = sample.tasks;
        nextTimeEntries = sample.timeEntries;
        nextActivityLogs = sample.activityLogs;
        nextCheckpoints = sample.checkpoints;
        nextRecentIds = sample.projects[0] ? [sample.projects[0].id] : [];
      }

      setProjects(nextProjects);
      setTasks(nextTasks);
      setTimeEntries(nextTimeEntries);
      setActivityLogs(nextActivityLogs);
      setCheckpoints(nextCheckpoints);
      setRecentProjectIds(nextRecentIds);
      setUndoStack([]);
      setRedoStack([]);
      lastCommittedRef.current = { projects: nextProjects, tasks: nextTasks };

      const nextPayload: VaultWorkspacePayload = {
        projects: nextProjects,
        tasks: nextTasks,
        timeEntries: nextTimeEntries,
        activityLogs: nextActivityLogs,
        preferences,
        checkpoints: nextCheckpoints,
        recentProjectIds: nextRecentIds,
        savedAtIso: nowIso,
        syncRevision: syncRevision + 1,
      };
      await saveWorkspaceToIdb(nextPayload, activeAccountId);
      if (!activeAccountId) mirrorLightLocalStorage(nextPayload);
      setLastSavedIso(nowIso);
      setSyncRevision(nextPayload.syncRevision || syncRevision + 1);
      setSaveStatus(navigator.onLine ? 'saved' : 'offline');

      const handle = dirHandleRef.current;
      if (
        vaultMeta?.configured &&
        handle &&
        (vaultPermissionState === 'granted' || vaultPermissionState === 'browser_vault')
      ) {
        setVaultSyncState('syncing');
        const res = await writeVaultToDirectory(handle, nextPayload, vaultMeta);
        if (res.ok) {
          setVaultSyncState('synced');
          setLastDiskSyncIso(res.syncedAtIso);
          const nextMeta: VaultMetaRecord = { ...vaultMeta, lastDiskSyncIso: res.syncedAtIso };
          setVaultMeta(nextMeta);
          await saveVaultMeta(nextMeta, activeAccountId);
        } else {
          setVaultSyncState('error');
        }
      }

      pushToast(
        preferences.language === 'id'
          ? 'Template FMCG dimuat'
          : 'FMCG Showcase Template loaded',
        preferences.language === 'id'
          ? 'Proyek contoh Peluncuran Produk Baru FMCG (5 fase, WBS lengkap, PIC lintas departemen) siap digunakan.'
          : 'Loaded the full FMCG New Product Launch showcase project (5 phases, full WBS, cross-department PICs).',
        'accent'
      );
    },
    [
      activeAccountId,
      user,
      preferences,
      projects,
      tasks,
      timeEntries,
      activityLogs,
      checkpoints,
      recentProjectIds,
      syncRevision,
      vaultMeta,
      vaultPermissionState,
      pushToast,
    ]
  );

  const resetDemoWorkspace = useCallback(async () => {
    await loadShowcaseTemplate('replace');
  }, [loadShowcaseTemplate]);

  const clearAllWorkspaceData = useCallback(async () => {
    const nowIso = new Date().toISOString();
    try {
      localStorage.setItem(clearedFlagKey(activeAccountId), '1');
      localStorage.removeItem(CALENDAR_EVENTS_KEY);
      localStorage.removeItem(LEGACY_CALENDAR_REMINDERS_KEY);
    } catch {
      // ignore storage errors
    }

    setProjects([]);
    setTasks([]);
    setTimeEntries([]);
    setActivityLogs([]);
    setCheckpoints([]);
    setRecentProjectIds([]);
    setUndoStack([]);
    setRedoStack([]);
    lastCommittedRef.current = { projects: [], tasks: [] };

    const emptyPayload: VaultWorkspacePayload = {
      projects: [],
      tasks: [],
      timeEntries: [],
      activityLogs: [],
      preferences,
      checkpoints: [],
      recentProjectIds: [],
      savedAtIso: nowIso,
      syncRevision: syncRevision + 1,
    };

    await saveWorkspaceToIdb(emptyPayload, activeAccountId);
    if (!activeAccountId) mirrorLightLocalStorage(emptyPayload);
    setLastSavedIso(nowIso);
    setSaveStatus(navigator.onLine ? 'saved' : 'offline');

    const handle = dirHandleRef.current;
    if (
      vaultMeta?.configured &&
      handle &&
      (vaultPermissionState === 'granted' || vaultPermissionState === 'browser_vault')
    ) {
      setVaultSyncState('syncing');
      const res = await writeVaultToDirectory(handle, emptyPayload, vaultMeta);
      if (res.ok) {
        setVaultSyncState('synced');
        setLastDiskSyncIso(res.syncedAtIso);
        const nextMeta: VaultMetaRecord = { ...vaultMeta, lastDiskSyncIso: res.syncedAtIso };
        setVaultMeta(nextMeta);
        await saveVaultMeta(nextMeta, activeAccountId);
      } else {
        setVaultSyncState('error');
      }
    }

    pushToast(
      preferences.language === 'id' ? 'Semua data dibersihkan' : 'All workspace data cleared',
      preferences.language === 'id'
        ? 'Semua proyek, task, dan data contoh telah dihapus. Ruang kerja siap digunakan go live.'
        : 'All projects, tasks, and placeholder data were removed. Workspace is ready for go-live.',
      'accent'
    );
  }, [activeAccountId, preferences, syncRevision, vaultMeta, vaultPermissionState, pushToast]);

  const value: WorkspaceContextValue = {
    user,
    authReady,
    isLoading,
    saveStatus,
    lastSavedIso,
    vaultMeta,
    vaultSyncState,
    vaultEnv,
    vaultStorageBytes,
    lastDiskSyncIso,
    vaultPermissionState,
    storagePersistence,
    syncRevision,
    refreshStoragePersistence,
    buildSyncSnapshot,
    applySyncedWorkspaceSnapshot,
    projects,
    tasks,
    timeEntries,
    activityLogs,
    preferences,
    projectHealthMap,
    taskAnalysisByProject,
    activeTimers,
    toasts,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoLabel: undoStack[undoStack.length - 1]?.label || '',
    redoLabel: redoStack[redoStack.length - 1]?.label || '',
    checkpoints,
    recentProjectIds,
    updateLocalProfile,
    connectNativeVaultFolder,
    connectBrowserVault,
    unlockPersistedVaultFolder,
    syncVaultFolderNow,
    createDiskBackupSnapshot,
    markProjectOpened,
    undo,
    redo,
    manualSaveNow,
    revertToLastSaved,
    saveCheckpoint,
    restoreCheckpoint,
    dismissToast,
    pushToast,
    updatePreferences,
    createProject,
    duplicateProject,
    updateProject,
    deleteProject,
    saveBaselineSnapshot,
    createTask,
    updateTask,
    bulkUpdateTasks,
    indentTask,
    outdentTask,
    moveTaskOrder,
    reorderTask,
    applyProjectTasksBatch,
    duplicateTask,
    deleteTask,
    bulkDeleteTasks,
    addDependency,
    removeDependency,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    addManualTimeEntry,
    markActivityRead,
    markAllActivitiesRead,
    restoreFromBackup,
    loadShowcaseTemplate,
    resetDemoWorkspace,
    clearAllWorkspaceData,
  };

  return (
    <TimerClockProvider active={activeTimers.length > 0}>
      <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
    </TimerClockProvider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
