import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  Copy,
  FolderKanban,
  GanttChartSquare,
  HardDrive,
  Kanban,
  LayoutGrid,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MainSection, ProjectViewMode, Task } from './types/project';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { VisualStudioProvider } from './context/VisualStudioContext';
import {
  AsciiSkeleton,
  ErrorBoundary,
  PWAInstallButton,
} from './components/ui/EditorialPrimitives';
import { useOnlineGate } from './hooks/useOnlineGate';
import { WelcomePortalPage } from './components/WelcomePortalPage';
import { OfflineLockScreen } from './components/OfflineLockScreen';
import { MobileGenieSheet } from './components/ui/MobileGenieSheet';
import { Tooltip } from './components/ui/Tooltip';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from './components/ui/ProductivityContextMenu';
import { translate } from './lib/i18n';
import { ActiveTimerBar } from './components/ActiveTimerBar';
import { FileMenuBar } from './components/FileMenuBar';
import { TaskInspectorDrawer } from './components/TaskInspectorDrawer';
import { LiquidGlassFab } from './components/ui/LiquidGlassFab';
import { TotaleTraxsLogo, TotaleTraxsMark } from './components/ui/TotaleTraxsLogo';
import { MarqueeText } from './components/ui/MarqueeText';
import { LiquidDitherNavHighlight } from './components/ui/LiquidDitherNavHighlight';

// Route-level code splitting for faster initial paint & smaller core bundle
const OverviewPage = lazy(() =>
  import('./components/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const ProjectsView = lazy(() =>
  import('./components/ProjectsView').then((m) => ({ default: m.ProjectsView }))
);
const CalendarPage = lazy(() =>
  import('./components/CalendarPage').then((m) => ({ default: m.CalendarPage }))
);
const ActivityInboxPage = lazy(() =>
  import('./components/ActivityInboxPage').then((m) => ({ default: m.ActivityInboxPage }))
);
const SettingsPage = lazy(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ImportWizardModal = lazy(() =>
  import('./components/ImportWizardModal').then((m) => ({ default: m.ImportWizardModal }))
);
const AssistantDrawer = lazy(() =>
  import('./components/AssistantDrawer').then((m) => ({ default: m.AssistantDrawer }))
);
const AdminPanelPage = lazy(() =>
  import('./components/AdminPanelPage').then((m) => ({ default: m.AdminPanelPage }))
);

const BASE_NAV_ITEMS: {
  id: MainSection;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', labelKey: 'nav.overview', icon: LayoutGrid },
  { id: 'projects', labelKey: 'nav.projects', icon: FolderKanban },
  { id: 'calendar', labelKey: 'nav.calendar', icon: CalendarIcon },
  { id: 'activity', labelKey: 'nav.activity', icon: Bell },
  { id: 'settings', labelKey: 'nav.settings', icon: Settings },
];

const HeaderLiveClock: React.FC<{ lang: string }> = ({ lang }) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const timeText = `${hours}:${minutes}:${seconds}`;

  const locale = lang === 'id' ? 'id-ID' : 'en-US';
  const fullDateTooltip = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZoneName: 'short',
  }).format(now);

  return (
    <Tooltip content={fullDateTooltip} side="bottom">
      <time
        dateTime={now.toISOString()}
        aria-label={fullDateTooltip}
        className="hidden sm:inline-flex items-center h-[32px] px-2 font-mono text-[12px] font-medium tabular-nums tracking-[0.04em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none whitespace-nowrap shrink-0 transition-colors"
      >
        {timeText}
      </time>
    </Tooltip>
  );
};

