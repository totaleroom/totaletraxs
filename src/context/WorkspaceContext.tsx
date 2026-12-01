import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  clampNumber,
  clampString,
  db,
  googleProvider,
  handleFirestoreError,
  normalizeDateString,
  OperationType,
  sanitizeId,
} from '../lib/firebase';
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
  todayIsoDate,
  validateNewDependency,
} from '../lib/scheduler';
import { PortableWorkspaceBackup } from '../lib/importers';
import {
  DEFAULT_PRIMARY_PROJECT_TABS,
  DEFAULT_PROJECT_TAB_ORDER,
  normalizeProjectTabOrder,
} from '../lib/i18n';
import { DEFAULT_DISPLAY_OPTIONS, normalizeDisplayOptions } from '../components/ui/DisplayOptionsPopover';
import { TimerClockProvider } from './TimerClockContext';

const LOCAL_STORAGE_KEY = 'totale_traxs_local_v2';
const CHECKPOINTS_STORAGE_KEY = 'totale_traxs_checkpoints_v2';
const RECENT_PROJECTS_KEY = 'totale_traxs_recent_v2';

interface LocalSnapshot {
  projects: Project[];
  tasks: Task[];
  timeEntries: TimeEntry[];
  activityLogs: ActivityLog[];
  preferences: UserPreferences;
  savedAtIso?: string;
}

interface HistoryEntry {
  label: string;
  projects: Project[];
  tasks: Task[];
}

