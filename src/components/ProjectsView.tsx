import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  BellRing,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Droplets,
  FileText,
  GanttChartSquare,
  GitBranch,
  GripVertical,
  Kanban,
  LayoutDashboard,
  MoreHorizontal,
  Paperclip,
  PauseCircle,
  Pin,
  PinOff,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  DisplayOptions,
  PriorityLevel,
  ProgressRollupMode,
  ProjectStatus,
  ProjectViewMode,
  SavedProjectView,
  Task,
  TaskStatus,
} from '../types/project';
import { useWorkspace } from '../context/WorkspaceContext';
import { addDays, formatFullDate, formatShortDate, todayIsoDate } from '../lib/scheduler';
import { computeProjectRealDateSummary } from '../lib/realDateRadar';
import {
  exportProjectToGanttSvg,
  exportProjectToSpreadsheet,
  exportProjectToTraxsJson,
  requestNativeMppExport,
  validateAndExportMsProjectXml,
} from '../lib/importers';
import { motion } from 'motion/react';
import { AsciiProgress, AsciiSkeleton, PriorityText, StatusText } from './ui/EditorialPrimitives';
import { HoverProjectPreview, StippleEmptyState } from './ui/KineticPrimitives';
import { TaskSheetView } from './views/TaskSheetView';
import { KanbanBoardView } from './views/KanbanBoardView';
import { DisplayOptionsPopover, normalizeDisplayOptions } from './ui/DisplayOptionsPopover';
import { MobileGenieSheet } from './ui/MobileGenieSheet';
import { Tooltip } from './ui/Tooltip';
import { MarqueeText } from './ui/MarqueeText';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from './ui/ProductivityContextMenu';
import { CoverIdentityStudio, CoverIdentityStudioHandle } from './ui/CoverIdentityStudio';
import { DEFAULT_PRIMARY_PROJECT_TABS, normalizeProjectTabOrder, translate } from '../lib/i18n';
import { resolveGanttColors } from '../lib/ganttThemes';

const TaskListView = lazy(() =>
  import('./views/TaskListView').then((m) => ({ default: m.TaskListView }))
);
const GanttChartView = lazy(() =>
  import('./views/GanttChartView').then((m) => ({ default: m.GanttChartView }))
);
const ProjectOverviewTab = lazy(() =>
  import('./views/ProjectOverviewTab').then((m) => ({ default: m.ProjectOverviewTab }))
);
const ResourceSheetView = lazy(() =>
  import('./views/ResourceSheetView').then((m) => ({ default: m.ResourceSheetView }))
);
const ResourceUsageView = lazy(() =>
  import('./views/ResourceUsageView').then((m) => ({ default: m.ResourceUsageView }))
);
const NetworkDiagramView = lazy(() =>
  import('./views/NetworkDiagramView').then((m) => ({ default: m.NetworkDiagramView }))
);
const TimelineSummaryView = lazy(() =>
  import('./views/TimelineSummaryView').then((m) => ({ default: m.TimelineSummaryView }))
);
const CalendarPage = lazy(() =>
  import('./CalendarPage').then((m) => ({ default: m.CalendarPage }))
);

const TAB_META: Record<
  string,
  { labelKey: string; icon: React.ComponentType<{ className?: string }> }
> = {
  task_sheet: { labelKey: 'tab.task_sheet', icon: Table2 },
  board: { labelKey: 'tab.board', icon: Kanban },
  gantt: { labelKey: 'tab.gantt', icon: GanttChartSquare },
  overview: { labelKey: 'tab.overview', icon: LayoutDashboard },
  resource_sheet: { labelKey: 'tab.resource_sheet', icon: Users },
  resource_usage: { labelKey: 'tab.resource_usage', icon: SlidersHorizontal },
  network: { labelKey: 'tab.network', icon: GitBranch },
  calendar: { labelKey: 'tab.calendar', icon: CalendarIcon },
  timeline: { labelKey: 'tab.timeline', icon: SlidersHorizontal },
};

const DEFAULT_SAVED_VIEWS: SavedProjectView[] = [
  {
    id: 'sv_all',
    name: 'All Work Items',
    viewMode: 'task_sheet',
    statusFilter: 'all',
    priorityFilter: 'all',
    assigneeFilter: 'all',
    onlyCritical: false,
    onlyDelayed: false,
  },
  {
    id: 'sv_critical',
    name: 'Critical Path Focus',
    viewMode: 'gantt',
    statusFilter: 'all',
    priorityFilter: 'all',
    assigneeFilter: 'all',
    onlyCritical: true,
    onlyDelayed: false,
  },
  {
    id: 'sv_tracking',
    name: 'Baseline Variance (Tracking)',
    viewMode: 'gantt',
    statusFilter: 'all',
    priorityFilter: 'all',
    assigneeFilter: 'all',
    onlyCritical: false,
    onlyDelayed: false,
  },
  {
    id: 'sv_delayed',
    name: 'Delayed & Blocked',
    viewMode: 'task_sheet',
    statusFilter: 'all',
    priorityFilter: 'all',
    assigneeFilter: 'all',
    onlyCritical: false,
    onlyDelayed: true,
  },
];

