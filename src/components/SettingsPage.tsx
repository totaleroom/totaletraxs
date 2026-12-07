import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarClock,
  Check,
  Download,
  FolderCog,
  FolderSync,
  Globe,
  Hand,
  HardDrive,
  Keyboard,
  LayoutGrid,
  Lock,
  Maximize2,
  Monitor,
  Moon,
  Palette,
  PanelRight,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  AppLanguage,
  CustomResourceColumn,
  GanttCustomColors,
  PeekMode,
  ProgressRollupMode,
  ProjectViewMode,
  ThemeMode,
} from '../types/project';
import { exportPortableWorkspaceBackup } from '../lib/importers';
import { GANTT_COLOR_THEMES, getThemeById, resolveGanttColors } from '../lib/ganttThemes';
import { DEFAULT_PROJECT_TAB_ORDER, normalizeProjectTabOrder, translate } from '../lib/i18n';
import { PWAInstallButton } from './ui/EditorialPrimitives';
import { TACTILE_WELL_COMPACT, TACTILE_WELL_INPUT, TactileSegmented } from './ui/TactileUI';
import { BUILTIN_RESOURCE_COLUMNS } from './views/ResourceSheetView';
import { VisualStudioPanel } from './ui/VisualStudioPanel';
import { LiquidDitherNavHighlight } from './ui/LiquidDitherNavHighlight';
import { formatByteSize } from '../lib/localVault';
import { CrossDeviceSyncCard } from './CrossDeviceSyncCard';
import { useAuth } from '../context/AuthContext';

type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'workspace'
  | 'scheduling'
  | 'resources'
  | 'interaction'
  | 'notifications'
  | 'sync';

const DAYS = [
  { idx: 0, label: 'Sun' },
  { idx: 1, label: 'Mon' },
  { idx: 2, label: 'Tue' },
  { idx: 3, label: 'Wed' },
  { idx: 4, label: 'Thu' },
  { idx: 5, label: 'Fri' },
  { idx: 6, label: 'Sat' },
];

const COLOR_TOKENS: { key: keyof GanttCustomColors; label: string }[] = [
  { key: 'standardBg', label: 'Standard Bar Fill' },
  { key: 'standardBorder', label: 'Standard Border' },
  { key: 'progressFill', label: 'Standard Progress' },
  { key: 'criticalBg', label: 'Critical Bar Fill' },
  { key: 'criticalBorder', label: 'Critical Border' },
  { key: 'criticalFill', label: 'Critical Progress' },
  { key: 'delayedBg', label: 'Delayed Bar Fill' },
  { key: 'delayedBorder', label: 'Delayed Border' },
  { key: 'delayedFill', label: 'Delayed Progress' },
  { key: 'milestone', label: 'Milestone Diamond' },
  { key: 'summary', label: 'Summary Bracket' },
  { key: 'baseline', label: 'Baseline Bar' },
];

const TAB_LABEL_KEYS: Record<string, string> = {
  overview: 'tab.overview',
  gantt: 'tab.gantt',
  task_sheet: 'tab.task_sheet',
  resource_sheet: 'tab.resource_sheet',
  resource_usage: 'tab.resource_usage',
  network: 'tab.network',
  calendar: 'tab.calendar',
  timeline: 'tab.timeline',
  board: 'tab.board',
};