const DEFAULT_PREFS = (uid: string, name: string, email: string, photoURL: string): UserPreferences => ({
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
    raw?.displayName || 'Alex Rivera',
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
    peekMode:
      raw?.peekMode === 'modal' || raw?.peekMode === 'full' ? raw.peekMode : 'side',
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

function loadLocalSnapshot(): LocalSnapshot {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY) || localStorage.getItem('totale_traxs_local_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as LocalSnapshot;
      if (parsed && Array.isArray(parsed.projects) && parsed.projects.length > 0) {
        return {
          ...parsed,
          preferences: mergeWithDefaultPrefs(parsed.preferences),
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  const seeded = createSampleWorkspaceData('local_owner', 'Alex Rivera');
  return {
    ...seeded,
    preferences: DEFAULT_PREFS('local_owner', 'Alex Rivera', 'local@totaletraxs.app', ''),
    savedAtIso: new Date().toISOString(),
  };
}

function saveLocalSnapshot(data: LocalSnapshot): boolean {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({ ...data, savedAtIso: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

function loadCheckpoints(): VersionCheckpoint[] {
  try {
    const raw = localStorage.getItem(CHECKPOINTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function loadRecentIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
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
  user: User | null;
  authReady: boolean;
  isLoading: boolean;
  isCloudSynced: boolean;
  saveStatus: SaveStatus;
  lastSavedIso: string;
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
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  createProject: (project: Omit<Project, 'id' | 'ownerId'>, initialTasks?: Task[]) => Promise<Project>;
  duplicateProject: (projectId: string, newName?: string) => Promise<Project | null>;
  updateProject: (projectId: string, patch: Partial<Project>) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  saveBaselineSnapshot: (projectId: string, baselineName: string) => Promise<void>;
  createTask: (projectId: string, task: Omit<Task, 'id' | 'projectId' | 'ownerId'>) => Promise<Task>;
  updateTask: (
    projectId: string,
    taskId: string,
    patch: Partial<Task>,
    options?: { cascadeDependencies?: boolean; skipHistory?: boolean }
  ) => Promise<{ affectedCount: number; slippedDays: number }>;
  bulkUpdateTasks: (projectId: string, taskIds: string[], patch: Partial<Task>) => Promise<void>;
  indentTask: (projectId: string, taskId: string) => Promise<boolean>;
  outdentTask: (projectId: string, taskId: string) => Promise<boolean>;
  moveTaskOrder: (projectId: string, taskId: string, direction: 'up' | 'down') => Promise<boolean>;
  applyProjectTasksBatch: (projectId: string, nextProjectTasks: Task[], label: string) => Promise<void>;
  duplicateTask: (projectId: string, taskId: string) => Promise<Task | null>;
  deleteTask: (projectId: string, taskId: string) => Promise<void>;
  addDependency: (
    projectId: string,
    successorId: string,
    link: DependencyLink,
    autoSchedule?: boolean
  ) => Promise<{ ok: boolean; error?: string; affectedCount?: number }>;
  removeDependency: (projectId: string, successorId: string, predecessorId: string) => Promise<void>;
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
  resetDemoWorkspace: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialLocal = useMemo(() => loadLocalSnapshot(), []);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [lastSavedIso, setLastSavedIso] = useState<string>(
    () => initialLocal.savedAtIso || new Date().toISOString()
  );

  const [projects, setProjects] = useState<Project[]>(initialLocal.projects);
  const [tasks, setTasks] = useState<Task[]>(initialLocal.tasks);
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>(initialLocal.timeEntries);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(initialLocal.activityLogs);
  const [preferences, setPreferences] = useState<UserPreferences>(initialLocal.preferences);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);
  const [checkpoints, setCheckpoints] = useState<VersionCheckpoint[]>(() => loadCheckpoints());
  const [recentProjectIds, setRecentProjectIds] = useState<string[]>(() => loadRecentIds());

  const seededRef = useRef(false);
  const taskUnsubsRef = useRef<Map<string, () => void>>(new Map());
  const tasksByProjectRef = useRef<Map<string, Task[]>>(new Map());
  const lastCommittedRef = useRef<{ projects: Project[]; tasks: Task[] }>({
    projects: initialLocal.projects,
    tasks: initialLocal.tasks,
  });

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

  const pushUndoSnapshot = useCallback(
    (label: string) => {
      setUndoStack((prev) => [...prev.slice(-24), { label, projects, tasks }]);
      setRedoStack([]);
    },
    [projects, tasks]
  );

  const markProjectOpened = useCallback((projectId: string) => {
    setRecentProjectIds((prev) => {
      const next = [projectId, ...prev.filter((id) => id !== projectId)].slice(0, 10);
      try {
        localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Persist checkpoints
  useEffect(() => {
    try {
      localStorage.setItem(CHECKPOINTS_STORAGE_KEY, JSON.stringify(checkpoints.slice(0, 30)));
    } catch {
      // ignore
    }
  }, [checkpoints]);

  // Live active timers slice (ticking isolated in TimerClockProvider)
  const activeTimers = useMemo(() => timeEntries.filter((e) => e.isRunning), [timeEntries]);

  // Plane Light / Dark / System Theme Engine
  useEffect(() => {
    const mode = preferences.themeMode || 'light';
    const root = document.documentElement;
    const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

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

  // Autosave local snapshot (debounced crash recovery + local mode persistence)
  useEffect(() => {
    if (!authReady || user) return undefined;
    const timer = window.setTimeout(() => {
      const ok = saveLocalSnapshot({ projects, tasks, timeEntries, activityLogs, preferences });
      setSaveStatus(ok ? (navigator.onLine ? 'saved' : 'offline') : 'failed');
      if (ok) setLastSavedIso(new Date().toISOString());
    }, 150);
    return () => window.clearTimeout(timer);
  }, [authReady, user, projects, tasks, timeEntries, activityLogs, preferences]);

  // Blueprint payload builders (strictly matches V2 firestore.rules)
  const buildProjectDoc = (p: Project, ownerId: string, isCreate: boolean) => ({
    id: sanitizeId(p.id, 'proj'),
    ownerId: sanitizeId(ownerId, 'user'),
    workspaceName: clampString(p.workspaceName || 'Main Workspace', 80),
    category: clampString(p.category || 'General', 60),
    name: clampString(p.name || 'Untitled Project', 160),
    description: clampString(p.description, 2000),
    coverUrl: clampString(p.coverUrl, 500),
    ownerName: clampString(p.ownerName || 'Owner', 120),
    teamMembers: (p.teamMembers || []).slice(0, 30).map((m) => clampString(m, 80)),
    status: p.status,
    priority: p.priority,
    startDate: normalizeDateString(p.startDate, todayIsoDate()),
    targetEndDate: normalizeDateString(p.targetEndDate, todayIsoDate()),
    baselineEndDate: normalizeDateString(p.baselineEndDate || p.targetEndDate, todayIsoDate()),
    statusDate: p.statusDate ? normalizeDateString(p.statusDate, todayIsoDate()) : todayIsoDate(),
    defaultDurationUnit: p.defaultDurationUnit || 'days',
    progressRollupMode: p.progressRollupMode || 'weighted',
    manualProgress: clampNumber(p.manualProgress ?? 0, 0, 100),
    notes: clampString(p.notes, 5000),
    attachments: (p.attachments || []).slice(0, 20),
    calendar: p.calendar || {
      id: 'cal_standard',
      name: 'Standard (Mon–Fri, 8h/day)',
      workingDays: [1, 2, 3, 4, 5],
      hoursPerDay: 8,
      holidays: [],
    },
    resources: (p.resources || []).slice(0, 60),
    assignments: (p.assignments || []).slice(0, 200),
    baselines: (p.baselines || []).slice(0, 10),
    activeBaselineId: clampString(p.activeBaselineId || '', 128),
    hiddenResourceColumns: (p.hiddenResourceColumns || []).slice(0, 20).map((c) => clampString(c, 40)),
    customResourceColumns: (p.customResourceColumns || []).slice(0, 20),
    customResourceTypes: (p.customResourceTypes || []).slice(0, 30).map((t) => clampString(t, 40)),
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  });

  const buildTaskDoc = (t: Task, projectId: string, ownerId: string, isCreate: boolean) => ({
    id: sanitizeId(t.id, 'task'),
    uid: clampNumber(t.uid ?? 0, 0, 1000000),
    projectId: sanitizeId(projectId, 'proj'),
    ownerId: sanitizeId(ownerId, 'user'),
    parentId: clampString(t.parentId, 128),
    wbsCode: clampString(t.wbsCode || '1', 32),
    outlineLevel: clampNumber(t.outlineLevel ?? 1, 1, 20),
    orderIndex: clampNumber(t.orderIndex ?? 0, 0, 100000),
    level: t.level || 'activity',
    name: clampString(t.name || 'Untitled Activity', 200),
    description: clampString(t.description, 3000),
    schedulingMode: t.schedulingMode || 'auto',
    startDate: normalizeDateString(t.startDate, todayIsoDate()),
    endDate: normalizeDateString(t.endDate, todayIsoDate()),
    actualStartDate: t.actualStartDate ? normalizeDateString(t.actualStartDate, '') : '',
    actualFinishDate: t.actualFinishDate ? normalizeDateString(t.actualFinishDate, '') : '',
    baselineStartDate: normalizeDateString(t.baselineStartDate || t.startDate, todayIsoDate()),
    baselineEndDate: normalizeDateString(t.baselineEndDate || t.endDate, todayIsoDate()),
    durationDays: clampNumber(t.durationDays ?? 1, 0, 3650),
    durationUnit: t.durationUnit || 'days',
    constraintType: t.constraintType || 'ASAP',
    constraintDate: t.constraintDate ? normalizeDateString(t.constraintDate, '') : '',
    deadline: t.deadline ? normalizeDateString(t.deadline, '') : '',
    assigneeName: clampString(t.assigneeName || 'Unassigned', 120),
    resourceIds: (t.resourceIds || []).slice(0, 20),
    status: t.status || 'not_started',
    priority: t.priority || 'medium',
    progress: clampNumber(Math.round(t.progress ?? 0), 0, 100),
    isMilestone: Boolean(t.isMilestone),
    dependencies: (t.dependencies || []).slice(0, 25),
    estimatedHours: clampNumber(t.estimatedHours ?? 0, 0, 100000),
    actualHours: clampNumber(t.actualHours ?? 0, 0, 100000),
    remainingHours: clampNumber(t.remainingHours ?? Math.max(0, (t.estimatedHours ?? 0) - (t.actualHours ?? 0)), 0, 100000),
    checklist: (t.checklist || []).slice(0, 50),
    comments: (t.comments || []).slice(0, 100),
    attachments: (t.attachments || []).slice(0, 20),
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  });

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

      if (!user) {
        setActivityLogs((prev) => [entry, ...prev].slice(0, 150));
        return;
      }

      try {
        await setDoc(doc(db, 'activityLogs', id), {
          id,
          ownerId: uid,
          projectId: clampString(projectId, 128),
          taskId: clampString(taskId, 128),
          actorName: clampString(actorName, 120),
          actionType,
          summary: clampString(summary, 400),
          isRead: false,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `activityLogs/${id}`);
      }
    },
    [user, preferences.displayName]
  );

  // Sync a full project's task array cleanly to state & Firestore
  const persistProjectTasksSnapshot = useCallback(
    async (projectId: string, nextProjectTasks: Task[]) => {
      setSaveStatus('saving');
      if (!user) {
        setTasks((prev) => [...prev.filter((t) => t.projectId !== projectId), ...nextProjectTasks]);
        setSaveStatus(navigator.onLine ? 'saved' : 'offline');
        setLastSavedIso(new Date().toISOString());
        return;
      }
      try {
        const existingIds = new Set(
          tasks.filter((t) => t.projectId === projectId).map((t) => t.id)
        );
        const nextIds = new Set(nextProjectTasks.map((t) => t.id));
        const batch = writeBatch(db);
        for (const oldId of existingIds) {
          if (!nextIds.has(oldId)) {
            batch.delete(doc(db, 'projects', projectId, 'tasks', oldId));
          }
        }
        for (const t of nextProjectTasks) {
          if (existingIds.has(t.id)) {
            const payload = buildTaskDoc(t, projectId, user.uid, false);
            const { id: _id, projectId: _pid, ownerId: _oid, ...mutable } = payload;
            batch.update(doc(db, 'projects', projectId, 'tasks', t.id), mutable);
          } else {
            batch.set(
              doc(db, 'projects', projectId, 'tasks', t.id),
              buildTaskDoc(t, projectId, user.uid, true)
            );
          }
        }
        await batch.commit();
        setSaveStatus('saved');
        setLastSavedIso(new Date().toISOString());
      } catch (err) {
        setSaveStatus('failed');
        handleFirestoreError(err, OperationType.WRITE, `projects/${projectId}/tasks`);
      }
    },
    [user, tasks]
  );

  // Seed initial sample workspace to Firestore on first authenticated login when empty
  const seedCloudWorkspaceIfEmpty = useCallback(async (firebaseUser: User) => {
    if (seededRef.current) return;
    const uid = firebaseUser.uid;
    const userDocRef = doc(db, 'users', uid);

    try {
      const userSnap = await getDoc(userDocRef);
      if (!userSnap.exists()) {
        const defaultPref = DEFAULT_PREFS(
          uid,
          firebaseUser.displayName || 'Workspace Owner',
          firebaseUser.email || '',
          firebaseUser.photoURL || ''
        );
        await setDoc(userDocRef, {
          ...defaultPref,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const projQuery = query(collection(db, 'projects'), where('ownerId', '==', uid));
      const existingProjs = await getDocs(projQuery);
      if (existingProjs.empty) {
        seededRef.current = true;
        const sample = createSampleWorkspaceData(uid, firebaseUser.displayName || 'Workspace Owner');
        const projBatch = writeBatch(db);
        for (const p of sample.projects) {
          projBatch.set(doc(db, 'projects', p.id), buildProjectDoc(p, uid, true));
        }
        await projBatch.commit();

        const childBatch = writeBatch(db);
        for (const t of sample.tasks) {
          childBatch.set(
            doc(db, 'projects', t.projectId, 'tasks', t.id),
            buildTaskDoc(t, t.projectId, uid, true)
          );
        }
        for (const te of sample.timeEntries) {
          childBatch.set(doc(db, 'timeEntries', te.id), {
            id: te.id,
            ownerId: uid,
            projectId: te.projectId,
            taskId: te.taskId,
            projectName: clampString(te.projectName, 160),
            taskName: clampString(te.taskName, 200),
            startTimeIso: te.startTimeIso,
            endTimeIso: te.endTimeIso,
            durationSeconds: te.durationSeconds,
            isRunning: te.isRunning,
            note: clampString(te.note, 500),
            entryType: te.entryType,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const a of sample.activityLogs) {
          childBatch.set(doc(db, 'activityLogs', a.id), {
            id: a.id,
            ownerId: uid,
            projectId: a.projectId,
            taskId: a.taskId,
            actorName: clampString(a.actorName, 120),
            actionType: a.actionType,
            summary: clampString(a.summary, 400),
            isRead: a.isRead,
            createdAt: serverTimestamp(),
          });
        }
        await childBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'projects');
    }
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        seededRef.current = false;
        const local = loadLocalSnapshot();
        setProjects(local.projects);
        setTasks(local.tasks);
        setTimeEntries(local.timeEntries);
        setActivityLogs(local.activityLogs);
        setPreferences(local.preferences);
        lastCommittedRef.current = { projects: local.projects, tasks: local.tasks };
        setIsLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // Real-time Firestore listeners
  useEffect(() => {
    if (!authReady || !user) return undefined;
    const uid = user.uid;

    let cancelled = false;
    seedCloudWorkspaceIfEmpty(user).finally(() => {
      if (!cancelled) setIsLoading(false);
    });

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setPreferences(
            mergeWithDefaultPrefs({
              uid,
              displayName: d.displayName || user.displayName || 'Workspace Owner',
              email: d.email || user.email || '',
              photoURL: d.photoURL || user.photoURL || '',
              allowConcurrentTimers: Boolean(d.allowConcurrentTimers),
              progressRollupMode: d.progressRollupMode || 'weighted',
              workingDays: Array.isArray(d.workingDays) ? d.workingDays : [1, 2, 3, 4, 5],
              notificationPrefs: {
                deadlineReminders: d.notificationPrefs?.deadlineReminders ?? true,
                overdueAlerts: d.notificationPrefs?.overdueAlerts ?? true,
                milestoneAlerts: d.notificationPrefs?.milestoneAlerts ?? true,
                dependencyBlockedAlerts: d.notificationPrefs?.dependencyBlockedAlerts ?? true,
                timerCompletionAlerts: d.notificationPrefs?.timerCompletionAlerts ?? true,
              },
              language: d.language === 'id' ? 'id' : 'en',
              themeMode: d.themeMode,
              peekMode: d.peekMode,
              displayOptions: d.displayOptions,
              pinnedProjectTabs: d.pinnedProjectTabs,
              sidebarCollapsed: Boolean(d.sidebarCollapsed),
              projectTabOrder: d.projectTabOrder,
              ganttThemeId: d.ganttThemeId,
              ganttCustomColors: d.ganttCustomColors,
              showTooltips: d.showTooltips,
              touchMode: d.touchMode,
              calendarDefaultView: d.calendarDefaultView,
              calendarSnapMinutes: d.calendarSnapMinutes,
              defaultHiddenResourceColumns: d.defaultHiddenResourceColumns,
              defaultCustomResourceTypes: d.defaultCustomResourceTypes,
              defaultCustomResourceColumns: d.defaultCustomResourceColumns,
            })
          );
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const projQuery = query(collection(db, 'projects'), where('ownerId', '==', uid));
    const unsubProjects = onSnapshot(
      projQuery,
      (snap) => {
        const list: Project[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: d.ownerId,
            workspaceName: d.workspaceName,
            category: d.category,
            name: d.name,
            description: d.description,
            coverUrl: d.coverUrl,
            ownerName: d.ownerName,
            teamMembers: d.teamMembers || [],
            status: d.status,
            priority: d.priority,
            startDate: d.startDate,
            targetEndDate: d.targetEndDate,
            baselineEndDate: d.baselineEndDate,
            statusDate: d.statusDate,
            defaultDurationUnit: d.defaultDurationUnit || 'days',
            progressRollupMode: d.progressRollupMode || 'weighted',
            manualProgress: d.manualProgress ?? 0,
            notes: d.notes || '',
            attachments: d.attachments || [],
            calendar: d.calendar,
            resources: d.resources || [],
            assignments: d.assignments || [],
            baselines: d.baselines || [],
            activeBaselineId: d.activeBaselineId || '',
            hiddenResourceColumns: Array.isArray(d.hiddenResourceColumns) ? d.hiddenResourceColumns : [],
            customResourceColumns: Array.isArray(d.customResourceColumns) ? d.customResourceColumns : [],
            customResourceTypes: Array.isArray(d.customResourceTypes) ? d.customResourceTypes : [],
          };
        });
        setProjects(list);
        setIsLoading(false);

        const currentIds = new Set(list.map((p) => p.id));
        for (const [pId, unsubFn] of taskUnsubsRef.current.entries()) {
          if (!currentIds.has(pId)) {
            unsubFn();
            taskUnsubsRef.current.delete(pId);
            tasksByProjectRef.current.delete(pId);
          }
        }

        for (const p of list) {
          if (!taskUnsubsRef.current.has(p.id)) {
            const tQuery = query(
              collection(db, 'projects', p.id, 'tasks'),
              where('ownerId', '==', uid)
            );
            const unsubTasks = onSnapshot(
              tQuery,
              (tSnap) => {
                const projTasks: Task[] = tSnap.docs.map((td) => {
                  const d = td.data();
                  return {
                    id: td.id,
                    uid: d.uid,
                    projectId: d.projectId,
                    ownerId: d.ownerId,
                    parentId: d.parentId || '',
                    wbsCode: d.wbsCode || '1',
                    outlineLevel: d.outlineLevel,
                    orderIndex: d.orderIndex ?? 0,
                    level: d.level || 'activity',
                    name: d.name,
                    description: d.description || '',
                    schedulingMode: d.schedulingMode || 'auto',
                    startDate: d.startDate,
                    endDate: d.endDate,
                    actualStartDate: d.actualStartDate || '',
                    actualFinishDate: d.actualFinishDate || '',
                    baselineStartDate: d.baselineStartDate || d.startDate,
                    baselineEndDate: d.baselineEndDate || d.endDate,
                    durationDays: d.durationDays ?? 1,
                    durationUnit: d.durationUnit || 'days',
                    constraintType: d.constraintType || 'ASAP',
                    constraintDate: d.constraintDate || '',
                    deadline: d.deadline || '',
                    assigneeName: d.assigneeName || 'Unassigned',
                    resourceIds: d.resourceIds || [],
                    status: d.status || 'not_started',
                    priority: d.priority || 'medium',
                    progress: d.progress ?? 0,
                    isMilestone: Boolean(d.isMilestone),
                    dependencies: d.dependencies || [],
                    estimatedHours: d.estimatedHours ?? 0,
                    actualHours: d.actualHours ?? 0,
                    remainingHours: d.remainingHours,
                    checklist: d.checklist || [],
                    comments: d.comments || [],
                    attachments: d.attachments || [],
                  };
                });
                tasksByProjectRef.current.set(p.id, projTasks);
                const merged: Task[] = [];
                for (const arr of tasksByProjectRef.current.values()) merged.push(...arr);
                setTasks(merged);
              },
              (err) => handleFirestoreError(err, OperationType.LIST, `projects/${p.id}/tasks`)
            );
            taskUnsubsRef.current.set(p.id, unsubTasks);
          }
        }
        if (list.length === 0) setTasks([]);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'projects')
    );

    const timeQuery = query(collection(db, 'timeEntries'), where('ownerId', '==', uid));
    const unsubTime = onSnapshot(
      timeQuery,
      (snap) => {
        const list: TimeEntry[] = snap.docs
          .map((dSnap) => {
            const d = dSnap.data();
            return {
              id: dSnap.id,
              ownerId: d.ownerId,
              projectId: d.projectId,
              taskId: d.taskId,
              projectName: d.projectName,
              taskName: d.taskName,
              startTimeIso: d.startTimeIso,
              endTimeIso: d.endTimeIso || '',
              durationSeconds: d.durationSeconds ?? 0,
              isRunning: Boolean(d.isRunning),
              note: d.note || '',
              entryType: d.entryType || 'timer',
            };
          })
          .sort((a, b) => b.startTimeIso.localeCompare(a.startTimeIso));
        setTimeEntries(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'timeEntries')
    );

    const actQuery = query(collection(db, 'activityLogs'), where('ownerId', '==', uid));
    const unsubAct = onSnapshot(
      actQuery,
      (snap) => {
        const list: ActivityLog[] = snap.docs
          .map((dSnap) => {
            const d = dSnap.data();
            const createdIso =
              d.createdAt && typeof d.createdAt.toDate === 'function'
                ? d.createdAt.toDate().toISOString()
                : new Date().toISOString();
            return {
              id: dSnap.id,
              ownerId: d.ownerId,
              projectId: d.projectId || '',
              taskId: d.taskId || '',
              actorName: d.actorName || 'User',
              actionType: d.actionType || 'task',
              summary: d.summary || '',
              isRead: Boolean(d.isRead),
              createdAtIso: createdIso,
            };
          })
          .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
        setActivityLogs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'activityLogs')
    );

    return () => {
      cancelled = true;
      unsubUser();
      unsubProjects();
      unsubTime();
      unsubAct();
      for (const fn of taskUnsubsRef.current.values()) fn();
      taskUnsubsRef.current.clear();
      tasksByProjectRef.current.clear();
    };
  }, [authReady, user, seedCloudWorkspaceIfEmpty]);

  // Real-time Calendar-Aware CPM across every project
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
    if (user) {
      for (const p of prevEntry.projects) {
        const pTasks = prevEntry.tasks.filter((t) => t.projectId === p.id);
        await persistProjectTasksSnapshot(p.id, pTasks);
      }
    }
    pushToast('Undone', `Reverted: ${prevEntry.label}`);
  }, [undoStack, projects, tasks, user, persistProjectTasksSnapshot, pushToast]);

  const redo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const nextEntry = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u.slice(-24), { label: nextEntry.label, projects, tasks }]);
    setRedoStack((r) => r.slice(0, -1));
    setProjects(nextEntry.projects);
    setTasks(nextEntry.tasks);
    if (user) {
      for (const p of nextEntry.projects) {
        const pTasks = nextEntry.tasks.filter((t) => t.projectId === p.id);
        await persistProjectTasksSnapshot(p.id, pTasks);
      }
    }
    pushToast('Redone', `Re-applied: ${nextEntry.label}`);
  }, [redoStack, projects, tasks, user, persistProjectTasksSnapshot, pushToast]);

  const manualSaveNow = useCallback(async () => {
    setSaveStatus('saving');
    const ok = saveLocalSnapshot({ projects, tasks, timeEntries, activityLogs, preferences });
    lastCommittedRef.current = { projects, tasks };
    setSaveStatus(ok ? (navigator.onLine ? 'saved' : 'offline') : 'failed');
    setLastSavedIso(new Date().toISOString());
    pushToast(
      'Workspace saved',
      user ? 'Synced to Cloud Firestore & local recovery store.' : 'Saved to local workspace store.',
      'accent'
    );
  }, [projects, tasks, timeEntries, activityLogs, preferences, user, pushToast]);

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
      setProjects((prev) =>
        prev.map((p) => (p.id === cp.projectId ? cp.projectSnapshot : p))
      );
      await persistProjectTasksSnapshot(cp.projectId, cp.tasksSnapshot);
      pushToast('Version restored', `Restored "${cp.label}".`, 'accent');
    },
    [checkpoints, pushUndoSnapshot, persistProjectTasksSnapshot, pushToast]
  );

  // === Auth & Preferences ===

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      pushToast('Signed in with Google', 'Your workspace is syncing to Cloud Firestore.', 'accent');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete sign-in.';
      pushToast('Sign-in cancelled or blocked', msg, 'warning');
    }
  }, [pushToast]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    pushToast('Signed out', 'Switched back to local browser workspace.');
  }, [pushToast]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const next: UserPreferences = {
        ...preferences,
        ...patch,
        notificationPrefs: {
          ...preferences.notificationPrefs,
          ...patch.notificationPrefs,
        },
      };
      setPreferences(next);
      if (!user) return;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: clampString(next.displayName, 120),
          email: clampString(next.email, 200),
          photoURL: clampString(next.photoURL, 500),
          allowConcurrentTimers: next.allowConcurrentTimers,
          progressRollupMode: next.progressRollupMode,
          workingDays: next.workingDays.slice(0, 7),
          notificationPrefs: next.notificationPrefs,
          language: next.language || 'en',
          themeMode: next.themeMode || 'light',
          peekMode: next.peekMode || 'side',
          displayOptions: normalizeDisplayOptions(next.displayOptions),
          pinnedProjectTabs: (next.pinnedProjectTabs || DEFAULT_PRIMARY_PROJECT_TABS).slice(0, 10),
          sidebarCollapsed: Boolean(next.sidebarCollapsed),
          projectTabOrder: normalizeProjectTabOrder(next.projectTabOrder),
          ganttThemeId: clampString(next.ganttThemeId || 'astryx_ink', 40),
          ...(next.ganttCustomColors ? { ganttCustomColors: next.ganttCustomColors } : {}),
          showTooltips: next.showTooltips !== false,
          touchMode: next.touchMode || 'auto',
          calendarDefaultView: next.calendarDefaultView || 'week',
          calendarSnapMinutes: next.calendarSnapMinutes || 30,
          defaultHiddenResourceColumns: (next.defaultHiddenResourceColumns || []).slice(0, 20),
          defaultCustomResourceTypes: (next.defaultCustomResourceTypes || []).slice(0, 30),
          defaultCustomResourceColumns: (next.defaultCustomResourceColumns || []).slice(0, 20),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [preferences, user]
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

      // Remap baseline taskIds if present
      if (project.baselines && project.baselines.length > 0) {
        project.baselines = project.baselines.map((b) => ({
          ...b,
          tasks: b.tasks.map((bt) => ({ ...bt, taskId: idRemap.get(bt.taskId) || bt.taskId })),
        }));
      }

      if (!user) {
        setProjects((prev) => [project, ...prev]);
        if (finalTasks.length > 0) setTasks((prev) => [...prev, ...finalTasks]);
        await logActivity(
          finalTasks.length > 0 ? 'import' : 'project',
          `Created project "${project.name}"${finalTasks.length > 0 ? ` with ${finalTasks.length} scheduled activities` : ''}.`,
          project.id
        );
        return project;
      }

      try {
        setSaveStatus('saving');
        await setDoc(doc(db, 'projects', id), buildProjectDoc(project, uid, true));
        for (let i = 0; i < finalTasks.length; i += 400) {
          const batch = writeBatch(db);
          for (const t of finalTasks.slice(i, i + 400)) {
            batch.set(doc(db, 'projects', id, 'tasks', t.id), buildTaskDoc(t, id, uid, true));
          }
          await batch.commit();
        }
        setSaveStatus('saved');
        setLastSavedIso(new Date().toISOString());
        await logActivity(
          finalTasks.length > 0 ? 'import' : 'project',
          `Created project "${project.name}"${finalTasks.length > 0 ? ` with ${finalTasks.length} activities` : ''}.`,
          id
        );
        return project;
      } catch (err) {
        setSaveStatus('failed');
        handleFirestoreError(err, OperationType.CREATE, `projects/${id}`);
      }
    },
    [user, logActivity]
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
      const existing = projects.find((p) => p.id === projectId);
      if (!existing) return;
      const merged: Project = { ...existing, ...patch };

      if (!user) {
        setProjects((prev) => prev.map((p) => (p.id === projectId ? merged : p)));
        return;
      }

      try {
        setSaveStatus('saving');
        if (existing.status === 'archived' && patch.status && patch.status !== 'archived') {
          await updateDoc(doc(db, 'projects', projectId), {
            status: patch.status,
            updatedAt: serverTimestamp(),
          });
          setSaveStatus('saved');
          return;
        }
        const docPayload = buildProjectDoc(merged, user.uid, false);
        const { id: _id, ownerId: _ownerId, ...mutableFields } = docPayload;
        await updateDoc(doc(db, 'projects', projectId), mutableFields);
        setSaveStatus('saved');
        setLastSavedIso(new Date().toISOString());
      } catch (err) {
        setSaveStatus('failed');
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
      }
    },
    [projects, user]
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      if (!user) {
        setProjects((prev) => prev.filter((p) => p.id !== projectId));
        setTasks((prev) => prev.filter((t) => t.projectId !== projectId));
        setTimeEntries((prev) => prev.filter((e) => e.projectId !== projectId));
        if (target) pushToast('Project deleted', `"${target.name}" was removed.`);
        return;
      }

      try {
        const projTasks = tasks.filter((t) => t.projectId === projectId);
        for (let i = 0; i < projTasks.length; i += 400) {
          const batch = writeBatch(db);
          for (const t of projTasks.slice(i, i + 400)) {
            batch.delete(doc(db, 'projects', projectId, 'tasks', t.id));
          }
          await batch.commit();
        }
        await deleteDoc(doc(db, 'projects', projectId));
        if (target) pushToast('Project deleted', `"${target.name}" was permanently deleted.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
      }
    },
    [projects, tasks, user, pushToast]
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
        projectEndDate: projTasks.reduce((m, t) => (t.endDate > m ? t.endDate : m), proj.targetEndDate),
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
      pushToast('Baseline saved', `Captured "${snapshot.name}" across ${projTasks.length} activities.`, 'accent');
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

      if (!user) {
        setTasks((prev) => [...prev, task]);
        await logActivity('task', `Added "${task.name}" (${task.wbsCode}).`, projectId, id);
        return task;
      }

      try {
        setSaveStatus('saving');
        await setDoc(doc(db, 'projects', projectId, 'tasks', id), buildTaskDoc(task, projectId, uid, true));
        setSaveStatus('saved');
        setLastSavedIso(new Date().toISOString());
        await logActivity('task', `Added "${task.name}" (${task.wbsCode}).`, projectId, id);
        return task;
      } catch (err) {
        setSaveStatus('failed');
        handleFirestoreError(err, OperationType.CREATE, `projects/${projectId}/tasks/${id}`);
      }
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
      } else if (patch.progress === 100 && patch.status === undefined && existing.status !== 'completed') {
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

      if (!user) {
        const byId = new Map(tasksToPersist.map((t) => [t.id, t]));
        setTasks((prev) => prev.map((t) => byId.get(t.id) || t));
        if (affectedCount > 0) {
          pushToast(
            `Rescheduled ${affectedCount} dependent ${affectedCount === 1 ? 'activity' : 'activities'}`,
            slippedDays > 0
              ? `Project completion shifted by +${slippedDays}d.`
              : 'Dependent dates stayed within target completion.',
            slippedDays > 0 ? 'warning' : 'accent',
            { label: 'Undo', onAction: () => { undo(); } }
          );
          await logActivity(
            'schedule',
            `Schedule shift on "${updatedPrimary.name}" cascaded to ${affectedCount} dependent activities.`,
            projectId,
            taskId
          );
        }
        return { affectedCount, slippedDays };
      }

      try {
        setSaveStatus('saving');
        if (existing.status === 'archived' && patch.status && patch.status !== 'archived') {
          await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
            status: patch.status,
            updatedAt: serverTimestamp(),
          });
          setSaveStatus('saved');
          return { affectedCount: 0, slippedDays: 0 };
        }

        const batch = writeBatch(db);
        for (const t of tasksToPersist) {
          const payload = buildTaskDoc(t, projectId, user.uid, false);
          const { id: _id, projectId: _pid, ownerId: _oid, ...mutable } = payload;
          batch.update(doc(db, 'projects', projectId, 'tasks', t.id), mutable);
        }
        await batch.commit();
        setSaveStatus('saved');
        setLastSavedIso(new Date().toISOString());

        if (affectedCount > 0) {
          pushToast(
            `Rescheduled ${affectedCount} dependent ${affectedCount === 1 ? 'activity' : 'activities'}`,
            slippedDays > 0 ? `Project completion shifted by +${slippedDays}d.` : 'Dependent schedule updated.',
            slippedDays > 0 ? 'warning' : 'accent',
            { label: 'Undo', onAction: () => { undo(); } }
          );
          await logActivity(
            'schedule',
            `Schedule shift on "${updatedPrimary.name}" cascaded to ${affectedCount} dependent activities.`,
            projectId,
            taskId
          );
        }
        return { affectedCount, slippedDays };
      } catch (err) {
        setSaveStatus('failed');
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [tasks, projects, user, pushUndoSnapshot, pushToast, logActivity, undo]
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

  const applyProjectTasksBatch = useCallback(
    async (projectId: string, nextProjectTasks: Task[], label: string) => {
      pushUndoSnapshot(label);
      const renumbered = recalculateWbsAndOrder(nextProjectTasks);
      await persistProjectTasksSnapshot(projectId, renumbered);
      await logActivity('assistant', label, projectId);
      pushToast('Schedule updated', label, 'accent', { label: 'Undo', onAction: () => { undo(); } });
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
      await updateTask(projectId, successorId, { dependencies: nextDeps }, { cascadeDependencies: false });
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
      if (!user) {
        setTimeEntries((prev) =>
          prev.map((e) => (e.id === entryId ? { ...e, isRunning: false, endTimeIso: nowIso, durationSeconds: totalSec } : e))
        );
        return;
      }
      try {
        await updateDoc(doc(db, 'timeEntries', entryId), {
          isRunning: false,
          endTimeIso: nowIso,
          durationSeconds: totalSec,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `timeEntries/${entryId}`);
      }
    },
    [timeEntries, user]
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

      if (!user) {
        setTimeEntries((prev) => [entry, ...prev]);
        pushToast('Timer started', `${task.name}`);
        return;
      }

      try {
        await setDoc(doc(db, 'timeEntries', id), {
          ...entry,
          projectName: clampString(entry.projectName, 160),
          taskName: clampString(entry.taskName, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast('Timer started', `${task.name}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `timeEntries/${id}`);
      }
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

      if (!user) {
        setTimeEntries((prev) =>
          prev.map((e) =>
            e.id === entryId ? { ...e, isRunning: false, endTimeIso: nowIso, durationSeconds: totalSec, note: note || e.note } : e
          )
        );
      } else {
        try {
          await updateDoc(doc(db, 'timeEntries', entryId), {
            isRunning: false,
            endTimeIso: nowIso,
            durationSeconds: totalSec,
            note: clampString(note || entry.note, 500),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `timeEntries/${entryId}`);
        }
      }

      const task = tasks.find((t) => t.id === entry.taskId && t.projectId === entry.projectId);
      if (task && addedHours > 0) {
        await updateTask(
          entry.projectId,
          entry.taskId,
          { actualHours: Math.round((task.actualHours + addedHours) * 100) / 100 },
          { cascadeDependencies: false, skipHistory: true }
        );
      }
      await logActivity('timer', `Logged ${addedHours.toFixed(2)}h on "${entry.taskName}".`, entry.projectId, entry.taskId);
      pushToast('Time logged', `Added ${addedHours.toFixed(2)}h to "${entry.taskName}".`, 'accent');
    },
    [timeEntries, tasks, user, updateTask, logActivity, pushToast]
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

      if (!user) {
        setTimeEntries((prev) => [entry, ...prev]);
      } else {
        try {
          await setDoc(doc(db, 'timeEntries', id), {
            ...entry,
            projectName: clampString(entry.projectName, 160),
            taskName: clampString(entry.taskName, 200),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `timeEntries/${id}`);
        }
      }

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

  const markActivityRead = useCallback(
    async (logId: string) => {
      if (!user) {
        setActivityLogs((prev) => prev.map((a) => (a.id === logId ? { ...a, isRead: true } : a)));
        return;
      }
      try {
        await updateDoc(doc(db, 'activityLogs', logId), { isRead: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `activityLogs/${logId}`);
      }
    },
    [user]
  );

  const markAllActivitiesRead = useCallback(async () => {
    const unread = activityLogs.filter((a) => !a.isRead);
    if (unread.length === 0) return;
    if (!user) {
      setActivityLogs((prev) => prev.map((a) => ({ ...a, isRead: true })));
      return;
    }
    try {
      const batch = writeBatch(db);
      for (const a of unread.slice(0, 400)) {
        batch.update(doc(db, 'activityLogs', a.id), { isRead: true });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'activityLogs');
    }
  }, [activityLogs, user]);

  const restoreFromBackup = useCallback(
    async (backup: PortableWorkspaceBackup) => {
      if (!backup || !Array.isArray(backup.projects)) return;
      for (const p of backup.projects) {
        const pTasks = (backup.tasks || []).filter((t) => t.projectId === p.id);
        const { id: _id, ownerId: _oid, ...rest } = p;
        await createProject(rest, pTasks);
      }
      pushToast('Backup restored', `Imported ${backup.projects.length} project(s) from backup.`, 'accent');
    },
    [createProject, pushToast]
  );

  const resetDemoWorkspace = useCallback(async () => {
    const uid = user?.uid || 'local_owner';
    const sample = createSampleWorkspaceData(uid, user?.displayName || preferences.displayName || 'Alex Rivera');
    if (!user) {
      setProjects(sample.projects);
      setTasks(sample.tasks);
      setTimeEntries(sample.timeEntries);
      setActivityLogs(sample.activityLogs);
      pushToast('Workspace reset', 'Restored fresh V2 sample schedules including P.NONA template.');
      return;
    }
    for (const p of sample.projects) {
      const pTasks = sample.tasks.filter((t) => t.projectId === p.id);
      const { id: _id, ownerId: _oid, ...rest } = p;
      await createProject(rest, pTasks);
    }
    pushToast('Sample projects added', 'Added fresh sample projects to your cloud workspace.');
  }, [user, preferences.displayName, createProject, pushToast]);

  const value: WorkspaceContextValue = {
    user,
    authReady,
    isLoading,
    isCloudSynced: Boolean(user),
    saveStatus,
    lastSavedIso,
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
    markProjectOpened,
    undo,
    redo,
    manualSaveNow,
    revertToLastSaved,
    saveCheckpoint,
    restoreCheckpoint,
    dismissToast,
    pushToast,
    signInWithGoogle,
    signOutUser,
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
    applyProjectTasksBatch,
    duplicateTask,
    deleteTask,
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
    resetDemoWorkspace,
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