interface ProjectsViewProps {
  selectedProjectId: string | null;
  viewMode: ProjectViewMode;
  onSelectProject: (projectId: string | null) => void;
  onChangeViewMode: (mode: ProjectViewMode) => void;
  onSelectTask: (task: Task) => void;
  onOpenImport: () => void;
  onOpenAssistant: () => void;
  showNewProjectModal: boolean;
  onCloseNewProjectModal: () => void;
  onOpenNewProjectModal: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  selectedProjectId,
  viewMode,
  onSelectProject,
  onChangeViewMode,
  onSelectTask,
  onOpenImport,
  onOpenAssistant,
  showNewProjectModal,
  onCloseNewProjectModal,
  onOpenNewProjectModal,
}) => {
  const {
    projects,
    tasks,
    projectHealthMap,
    taskAnalysisByProject,
    preferences,
    createProject,
    duplicateProject,
    updateProject,
    deleteProject,
    saveBaselineSnapshot,
    updatePreferences,
    pushToast,
  } = useWorkspace();

  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);
  const ganttColors = useMemo(
    () => resolveGanttColors(preferences.ganttThemeId, preferences.ganttCustomColors),
    [preferences.ganttThemeId, preferences.ganttCustomColors]
  );

  const displayOptions = useMemo(
    () => normalizeDisplayOptions(preferences.displayOptions),
    [preferences.displayOptions]
  );

  const handleDisplayOptionsChange = (next: DisplayOptions) => {
    updatePreferences({ displayOptions: next });
  };

  // Directory filters
  const [workspaceFilter, setWorkspaceFilter] = useState<string>('all');
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryProjectMenu, setDirectoryProjectMenu] = useState<{
    projectId: string;
    x: number;
    y: number;
  } | null>(null);

  // Project-internal filters & view toggles
  const [taskSearch, setTaskSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityLevel | 'all'>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [onlyCritical, setOnlyCritical] = useState(false);
  const [onlyDelayed, setOnlyDelayed] = useState(false);

  const [trackingMode, setTrackingMode] = useState(false);
  const [showBaseline, setShowBaseline] = useState(true);
  const [showCriticalPath, setShowCriticalPath] = useState(true);
  const [showDependencies, setShowDependencies] = useState(true);
  const [showProjectDetails, setShowProjectDetails] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showMoreViews, setShowMoreViews] = useState(false);
  const [showMobileControlsSheet, setShowMobileControlsSheet] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const moreViewsRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (!showMoreViews && !showExportMenu) return;
    const onDown = (e: MouseEvent) => {
      if (
        showMoreViews &&
        moreViewsRef.current &&
        !moreViewsRef.current.contains(e.target as Node)
      ) {
        setShowMoreViews(false);
      }
      if (
        showExportMenu &&
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setShowExportMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMoreViews(false);
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showMoreViews, showExportMenu]);

  // Streamlined Plane Primary Tabs + Pin/Unpin + Drag-and-Drop Reorder
  const orderedTabs = useMemo(
    () => normalizeProjectTabOrder(preferences.projectTabOrder),
    [preferences.projectTabOrder]
  );

  const pinnedSet = useMemo(() => {
    const raw =
      Array.isArray(preferences.pinnedProjectTabs) && preferences.pinnedProjectTabs.length > 0
        ? preferences.pinnedProjectTabs
        : DEFAULT_PRIMARY_PROJECT_TABS;
    return new Set<ProjectViewMode>(raw);
  }, [preferences.pinnedProjectTabs]);

  const primaryTabs = useMemo(
    () => orderedTabs.filter((id) => pinnedSet.has(id)),
    [orderedTabs, pinnedSet]
  );

  const secondaryTabs = useMemo(
    () => orderedTabs.filter((id) => !pinnedSet.has(id)),
    [orderedTabs, pinnedSet]
  );

  const togglePinTab = (tabId: ProjectViewMode) => {
    const next = new Set(pinnedSet);
    if (next.has(tabId)) {
      if (next.size <= 2) {
        pushToast('Keep at least 2 primary views', 'Pin another view before unpinning this one.');
        return;
      }
      next.delete(tabId);
    } else {
      next.add(tabId);
    }
    updatePreferences({ pinnedProjectTabs: Array.from(next) });
  };

  const [dragTabId, setDragTabId] = useState<ProjectViewMode | null>(null);
  const [hoverTabId, setHoverTabId] = useState<ProjectViewMode | null>(null);
  const tabDragMetaRef = useRef<{
    tabId: ProjectViewMode;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);

  // Saved Views state
  const [savedViews, setSavedViews] = useState<SavedProjectView[]>(DEFAULT_SAVED_VIEWS);
  const [activeSavedViewId, setActiveSavedViewId] = useState<string>('sv_all');

  // New Project Modal Form
  const today = todayIsoDate();
  const [npName, setNpName] = useState('');
  const [npDesc, setNpDesc] = useState('');
  const [npWorkspace, setNpWorkspace] = useState('Studio Operations');
  const [npCategory, setNpCategory] = useState('Architecture & Build');
  const [npPriority, setNpPriority] = useState<PriorityLevel>('medium');
  const [npStart, setNpStart] = useState(today);
  const [npEnd, setNpEnd] = useState(addDays(today, 30));
  const [npCover, setNpCover] = useState('');
  const newCoverStudioRef = useRef<CoverIdentityStudioHandle | null>(null);

  // Edit Existing Project Cover Modal
  const [editCoverProjectId, setEditCoverProjectId] = useState<string | null>(null);
  const editCoverStudioRef = useRef<CoverIdentityStudioHandle | null>(null);
  const notifiedRealDateProjectsRef = useRef<Set<string>>(new Set());

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  const projectTasks = useMemo(
    () =>
      activeProject ? tasks.filter((taskItem) => taskItem.projectId === activeProject.id) : [],
    [activeProject, tasks]
  );

  const activeAnalysisMap = useMemo(
    () => (activeProject ? taskAnalysisByProject.get(activeProject.id) : null) || new Map(),
    [activeProject, taskAnalysisByProject]
  );

  const activeRealDateSummary = useMemo(
    () => computeProjectRealDateSummary(projectTasks, activeAnalysisMap),
    [projectTasks, activeAnalysisMap]
  );

  // Trigger an in-app real-date schedule notification once per project per session
  useEffect(() => {
    if (!activeProject) return;
    const total = activeRealDateSummary.allAlerts.length;
    if (total === 0) return;
    if (notifiedRealDateProjectsRef.current.has(activeProject.id)) return;
    notifiedRealDateProjectsRef.current.add(activeProject.id);

    const overdueCount = activeRealDateSummary.overdueTasks.length;
    const todayCount = activeRealDateSummary.todayTasks.length;
    const sampleNames = activeRealDateSummary.allAlerts
      .slice(0, 2)
      .map((a) => a.task.name)
      .join(', ');
    const moreSuffix = total > 2 ? ` +${total - 2}` : '';
    const title =
      lang === 'id'
        ? `Jadwal Hari Ini: ${todayCount} aktif · ${overdueCount} terlambat`
        : `Today's Schedule: ${todayCount} active · ${overdueCount} overdue`;
    pushToast(title, `${sampleNames}${moreSuffix}`, 'warning');
  }, [activeProject, activeRealDateSummary, lang, pushToast]);

  const activeHealth = activeProject ? projectHealthMap.get(activeProject.id) : null;

  const uniqueWorkspaces = useMemo(
    () => Array.from(new Set(projects.map((p) => p.workspaceName).filter(Boolean))),
    [projects]
  );

  const uniqueAssignees = useMemo(
    () =>
      Array.from(
        new Set(projectTasks.map((taskItem) => taskItem.assigneeName).filter(Boolean))
      ).toSorted(),
    [projectTasks]
  );

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!npName.trim()) return;
    const finalCoverUrl = newCoverStudioRef.current?.exportCoverDataUrl() || npCover || '';
    const created = await createProject({
      workspaceName: npWorkspace.trim() || 'Main Workspace',
      category: npCategory.trim() || 'General',
      name: npName.trim(),
      description: npDesc.trim(),
      coverUrl: finalCoverUrl,
      ownerName: preferences.displayName || 'Workspace Owner',
      teamMembers: [preferences.displayName || 'Workspace Owner'],
      status: 'active',
      priority: npPriority,
      startDate: npStart,
      targetEndDate: npEnd >= npStart ? npEnd : npStart,
      baselineEndDate: npEnd >= npStart ? npEnd : npStart,
      progressRollupMode: preferences.progressRollupMode || 'weighted',
      manualProgress: 0,
      notes: '',
      attachments: [],
    });
    setNpName('');
    setNpDesc('');
    setNpCover('');
    onCloseNewProjectModal();
    onSelectProject(created.id);
    onChangeViewMode('task_sheet');
    pushToast('Project created', `"${created.name}" is ready for scheduling.`, 'accent');
  };

  const handleSaveEditedCover = async () => {
    if (!editCoverProjectId) return;
    const nextCover = editCoverStudioRef.current?.exportCoverDataUrl() ?? '';
    await updateProject(editCoverProjectId, { coverUrl: nextCover });
    setEditCoverProjectId(null);
    pushToast(
      lang === 'id' ? 'Cover Identity diperbarui' : 'Cover Identity updated',
      lang === 'id' ? 'Sampul proyek berhasil disimpan.' : 'Project cover artwork has been saved.',
      'accent'
    );
  };

  const applySavedView = (sv: SavedProjectView) => {
    setActiveSavedViewId(sv.id);
    onChangeViewMode(sv.viewMode === 'tracking_gantt' ? 'gantt' : sv.viewMode);
    setTrackingMode(sv.id === 'sv_tracking');
    setStatusFilter(sv.statusFilter);
    setPriorityFilter(sv.priorityFilter);
    setAssigneeFilter(sv.assigneeFilter);
    setOnlyCritical(sv.onlyCritical);
    setOnlyDelayed(sv.onlyDelayed);
  };

  const handleTabPointerDown = (
    e: React.PointerEvent,
    tabId: ProjectViewMode,
    immediate = false
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    tabDragMetaRef.current = {
      tabId,
      startX: e.clientX,
      startY: e.clientY,
      active: immediate,
    };
    if (immediate) {
      e.stopPropagation();
      setDragTabId(tabId);
      setHoverTabId(tabId);
    }

    const handleMove = (ev: PointerEvent) => {
      const meta = tabDragMetaRef.current;
      if (!meta) return;
      if (!meta.active) {
        const dist = Math.hypot(ev.clientX - meta.startX, ev.clientY - meta.startY);
        if (dist > 8) {
          meta.active = true;
          setDragTabId(meta.tabId);
        } else {
          return;
        }
      }
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const tabBtn = el?.closest('[data-project-tab-id]') as HTMLElement | null;
      const targetId = tabBtn?.getAttribute('data-project-tab-id') as ProjectViewMode | null;
      if (targetId && targetId !== meta.tabId) {
        setHoverTabId(targetId);
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      const meta = tabDragMetaRef.current;
      tabDragMetaRef.current = null;

      setDragTabId((currentDrag) => {
        setHoverTabId((currentHover) => {
          if (meta?.active && currentDrag && currentHover && currentDrag !== currentHover) {
            const list = [...orderedTabs];
            const fromIdx = list.indexOf(currentDrag);
            const toIdx = list.indexOf(currentHover);
            if (fromIdx !== -1 && toIdx !== -1) {
              const [moved] = list.splice(fromIdx, 1);
              list.splice(toIdx, 0, moved);
              updatePreferences({ projectTabOrder: list });
              pushToast('Tab order updated', 'Your custom tab layout has been saved.');
            }
          }
          return null;
        });
        return null;
      });
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const handleSaveCurrentView = () => {
    const label = `${viewMode.charAt(0).toUpperCase() + viewMode.slice(1)} View #${
      savedViews.length + 1
    }`;
    const next: SavedProjectView = {
      id: `sv_${Date.now()}`,
      name: label,
      viewMode,
      statusFilter,
      priorityFilter,
      assigneeFilter,
      onlyCritical,
      onlyDelayed,
    };
    setSavedViews((prev) => [...prev, next]);
    setActiveSavedViewId(next.id);
    pushToast('View saved', `Saved "${label}" with current filters.`);
  };

  const handleAttachProjectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeProject) return;
    const file = e.target.files?.[0];
    if (!file) return;
    await updateProject(activeProject.id, {
      attachments: [
        ...activeProject.attachments,
        {
          id: `patt_${Date.now()}`,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          addedAtIso: new Date().toISOString(),
          note: 'Project reference attachment',
        },
      ],
    });
    pushToast('Reference attached', `Saved ${file.name} to project dossier.`);
    e.target.value = '';
  };

  const effectiveView: ProjectViewMode =
    viewMode === 'tracking_gantt' ? 'gantt' : viewMode === 'list' ? 'task_sheet' : viewMode;
  const activeSecondaryMeta = secondaryTabs.includes(effectiveView)
    ? TAB_META[effectiveView]
    : null;

  // === New Project Modal (Wide 2-Column with Liquid Ink Draw & Image Upload Cover Studio) ===
  const newProjectModal = showNewProjectModal ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto"
      onClick={onCloseNewProjectModal}
    >
      <div
        className="w-full max-w-4xl tactile-modal overflow-hidden animate-plane-modal my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--ink-1-soft)] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {lang === 'id' ? 'Buat Proyek Baru' : 'Create New Project'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {lang === 'id'
                ? 'Atur detail jadwal dan gambar langsung Cover Identity dengan Liquid Ink atau unggah foto'
                : 'Configure schedule metadata and sketch your Cover Identity with Liquid Ink or upload an image'}
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseNewProjectModal}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreateProject} className="p-5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left Column: Project Details */}
            <div className="lg:col-span-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {lang === 'id' ? 'Nama Proyek' : 'Project Name'}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={npName}
                  onChange={(e) => setNpName(e.target.value)}
                  placeholder="e.g. West Wing Exhibition Hall"
                  className="tactile-well w-full h-[34px] px-3"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {lang === 'id' ? 'Deskripsi' : 'Description'}
                </label>
                <textarea
                  rows={2}
                  value={npDesc}
                  onChange={(e) => setNpDesc(e.target.value)}
                  placeholder={
                    lang === 'id'
                      ? 'Tujuan, ruang lingkup, dan target utama…'
                      : 'Objectives, scope, and key deliverables…'
                  }
                  className="tactile-well w-full px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Workspace
                  </label>
                  <input
                    type="text"
                    value={npWorkspace}
                    onChange={(e) => setNpWorkspace(e.target.value)}
                    className="tactile-well w-full h-[34px] px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {lang === 'id' ? 'Kategori' : 'Category'}
                  </label>
                  <input
                    type="text"
                    value={npCategory}
                    onChange={(e) => setNpCategory(e.target.value)}
                    className="tactile-well w-full h-[34px] px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {lang === 'id' ? 'Tanggal Mulai' : 'Start Date'}
                  </label>
                  <input
                    type="date"
                    value={npStart}
                    onChange={(e) => setNpStart(e.target.value)}
                    className="tactile-well w-full h-[34px] px-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {lang === 'id' ? 'Target Selesai' : 'Target Completion'}
                  </label>
                  <input
                    type="date"
                    value={npEnd}
                    onChange={(e) => setNpEnd(e.target.value)}
                    className="tactile-well w-full h-[34px] px-2.5 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {lang === 'id' ? 'Prioritas' : 'Priority'}
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['low', 'medium', 'high', 'critical'] as PriorityLevel[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNpPriority(p)}
                      className={`h-[30px] rounded-[6px] text-xs capitalize tactile-press ${
                        npPriority === p
                          ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)] font-semibold'
                          : 'bg-[var(--ink-3)] text-[var(--text-secondary)] hover:bg-[var(--ink-4)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Spacious Liquid Ink Draw + Image Upload Cover Identity */}
            <div className="lg:col-span-7 flex flex-col lg:border-l lg:border-[var(--border-subtle)] lg:pl-6">
              <CoverIdentityStudio
                ref={newCoverStudioRef}
                initialCoverUrl={npCover}
                lang={lang}
                onCoverChange={setNpCover}
                canvasHeightClass="h-[240px] sm:h-[290px] lg:h-[325px]"
              />
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex justify-end gap-2">
            <button
              type="button"
              onClick={onCloseNewProjectModal}
              className="h-[34px] px-4 text-xs font-medium tactile-btn-secondary"
            >
              {lang === 'id' ? 'Batal' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary"
            >
              {lang === 'id' ? 'Buat Proyek' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  // === Edit Existing Project Cover Modal ===
  const editCoverProject = editCoverProjectId
    ? projects.find((p) => p.id === editCoverProjectId) || null
    : null;

  const editCoverModal = editCoverProject ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto"
      onClick={() => setEditCoverProjectId(null)}
    >
      <div
        className="w-full max-w-2xl tactile-modal overflow-hidden animate-plane-modal my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--ink-1-soft)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">
              {lang === 'id' ? 'Cover Identity Proyek' : 'Project Cover Identity'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
              {editCoverProject.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditCoverProjectId(null)}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6">
          <CoverIdentityStudio
            key={editCoverProject.id}
            ref={editCoverStudioRef}
            initialCoverUrl={editCoverProject.coverUrl}
            lang={lang}
            canvasHeightClass="h-[280px] sm:h-[360px]"
          />
        </div>

        <div className="px-6 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditCoverProjectId(null)}
            className="h-[34px] px-4 text-xs font-medium tactile-btn-secondary"
          >
            {lang === 'id' ? 'Batal' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveEditedCover()}
            className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary"
          >
            {lang === 'id' ? 'Simpan Cover' : 'Save Cover'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // === DIRECTORY VIEW (No active project selected) ===
  if (!activeProject) {
    const filteredProjects = projects.filter((p) => {
      if (workspaceFilter !== 'all' && p.workspaceName !== workspaceFilter) return false;
      const q = directorySearch.trim().toLowerCase();
      if (q && !p.name.toLowerCase().includes(q) && !p.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return (
      <div className="space-y-6">
        {newProjectModal}
        {editCoverModal}

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border-subtle)]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Projects
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Organize workspaces, schedules, and multi-level WBS deliverables
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1.5 h-[34px] px-3.5 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import File</span>
            </button>
            <button
              type="button"
              onClick={onOpenNewProjectModal}
              className="inline-flex items-center gap-1.5 h-[34px] px-4 text-xs font-semibold tactile-btn-primary whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Workspace Filter Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-[8px] bg-[var(--ink-3)] border border-[var(--border-subtle)]/70 p-[3px]">
            <button
              type="button"
              onClick={() => setWorkspaceFilter('all')}
              className={`h-[28px] px-3 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap ${
                workspaceFilter === 'all'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              All Workspaces
            </button>
            {uniqueWorkspaces.map((ws) => (
              <button
                key={ws}
                type="button"
                onClick={() => setWorkspaceFilter(ws)}
                className={`h-[28px] px-3 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap ${
                  workspaceFilter === ws
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {ws}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={directorySearch}
              onChange={(e) => setDirectorySearch(e.target.value)}
              placeholder="Filter projects…"
              className="tactile-well w-full h-[34px] pl-8 pr-3 text-xs"
            />
          </div>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="tactile-card overflow-hidden">
            <StippleEmptyState
              eyebrow="STUDIO DIRECTORY"
              title={lang === 'id' ? 'Belum ada proyek di sini.' : 'No projects on the shelf yet.'}
              description={
                lang === 'id'
                  ? 'Buka proyek baru atau impor jadwal Microsoft Project (.mpp / .xml) maupun lembar kerja Excel/CSV.'
                  : 'Start a fresh project workspace or import an existing Microsoft Project (.mpp / .xml) or spreadsheet.'
              }
              primaryActionLabel={lang === 'id' ? '+ Proyek Baru' : '+ New Project'}
              onPrimaryAction={onOpenNewProjectModal}
              secondaryActionLabel={lang === 'id' ? 'Impor Jadwal' : 'Import Schedule'}
              onSecondaryAction={onOpenImport}
            />
          </div>
        ) : (
          <div className="tactile-card overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
                  <th className="py-3 pl-5 pr-3">Project</th>
                  <th className="py-3 px-3">Workspace / Category</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Priority</th>
                  <th className="py-3 px-3">Target Schedule</th>
                  <th className="py-3 px-3">Completion</th>
                  <th className="py-3 pl-3 pr-5 text-right">Quick Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredProjects.map((p) => {
                  const health = projectHealthMap.get(p.id);
                  const pTasks = tasks.filter((taskItem) => taskItem.projectId === p.id);
                  const pAnalysis = taskAnalysisByProject.get(p.id) || new Map();
                  const pRadar = computeProjectRealDateSummary(pTasks, pAnalysis);
                  return (
                    <tr
                      key={p.id}
                      onContextMenu={(e) => {
                        if (shouldIgnoreContextMenu(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDirectoryProjectMenu({ projectId: p.id, x: e.clientX, y: e.clientY });
                      }}
                      className={`hover:bg-[var(--bg-surface-hover)] transition-colors ${
                        pRadar.allAlerts.length > 0 ? 'aurora-red-row' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-3">
                        <HoverProjectPreview project={p} health={health}>
                          <button
                            type="button"
                            onClick={() => onSelectProject(p.id)}
                            className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors"
                          >
                            {p.name}
                          </button>
                        </HoverProjectPreview>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-1 max-w-xs">
                          {p.description}
                        </p>
                        {pRadar.allAlerts.length > 0 && (
                          <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-red-600 dark:text-red-400">
                            <BellRing className="w-3 h-3 shrink-0" />
                            <span>
                              {pRadar.todayTasks.length > 0
                                ? `${pRadar.todayTasks.length} ${lang === 'id' ? 'hari ini' : 'today'}`
                                : ''}
                              {pRadar.todayTasks.length > 0 && pRadar.overdueTasks.length > 0
                                ? ' · '
                                : ''}
                              {pRadar.overdueTasks.length > 0
                                ? `${pRadar.overdueTasks.length} ${
                                    lang === 'id' ? 'terlambat' : 'overdue'
                                  }`
                                : ''}
                            </span>
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[var(--text-secondary)]">
                        <span className="text-[var(--text-primary)] font-medium">
                          {p.workspaceName}
                        </span>
                        <span className="mx-1.5 text-[var(--text-tertiary)]">/</span>
                        <span>{p.category}</span>
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusText status={p.status} />
                      </td>
                      <td className="py-3.5 px-3">
                        <PriorityText priority={p.priority} />
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {formatShortDate(p.startDate)} → {formatShortDate(p.targetEndDate)}
                      </td>
                      <td className="py-3.5 px-3">
                        <AsciiProgress
                          percent={health?.completionPercent ?? 0}
                          slots={8}
                          showBar={false}
                          compact
                        />
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3 text-xs font-medium">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectProject(p.id);
                              onChangeViewMode('task_sheet');
                            }}
                            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            Work Items
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectProject(p.id);
                              onChangeViewMode('board');
                            }}
                            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            Board
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectProject(p.id);
                              onChangeViewMode('gantt');
                            }}
                            className="text-[var(--accent-primary)] hover:underline"
                          >
                            Gantt
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {directoryProjectMenu &&
          (() => {
            const ctxProj = projects.find((p) => p.id === directoryProjectMenu.projectId);
            if (!ctxProj) return null;
            const items: ContextMenuItem[] = [
              {
                id: 'open-sheet',
                label: lang === 'id' ? 'Buka Work Items' : 'Open Work Items',
                icon: <Table2 className="w-3.5 h-3.5" />,
                onSelect: () => {
                  onSelectProject(ctxProj.id);
                  onChangeViewMode('task_sheet');
                },
              },
              {
                id: 'open-gantt',
                label: lang === 'id' ? 'Buka Gantt Chart' : 'Open Gantt Chart',
                icon: <GanttChartSquare className="w-3.5 h-3.5" />,
                onSelect: () => {
                  onSelectProject(ctxProj.id);
                  onChangeViewMode('gantt');
                },
              },
              {
                id: 'open-board',
                label: lang === 'id' ? 'Buka Kanban Board' : 'Open Kanban Board',
                icon: <Kanban className="w-3.5 h-3.5" />,
                onSelect: () => {
                  onSelectProject(ctxProj.id);
                  onChangeViewMode('board');
                },
              },
              {
                id: 'edit-cover',
                label: lang === 'id' ? 'Ubah Cover Identity' : 'Edit Cover Identity',
                icon: <Droplets className="w-3.5 h-3.5" />,
                dividerBefore: true,
                onSelect: () => setEditCoverProjectId(ctxProj.id),
              },
              {
                id: 'duplicate',
                label: lang === 'id' ? 'Duplikat Proyek' : 'Duplicate Project',
                icon: <Copy className="w-3.5 h-3.5" />,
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
                label:
                  ctxProj.status === 'archived'
                    ? lang === 'id'
                      ? 'Kembalikan dari Arsip'
                      : 'Restore from Archive'
                    : lang === 'id'
                      ? 'Arsipkan Proyek'
                      : 'Archive Project',
                icon: <Archive className="w-3.5 h-3.5" />,
                dividerBefore: true,
                onSelect: () =>
                  void updateProject(ctxProj.id, {
                    status: ctxProj.status === 'archived' ? 'active' : 'archived',
                  }),
              },
              {
                id: 'delete',
                label: lang === 'id' ? 'Hapus Proyek' : 'Delete Project',
                icon: <Trash2 className="w-3.5 h-3.5" />,
                danger: true,
                onSelect: () => void deleteProject(ctxProj.id),
              },
            ];
            return (
              <ProductivityContextMenu
                x={directoryProjectMenu.x}
                y={directoryProjectMenu.y}
                title={ctxProj.name}
                subtitle={`${ctxProj.workspaceName} / ${ctxProj.category}`}
                items={items}
                onClose={() => setDirectoryProjectMenu(null)}
              />
            );
          })()}
      </div>
    );
  }

  // Secondary Views menu content (shared between Desktop Dropdown and Mobile Bottom Sheet)
  const moreViewsMenuContent = (
    <div className="space-y-1">
      <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-tertiary)] flex items-center justify-between">
        <span>
          {lang === 'id' ? 'Tampilan Tambahan & MS Project' : 'Additional & MS Project Views'}
        </span>
        <span>{lang === 'id' ? 'Sematkan' : 'Pin'}</span>
      </div>
      {orderedTabs.map((tabId) => {
        const meta = TAB_META[tabId];
        if (!meta) return null;
        const Icon = meta.icon;
        const isPinned = pinnedSet.has(tabId);
        const isActive = effectiveView === tabId;

        return (
          <div
            key={tabId}
            className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 transition-colors ${
              isActive
                ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onChangeViewMode(tabId);
                setShowMoreViews(false);
              }}
              className="flex-1 flex items-center gap-2.5 text-left text-xs font-medium min-h-[32px]"
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t(meta.labelKey)}</span>
              {isPinned && (
                <span className="text-[10px] text-[var(--text-tertiary)] font-normal">
                  ({lang === 'id' ? 'Utama' : 'Primary'})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePinTab(tabId);
              }}
              title={isPinned ? 'Unpin from primary bar' : 'Pin to primary bar'}
              className={`p-1.5 rounded-md transition-colors ${
                isPinned
                  ? 'text-[var(--accent-primary)] hover:bg-[var(--bg-surface)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
              }`}
            >
              {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            </button>
          </div>
        );
      })}
    </div>
  );

  // === ACTIVE PROJECT WORKSPACE ===
  const isFullHeightDrafting =
    viewMode === 'gantt' ||
    viewMode === 'tracking_gantt' ||
    viewMode === 'task_sheet' ||
    viewMode === 'board';

  const activeMobileFilterCount =
    (taskSearch.trim() ? 1 : 0) +
    (viewMode === 'list' && statusFilter !== 'all' ? 1 : 0) +
    (priorityFilter !== 'all' ? 1 : 0) +
    (assigneeFilter !== 'all' ? 1 : 0) +
    (onlyCritical ? 1 : 0) +
    (onlyDelayed ? 1 : 0) +
    ((viewMode === 'gantt' || viewMode === 'tracking_gantt') && trackingMode ? 1 : 0);

  const resetAllTaskFilters = () => {
    setTaskSearch('');
    setStatusFilter('all');
    setPriorityFilter('all');
    setAssigneeFilter('all');
    setOnlyCritical(false);
    setOnlyDelayed(false);
  };

  return (
    <div
      className={
        isFullHeightDrafting
          ? 'flex-1 min-h-0 flex flex-col gap-1.5 md:gap-2.5'
          : 'space-y-3 md:space-y-4'
      }
    >
      {newProjectModal}
      {editCoverModal}

      {/* Project Top Header (1-Row Compact on Mobile; Full Editorial Header on Desktop) */}
      <div className="tactile-card overflow-visible shrink-0">
        {/* MOBILE 1-ROW PROJECT HEADER (< md) */}
        <div className="md:hidden px-2 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onSelectProject(null)}
              aria-label="Back to projects"
              className="min-w-[36px] min-h-[36px] rounded-[7px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] shrink-0 tactile-press"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="font-editorial text-[16px] font-medium tracking-tight text-[var(--text-primary)] truncate min-w-0 flex-1">
              {activeProject.name}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums px-1">
              {activeHealth?.completionPercent ?? 0}%
            </span>
            <button
              type="button"
              onClick={() => setShowMobileControlsSheet(true)}
              aria-label={lang === 'id' ? 'Filter dan aksi proyek' : 'Project filters and actions'}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-[7px] text-xs font-medium tactile-press whitespace-nowrap ${
                activeMobileFilterCount > 0
                  ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                  : 'tactile-btn-secondary text-[var(--text-primary)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'id' ? 'Filter' : 'Filters'}</span>
              {activeMobileFilterCount > 0 && (
                <span className="font-mono text-[10px] font-bold tabular-nums">
                  ({activeMobileFilterCount})
                </span>
              )}
            </button>
          </div>
        </div>

        {/* DESKTOP PROJECT HEADER (md+) */}
        <div
          className={`hidden md:flex ${
            isFullHeightDrafting ? 'px-4 py-3' : 'p-4 sm:p-5'
          } flex-col lg:flex-row lg:items-start justify-between gap-3`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] mb-1">
              <button
                type="button"
                onClick={() => onSelectProject(null)}
                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] font-medium transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Projects</span>
              </button>
              <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                /
              </span>
              <span>{activeProject.workspaceName}</span>
              <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                /
              </span>
              <span>{activeProject.category}</span>
            </div>

            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="font-editorial text-lg sm:text-[21px] font-medium tracking-tight text-[var(--text-primary)] leading-tight min-w-0 flex-1">
                <MarqueeText>{activeProject.name}</MarqueeText>
              </h1>
            </div>

            {!isFullHeightDrafting && activeProject.description && (
              <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)] max-w-3xl">
                {activeProject.description}
              </p>
            )}

            {/* Transparent Rollup & Schedule Metadata */}
            <div
              className={`${
                isFullHeightDrafting ? 'mt-2' : 'mt-3'
              } flex flex-wrap items-center gap-x-4 gap-y-1 text-xs`}
            >
              <AsciiProgress percent={activeHealth?.completionPercent ?? 0} slots={10} accent />
              {!isFullHeightDrafting && (
                <span className="text-[var(--text-secondary)]">
                  {activeHealth?.rollupExplanation}
                </span>
              )}
              <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                {formatFullDate(activeProject.startDate)} →{' '}
                {formatFullDate(activeProject.targetEndDate)}
              </span>
              <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                {activeHealth?.actualHoursTotal ?? 0}h / {activeHealth?.estimatedHoursTotal ?? 0}h
              </span>
            </div>
          </div>

          {/* Project Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 relative">
            <select
              value={activeProject.status}
              aria-label="Project status"
              onChange={(e) =>
                updateProject(activeProject.id, { status: e.target.value as ProjectStatus })
              }
              className="tactile-well h-[30px] px-2.5 text-xs shrink-0"
            >
              <option value="planning">○ Planning</option>
              <option value="active">◐ Active</option>
              <option value="at_risk">△ At Risk</option>
              <option value="on_hold">‖ On Hold</option>
              <option value="completed">● Completed</option>
            </select>

            <select
              value={activeProject.progressRollupMode}
              aria-label="Progress calculation method"
              onChange={(e) =>
                updateProject(activeProject.id, {
                  progressRollupMode: e.target.value as ProgressRollupMode,
                })
              }
              className="tactile-well h-[30px] px-2.5 text-xs"
            >
              <option value="weighted">Rollup: Weighted</option>
              <option value="average">Rollup: Average</option>
              <option value="manual">Rollup: Manual</option>
            </select>

            <button
              type="button"
              onClick={() => setEditCoverProjectId(activeProject.id)}
              className="inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-btn-secondary whitespace-nowrap"
            >
              <Droplets className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Cover' : 'Cover'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowProjectDetails((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap ${
                showProjectDetails
                  ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)]'
                  : 'tactile-btn-secondary'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Notes &amp; Files ({activeProject.attachments.length})</span>
            </button>

            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setShowExportMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 h-[30px] px-3 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>

              {showExportMenu && (
                <div className="absolute right-0 mt-1.5 w-64 tactile-menu z-40 py-1 text-xs animate-plane-modal">
                  <button
                    type="button"
                    onClick={async () => {
                      setShowExportMenu(false);
                      const { validation } = await validateAndExportMsProjectXml(
                        activeProject,
                        projectTasks
                      );
                      pushToast(
                        'Exported MSPDI XML',
                        validation
                          ? `Validated ${validation.taskCount} tasks & ${validation.dependencyCount} links.`
                          : 'Microsoft Project XML (.xml) downloaded.',
                        'accent'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    Microsoft Project XML (.xml)
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setShowExportMenu(false);
                      const res = await requestNativeMppExport(activeProject, projectTasks);
                      pushToast(
                        res.ok ? 'Exported Native .mpp' : 'Native .mpp Sidecar Required',
                        res.message,
                        res.ok ? 'accent' : 'warning'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    Microsoft Project Binary (.mpp)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportProjectToTraxsJson(activeProject, projectTasks);
                      setShowExportMenu(false);
                      pushToast(
                        'Saved Native Snapshot',
                        'Totale Traxs (.traxs.json) downloaded.',
                        'accent'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    Totale Traxs Native (.traxs.json)
                  </button>
                  <div className="border-t border-[var(--border-subtle)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      void (async () => {
                        try {
                          await exportProjectToSpreadsheet(activeProject, projectTasks, 'xlsx');
                          pushToast('Exported Excel', 'Excel workbook (.xlsx) downloaded.');
                        } catch {
                          pushToast(
                            'Export failed',
                            'Could not generate Excel workbook (.xlsx).',
                            'warning'
                          );
                        }
                      })();
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    Excel Workbook (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      void (async () => {
                        try {
                          await exportProjectToSpreadsheet(activeProject, projectTasks, 'csv');
                          pushToast('Exported CSV', 'Comma-separated schedule (.csv) downloaded.');
                        } catch {
                          pushToast(
                            'Export failed',
                            'Could not generate CSV spreadsheet.',
                            'warning'
                          );
                        }
                      })();
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    CSV Spreadsheet (.csv)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportProjectToGanttSvg(activeProject, projectTasks, ganttColors);
                      setShowExportMenu(false);
                      pushToast('Exported SVG Gantt', 'Vector Gantt chart (.svg) downloaded.');
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    Vector Gantt Chart (.svg)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      window.print();
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  >
                    Print / Save PDF Report
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Real-Date Schedule Radar: Running Text Ticker in Project Header */}
        {activeRealDateSummary.allAlerts.length > 0 && (
          <div className="border-t border-red-500/30 bg-red-500/[0.06] dark:bg-red-500/[0.12] px-3 md:px-4 py-1.5 flex items-center gap-2.5 overflow-hidden">
            <div className="inline-flex items-center gap-1.5 shrink-0 font-mono text-[11px] font-semibold text-red-600 dark:text-red-400">
              <BellRing className="w-3.5 h-3.5 shrink-0" />
              <span className="whitespace-nowrap">
                {lang === 'id' ? 'JADWAL REAL' : 'LIVE SCHEDULE'}
              </span>
              <span className="tabular-nums">({activeRealDateSummary.allAlerts.length})</span>
            </div>

            <div className="header-ticker-viewport flex-1 min-w-0">
              <div
                className="header-ticker-track"
                style={
                  {
                    '--ticker-duration': `${Math.max(
                      18,
                      activeRealDateSummary.allAlerts.length * 7
                    )}s`,
                  } as React.CSSProperties
                }
              >
                {[0, 1].map((dupIdx) => (
                  <div
                    key={dupIdx}
                    aria-hidden={dupIdx === 1}
                    className="inline-flex items-center gap-5 pr-8"
                  >
                    {activeRealDateSummary.allAlerts.map((alert) => (
                      <button
                        key={`${dupIdx}_${alert.task.id}`}
                        type="button"
                        tabIndex={dupIdx === 1 ? -1 : 0}
                        onClick={() => onSelectTask(alert.task)}
                        className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-[var(--text-primary)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
                      >
                        <span className="font-mono text-[10px] font-semibold text-red-600 dark:text-red-400">
                          {alert.kind === 'overdue'
                            ? lang === 'id'
                              ? '[TERLAMBAT]'
                              : '[OVERDUE]'
                            : lang === 'id'
                              ? '[HARI INI]'
                              : '[TODAY]'}
                        </span>
                        <span className="font-medium">{alert.task.name}</span>
                        <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                          ({formatShortDate(alert.startDate)} → {formatShortDate(alert.endDate)})
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Project Dossier */}
        {showProjectDetails && (
          <div className="px-5 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-3">
              <label className="block text-xs font-semibold text-[var(--text-primary)]">
                Project Notes
              </label>
              <textarea
                rows={4}
                value={activeProject.notes}
                onChange={(e) => updateProject(activeProject.id, { notes: e.target.value })}
                placeholder="Executive notes, key assumptions, or contractor contacts…"
                className="tactile-well w-full p-3 text-xs"
              />
              {activeProject.progressRollupMode === 'manual' && (
                <div className="flex items-center gap-3 pt-1">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Manual Completion Override:
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={activeProject.manualProgress}
                    onChange={(e) =>
                      updateProject(activeProject.id, { manualProgress: Number(e.target.value) })
                    }
                    className="w-40 tactile-range"
                  />
                  <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
                    {activeProject.manualProgress}%
                  </span>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Reference Attachments
                  </span>
                  <label className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer">
                    <Paperclip className="w-3 h-3" />
                    <span>Attach File</span>
                    <input type="file" onChange={handleAttachProjectFile} className="hidden" />
                  </label>
                </div>
                {activeProject.attachments.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No reference documents attached yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    {activeProject.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="px-3 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {att.name}
                        </span>
                        <span className="font-mono text-[var(--text-secondary)] shrink-0 ml-2">
                          {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                <span className="text-xs text-[var(--text-secondary)]">
                  Team: {activeProject.teamMembers.join(', ')}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteProject(activeProject.id);
                    onSelectProject(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Project</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Streamlined Plane Tab Bar: Primary Pinned Views (Work Items, Board, Gantt, Overview) + More Views Dropdown */}
        <div className="px-2 md:px-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-1.5 rounded-b-lg">
          <div className="flex items-center gap-0.5 min-w-0 flex-1 md:flex-initial">
            <nav
              className="flex items-center gap-0.5 overflow-x-auto no-scrollbar select-none min-w-0"
              aria-label="Primary project views"
            >
              {primaryTabs.map((tabId) => {
                const meta = TAB_META[tabId];
                if (!meta) return null;
                const Icon = meta.icon;
                const active = effectiveView === tabId;
                const isDragged = dragTabId === tabId;
                const isDropTarget = hoverTabId === tabId && dragTabId && dragTabId !== tabId;

                return (
                  <div
                    key={tabId}
                    data-project-tab-id={tabId}
                    onPointerDown={(e) => {
                      if (!isMobile) handleTabPointerDown(e, tabId, false);
                    }}
                    className={`relative inline-flex items-center transition-colors whitespace-nowrap shrink-0 group ${
                      active
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    } ${isDragged ? 'opacity-50 bg-[var(--accent-tint)]' : ''} ${
                      isDropTarget
                        ? 'bg-[var(--accent-tint)] ring-1 ring-inset ring-[var(--accent-primary)]'
                        : ''
                    }`}
                  >
                    <Tooltip content={t('tab.drag_hint')} side="bottom">
                      <span
                        onPointerDown={(e) => handleTabPointerDown(e, tabId, true)}
                        className="hidden md:flex pl-1 pr-0.5 py-2 text-[var(--text-tertiary)] opacity-60 group-hover:opacity-100 cursor-grab active:cursor-grabbing touch-none items-center"
                        aria-label="Drag to reorder tab"
                      >
                        <GripVertical className="w-3 h-3" />
                      </span>
                    </Tooltip>
                    <button
                      type="button"
                      onClick={() => {
                        if (!dragTabId) onChangeViewMode(tabId);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 md:pr-3 md:pl-1 py-2 min-h-[38px] text-xs font-medium whitespace-nowrap"
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${active ? 'text-[var(--accent-primary)]' : ''}`}
                      />
                      <span>{t(meta.labelKey)}</span>
                    </button>
                    {active && (
                      <motion.span
                        layoutId="project-tab-underline"
                        transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                        className="absolute bottom-0 left-1 right-1 h-[2px] bg-[var(--accent-primary)] rounded-full"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })}
            </nav>

            {/* More Views Dropdown / Mobile Bottom Sheet Trigger */}
            <div className="relative shrink-0" ref={moreViewsRef}>
              <button
                type="button"
                onClick={() => setShowMoreViews((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 md:px-3 py-2 min-h-[38px] text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeSecondaryMeta
                    ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {activeSecondaryMeta ? (
                  <>
                    <activeSecondaryMeta.icon className="w-3.5 h-3.5" />
                    <span>{t(activeSecondaryMeta.labelKey)}</span>
                  </>
                ) : (
                  <>
                    <MoreHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('tab.moreViews')}</span>
                  </>
                )}
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>

              {showMoreViews && !isMobile && (
                <div className="absolute left-0 mt-1 w-64 p-2 tactile-menu z-40 animate-plane-modal">
                  {moreViewsMenuContent}
                </div>
              )}

              {isMobile && (
                <MobileGenieSheet
                  open={showMoreViews}
                  onClose={() => setShowMoreViews(false)}
                  title={t('tab.moreViews')}
                  subtitle={
                    lang === 'id'
                      ? 'Pilih tampilan atau sematkan ke bilah utama'
                      : 'Switch view or pin favorites to the primary bar'
                  }
                >
                  {moreViewsMenuContent}
                </MobileGenieSheet>
              )}
            </div>
          </div>

          {/* Saved Views Quick Switcher (Desktop inline; on mobile inside Filter & Actions Bottom Sheet) */}
          <div className="hidden md:flex items-center gap-2 py-1.5">
            <select
              value={activeSavedViewId}
              aria-label="Saved project views"
              onChange={(e) => {
                const found = savedViews.find((sv) => sv.id === e.target.value);
                if (found) applySavedView(found);
              }}
              className="px-2.5 py-1.5 rounded-md text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            >
              {savedViews.map((sv) => (
                <option key={sv.id} value={sv.id}>
                  View: {sv.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSaveCurrentView}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline whitespace-nowrap"
            >
              Save View
            </button>
          </div>
        </div>
      </div>

      {/* Unified Mobile Bottom Sheet: Filters, Gantt Overlays, Saved Views, Status, Rollup, Notes & Export */}
      {isMobile && (
        <MobileGenieSheet
          open={showMobileControlsSheet}
          onClose={() => setShowMobileControlsSheet(false)}
          title={lang === 'id' ? 'Filter & Aksi Proyek' : 'Project Filters & Actions'}
          subtitle={`${activeProject.workspaceName} · ${formatShortDate(activeProject.startDate)} → ${formatShortDate(activeProject.targetEndDate)}`}
        >
          <div className="space-y-4 text-xs pb-2">
            {/* Contextual View Filters / Gantt Overlays */}
            {viewMode === 'gantt' || viewMode === 'tracking_gantt' ? (
              <div className="space-y-2">
                <p className="font-mono text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">
                  {lang === 'id' ? 'Lapisan Gantt' : 'Gantt Overlays'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTrackingMode((v) => !v)}
                    className={`min-h-[40px] px-3 rounded-[7px] text-xs font-medium flex items-center justify-center gap-1.5 tactile-press ${
                      trackingMode ? 'tactile-btn-primary' : 'tactile-btn-secondary'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>{t('gantt.tracking_mode')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCriticalPath((v) => !v)}
                    className={`min-h-[40px] px-3 rounded-[7px] text-xs font-medium tactile-press ${
                      showCriticalPath
                        ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)]'
                        : 'tactile-btn-secondary text-[var(--text-secondary)]'
                    }`}
                  >
                    {t('gantt.critical_path')}
                  </button>
                  {!trackingMode && (
                    <button
                      type="button"
                      onClick={() => setShowBaseline((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-[7px] text-xs font-medium tactile-press ${
                        showBaseline
                          ? 'border border-[var(--border-strong)] bg-[var(--ink-3)] text-[var(--text-primary)]'
                          : 'tactile-btn-secondary text-[var(--text-secondary)]'
                      }`}
                    >
                      {t('gantt.baseline')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowDependencies((v) => !v)}
                    className={`min-h-[40px] px-3 rounded-[7px] text-xs font-medium tactile-press ${
                      showDependencies
                        ? 'border border-[var(--border-strong)] bg-[var(--ink-3)] text-[var(--text-primary)]'
                        : 'tactile-btn-secondary text-[var(--text-secondary)]'
                    }`}
                  >
                    {t('gantt.dependencies')}
                  </button>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {(activeProject.baselines || []).length > 0 && (
                    <select
                      value={activeProject.activeBaselineId || ''}
                      aria-label="Active baseline"
                      onChange={(e) =>
                        updateProject(activeProject.id, { activeBaselineId: e.target.value })
                      }
                      className="tactile-well flex-1 min-h-[38px] px-2.5 text-xs"
                    >
                      {(activeProject.baselines || []).map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      saveBaselineSnapshot(
                        activeProject.id,
                        `Baseline ${(activeProject.baselines?.length || 0) + 1}`
                      );
                      setShowMobileControlsSheet(false);
                    }}
                    className="min-h-[38px] px-3 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
                  >
                    {t('gantt.capture_baseline')}
                  </button>
                </div>
              </div>
            ) : (
              (viewMode === 'list' || viewMode === 'task_sheet' || viewMode === 'board') && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="font-mono text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">
                      {lang === 'id' ? 'Filter Item Kerja' : 'Filter Work Items'}
                    </p>
                    {activeMobileFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={resetAllTaskFilters}
                        className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        {lang === 'id' ? 'Reset filter' : 'Reset filters'}
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={taskSearch}
                      onChange={(e) => setTaskSearch(e.target.value)}
                      placeholder={
                        lang === 'id' ? 'Cari item kerja atau WBS…' : 'Filter work items…'
                      }
                      className="tactile-well w-full min-h-[40px] pl-8 pr-3 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {viewMode === 'list' && (
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
                        aria-label="Filter by status"
                        className="tactile-well min-h-[38px] px-2.5 text-xs"
                      >
                        <option value="all">All States</option>
                        <option value="not_started">Not started</option>
                        <option value="in_progress">In progress</option>
                        <option value="in_review">In review</option>
                        <option value="blocked">Blocked</option>
                        <option value="completed">Completed</option>
                      </select>
                    )}
                    <select
                      value={priorityFilter}
                      onChange={(e) => setPriorityFilter(e.target.value as PriorityLevel | 'all')}
                      aria-label="Filter by priority"
                      className="tactile-well min-h-[38px] px-2.5 text-xs"
                    >
                      <option value="all">All Priorities</option>
                      <option value="critical">Critical</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    <select
                      value={assigneeFilter}
                      onChange={(e) => setAssigneeFilter(e.target.value)}
                      aria-label="Filter by assignee"
                      className="tactile-well min-h-[38px] px-2.5 text-xs"
                    >
                      <option value="all">All Assignees</option>
                      {uniqueAssignees.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setOnlyCritical((v) => !v)}
                      className={`min-h-[38px] px-3 rounded-[7px] text-xs tactile-press ${
                        onlyCritical
                          ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)] font-medium'
                          : 'tactile-btn-secondary text-[var(--text-secondary)]'
                      }`}
                    >
                      Critical only
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyDelayed((v) => !v)}
                      className={`min-h-[38px] px-3 rounded-[7px] text-xs tactile-press ${
                        onlyDelayed
                          ? 'border border-[var(--red-6)] bg-[var(--red-3)] text-[var(--red-11)] font-medium'
                          : 'tactile-btn-secondary text-[var(--text-secondary)]'
                      }`}
                    >
                      Delayed only
                    </button>
                  </div>
                </div>
              )
            )}

            {/* Project Settings: Status, Rollup & Saved Views */}
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
              <p className="font-mono text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">
                {lang === 'id' ? 'Pengaturan & Tampilan Proyek' : 'Project Settings & Saved Views'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={activeProject.status}
                  aria-label="Project status"
                  onChange={(e) =>
                    updateProject(activeProject.id, { status: e.target.value as ProjectStatus })
                  }
                  className="tactile-well min-h-[38px] px-2.5 text-xs"
                >
                  <option value="planning">○ Planning</option>
                  <option value="active">◐ Active</option>
                  <option value="at_risk">△ At Risk</option>
                  <option value="on_hold">‖ On Hold</option>
                  <option value="completed">● Completed</option>
                </select>

                <select
                  value={activeProject.progressRollupMode}
                  aria-label="Progress calculation method"
                  onChange={(e) =>
                    updateProject(activeProject.id, {
                      progressRollupMode: e.target.value as ProgressRollupMode,
                    })
                  }
                  className="tactile-well min-h-[38px] px-2.5 text-xs"
                >
                  <option value="weighted">Rollup: Weighted</option>
                  <option value="average">Rollup: Average</option>
                  <option value="manual">Rollup: Manual</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={activeSavedViewId}
                  aria-label="Saved project views"
                  onChange={(e) => {
                    const found = savedViews.find((sv) => sv.id === e.target.value);
                    if (found) applySavedView(found);
                  }}
                  className="tactile-well flex-1 min-h-[38px] px-2.5 text-xs"
                >
                  {savedViews.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      View: {sv.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleSaveCurrentView}
                  className="tactile-btn-secondary min-h-[38px] px-3 text-xs font-medium whitespace-nowrap"
                >
                  Save View
                </button>
              </div>
            </div>

            {/* Project Dossier & Exports */}
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
              <p className="font-mono text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">
                {lang === 'id' ? 'Catatan & Ekspor' : 'Notes & Export'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditCoverProjectId(activeProject.id);
                    setShowMobileControlsSheet(false);
                  }}
                  className="tactile-btn-secondary min-h-[40px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium"
                >
                  <Droplets className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Cover Identity' : 'Cover Identity'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowProjectDetails((v) => !v);
                    setShowMobileControlsSheet(false);
                  }}
                  className="tactile-btn-secondary min-h-[40px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Notes ({activeProject.attachments.length})</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setShowMobileControlsSheet(false);
                    const { validation } = await validateAndExportMsProjectXml(
                      activeProject,
                      projectTasks
                    );
                    pushToast(
                      'Exported MSPDI XML',
                      validation
                        ? `Validated ${validation.taskCount} tasks & ${validation.dependencyCount} links.`
                        : 'Microsoft Project XML (.xml) downloaded.',
                      'accent'
                    );
                  }}
                  className="tactile-btn-secondary min-h-[40px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>MS Project XML</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileControlsSheet(false);
                    void (async () => {
                      try {
                        await exportProjectToSpreadsheet(activeProject, projectTasks, 'xlsx');
                        pushToast('Exported Excel', 'Excel workbook (.xlsx) downloaded.');
                      } catch {
                        pushToast(
                          'Export failed',
                          'Could not generate Excel workbook (.xlsx).',
                          'warning'
                        );
                      }
                    })();
                  }}
                  className="tactile-btn-secondary min-h-[40px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportProjectToTraxsJson(activeProject, projectTasks);
                    setShowMobileControlsSheet(false);
                    pushToast(
                      'Saved Native Snapshot',
                      'Totale Traxs (.traxs.json) downloaded.',
                      'accent'
                    );
                  }}
                  className="tactile-btn-secondary min-h-[40px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Snapshot (.json)</span>
                </button>
              </div>
            </div>
          </div>
        </MobileGenieSheet>
      )}

      {/* Contextual Filter / Display Options / Gantt Overlay Bar (Desktop inline; mobile uses Bottom Sheet above) */}
      {(viewMode === 'list' ||
        viewMode === 'task_sheet' ||
        viewMode === 'board' ||
        viewMode === 'gantt' ||
        viewMode === 'tracking_gantt') && (
        <div className="hidden md:flex flex-wrap items-center justify-between gap-2 shrink-0">
          {viewMode === 'gantt' || viewMode === 'tracking_gantt' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Tooltip content={t('gantt.tracking_tooltip')} side="bottom">
                <button
                  type="button"
                  onClick={() => setTrackingMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap ${
                    trackingMode ? 'tactile-btn-primary' : 'tactile-btn-secondary'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{t('gantt.tracking_mode')}</span>
                </button>
              </Tooltip>

              <Tooltip
                content="Highlight zero-slack activities driving project finish date"
                side="bottom"
              >
                <button
                  type="button"
                  onClick={() => setShowCriticalPath((v) => !v)}
                  className={`h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap ${
                    showCriticalPath
                      ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)]'
                      : 'tactile-btn-secondary text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t('gantt.critical_path')}
                </button>
              </Tooltip>

              {!trackingMode && (
                <Tooltip
                  content="Show thin baseline reference bar underneath task bars"
                  side="bottom"
                >
                  <button
                    type="button"
                    onClick={() => setShowBaseline((v) => !v)}
                    className={`h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap ${
                      showBaseline
                        ? 'border border-[var(--border-strong)] bg-[var(--ink-3)] text-[var(--text-primary)]'
                        : 'tactile-btn-secondary text-[var(--text-secondary)]'
                    }`}
                  >
                    {t('gantt.baseline')}
                  </button>
                </Tooltip>
              )}

              <Tooltip content="Toggle predecessor-to-successor connector arrows" side="bottom">
                <button
                  type="button"
                  onClick={() => setShowDependencies((v) => !v)}
                  className={`h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap ${
                    showDependencies
                      ? 'border border-[var(--border-strong)] bg-[var(--ink-3)] text-[var(--text-primary)]'
                      : 'tactile-btn-secondary text-[var(--text-secondary)]'
                  }`}
                >
                  {t('gantt.dependencies')}
                </button>
              </Tooltip>

              {(activeProject.baselines || []).length > 0 && (
                <select
                  value={activeProject.activeBaselineId || ''}
                  aria-label="Active baseline"
                  onChange={(e) =>
                    updateProject(activeProject.id, { activeBaselineId: e.target.value })
                  }
                  className="tactile-well h-[30px] px-2.5 text-xs"
                >
                  {(activeProject.baselines || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}

              <Tooltip
                content="Snapshot current dates as a new baseline for variance tracking"
                side="bottom"
              >
                <button
                  type="button"
                  onClick={() =>
                    saveBaselineSnapshot(
                      activeProject.id,
                      `Baseline ${(activeProject.baselines?.length || 0) + 1}`
                    )
                  }
                  className="h-[30px] px-3 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
                >
                  {t('gantt.capture_baseline')}
                </button>
              </Tooltip>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={taskSearch}
                    onChange={(e) => setTaskSearch(e.target.value)}
                    placeholder="Filter work items…"
                    className="tactile-well w-full h-[30px] pl-8 pr-2.5 text-xs"
                  />
                </div>

                {viewMode === 'list' && (
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
                    aria-label="Filter by status"
                    className="tactile-well h-[30px] px-2.5 text-xs"
                  >
                    <option value="all">All States</option>
                    <option value="not_started">Not started</option>
                    <option value="in_progress">In progress</option>
                    <option value="in_review">In review</option>
                    <option value="blocked">Blocked</option>
                    <option value="completed">Completed</option>
                  </select>
                )}

                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as PriorityLevel | 'all')}
                  aria-label="Filter by priority"
                  className="tactile-well h-[30px] px-2.5 text-xs"
                >
                  <option value="all">All Priorities</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>

                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  aria-label="Filter by assignee"
                  className="tactile-well h-[30px] px-2.5 text-xs"
                >
                  <option value="all">All Assignees</option>
                  {uniqueAssignees.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setOnlyCritical((v) => !v)}
                  className={`h-[30px] px-2.5 rounded-[6px] text-xs whitespace-nowrap tactile-press ${
                    onlyCritical
                      ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)] font-medium'
                      : 'tactile-btn-secondary text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Critical only
                </button>

                <button
                  type="button"
                  onClick={() => setOnlyDelayed((v) => !v)}
                  className={`h-[30px] px-2.5 rounded-[6px] text-xs whitespace-nowrap tactile-press ${
                    onlyDelayed
                      ? 'border border-[var(--red-6)] bg-[var(--red-3)] text-[var(--red-11)] font-medium'
                      : 'tactile-btn-secondary text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Delayed only
                </button>
              </div>

              {/* Display Options Popover */}
              <DisplayOptionsPopover
                options={displayOptions}
                onChange={handleDisplayOptionsChange}
                lang={lang}
              />
            </>
          )}
        </div>
      )}

      {/* Synchronized View Body (Dynamic Full-Height for Gantt, Work Items, and Board) */}
      <div className={isFullHeightDrafting ? 'flex-1 min-h-0 flex flex-col' : ''}>
        <Suspense fallback={<AsciiSkeleton rows={6} />}>
          {viewMode === 'overview' && (
            <ProjectOverviewTab
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              health={activeHealth ?? null}
              onSelectTask={onSelectTask}
              onOpenAssistant={onOpenAssistant}
            />
          )}

          {viewMode === 'task_sheet' && (
            <TaskSheetView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              searchQuery={taskSearch}
              priorityFilter={priorityFilter}
              assigneeFilter={assigneeFilter}
              onlyCritical={onlyCritical}
              onlyDelayed={onlyDelayed}
              displayOptions={displayOptions}
              onSelectTask={onSelectTask}
            />
          )}

          {viewMode === 'list' && (
            <TaskListView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              searchQuery={taskSearch}
              statusFilter={statusFilter}
              priorityFilter={priorityFilter}
              assigneeFilter={assigneeFilter}
              onlyCritical={onlyCritical}
              onlyDelayed={onlyDelayed}
              onSelectTask={onSelectTask}
            />
          )}

          {viewMode === 'board' && (
            <KanbanBoardView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              searchQuery={taskSearch}
              priorityFilter={priorityFilter}
              assigneeFilter={assigneeFilter}
              onlyCritical={onlyCritical}
              onlyDelayed={onlyDelayed}
              displayOptions={displayOptions}
              onSelectTask={onSelectTask}
            />
          )}

          {(viewMode === 'gantt' || viewMode === 'tracking_gantt') && (
            <GanttChartView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              showBaseline={trackingMode ? true : showBaseline}
              showCriticalPath={showCriticalPath}
              showDependencies={showDependencies}
              trackingMode={trackingMode}
              onToggleTrackingMode={() => setTrackingMode((v) => !v)}
              onSelectTask={onSelectTask}
            />
          )}

          {viewMode === 'resource_sheet' && (
            <ResourceSheetView project={activeProject} tasks={projectTasks} />
          )}

          {viewMode === 'resource_usage' && (
            <ResourceUsageView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              onSelectTask={onSelectTask}
            />
          )}

          {viewMode === 'network' && (
            <NetworkDiagramView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              onSelectTask={onSelectTask}
            />
          )}

          {viewMode === 'calendar' && (
            <CalendarPage scopedProject={activeProject} onSelectTask={onSelectTask} />
          )}

          {viewMode === 'timeline' && (
            <TimelineSummaryView
              project={activeProject}
              tasks={projectTasks}
              analysisMap={activeAnalysisMap}
              onSelectTask={onSelectTask}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
};