interface SettingsPageProps {
  onOpenImport: () => void;
  onLockToPortal?: () => void;
  initialSection?: SettingsSectionId;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onOpenImport,
  onLockToPortal,
  initialSection,
}) => {
  const { account, currentDevice, logout } = useAuth();
  const {
    user,
    vaultMeta,
    vaultSyncState,
    vaultEnv,
    vaultStorageBytes,
    lastDiskSyncIso,
    storagePersistence,
    refreshStoragePersistence,
    projects,
    tasks,
    timeEntries,
    activityLogs,
    preferences,
    updateLocalProfile,
    connectNativeVaultFolder,
    connectBrowserVault,
    syncVaultFolderNow,
    createDiskBackupSnapshot,
    updatePreferences,
    loadShowcaseTemplate,
    resetDemoWorkspace,
    clearAllWorkspaceData,
    pushToast,
  } = useWorkspace();

  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSection || 'general'
  );
  const [newDefType, setNewDefType] = useState('');
  const [newDefColLabel, setNewDefColLabel] = useState('');
  const [newDefColType, setNewDefColType] = useState<'text' | 'number' | 'currency'>('text');
  const [profileName, setProfileName] = useState(
    user?.displayName || preferences.displayName || 'Workspace Owner'
  );
  const [workspaceLabel, setWorkspaceLabel] = useState(user?.workspaceLabel || 'Primary Studio');
  const [profileEmail, setProfileEmail] = useState(user?.email || '');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingData, setClearingData] = useState(false);
  const [confirmResetTemplate, setConfirmResetTemplate] = useState(false);
  const [loadingTemplate, setLoadingTemplate] = useState(false);

  const ganttColors = useMemo(
    () => resolveGanttColors(preferences.ganttThemeId, preferences.ganttCustomColors),
    [preferences.ganttThemeId, preferences.ganttCustomColors]
  );
  const activeTheme = useMemo(
    () => getThemeById(preferences.ganttThemeId),
    [preferences.ganttThemeId]
  );
  const orderedTabs = useMemo(
    () => normalizeProjectTabOrder(preferences.projectTabOrder),
    [preferences.projectTabOrder]
  );

  const SECTIONS: {
    id: SettingsSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'general', label: t('settings.cat.general'), icon: Globe },
    { id: 'appearance', label: t('settings.cat.appearance'), icon: Palette },
    { id: 'workspace', label: t('settings.cat.workspace'), icon: LayoutGrid },
    { id: 'scheduling', label: t('settings.cat.scheduling'), icon: CalendarClock },
    { id: 'resources', label: t('settings.cat.resources'), icon: Users },
    { id: 'interaction', label: t('settings.cat.interaction'), icon: Hand },
    { id: 'notifications', label: t('settings.cat.notifications'), icon: Bell },
    { id: 'sync', label: t('settings.cat.sync'), icon: ShieldCheck },
  ];

  const toggleWorkingDay = (dayIdx: number) => {
    const exists = preferences.workingDays.includes(dayIdx);
    const next = exists
      ? preferences.workingDays.filter((d) => d !== dayIdx)
      : [...preferences.workingDays, dayIdx].toSorted((a, b) => a - b);
    updatePreferences({ workingDays: next });
  };

  const moveTab = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= orderedTabs.length) return;
    const next = [...orderedTabs];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    updatePreferences({ projectTabOrder: next });
  };

  const toggleDefaultHiddenCol = (colId: string) => {
    const current = new Set(preferences.defaultHiddenResourceColumns || []);
    if (current.has(colId)) current.delete(colId);
    else current.add(colId);
    updatePreferences({ defaultHiddenResourceColumns: Array.from(current) });
  };

  const handleAddDefaultResourceType = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newDefType.trim();
    if (!cleaned) return;
    const existing = preferences.defaultCustomResourceTypes || [];
    if (existing.some((x) => x.toLowerCase() === cleaned.toLowerCase())) return;
    updatePreferences({ defaultCustomResourceTypes: [...existing, cleaned.slice(0, 40)] });
    setNewDefType('');
    pushToast('Default type saved', `"${cleaned}" will appear in all Resource Sheets.`);
  };

  const handleAddDefaultResourceCol = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newDefColLabel.trim();
    if (!label) return;
    const existing = preferences.defaultCustomResourceColumns || [];
    const col: CustomResourceColumn = {
      id: `def_${label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 18)}_${Date.now().toString(36).slice(-3)}`,
      label: label.slice(0, 40),
      type: newDefColType,
    };
    updatePreferences({ defaultCustomResourceColumns: [...existing, col] });
    setNewDefColLabel('');
    pushToast('Default parameter saved', `"${label}" added for new projects.`);
  };

  const handleExportBackup = () => {
    exportPortableWorkspaceBackup({
      schemaVersion: '2.0',
      exportedAtIso: new Date().toISOString(),
      app: 'Totale Traxs',
      preferences,
      projects,
      tasks,
      timeEntries,
      activityLogs,
    });
    pushToast(
      'Portable backup exported',
      `Downloaded ${projects.length} projects, ${tasks.length} activities, and ${timeEntries.length} time entries.`,
      'accent'
    );
  };

  const handleEnableWebNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      pushToast('Not supported', 'Web Notifications are unavailable in this browser.', 'warning');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      pushToast('Notifications enabled', 'Reminders and timer completions are active.', 'accent');
    } else {
      pushToast('Permission declined', 'Notifications remain muted.', 'warning');
    }
  };

  const notifStatus =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-[var(--border-subtle)]">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          {t('settings.title')}
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">{t('settings.subtitle')}</p>
      </div>

      {/* 2-Column Categorized Settings Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Category Navigation Rail */}
        <nav
          aria-label="Settings categories"
          className="lg:col-span-3 tactile-card p-1.5 flex lg:flex-col gap-1 overflow-x-auto"
        >
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`relative flex items-center gap-2.5 px-3 py-2 min-h-[36px] rounded-[8px] text-xs font-medium text-left whitespace-nowrap transition-colors tactile-press ${
                  active
                    ? 'text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]/70'
                }`}
              >
                {active && (
                  <LiquidDitherNavHighlight
                    layoutId="settings-category-nav-highlight"
                    roundedClass="rounded-[8px]"
                  />
                )}
                <Icon
                  className={`w-4 h-4 shrink-0 relative z-10 ${
                    active ? 'text-[var(--accent-primary)]' : ''
                  }`}
                />
                <span className="relative z-10">{sec.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Category Content Pane */}
        <div className="lg:col-span-9 space-y-6">
          {/* 1. GENERAL & LANGUAGE */}
          {activeSection === 'general' && (
            <section className="tactile-card p-6 space-y-6">
              <div className="pb-3 border-b border-[var(--border-subtle)]">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {t('settings.cat.general')}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Profile display identity and bilingual interface language
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                    Workspace Display Name
                  </label>
                  <input
                    type="text"
                    value={preferences.displayName}
                    onChange={(e) => updatePreferences({ displayName: e.target.value })}
                    className={TACTILE_WELL_INPUT}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                    {t('settings.language_label')}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['en', 'English', 'Default editorial labels'],
                        ['id', 'Bahasa Indonesia', 'Antarmuka & panduan ID'],
                      ] as [AppLanguage, string, string][]
                    ).map(([code, name, desc]) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => {
                          updatePreferences({ language: code });
                          pushToast(
                            code === 'id' ? 'Bahasa diperbarui' : 'Language updated',
                            code === 'id'
                              ? 'Antarmuka sekarang menggunakan Bahasa Indonesia.'
                              : 'Interface switched to English.',
                            'accent'
                          );
                        }}
                        className={`p-3 rounded-[8px] text-left border transition-all tactile-press ${
                          lang === code
                            ? 'border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">{name}</span>
                          {lang === code && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <span className="text-[11px] text-[var(--text-secondary)] block mt-0.5">
                          {desc}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 2. APPEARANCE & GANTT COLOR STUDIO */}
          {activeSection === 'appearance' && (
            <section className="tactile-card p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('settings.cat.appearance')}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Customize Gantt bar color pairs and custom hex tokens while keeping the main
                    workspace clean and tactile
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updatePreferences({ ganttThemeId: 'astryx_ink', ganttCustomColors: undefined });
                    pushToast('Palette reset', 'Restored Astryx Ink default Gantt palette.');
                  }}
                  className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Palette
                </button>
              </div>

              {/* Enriched Live Visual & Typography Studio */}
              <VisualStudioPanel
                lang={lang === 'id' ? 'id' : 'en'}
                onNotify={(title, detail, tone) => pushToast(title, detail, tone)}
              />

              <div className="border-t border-[var(--border-subtle)] pt-5 space-y-4">
                {/* Interface Theme (Light / Dark / System) */}
                <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2.5">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {lang === 'id'
                        ? 'Tema Antarmuka (Light & Dark)'
                        : 'Interface Theme (Light & Dark)'}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {lang === 'id'
                        ? 'Pilih tampilan terang, gelap, atau ikuti preferensi sistem perangkat Anda.'
                        : 'Switch seamlessly between Light, Dark, or follow your OS theme.'}
                    </p>
                  </div>
                  <TactileSegmented<ThemeMode>
                    layoutId="settings-theme-mode"
                    fullWidth
                    value={preferences.themeMode || 'system'}
                    onChange={(mode) => updatePreferences({ themeMode: mode })}
                    options={[
                      {
                        value: 'light',
                        label: t('theme.light'),
                        icon: <Sun className="w-3.5 h-3.5" />,
                      },
                      {
                        value: 'dark',
                        label: t('theme.dark'),
                        icon: <Moon className="w-3.5 h-3.5" />,
                      },
                      {
                        value: 'system',
                        label: t('theme.system'),
                        icon: <Monitor className="w-3.5 h-3.5" />,
                      },
                    ]}
                  />
                </div>

                {/* Default Work Item Peek Mode */}
                <div className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2.5">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {lang === 'id'
                        ? 'Mode Detail Tugas (Desktop)'
                        : 'Work Item Peek Layout (Desktop)'}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {lang === 'id'
                        ? 'Atur tampilan default saat membuka detail tugas (di ponsel otomatis menjadi Genie Sheet).'
                        : 'Choose default desktop drawer layout (automatically adapts to a swipeable Genie Sheet on mobile).'}
                    </p>
                  </div>
                  <TactileSegmented<PeekMode>
                    layoutId="settings-peek-mode"
                    fullWidth
                    value={preferences.peekMode || 'side'}
                    onChange={(mode) => updatePreferences({ peekMode: mode })}
                    options={[
                      {
                        value: 'side',
                        label: t('peek.side'),
                        icon: <PanelRight className="w-3.5 h-3.5" />,
                      },
                      {
                        value: 'modal',
                        label: t('peek.modal'),
                        icon: <Square className="w-3.5 h-3.5" />,
                      },
                      {
                        value: 'full',
                        label: t('peek.full'),
                        icon: <Maximize2 className="w-3.5 h-3.5" />,
                      },
                    ]}
                  />
                </div>

                {/* Sidebar Mode */}
                <div className="flex items-center justify-between gap-4 p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Minimize Desktop Sidebar (Focus Mode)
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Collapse sidebar to a slim icon rail (shortcut: Ctrl/Cmd + B).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(preferences.sidebarCollapsed)}
                    onChange={(e) => updatePreferences({ sidebarCollapsed: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent-primary)]"
                  />
                </div>
              </div>

              {/* Live Mini Gantt Preview */}
              <div className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Live Gantt Preview —{' '}
                    {preferences.ganttCustomColors ? 'Custom Palette' : activeTheme.name}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {activeTheme.tagline}
                  </span>
                </div>
                <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[7px] p-3 space-y-2.5">
                  {/* Summary */}
                  <div className="flex items-center gap-3">
                    <span className="w-28 text-[11px] font-semibold text-[var(--text-primary)] truncate">
                      1.0 Phase Summary
                    </span>
                    <div className="flex-1">
                      <div className="h-2 w-4/5" style={{ backgroundColor: ganttColors.summary }} />
                    </div>
                  </div>
                  {/* Standard Bar */}
                  <div className="flex items-center gap-3">
                    <span className="w-28 text-[11px] text-[var(--text-secondary)] truncate">
                      1.1 Standard Task
                    </span>
                    <div className="flex-1">
                      <div
                        className="h-5 w-3/5 border relative overflow-hidden"
                        style={{
                          backgroundColor: ganttColors.standardBg,
                          borderColor: ganttColors.standardBorder,
                        }}
                      >
                        <div
                          className="h-full w-2/3"
                          style={{ backgroundColor: ganttColors.progressFill }}
                        />
                      </div>
                      <div
                        className="h-1 w-3/5 mt-0.5"
                        style={{ backgroundColor: ganttColors.baseline }}
                      />
                    </div>
                  </div>
                  {/* Critical Bar */}
                  <div className="flex items-center gap-3">
                    <span className="w-28 text-[11px] text-[var(--text-secondary)] truncate">
                      1.2 Critical Path
                    </span>
                    <div className="flex-1 flex items-center gap-3">
                      <div
                        className="h-5 w-1/2 border relative overflow-hidden"
                        style={{
                          backgroundColor: ganttColors.criticalBg,
                          borderColor: ganttColors.criticalBorder,
                        }}
                      >
                        <div
                          className="h-full w-1/2"
                          style={{ backgroundColor: ganttColors.criticalFill }}
                        />
                      </div>
                      <span
                        className="w-3 h-3 rotate-45 inline-block"
                        style={{ backgroundColor: ganttColors.milestone }}
                        title="Milestone"
                      />
                    </div>
                  </div>
                  {/* Delayed Bar */}
                  <div className="flex items-center gap-3">
                    <span className="w-28 text-[11px] text-[var(--text-secondary)] truncate">
                      1.3 Delayed Task
                    </span>
                    <div className="flex-1">
                      <div
                        className="h-5 w-2/5 border relative overflow-hidden"
                        style={{
                          backgroundColor: ganttColors.delayedBg,
                          borderColor: ganttColors.delayedBorder,
                        }}
                      >
                        <div
                          className="h-full w-1/3"
                          style={{ backgroundColor: ganttColors.delayedFill }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 12 Creative Color Pair Templates */}
              <div>
                <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2.5">
                  12 Curated Gantt Color Pair Templates
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {GANTT_COLOR_THEMES.map((theme) => {
                    const isSelected =
                      !preferences.ganttCustomColors &&
                      (preferences.ganttThemeId || 'astryx_ink') === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() =>
                          updatePreferences({
                            ganttThemeId: theme.id,
                            ganttCustomColors: undefined,
                          })
                        }
                        className={`p-3 rounded-[8px] text-left border transition-all tactile-press ${
                          isSelected
                            ? 'border-[var(--accent-6)] bg-[var(--accent-tint)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {theme.name}
                          </span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mb-2">
                          <span
                            className="h-3 flex-1 border"
                            style={{
                              backgroundColor: theme.progressFill,
                              borderColor: theme.standardBorder,
                            }}
                          />
                          <span
                            className="h-3 flex-1 border"
                            style={{
                              backgroundColor: theme.criticalFill,
                              borderColor: theme.criticalBorder,
                            }}
                          />
                          <span
                            className="h-3 w-5 border"
                            style={{
                              backgroundColor: theme.delayedFill,
                              borderColor: theme.delayedBorder,
                            }}
                          />
                          <span
                            className="w-2.5 h-2.5 rotate-45 inline-block shrink-0"
                            style={{ backgroundColor: theme.milestone }}
                          />
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          {theme.tagline}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Hex Color Picker */}
              <div className="pt-4 border-t border-[var(--border-subtle)]">
                <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2.5">
                  Custom Color Picker (Fine-Tune Individual Gantt Tokens)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {COLOR_TOKENS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs"
                    >
                      <span className="text-[var(--text-primary)] truncate">{label}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                          {ganttColors[key]}
                        </span>
                        <input
                          type="color"
                          value={ganttColors[key]}
                          onChange={(e) =>
                            updatePreferences({
                              ganttCustomColors: { ...ganttColors, [key]: e.target.value },
                            })
                          }
                          className="w-6 h-6 border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer p-0"
                        />
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* 3. WORKSPACE & PROJECT TAB ORDER */}
          {activeSection === 'workspace' && (
            <section className="tactile-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('settings.cat.workspace')}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Arrange the order of project workspace tabs (you can also drag tabs directly
                    inside any project)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updatePreferences({ projectTabOrder: [...DEFAULT_PROJECT_TAB_ORDER] });
                    pushToast('Tab order reset', 'Restored default project tab sequence.');
                  }}
                  className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Default
                </button>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-[8px] overflow-hidden">
                {orderedTabs.map((tabId: ProjectViewMode, idx: number) => (
                  <div
                    key={tabId}
                    className="px-4 py-2.5 flex items-center justify-between bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)] w-5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="font-medium text-[var(--text-primary)]">
                        {t(TAB_LABEL_KEYS[tabId] || tabId)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveTab(idx, -1)}
                        className="tactile-btn-secondary p-1.5 disabled:opacity-30"
                        aria-label="Move tab up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedTabs.length - 1}
                        onClick={() => moveTab(idx, 1)}
                        className="tactile-btn-secondary p-1.5 disabled:opacity-30"
                        aria-label="Move tab down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. SCHEDULING & CALENDAR DEFAULTS */}
          {activeSection === 'scheduling' && (
            <section className="tactile-card p-6 space-y-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-3 border-b border-[var(--border-subtle)]">
                {t('settings.cat.scheduling')}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                    Default Progress Rollup Calculation
                  </label>
                  <select
                    value={preferences.progressRollupMode}
                    onChange={(e) =>
                      updatePreferences({
                        progressRollupMode: e.target.value as ProgressRollupMode,
                      })
                    }
                    className={TACTILE_WELL_COMPACT}
                  >
                    <option value="weighted">Duration-Weighted (Recommended)</option>
                    <option value="average">Simple Unweighted Average</option>
                    <option value="manual">Manual Override Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                    Standard Working Days
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {DAYS.map((d) => {
                      const active = preferences.workingDays.includes(d.idx);
                      return (
                        <button
                          key={d.idx}
                          type="button"
                          onClick={() => toggleWorkingDay(d.idx)}
                          className={`w-10 py-1.5 rounded-[7px] text-xs font-mono transition-all tactile-press ${
                            active
                              ? 'tactile-btn-primary'
                              : 'tactile-btn-secondary text-[var(--text-secondary)]'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                    Default Calendar View
                  </label>
                  <select
                    value={preferences.calendarDefaultView || 'week'}
                    onChange={(e) =>
                      updatePreferences({
                        calendarDefaultView: e.target.value as 'month' | 'week' | 'day' | 'agenda',
                      })
                    }
                    className={TACTILE_WELL_COMPACT}
                  >
                    <option value="week">Week (Hourly Time Grid)</option>
                    <option value="day">Day (Hourly Time Grid)</option>
                    <option value="month">Month (Multi-Day Drag)</option>
                    <option value="agenda">Agenda List</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                    Calendar Drag-to-Create Snap Interval
                  </label>
                  <select
                    value={preferences.calendarSnapMinutes || 30}
                    onChange={(e) =>
                      updatePreferences({
                        calendarSnapMinutes: Number(e.target.value) as 15 | 30 | 60,
                      })
                    }
                    className={TACTILE_WELL_COMPACT}
                  >
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes (Recommended)</option>
                    <option value={60}>60 minutes</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    Allow Concurrent Active Timers
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Off by default to prevent accidental overlapping time sessions.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.allowConcurrentTimers}
                  onChange={(e) => updatePreferences({ allowConcurrentTimers: e.target.checked })}
                  className="w-4 h-4 accent-[var(--accent-primary)]"
                />
              </div>
            </section>
          )}

          {/* 5. RESOURCE SCHEMA DEFAULTS */}
          {activeSection === 'resources' && (
            <section className="tactile-card p-6 space-y-6 text-xs">
              <div className="pb-3 border-b border-[var(--border-subtle)]">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {t('settings.cat.resources')}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Configure workspace-wide default columns and custom Resource Types for newly
                  created projects
                </p>
              </div>

              {/* Default Visible Columns */}
              <div>
                <p className="font-semibold text-[var(--text-primary)] mb-2">
                  Default Built-in Columns for New Projects
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {BUILTIN_RESOURCE_COLUMNS.map((col) => {
                    const isHidden = (preferences.defaultHiddenResourceColumns || []).includes(
                      col.id
                    );
                    return (
                      <label
                        key={col.id}
                        className="flex items-center gap-2 p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={!isHidden}
                          onChange={() => toggleDefaultHiddenCol(col.id)}
                          className="accent-[var(--accent-primary)]"
                        />
                        <span className="text-[var(--text-primary)]">{col.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Default Custom Resource Types */}
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                <p className="font-semibold text-[var(--text-primary)]">
                  Global Custom Resource Types (in addition to Work, Material, Cost)
                </p>
                <form
                  onSubmit={handleAddDefaultResourceType}
                  className="flex flex-wrap gap-2 max-w-md"
                >
                  <input
                    type="text"
                    value={newDefType}
                    onChange={(e) => setNewDefType(e.target.value)}
                    placeholder="e.g. Equipment, Subcontractor, Facility…"
                    className="tactile-well flex-1 min-w-[180px] px-3 py-1.5"
                  />
                  <button
                    type="submit"
                    className="tactile-btn-primary inline-flex items-center gap-1 px-3.5 py-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Type
                  </button>
                </form>
                <div className="flex flex-wrap gap-2">
                  {(preferences.defaultCustomResourceTypes || []).length === 0 ? (
                    <span className="text-[var(--text-secondary)]">
                      No global custom types configured yet.
                    </span>
                  ) : (
                    (preferences.defaultCustomResourceTypes || []).map((rt) => (
                      <span
                        key={rt}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]"
                      >
                        <span>{rt}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updatePreferences({
                              defaultCustomResourceTypes: (
                                preferences.defaultCustomResourceTypes || []
                              ).filter((x) => x !== rt),
                            })
                          }
                          className="text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Default Custom Parameter Columns */}
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                <p className="font-semibold text-[var(--text-primary)]">
                  Default Custom Parameter Columns for New Projects
                </p>
                <form
                  onSubmit={handleAddDefaultResourceCol}
                  className="flex flex-wrap gap-2 max-w-lg"
                >
                  <input
                    type="text"
                    value={newDefColLabel}
                    onChange={(e) => setNewDefColLabel(e.target.value)}
                    placeholder="e.g. Vendor Code, Daily Rate, Skill Tier…"
                    className="tactile-well flex-1 min-w-[180px] px-3 py-1.5"
                  />
                  <select
                    value={newDefColType}
                    onChange={(e) =>
                      setNewDefColType(e.target.value as 'text' | 'number' | 'currency')
                    }
                    className="tactile-well px-2.5 py-1.5"
                  >
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="currency">Currency ($)</option>
                  </select>
                  <button
                    type="submit"
                    className="tactile-btn-primary inline-flex items-center gap-1 px-3.5 py-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Column
                  </button>
                </form>
                <div className="flex flex-wrap gap-2">
                  {(preferences.defaultCustomResourceColumns || []).map((col) => (
                    <span
                      key={col.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]"
                    >
                      <span className="font-medium">{col.label}</span>
                      <span className="font-mono text-[10px] text-[var(--text-secondary)] uppercase">
                        {col.type}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updatePreferences({
                            defaultCustomResourceColumns: (
                              preferences.defaultCustomResourceColumns || []
                            ).filter((c) => c.id !== col.id),
                          })
                        }
                        className="text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* 6. INTERACTION, TOOLTIPS & TOUCHSCREEN */}
          {activeSection === 'interaction' && (
            <section className="tactile-card p-6 space-y-6">
              <div className="pb-3 border-b border-[var(--border-subtle)]">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {t('settings.cat.interaction')}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Tooltips, touchscreen target sizing, and quick keyboard shortcuts
                </p>
              </div>

              <div className="space-y-4">
                <label className="flex items-center justify-between gap-4 p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Show Helpful Contextual Tooltips
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Display concise explanations when hovering or focusing toolbar controls, drag
                      handles, and collapsed sidebar icons.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.showTooltips !== false}
                    onChange={(e) => updatePreferences({ showTooltips: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent-primary)]"
                  />
                </label>

                <div className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2.5">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[var(--accent-primary)]" />
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Touchscreen Ergonomics
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        [
                          'auto',
                          'Auto (Adaptive)',
                          'Balanced desktop density with touch-ready pointer gestures',
                        ],
                        [
                          'comfortable',
                          'Comfortable Touch (≥44px)',
                          'Larger Gantt bars, always-visible link dots, and wider tap handles for tablets & touch monitors',
                        ],
                      ] as const
                    ).map(([mode, title, desc]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updatePreferences({ touchMode: mode })}
                        className={`p-3 rounded-[8px] text-left border transition-all tactile-press ${
                          (preferences.touchMode || 'auto') === mode
                            ? 'border-[var(--accent-6)] bg-[var(--bg-surface)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 text-[var(--text-primary)]'
                        }`}
                      >
                        <p className="text-xs font-semibold">{title}</p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Keyboard Shortcuts Reference */}
                <div className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <Keyboard className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>Keyboard &amp; Gesture Reference</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {[
                      ['Ctrl / Cmd + B', 'Minimize or expand left sidebar'],
                      ['Ctrl / Cmd + Z', 'Undo last schedule edit'],
                      ['Ctrl / Cmd + S', 'Manual save snapshot'],
                      ['Drag Link Icon (Task Sheet)', 'Visually connect predecessor to any task'],
                      ['Drag Tab Grip', 'Reorder project view tabs'],
                      ['Drag Calendar Grid', 'Create timed events or multi-day spans'],
                    ].map(([keys, desc]) => (
                      <div
                        key={keys}
                        className="flex items-center justify-between gap-2 p-2 rounded-[6px] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
                        <span className="text-[var(--text-secondary)]">{desc}</span>
                        <span className="font-mono text-[11px] text-[var(--text-primary)] shrink-0">
                          {keys}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 7. NOTIFICATIONS & PWA */}
          {activeSection === 'notifications' && (
            <section className="tactile-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('settings.cat.notifications')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleEnableWebNotifications}
                  className="tactile-btn-secondary px-3 py-1.5 text-xs"
                >
                  Browser Permission: {notifStatus}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {(
                  [
                    ['deadlineReminders', 'Approaching deadline reminders'],
                    ['overdueAlerts', 'Overdue activity alerts'],
                    ['milestoneAlerts', 'Upcoming milestone notifications'],
                    ['dependencyBlockedAlerts', 'Dependency-blocked warnings'],
                    ['timerCompletionAlerts', 'Timer logged confirmation alerts'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-3 p-3 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] cursor-pointer"
                  >
                    <span className="text-[var(--text-primary)]">{label}</span>
                    <input
                      type="checkbox"
                      checked={preferences.notificationPrefs[key]}
                      onChange={(e) =>
                        updatePreferences({
                          notificationPrefs: {
                            ...preferences.notificationPrefs,
                            [key]: e.target.checked,
                          },
                        })
                      }
                      className="w-4 h-4 accent-[var(--accent-primary)]"
                    />
                  </label>
                ))}
              </div>

              <div className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Installable Mobile &amp; Desktop App (PWA)
                    </span>
                  </div>
                  <PWAInstallButton />
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  Install Totale Traxs as a standalone desktop or mobile application. Runs at local
                  device speed using your browser &amp; Local Vault folder while verifying live
                  connection to the core server.
                </p>
              </div>
            </section>
          )}

          {/* 8. CROSS-DEVICE E2EE SYNC, LOCAL VAULT & ACCOUNT */}
          {activeSection === 'sync' && (
            <div className="space-y-6">
              {/* Zero-Storage VPS RAM Drop-Box Cross-Device Sync */}
              <CrossDeviceSyncCard />

              {/* Local Device Vault Folder Card */}
              <section className="tactile-card p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
                  <div className="flex items-start gap-3">
                    <HardDrive className="w-5 h-5 text-[var(--accent-primary)] mt-0.5 shrink-0" />
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {vaultMeta?.mode === 'filesystem'
                          ? `Local Device Folder Vault · ${vaultMeta.folderName}`
                          : `Isolated Account Vault · ${vaultMeta?.folderName || 'TotaleTraxs-Vault'}`}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                        {lang === 'id'
                          ? 'Penyimpanan lokal terisolasi per akun dengan perlindungan Persistent Storage. Anda juga dapat menautkan Folder OS opsional kapan saja untuk salinan berkas proyek langsung di komputer.'
                          : 'Per-account isolated browser storage with Persistent Storage protection. Optionally link a native OS folder anytime for direct project files on your drive.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={vaultBusy}
                      onClick={async () => {
                        setVaultBusy(true);
                        await syncVaultFolderNow();
                        setVaultBusy(false);
                      }}
                      className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
                    >
                      <FolderSync className="w-3.5 h-3.5" />
                      <span>{lang === 'id' ? 'Simpan Sekarang' : 'Save Now'}</span>
                    </button>
                    {vaultEnv.supportsFileSystemAccess && (
                      <button
                        type="button"
                        disabled={vaultBusy}
                        onClick={async () => {
                          setVaultBusy(true);
                          const res = await connectNativeVaultFolder();
                          setVaultBusy(false);
                          if (!res.ok && !res.cancelled && res.error) {
                            pushToast('Folder selection notice', res.error, 'warning');
                          }
                        }}
                        className="tactile-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
                      >
                        <FolderCog className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'id'
                            ? 'Tautkan Folder OS (Opsional)'
                            : 'Link OS Folder (Optional)'}
                        </span>
                      </button>
                    )}
                    {!vaultEnv.canUseNativeFolderPicker && (
                      <button
                        type="button"
                        disabled={vaultBusy}
                        onClick={async () => {
                          setVaultBusy(true);
                          await connectBrowserVault(vaultMeta?.folderName || 'TotaleTraxs-Vault');
                          setVaultBusy(false);
                        }}
                        className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
                      >
                        <FolderCog className="w-3.5 h-3.5" />
                        <span>Verify Browser Vault</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Storage & Persistence Readout */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-[7px] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                      {lang === 'id' ? 'Isolasi Vault Akun' : 'Account Vault'}
                    </p>
                    <p className="mt-1 font-mono font-semibold text-[var(--text-primary)] truncate">
                      {account?.email || vaultMeta?.folderName || 'TotaleTraxs-Vault'}
                    </p>
                  </div>
                  <div className="p-3 rounded-[7px] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                      Persistent Storage
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span
                        className={`font-semibold ${
                          storagePersistence.persisted
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {storagePersistence.persisted
                          ? lang === 'id'
                            ? 'Dilindungi'
                            : 'Protected'
                          : lang === 'id'
                            ? 'Standar'
                            : 'Standard'}
                      </span>
                      {!storagePersistence.persisted && storagePersistence.supported && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await refreshStoragePersistence();
                            pushToast(
                              res.persisted
                                ? lang === 'id'
                                  ? 'Persistent Storage aktif'
                                  : 'Persistent Storage enabled'
                                : lang === 'id'
                                  ? 'Browser memakai mode standar'
                                  : 'Browser kept standard storage',
                              undefined,
                              res.persisted ? 'accent' : 'neutral'
                            );
                          }}
                          className="text-[10px] font-mono text-[var(--accent-primary)] hover:underline"
                        >
                          {lang === 'id' ? 'Aktifkan' : 'Enable'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded-[7px] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                      Local Footprint
                    </p>
                    <p className="mt-1 font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatByteSize(vaultStorageBytes)}
                    </p>
                  </div>
                  <div className="p-3 rounded-[7px] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                      {lang === 'id' ? 'Status Perangkat' : 'Device Status'}
                    </p>
                    <p className="mt-1 font-mono text-[11px] truncate text-[var(--text-primary)]">
                      {currentDevice?.label ||
                        (vaultSyncState === 'needs_permission' ? 'Needs Unlock' : vaultSyncState)}
                    </p>
                  </div>
                </div>

                {/* Operator Profile Form */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await updateLocalProfile({
                      displayName: profileName,
                      workspaceLabel,
                      email: profileEmail,
                    });
                    pushToast('Local profile updated', `Operator set to ${profileName}.`, 'accent');
                  }}
                  className="pt-2 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        Operator Name
                      </label>
                      <input
                        type="text"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                        placeholder="Your name"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        Workspace Label
                      </label>
                      <input
                        type="text"
                        value={workspaceLabel}
                        onChange={(e) => setWorkspaceLabel(e.target.value)}
                        className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                        placeholder="e.g. Engineering Ops"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        Operator Email (Optional)
                      </label>
                      <input
                        type="email"
                        value={profileEmail}
                        onChange={(e) => setProfileEmail(e.target.value)}
                        className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                        placeholder="operator@studio.local"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="submit"
                      className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Local Profile</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await logout();
                        onLockToPortal?.();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-xs font-medium text-[var(--red-11)] hover:bg-[var(--red-2)] transition-colors"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'id'
                          ? 'Logout (Data Lokal Tetap Tersimpan)'
                          : 'Logout (Local Data Kept)'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>

              <section className="tactile-card p-6 space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-[var(--border-subtle)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Portable Backup, Disk Snapshots &amp; Data Ownership
                  </h2>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Write a timestamped snapshot straight into your vault&apos;s{' '}
                  <span className="font-mono">backups/</span> directory, or download a portable JSON
                  bundle containing all projects, WBS hierarchies, dependencies, custom resource
                  schemas, Gantt palettes, and time logs.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await createDiskBackupSnapshot('manual');
                      if (!res.ok) handleExportBackup();
                    }}
                    className="tactile-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>Write Snapshot to Vault backups/</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="tactile-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Full Backup (.json)</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenImport}
                    className="tactile-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore Backup / Import Project</span>
                  </button>
                </div>
              </section>

              {/* FMCG Showcase Template Reload */}
              <section className="tactile-card p-6 space-y-4">
                <div className="flex items-start gap-3 pb-3 border-b border-[var(--border-subtle)]">
                  <Sparkles className="w-4 h-4 text-[var(--accent-primary)] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      {lang === 'id'
                        ? 'Proyek Template Contoh — Peluncuran Produk Baru FMCG'
                        : 'Showcase Template — FMCG New Product Launch'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      {lang === 'id'
                        ? 'Muat ulang proyek referensi lengkap Botanica Sparkling Tea 250ml (5 fase Stage-Gate: Project Brief, R&D Lab Trial, Packaging & Artwork, BPOM/Halal, Procurement, Pilot Trial Line-2 hingga 1st Commercial Production) lengkap dengan PIC lintas departemen, dependensi FS/SS/FF, Baseline 0, Resource Workload, dan 1 alert kritis.'
                        : 'Reload the complete Botanica Sparkling Tea 250ml showcase project (5 Stage-Gate phases: Project Brief, R&D Trial, Packaging & Artwork, BPOM/Halal, Sourcing, Line-2 Pilot Trial through 1st Production) with cross-department PICs, FS/SS/FF dependencies, Baseline 0, Resource Workload, and critical alerts.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                    {lang === 'id'
                      ? '5 Fase · 28 WBS Item · 8 PIC & Tooling · Baseline 0 + Checkpoint'
                      : '5 Phases · 28 WBS Items · 8 PICs & Tooling · Baseline 0 + Checkpoint'}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {projects.length > 0 && (
                      <button
                        type="button"
                        disabled={loadingTemplate}
                        onClick={async () => {
                          setLoadingTemplate(true);
                          await loadShowcaseTemplate('add');
                          setLoadingTemplate(false);
                        }}
                        className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {loadingTemplate
                            ? lang === 'id'
                              ? 'Memuat…'
                              : 'Loading…'
                            : lang === 'id'
                              ? 'Tambahkan Proyek Template FMCG'
                              : 'Add FMCG Template Project'}
                        </span>
                      </button>
                    )}

                    {projects.length === 0 ? (
                      <button
                        type="button"
                        disabled={loadingTemplate}
                        onClick={async () => {
                          setLoadingTemplate(true);
                          await loadShowcaseTemplate('replace');
                          setLoadingTemplate(false);
                        }}
                        className="tactile-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {loadingTemplate
                            ? lang === 'id'
                              ? 'Memuat…'
                              : 'Loading…'
                            : lang === 'id'
                              ? 'Muat Proyek Template FMCG'
                              : 'Load FMCG Showcase Template'}
                        </span>
                      </button>
                    ) : !confirmResetTemplate ? (
                      <button
                        type="button"
                        disabled={loadingTemplate}
                        onClick={() => setConfirmResetTemplate(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[7px] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] transition-colors tactile-press"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'id'
                            ? 'Reset Workspace ke Template FMCG'
                            : 'Reset Workspace to FMCG Template'}
                        </span>
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 p-1.5 px-2.5 rounded-[8px] border border-[var(--amber-6)] bg-[var(--amber-3)]/70">
                        <span className="text-[11px] font-medium text-[var(--text-primary)]">
                          {lang === 'id'
                            ? 'Ganti semua proyek dengan 1 Template FMCG?'
                            : 'Replace all projects with the FMCG Template?'}
                        </span>
                        <button
                          type="button"
                          disabled={loadingTemplate}
                          onClick={() => setConfirmResetTemplate(false)}
                          className="tactile-btn-secondary px-2 py-1 text-[11px]"
                        >
                          {lang === 'id' ? 'Batal' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          disabled={loadingTemplate}
                          onClick={async () => {
                            setLoadingTemplate(true);
                            await resetDemoWorkspace();
                            setLoadingTemplate(false);
                            setConfirmResetTemplate(false);
                          }}
                          className="tactile-btn-primary px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {loadingTemplate
                            ? lang === 'id'
                              ? 'Memuat…'
                              : 'Resetting…'
                            : lang === 'id'
                              ? 'Ya, Reset'
                              : 'Confirm Reset'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Go-Live Fresh Start: Clear All Projects & Data */}
              <section className="tactile-card p-6 space-y-4 border border-[var(--red-6)]">
                <div className="flex items-start gap-3 pb-3 border-b border-[var(--border-subtle)]">
                  <AlertTriangle className="w-4 h-4 text-[var(--red-9)] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      {lang === 'id' ? 'Bersihkan Data untuk Go Live' : 'Clear Data for Go-Live'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      {lang === 'id'
                        ? 'Hapus seluruh proyek contoh (placeholder), proyek aktif, work item, log waktu, aktivitas, checkpoint, dan jadwal kalender agar workspace mulai dari nol. Profil operator, tema, bahasa, dan folder Local Vault tetap tersimpan.'
                        : 'Permanently remove all sample placeholder projects, active projects, work items, time logs, activity logs, checkpoints, and calendar events for a clean production start. Your profile, theme, language, and Local Vault folder remain intact.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                    <span>
                      {projects.length} {lang === 'id' ? 'proyek' : 'projects'}
                    </span>
                    <span>·</span>
                    <span>
                      {tasks.length} {lang === 'id' ? 'tugas' : 'tasks'}
                    </span>
                    <span>·</span>
                    <span>
                      {timeEntries.length} {lang === 'id' ? 'log waktu' : 'time logs'}
                    </span>
                  </div>

                  {!confirmClearAll ? (
                    <button
                      type="button"
                      disabled={clearingData}
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[7px] text-xs font-semibold border border-[var(--red-6)] bg-[var(--red-3)] text-[var(--red-11)] hover:bg-[var(--red-9)] hover:text-white transition-colors tactile-press whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'id' ? 'Hapus Semua Proyek & Data' : 'Clear All Projects & Data'}
                      </span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 p-2 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-3)]">
                      <span className="text-[11px] font-medium text-[var(--red-11)] px-1">
                        {lang === 'id'
                          ? 'Yakin hapus semua proyek & data?'
                          : 'Confirm deleting all projects & data?'}
                      </span>
                      <button
                        type="button"
                        disabled={clearingData}
                        onClick={() => setConfirmClearAll(false)}
                        className="tactile-btn-secondary px-2.5 py-1 text-[11px]"
                      >
                        {lang === 'id' ? 'Batal' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={clearingData}
                        onClick={async () => {
                          setClearingData(true);
                          await clearAllWorkspaceData();
                          setClearingData(false);
                          setConfirmClearAll(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] text-[11px] font-semibold bg-[var(--red-9)] text-white hover:opacity-90 transition-opacity disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>
                          {clearingData
                            ? lang === 'id'
                              ? 'Menghapus…'
                              : 'Clearing…'
                            : lang === 'id'
                              ? 'Ya, Hapus Semua'
                              : 'Yes, Clear All'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