const TotaleTraxsShell: React.FC = () => {
  const {
    authReady: vpsAuthReady,
    isAuthenticated,
    isSuperAdmin,
    account,
    pendingAccessRequestsCount,
    logout,
  } = useAuth();
  const {
    user,
    authReady: vaultReady,
    vaultMeta,
    vaultSyncState,
    lastSavedIso,
    projects,
    tasks,
    activityLogs,
    preferences,
    taskAnalysisByProject,
    activeTimers,
    toasts,
    dismissToast,
    updatePreferences,
    markProjectOpened,
    duplicateProject,
    updateProject,
    deleteProject,
  } = useWorkspace();

  const onlineGate = useOnlineGate();

  const [rawSection, setSection] = useState<MainSection>('overview');
  const section: MainSection = !isSuperAdmin && rawSection === 'admin' ? 'overview' : rawSection;
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'sync'>('general');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectViewMode, setProjectViewMode] = useState<ProjectViewMode>('task_sheet');
  const [inspectedTask, setInspectedTask] = useState<Task | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showAssistantDrawer, setShowAssistantDrawer] = useState(false);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [isMobile, setIsMobile] = useState(false);

  const navItems = useMemo(
    () =>
      isSuperAdmin
        ? [...BASE_NAV_ITEMS, { id: 'admin' as MainSection, labelKey: 'nav.admin', icon: Shield }]
        : BASE_NAV_ITEMS,
    [isSuperAdmin]
  );
  const [sidebarProjectMenu, setSidebarProjectMenu] = useState<{
    projectId: string;
    x: number;
    y: number;
  } | null>(null);

  const lang = preferences.language || 'en';
  const t = (key: string, fallback?: string) => translate(lang, key, fallback);
  const sidebarCollapsed = Boolean(preferences.sidebarCollapsed);

  useEffect(() => {
    const syncMobile = () => setIsMobile(window.innerWidth < 768);
    syncMobile();
    window.addEventListener('resize', syncMobile);
    return () => window.removeEventListener('resize', syncMobile);
  }, []);

  const toggleSidebar = () => {
    updatePreferences({ sidebarCollapsed: !sidebarCollapsed });
  };

  // Keyboard shortcuts: Ctrl/Cmd+B (sidebar), Ctrl/Cmd+K (search)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        updatePreferences({ sidebarCollapsed: !preferences.sidebarCollapsed });
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowGlobalSearch((v) => !v);
      }
      if (e.key === 'Escape' && showGlobalSearch) {
        setShowGlobalSearch(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preferences.sidebarCollapsed, showGlobalSearch, updatePreferences]);

  const unreadCount = useMemo(() => activityLogs.filter((a) => !a.isRead).length, [activityLogs]);

  const openProject = (projectId: string, initialView: ProjectViewMode = 'task_sheet') => {
    markProjectOpened(projectId);
    setSelectedProjectId(projectId);
    setProjectViewMode(initialView === 'tracking_gantt' ? 'gantt' : initialView);
    setSection('projects');
  };

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return { matchedProjects: [], matchedTasks: [] };
    const matchedProjects = projects
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.workspaceName.toLowerCase().includes(q)
      )
      .slice(0, 5);
    const matchedTasks = tasks
      .filter(
        (taskItem) =>
          taskItem.status !== 'archived' &&
          (taskItem.name.toLowerCase().includes(q) ||
            taskItem.wbsCode.toLowerCase().includes(q) ||
            taskItem.assigneeName.toLowerCase().includes(q))
      )
      .slice(0, 8);
    return { matchedProjects, matchedTasks };
  }, [globalQuery, projects, tasks]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  const activeProjectTasks = useMemo(
    () =>
      activeProject ? tasks.filter((taskItem) => taskItem.projectId === activeProject.id) : [],
    [activeProject, tasks]
  );

  const activeAnalysisMap = useMemo(
    () => (activeProject ? taskAnalysisByProject.get(activeProject.id) : null) || new Map(),
    [activeProject, taskAnalysisByProject]
  );

  const searchBody = (
    <>
      <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2.5">
        <Search className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
        <input
          autoFocus
          type="text"
          value={globalQuery}
          onChange={(e) => setGlobalQuery(e.target.value)}
          placeholder="Search projects, WBS codes, work items, or assignees…"
          className="flex-1 text-sm bg-transparent text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
        />
        {!isMobile && (
          <button
            type="button"
            onClick={() => setShowGlobalSearch(false)}
            className="p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="max-h-96 overflow-y-auto divide-y divide-[var(--border-subtle)]/70">
        {!globalQuery.trim() ? (
          <p className="p-6 text-xs text-[var(--text-secondary)] text-center">
            Start typing to jump straight to any project or work item.
          </p>
        ) : searchResults.matchedProjects.length === 0 &&
          searchResults.matchedTasks.length === 0 ? (
          <p className="p-6 text-xs text-[var(--text-secondary)] text-center">
            No matching projects or work items found.
          </p>
        ) : (
          <>
            {searchResults.matchedProjects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  openProject(p.id, 'task_sheet');
                  setShowGlobalSearch(false);
                  setGlobalQuery('');
                }}
                className="w-full px-4 py-3 text-left hover:bg-[var(--bg-surface-subtle)] flex items-center justify-between transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {p.name}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Project · {p.workspaceName} / {p.category}
                  </p>
                </div>
                <span className="text-xs font-medium text-[var(--accent-primary)] shrink-0">
                  Open →
                </span>
              </button>
            ))}
            {searchResults.matchedTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => {
                  setInspectedTask(task);
                  setShowGlobalSearch(false);
                  setGlobalQuery('');
                }}
                className="w-full px-4 py-3 text-left hover:bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-2 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    <span className="font-mono text-xs text-[var(--text-tertiary)] mr-2">
                      {task.wbsCode}
                    </span>
                    {task.name}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Work Item · {task.assigneeName} · Due {task.endDate}
                  </p>
                </div>
                <span className="text-xs text-[var(--text-tertiary)] shrink-0">Peek</span>
              </button>
            ))}
          </>
        )}
      </div>
    </>
  );

  const isFullHeightView =
    section === 'projects' &&
    selectedProjectId !== null &&
    (projectViewMode === 'gantt' ||
      projectViewMode === 'tracking_gantt' ||
      projectViewMode === 'task_sheet' ||
      projectViewMode === 'board');

  // Hydrate VPS Device Fingerprint session & Local Vault before rendering entry portal
  if (!vpsAuthReady || !vaultReady) {
    return (
      <div className="h-[100dvh] w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <TotaleTraxsLogo height={18} />
          <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
            {lang === 'id'
              ? 'Memverifikasi perangkat & ruang kerja…'
              : 'Verifying device & workspace…'}
          </span>
        </div>
      </div>
    );
  }

  // Independent Welcome Portal when not authenticated (Auto-Login enters workspace directly!)
  if (!isAuthenticated) {
    return (
      <WelcomePortalPage onlineGate={onlineGate} onEnterWorkspace={() => setSection('overview')} />
    );
  }

  return (
    <div className="h-[100dvh] overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Instant Non-Destructive Connection Lock Screen whenever internet disconnects */}
      {!onlineGate.isOnline && (
        <OfflineLockScreen
          onlineGate={onlineGate}
          vaultMeta={vaultMeta}
          lastSavedIso={lastSavedIso}
          language={lang}
          onReturnToPortal={() => {
            void logout();
          }}
        />
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Collapsible Editorial Rail (Fixed flex sibling — zero sticky scroll jitter) */}
        <aside
          className={`hidden lg:flex shrink-0 flex-col bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] h-full overflow-hidden transition-[width] duration-150 ${
            sidebarCollapsed ? 'lg:w-[60px]' : 'lg:w-[232px]'
          }`}
        >
          {/* Brand Lockup + Collapse Button */}
          <div
            className={`h-[50px] shrink-0 border-b border-[var(--border-subtle)] flex items-center ${
              sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
            }`}
          >
            {!sidebarCollapsed ? (
              <button
                type="button"
                onClick={() => {
                  setSection('overview');
                  setSelectedProjectId(null);
                }}
                aria-label="Totale.Traxs Home"
                className="flex items-center text-left shrink-0 text-[var(--text-primary)] hover:opacity-85 transition-opacity tactile-press py-1"
              >
                <TotaleTraxsLogo height={16} />
              </button>
            ) : (
              <Tooltip content="Totale.Traxs" side="right">
                <button
                  type="button"
                  onClick={() => {
                    setSection('overview');
                    setSelectedProjectId(null);
                  }}
                  aria-label="Totale.Traxs Home"
                  className="w-9 h-9 rounded-[8px] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors tactile-press"
                >
                  <TotaleTraxsMark height={13} />
                </button>
              </Tooltip>
            )}

            {!sidebarCollapsed && (
              <Tooltip content={t('sidebar.collapse')} side="right">
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label={t('sidebar.collapse')}
                  className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
          </div>

          {/* Primary Navigation with Liquid Glass + Thin Dither Ink Highlight */}
          <nav
            className={`flex flex-col shrink-0 ${
              sidebarCollapsed ? 'items-center gap-1 py-2 px-0' : 'gap-0.5 p-2'
            }`}
            aria-label="Primary navigation"
          >
            {sidebarCollapsed && (
              <Tooltip content={t('sidebar.expand')} side="right">
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label={t('sidebar.expand')}
                  className="w-9 h-9 mb-1 rounded-[8px] flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors tactile-press"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = section === item.id;
              const label = t(item.labelKey);
              const badgeCount =
                item.id === 'activity'
                  ? unreadCount
                  : item.id === 'admin'
                    ? pendingAccessRequestsCount
                    : 0;
              const btn = (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'settings') setSettingsInitialTab('general');
                    setSection(item.id);
                    if (item.id !== 'projects') setSelectedProjectId(null);
                  }}
                  aria-label={label}
                  className={`group flex items-center rounded-[8px] transition-colors whitespace-nowrap relative shrink-0 ${
                    sidebarCollapsed
                      ? 'w-9 h-9 justify-center px-0'
                      : 'w-full justify-between px-2.5 py-1.5 text-[13px]'
                  } ${
                    isActive
                      ? 'text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]/75 font-medium'
                  }`}
                >
                  {isActive && (
                    <LiquidDitherNavHighlight
                      layoutId={
                        sidebarCollapsed
                          ? 'desktop-sidebar-nav-highlight-collapsed'
                          : 'desktop-sidebar-nav-highlight-expanded'
                      }
                      roundedClass="rounded-[8px]"
                    />
                  )}
                  <span
                    className={
                      sidebarCollapsed
                        ? 'relative z-10 flex items-center justify-center'
                        : 'relative z-10 flex items-center gap-2.5 min-w-0 flex-1'
                    }
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-colors ${
                        isActive ? 'text-[var(--accent-primary)]' : ''
                      }`}
                    />
                    {!sidebarCollapsed && <MarqueeText>{label}</MarqueeText>}
                  </span>
                  {!sidebarCollapsed && badgeCount > 0 && (
                    <span className="relative z-10 font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums ml-1.5 shrink-0">
                      {badgeCount}
                    </span>
                  )}
                  {sidebarCollapsed && badgeCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 z-20 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--accent-primary)] text-white font-mono text-[9px] font-semibold flex items-center justify-center leading-none ring-2 ring-[var(--bg-sidebar)] tabular-nums">
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </span>
                  )}
                </button>
              );

              return sidebarCollapsed ? (
                <Tooltip key={item.id} content={label} side="right">
                  {btn}
                </Tooltip>
              ) : (
                btn
              );
            })}
          </nav>

          {/* Projects Tree */}
          <div
            className={`pt-2.5 pb-2 flex-1 min-h-0 overflow-y-auto overflow-x-hidden border-t border-[var(--border-subtle)] ${
              sidebarCollapsed ? 'px-0 sidebar-collapsed-scroll' : 'px-2'
            }`}
          >
            {!sidebarCollapsed && (
              <div className="px-2 pb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                  {t('nav.activeProjects', 'Projects')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                >
                  {t('nav.import', 'Import')}
                </button>
              </div>
            )}
            <div
              className={`flex flex-col ${sidebarCollapsed ? 'items-center gap-1.5' : 'gap-0.5'}`}
            >
              {projects
                .filter((p) => p.status !== 'archived')
                .map((p) => {
                  const isSelected = section === 'projects' && selectedProjectId === p.id;
                  const initials = p.name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('');
                  if (sidebarCollapsed) {
                    return (
                      <Tooltip key={p.id} content={p.name} side="right">
                        <button
                          type="button"
                          onClick={() => openProject(p.id, projectViewMode)}
                          onContextMenu={(e) => {
                            if (shouldIgnoreContextMenu(e)) return;
                            e.preventDefault();
                            e.stopPropagation();
                            setSidebarProjectMenu({ projectId: p.id, x: e.clientX, y: e.clientY });
                          }}
                          aria-label={p.name}
                          className={`relative w-9 h-9 shrink-0 rounded-[8px] flex items-center justify-center font-mono text-[11px] tracking-tight tactile-press ${
                            isSelected
                              ? 'text-[var(--accent-primary)] font-semibold'
                              : 'bg-[var(--ink-3)]/70 border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-4)]/80 hover:border-[var(--border-strong)] font-medium'
                          }`}
                        >
                          {isSelected && (
                            <LiquidDitherNavHighlight
                              layoutId="desktop-sidebar-project-highlight-collapsed"
                              roundedClass="rounded-[8px]"
                            />
                          )}
                          <span className="relative z-10">{initials || 'PR'}</span>
                        </button>
                      </Tooltip>
                    );
                  }
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openProject(p.id, projectViewMode)}
                      onContextMenu={(e) => {
                        if (shouldIgnoreContextMenu(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setSidebarProjectMenu({ projectId: p.id, x: e.clientX, y: e.clientY });
                      }}
                      className={`group relative w-full px-2 py-1.5 rounded-[8px] text-left text-xs tactile-press flex items-center gap-2 min-w-0 ${
                        isSelected
                          ? 'text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]/75'
                      }`}
                    >
                      {isSelected && (
                        <LiquidDitherNavHighlight
                          layoutId="desktop-sidebar-project-highlight-expanded"
                          roundedClass="rounded-[8px]"
                        />
                      )}
                      <span
                        className={`relative z-10 w-5 h-5 rounded-[4px] text-[10px] font-mono flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[var(--primary-bg)] text-[var(--primary-fg)]'
                            : 'bg-[var(--ink-3)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                        }`}
                      >
                        {initials || 'PR'}
                      </span>
                      <MarqueeText className="relative z-10 flex-1" title={p.name}>
                        {p.name}
                      </MarqueeText>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Persistent Live Timer Dock */}
          <ActiveTimerBar
            variant={sidebarCollapsed ? 'sidebar-collapsed' : 'sidebar'}
            onInspectTask={setInspectedTask}
          />

          {/* Account & Local Vault Footer (Theme selection centralized in Settings) */}
          <div
            className={`shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col ${
              sidebarCollapsed ? 'py-2 px-0 items-center gap-1.5' : 'p-2.5 gap-2'
            }`}
          >
            {!sidebarCollapsed && <PWAInstallButton compact />}

            {sidebarCollapsed ? (
              <div className="flex flex-col items-center gap-1.5">
                <Tooltip
                  content={`${account?.displayName || user?.displayName || 'Operator'} · ${
                    account?.email || vaultMeta?.folderName || 'Local Vault'
                  }`}
                  side="right"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsInitialTab('sync');
                      setSection('settings');
                    }}
                    aria-label="Account & Device Sync Settings"
                    className="w-9 h-9 rounded-[8px] flex items-center justify-center hover:bg-[var(--bg-surface-subtle)] tactile-press"
                  >
                    <span className="w-7 h-7 rounded-[6px] bg-[var(--primary-bg)] text-[var(--primary-fg)] font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                      {(account?.displayName || user?.displayName || 'O').charAt(0).toUpperCase()}
                    </span>
                  </button>
                </Tooltip>
                <Tooltip
                  content={
                    lang === 'id'
                      ? 'Logout (data lokal tetap tersimpan)'
                      : 'Logout (local data kept)'
                  }
                  side="right"
                >
                  <button
                    type="button"
                    onClick={() => {
                      void logout();
                    }}
                    aria-label="Logout"
                    className="w-9 h-9 rounded-[8px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--red-11)] hover:bg-[var(--bg-surface-subtle)] tactile-press"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialTab('sync');
                    setSection('settings');
                  }}
                  className="flex-1 min-w-0 py-1.5 gap-2 px-2 rounded-[8px] text-left hover:bg-[var(--bg-surface-subtle)] tactile-press flex items-center"
                >
                  <span className="w-7 h-7 rounded-[6px] bg-[var(--primary-bg)] text-[var(--primary-fg)] font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                    {(account?.displayName || user?.displayName || 'O').charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <MarqueeText className="text-xs font-medium text-[var(--text-primary)]">
                      {account?.displayName || user?.displayName || 'Workspace Owner'}
                    </MarqueeText>
                    <p className="text-[10px] text-[var(--text-tertiary)] truncate flex items-center gap-1">
                      <HardDrive className="w-2.5 h-2.5 shrink-0 text-[var(--accent-primary)]" />
                      <span className="truncate font-mono">
                        {account?.email || vaultMeta?.folderName || 'Local Vault'}
                      </span>
                      {vaultSyncState === 'syncing' && <span>· …</span>}
                    </p>
                  </div>
                </button>
                <Tooltip
                  content={
                    lang === 'id'
                      ? 'Logout (data lokal tetap tersimpan)'
                      : 'Logout (local data kept)'
                  }
                  side="top"
                >
                  <button
                    type="button"
                    onClick={() => {
                      void logout();
                    }}
                    aria-label="Logout"
                    className="w-8 h-8 rounded-[7px] shrink-0 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--red-11)] hover:bg-[var(--bg-surface-subtle)] tactile-press"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Content Column (Static Header + Dedicated Zero-Shake Main Scroller) */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Editorial Top Bar — Static Flex Sibling (Eliminates sticky scroll shaking) */}
          <header className="relative z-30 shrink-0 h-[50px] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-3.5 sm:px-5 lg:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  setSection('overview');
                  setSelectedProjectId(null);
                }}
                aria-label="Totale.Traxs Home"
                className="lg:hidden inline-flex items-center text-[var(--text-primary)] shrink-0 tactile-press py-1"
              >
                <TotaleTraxsLogo height={14} />
              </button>

              <FileMenuBar
                activeProject={activeProject}
                activeProjectTasks={activeProjectTasks}
                onOpenProject={(pid) => openProject(pid, 'task_sheet')}
                onOpenNewProjectModal={() => {
                  setSection('projects');
                  setSelectedProjectId(null);
                  setShowNewProjectModal(true);
                }}
                onOpenImportModal={() => setShowImportModal(true)}
                onOpenAssistant={() => setShowAssistantDrawer(true)}
              />

              <span
                className="hidden xl:inline text-[var(--border-strong)] shrink-0"
                aria-hidden="true"
              >
                /
              </span>
              <div className="hidden xl:block min-w-0 max-w-[260px]">
                <MarqueeText className="text-xs font-medium text-[var(--text-secondary)]">
                  {section === 'overview' && t('nav.overview')}
                  {section === 'projects' &&
                    (activeProject ? activeProject.name : t('nav.projects'))}
                  {section === 'calendar' && t('nav.calendar')}
                  {section === 'activity' && t('nav.activity')}
                  {section === 'settings' && t('nav.settings')}
                  {section === 'admin' && t('nav.admin')}
                </MarqueeText>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Tooltip content="Search workspace (Ctrl+K)" side="bottom">
                <button
                  type="button"
                  onClick={() => setShowGlobalSearch(true)}
                  aria-label="Search workspace"
                  className="h-[32px] sm:w-[176px] md:w-[216px] lg:w-[260px] xl:w-[310px] inline-flex items-center sm:justify-between gap-2 px-2.5 text-xs text-[var(--text-secondary)] tactile-well hover:text-[var(--text-primary)] tactile-press whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline truncate">
                      {t('nav.searchPlaceholder', 'Search…')}
                    </span>
                  </span>
                  <kbd className="hidden md:inline font-mono text-[10px] text-[var(--text-tertiary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[4px] px-1.5 py-0.5 shrink-0">
                    ⌘K
                  </kbd>
                </button>
              </Tooltip>

              {/* Minimalist Monospaced Real-Time Clock aligned with Search */}
              <HeaderLiveClock lang={lang} />

              <span
                className="hidden sm:inline-block h-4 w-px bg-[var(--border-subtle)] shrink-0"
                aria-hidden="true"
              />

              <Tooltip
                content={
                  lang === 'id'
                    ? 'Sync antar perangkat (E2EE RAM Bridge)'
                    : 'Cross-device sync (E2EE RAM Bridge)'
                }
                side="bottom"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialTab('sync');
                    setSection('settings');
                    setSelectedProjectId(null);
                  }}
                  className="h-[32px] inline-flex items-center gap-1.5 px-2.5 text-xs font-medium tactile-btn-secondary whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span className="hidden md:inline">Sync</span>
                </button>
              </Tooltip>

              <Tooltip content="Import .mpp, .xml, .xlsx, .csv, or .json" side="bottom">
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="h-[32px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 text-xs font-medium tactile-btn-secondary whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('nav.import', 'Import')}</span>
                </button>
              </Tooltip>

              <Tooltip
                content={lang === 'id' ? 'Buat proyek baru' : 'Create new project'}
                side="bottom"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSection('projects');
                    setSelectedProjectId(null);
                    setShowNewProjectModal(true);
                  }}
                  className="h-[32px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 text-xs font-semibold tactile-btn-primary whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{lang === 'id' ? 'New' : 'New'}</span>
                </button>
              </Tooltip>
            </div>
          </header>

          {/* Main Workspace Viewport (Dedicated Scroller — Zero Header/Sidebar Shake) */}
          <main
            className={
              isFullHeightView
                ? 'flex-1 min-h-0 flex flex-col w-full max-w-none px-2 sm:px-4 lg:px-5 pt-1.5 sm:pt-2.5 pb-[60px] lg:pb-2.5 overflow-hidden viewport-scroller'
                : 'flex-1 min-h-0 overflow-y-auto viewport-scroller'
            }
          >
            <div
              className={
                isFullHeightView
                  ? 'flex-1 min-h-0 flex flex-col w-full'
                  : 'w-full max-w-[1380px] mx-auto px-3 sm:px-5 lg:px-7 py-3 sm:py-5 pb-20 lg:pb-10'
              }
            >
              <Suspense fallback={<AsciiSkeleton rows={7} title="Loading view…" />}>
                {section === 'overview' && (
                  <OverviewPage
                    onOpenProject={openProject}
                    onSelectTask={setInspectedTask}
                    onOpenImport={() => setShowImportModal(true)}
                    onCreateNewProject={() => {
                      setSection('projects');
                      setSelectedProjectId(null);
                      setShowNewProjectModal(true);
                    }}
                  />
                )}

                {section === 'projects' && (
                  <ProjectsView
                    selectedProjectId={selectedProjectId}
                    viewMode={projectViewMode}
                    onSelectProject={(pid) => {
                      if (pid) markProjectOpened(pid);
                      setSelectedProjectId(pid);
                    }}
                    onChangeViewMode={setProjectViewMode}
                    onSelectTask={setInspectedTask}
                    onOpenImport={() => setShowImportModal(true)}
                    onOpenAssistant={() => setShowAssistantDrawer(true)}
                    showNewProjectModal={showNewProjectModal}
                    onOpenNewProjectModal={() => setShowNewProjectModal(true)}
                    onCloseNewProjectModal={() => setShowNewProjectModal(false)}
                  />
                )}

                {section === 'calendar' && <CalendarPage onSelectTask={setInspectedTask} />}

                {section === 'activity' && (
                  <ActivityInboxPage
                    onSelectTask={setInspectedTask}
                    onOpenProject={(pid) => openProject(pid, 'task_sheet')}
                  />
                )}

                {section === 'settings' && (
                  <SettingsPage
                    key={settingsInitialTab}
                    initialSection={settingsInitialTab}
                    onOpenImport={() => setShowImportModal(true)}
                    onLockToPortal={() => setSection('overview')}
                  />
                )}

                {section === 'admin' && isSuperAdmin && <AdminPanelPage />}
              </Suspense>
            </div>
          </main>
        </div>
      </div>

      {/* Floating Liquid Glass (+) FAB -> Matched-Transition Morphing Quick-Create Studio Popover */}
      <LiquidGlassFab
        activeProjectId={selectedProjectId}
        onOpenImport={() => setShowImportModal(true)}
        onProjectCreated={(pid) => openProject(pid, 'gantt')}
        hasMobileTimer={activeTimers.length > 0}
      />

      {/* Mobile Persistent Timer Bar (only rendered when timer is running) */}
      <ActiveTimerBar variant="mobile" onInspectTask={setInspectedTask} />

      {/* Mobile Liquid Glass SpringDock with Thin Dither Ink Active Highlight */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)]/88 backdrop-blur-xl border-t border-[var(--border-subtle)] pb-safe"
      >
        <div className={`grid ${isSuperAdmin ? 'grid-cols-6' : 'grid-cols-5'} h-14 px-1.5`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = section === item.id;
            const badgeCount =
              item.id === 'activity'
                ? unreadCount
                : item.id === 'admin'
                  ? pendingAccessRequestsCount
                  : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'settings') setSettingsInitialTab('general');
                  setSection(item.id);
                  if (item.id !== 'projects') setSelectedProjectId(null);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors relative rounded-xl my-1 ${
                  isActive
                    ? 'text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {isActive && (
                  <LiquidDitherNavHighlight
                    layoutId="mobile-spring-dock-pill"
                    roundedClass="rounded-xl"
                  />
                )}
                <Icon
                  className={`w-[18px] h-[18px] relative z-10 ${
                    isActive ? 'text-[var(--accent-primary)]' : ''
                  }`}
                />
                <span className="text-[10px] leading-none relative z-10 truncate max-w-full px-0.5">
                  {t(item.labelKey)}
                </span>
                {badgeCount > 0 && (
                  <span className="absolute top-1 right-2 z-20 font-mono text-[9px] font-semibold text-[var(--accent-primary)]">
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Search (Desktop Tactile Spotlight Modal / Mobile Genie Sheet) */}
      {showGlobalSearch && !isMobile && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 backdrop-blur-[2px] p-4 pt-16"
          onClick={() => setShowGlobalSearch(false)}
        >
          <div
            className="w-full max-w-xl tactile-modal overflow-hidden animate-plane-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {searchBody}
          </div>
        </div>
      )}

      {isMobile && (
        <MobileGenieSheet
          open={showGlobalSearch}
          onClose={() => setShowGlobalSearch(false)}
          title={t('nav.searchPlaceholder', 'Search workspace')}
        >
          <div className="-mx-4 -my-3.5">{searchBody}</div>
        </MobileGenieSheet>
      )}

      {/* Plane Side-Peek / Modal / Full-Screen & Mobile Bottom-Sheet Work Item Inspector */}
      <TaskInspectorDrawer task={inspectedTask} onClose={() => setInspectedTask(null)} />

      {/* Lazy-Loaded Drawers & Wizards */}
      <Suspense fallback={null}>
        {showAssistantDrawer && (
          <AssistantDrawer
            isOpen={showAssistantDrawer}
            project={activeProject}
            tasks={activeProjectTasks}
            analysisMap={activeAnalysisMap}
            onClose={() => setShowAssistantDrawer(false)}
            onSelectTask={(task) => {
              setShowAssistantDrawer(false);
              setInspectedTask(task);
            }}
          />
        )}

        {showImportModal && (
          <ImportWizardModal
            isOpen={showImportModal}
            onClose={() => setShowImportModal(false)}
            onProjectImported={(pid) => openProject(pid, 'gantt')}
          />
        )}
      </Suspense>

      {/* Plane Crisp Toasts with Optional 1-Click Undo */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-5 right-4 z-50 space-y-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto tactile-menu border p-3.5 flex items-start justify-between gap-3 animate-plane-modal ${
                toast.tone === 'warning'
                  ? 'border-[var(--red-6)]'
                  : toast.tone === 'accent'
                    ? 'border-[var(--accent-6)]'
                    : 'border-[var(--border-subtle)]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-primary)]">{toast.title}</p>
                {toast.detail && (
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{toast.detail}</p>
                )}
                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      dismissToast(toast.id);
                    }}
                    className="mt-1.5 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {/* Sidebar Project Right-Click Context Menu */}
      {sidebarProjectMenu &&
        (() => {
          const ctxProj = projects.find((p) => p.id === sidebarProjectMenu.projectId);
          if (!ctxProj) return null;
          const items: ContextMenuItem[] = [
            {
              id: 'open-sheet',
              label: lang === 'id' ? 'Buka Work Items' : 'Open Work Items',
              icon: <Table2 className="w-3.5 h-3.5" />,
              onSelect: () => openProject(ctxProj.id, 'task_sheet'),
            },
            {
              id: 'open-gantt',
              label: lang === 'id' ? 'Buka Gantt Chart' : 'Open Gantt Chart',
              icon: <GanttChartSquare className="w-3.5 h-3.5" />,
              onSelect: () => openProject(ctxProj.id, 'gantt'),
            },
            {
              id: 'open-board',
              label: lang === 'id' ? 'Buka Kanban Board' : 'Open Kanban Board',
              icon: <Kanban className="w-3.5 h-3.5" />,
              onSelect: () => openProject(ctxProj.id, 'board'),
            },
            {
              id: 'duplicate',
              label: lang === 'id' ? 'Duplikat Proyek' : 'Duplicate Project',
              icon: <Copy className="w-3.5 h-3.5" />,
              dividerBefore: true,
              onSelect: () => void duplicateProject(ctxProj.id),
            },
            {
              id: 'status-hold',
              label:
                ctxProj.status === 'on_hold'
                  ? lang === 'id'
                    ? 'Aktifkan Kembali'
                    : 'Resume Active'
                  : lang === 'id'
                    ? 'Tandai Ditunda (On Hold)'
                    : 'Mark On Hold',
              icon: <PauseCircle className="w-3.5 h-3.5" />,
              onSelect: () =>
                void updateProject(ctxProj.id, {
                  status: ctxProj.status === 'on_hold' ? 'active' : 'on_hold',
                }),
            },
            {
              id: 'status-complete',
              label: lang === 'id' ? 'Tandai Selesai' : 'Mark Completed',
              icon: <CheckCircle2 className="w-3.5 h-3.5" />,
              active: ctxProj.status === 'completed',
              onSelect: () => void updateProject(ctxProj.id, { status: 'completed' }),
            },
            {
              id: 'archive',
              label: lang === 'id' ? 'Arsipkan Proyek' : 'Archive Project',
              icon: <Archive className="w-3.5 h-3.5" />,
              dividerBefore: true,
              onSelect: () => {
                void updateProject(ctxProj.id, { status: 'archived' });
                if (selectedProjectId === ctxProj.id) setSelectedProjectId(null);
              },
            },
            {
              id: 'delete',
              label: lang === 'id' ? 'Hapus Proyek' : 'Delete Project',
              icon: <Trash2 className="w-3.5 h-3.5" />,
              danger: true,
              onSelect: () => {
                void deleteProject(ctxProj.id);
                if (selectedProjectId === ctxProj.id) setSelectedProjectId(null);
              },
            },
          ];
          return (
            <ProductivityContextMenu
              x={sidebarProjectMenu.x}
              y={sidebarProjectMenu.y}
              title={ctxProj.name}
              subtitle={`${ctxProj.workspaceName} / ${ctxProj.category}`}
              items={items}
              onClose={() => setSidebarProjectMenu(null)}
            />
          );
        })()}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <VisualStudioProvider>
        <AuthProvider>
          <WorkspaceProvider>
            <TotaleTraxsShell />
          </WorkspaceProvider>
        </AuthProvider>
      </VisualStudioProvider>
    </ErrorBoundary>
  );
}
