import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FilePlus,
  FileText,
  FolderOpen,
  History,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { DurationUnit, Project, Task } from '../types/project';
import { useWorkspace } from '../context/WorkspaceContext';
import { PROJECT_TEMPLATES } from '../data/sampleData';
import {
  exportProjectToGanttSvg,
  exportProjectToSpreadsheet,
  exportProjectToTraxsJson,
  requestNativeMppExport,
  validateAndExportMsProjectXml,
} from '../lib/importers';
import { DEFAULT_PROJECT_CALENDAR, todayIsoDate } from '../lib/scheduler';

interface FileMenuBarProps {
  activeProject: Project | null;
  activeProjectTasks: Task[];
  onOpenProject: (projectId: string) => void;
  onOpenNewProjectModal: () => void;
  onOpenImportModal: () => void;
  onOpenAssistant: () => void;
}

export const FileMenuBar: React.FC<FileMenuBarProps> = ({
  activeProject,
  activeProjectTasks,
  onOpenProject,
  onOpenNewProjectModal,
  onOpenImportModal,
  onOpenAssistant,
}) => {
  const {
    projects,
    preferences,
    saveStatus,
    lastSavedIso,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    checkpoints,
    recentProjectIds,
    undo,
    redo,
    manualSaveNow,
    revertToLastSaved,
    saveCheckpoint,
    restoreCheckpoint,
    createProject,
    duplicateProject,
    updateProject,
    saveBaselineSnapshot,
    pushToast,
  } = useWorkspace();

  const [openMenu, setOpenMenu] = useState<'file' | 'saveAs' | 'templates' | null>(null);
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [showPropertiesModal, setShowPropertiesModal] = useState(false);
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [baselineName, setBaselineName] = useState('');
  const [newHolidayDate, setNewHolidayDate] = useState(todayIsoDate());
  const [newHolidayName, setNewHolidayName] = useState('');
  const [mppNotice, setMppNotice] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close menus on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd + N, O, S, Shift+S, Z, Shift+Z, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        setOpenMenu(null);
        setShowVersionModal(false);
        setShowPropertiesModal(false);
        setMppNotice(null);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        if (e.shiftKey && activeProject) {
          setOpenMenu('saveAs');
        } else {
          manualSaveNow();
        }
      } else if (key === 'o' && !isInput) {
        e.preventDefault();
        onOpenImportModal();
      } else if (key === 'n' && !isInput) {
        e.preventDefault();
        onOpenNewProjectModal();
      } else if (key === 'z' && !isInput) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === 'y' && !isInput) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProject, manualSaveNow, onOpenImportModal, onOpenNewProjectModal, undo, redo]);

  const recentProjects = recentProjectIds
    .map((id) => projects.find((p) => p.id === id))
    .filter((p): p is Project => Boolean(p))
    .slice(0, 5);

  const projectCheckpoints = activeProject
    ? checkpoints.filter((c) => c.projectId === activeProject.id)
    : checkpoints;

  const handleCreateFromTemplate = async (templateId: string) => {
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const built = tpl.build(
      'local_owner',
      preferences.displayName || 'Workspace Owner',
      todayIsoDate()
    );
    const created = await createProject(built.project, built.tasks);
    setOpenMenu(null);
    onOpenProject(created.id);
    pushToast(
      'Created from template',
      `"${created.name}" (${built.tasks.length} tasks).`,
      'accent'
    );
  };

  const handleExportXml = async () => {
    if (!activeProject) return;
    setOpenMenu(null);
    const { validation } = await validateAndExportMsProjectXml(activeProject, activeProjectTasks);
    pushToast(
      'Exported Microsoft Project XML',
      validation
        ? `Validated ${validation.taskCount} tasks & ${validation.dependencyCount} links.`
        : 'Downloaded .xml schedule.',
      'accent'
    );
  };

  const handleExportMpp = async () => {
    if (!activeProject) return;
    setOpenMenu(null);
    const res = await requestNativeMppExport(activeProject, activeProjectTasks);
    if (res.ok) {
      pushToast('Exported native .mpp', res.message, 'accent');
    } else {
      setMppNotice(`${res.message}${res.recommendedFallback ? ` ${res.recommendedFallback}` : ''}`);
    }
  };

  const activeCal = activeProject?.calendar || DEFAULT_PROJECT_CALENDAR;

  const toggleWorkingDay = (dow: number) => {
    if (!activeProject) return;
    const current = activeCal.workingDays;
    const next = current.includes(dow)
      ? current.filter((d) => d !== dow)
      : [...current, dow].toSorted((a, b) => a - b);
    if (next.length === 0) return;
    updateProject(activeProject.id, { calendar: { ...activeCal, workingDays: next } });
  };

  const addHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !newHolidayDate || !newHolidayName.trim()) return;
    const nextHolidays = [
      ...activeCal.holidays,
      {
        id: `hol_${Date.now()}`,
        date: newHolidayDate,
        name: newHolidayName.trim(),
        isWorkingOverride: false,
      },
    ];
    updateProject(activeProject.id, { calendar: { ...activeCal, holidays: nextHolidays } });
    setNewHolidayName('');
  };

  const removeHoliday = (id: string) => {
    if (!activeProject) return;
    updateProject(activeProject.id, {
      calendar: { ...activeCal, holidays: activeCal.holidays.filter((h) => h.id !== id) },
    });
  };

  const saveLabel =
    saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'offline'
        ? 'Offline (local)'
        : saveStatus === 'failed'
          ? 'Save failed'
          : saveStatus === 'sync_pending'
            ? 'Sync pending'
            : `Saved ${new Date(lastSavedIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  return (
    <>
      <div ref={menuRef} className="flex items-center gap-1 sm:gap-2 relative">
        {/* File Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'file' ? null : 'file'))}
            className={`inline-flex items-center gap-1 h-[30px] px-2.5 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap ${
              openMenu === 'file'
                ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)]'
                : 'tactile-btn-secondary'
            }`}
          >
            <span>File</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {openMenu === 'file' && (
            <div className="absolute left-0 mt-1.5 w-64 tactile-menu z-50 py-1 text-xs animate-plane-modal">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenNewProjectModal();
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
              >
                <span className="flex items-center gap-2 text-[var(--text-primary)]">
                  <FilePlus className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> New Blank
                  Project…
                </span>
                <span className="font-mono text-[10px] text-[var(--text-tertiary)]">⌘N</span>
              </button>

              <button
                type="button"
                onClick={() => setOpenMenu('templates')}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
              >
                <span className="flex items-center gap-2 text-[var(--text-primary)]">
                  <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> New from
                  Template…
                </span>
                <span className="text-[var(--text-tertiary)]">›</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenImportModal();
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
              >
                <span className="flex items-center gap-2 text-[var(--text-primary)]">
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Open / Import
                  File…
                </span>
                <span className="font-mono text-[10px] text-[var(--text-tertiary)]">⌘O</span>
              </button>

              {recentProjects.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] my-1 pt-1">
                  <p className="px-3.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                    Open Recent
                  </p>
                  {recentProjects.map((rp) => (
                    <button
                      key={rp.id}
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onOpenProject(rp.id);
                      }}
                      className="w-full px-3.5 py-1.5 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] truncate"
                    >
                      {rp.name}
                    </button>
                  ))}
                </div>
              )}

              <div className="border-t border-[var(--border-subtle)] my-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    manualSaveNow();
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
                >
                  <span className="flex items-center gap-2 text-[var(--text-primary)]">
                    <Save className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Save
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-tertiary)]">⌘S</span>
                </button>

                {activeProject && (
                  <>
                    <button
                      type="button"
                      onClick={() => setOpenMenu('saveAs')}
                      className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2 text-[var(--text-primary)]">
                        <Download className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Save As /
                        Export…
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)]">⇧⌘S</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setOpenMenu(null);
                        const copy = await duplicateProject(activeProject.id);
                        if (copy) onOpenProject(copy.id);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 text-[var(--text-primary)]"
                    >
                      <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Save a Copy
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        setShowVersionModal(true);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2 text-[var(--text-primary)]">
                        <History className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Version
                        History & Baselines
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                        {projectCheckpoints.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        revertToLastSaved(activeProject.id);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 text-[var(--text-primary)]"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Revert to
                      Saved
                    </button>

                    <div className="border-t border-[var(--border-subtle)] my-1 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          setShowPropertiesModal(true);
                        }}
                        className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 text-[var(--text-primary)]"
                      >
                        <Sliders className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Project
                        Properties & Calendar…
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          window.print();
                        }}
                        className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 text-[var(--text-primary)]"
                      >
                        <Printer className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Print / PDF
                        Report
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Templates Submenu */}
          {openMenu === 'templates' && (
            <div className="absolute left-0 mt-1.5 w-80 tactile-menu z-50 p-2 space-y-1 text-xs animate-plane-modal">
              <div className="px-2 py-1 flex items-center justify-between border-b border-[var(--border-subtle)]">
                <span className="font-semibold text-[var(--text-primary)]">
                  Start from Template
                </span>
                <button
                  type="button"
                  onClick={() => setOpenMenu('file')}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  ← Back
                </button>
              </div>
              {PROJECT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleCreateFromTemplate(tpl.id)}
                  className="w-full p-2.5 text-left hover:bg-[var(--bg-surface-hover)] border border-transparent hover:border-[var(--border-subtle)]"
                >
                  <p className="font-semibold text-[var(--text-primary)]">{tpl.name}</p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {tpl.description}
                  </p>
                </button>
              ))}
            </div>
          )}

          {/* Save As / Export Submenu */}
          {openMenu === 'saveAs' && activeProject && (
            <div className="absolute left-0 mt-1.5 w-72 tactile-menu z-50 py-1 text-xs animate-plane-modal">
              <div className="px-3.5 py-1.5 flex items-center justify-between border-b border-[var(--border-subtle)]">
                <span className="font-semibold text-[var(--text-primary)]">Save As / Export</span>
                <button
                  type="button"
                  onClick={() => setOpenMenu('file')}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  ← Back
                </button>
              </div>
              <button
                type="button"
                onClick={handleExportXml}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)]"
              >
                <p className="font-medium text-[var(--text-primary)]">
                  Microsoft Project XML (.xml)
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  Validated MSPDI: calendars, baselines, resources, links
                </p>
              </button>
              <button
                type="button"
                onClick={handleExportMpp}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)]"
              >
                <p className="font-medium text-[var(--text-primary)]">
                  Microsoft Project Binary (.mpp)
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  Requires configured Aspose.Tasks sidecar (never fakes XML)
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportProjectToTraxsJson(activeProject, activeProjectTasks);
                  setOpenMenu(null);
                  pushToast(
                    'Saved native file',
                    `${activeProject.name}.traxs.json downloaded.`,
                    'accent'
                  );
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)]"
              >
                <p className="font-medium text-[var(--text-primary)]">
                  Totale Traxs Native (.traxs.json)
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  Full lossless V2 canonical snapshot
                </p>
              </button>
              <div className="border-t border-[var(--border-subtle)] my-1" />
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  void (async () => {
                    try {
                      await exportProjectToSpreadsheet(activeProject, activeProjectTasks, 'xlsx');
                      pushToast('Exported Excel', 'Workbook (.xlsx) downloaded.');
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
                  setOpenMenu(null);
                  void (async () => {
                    try {
                      await exportProjectToSpreadsheet(activeProject, activeProjectTasks, 'csv');
                      pushToast('Exported CSV', 'Schedule (.csv) downloaded.');
                    } catch {
                      pushToast('Export failed', 'Could not generate CSV spreadsheet.', 'warning');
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
                  exportProjectToGanttSvg(activeProject, activeProjectTasks);
                  setOpenMenu(null);
                  pushToast('Exported SVG Gantt', 'Vector Gantt chart (.svg) downloaded.');
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
              >
                Vector Gantt Chart (.svg)
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  window.print();
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
              >
                Print / Save PDF Report
              </button>
            </div>
          )}
        </div>

        {/* Undo / Redo */}
        <div
          className="hidden sm:flex items-center rounded-[6px] bg-[var(--bg-surface)] overflow-hidden"
          style={{ boxShadow: 'var(--shadow-button)' }}
        >
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => undo()}
            title={canUndo ? `Undo: ${undoLabel} (Ctrl/Cmd+Z)` : 'Nothing to undo'}
            className="h-[30px] w-[30px] inline-flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--ink-3)] disabled:opacity-30 tactile-press"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => redo()}
            title={canRedo ? `Redo: ${redoLabel} (Ctrl/Cmd+Shift+Z)` : 'Nothing to redo'}
            className="h-[30px] w-[30px] inline-flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--ink-3)] border-l border-[var(--border-subtle)] disabled:opacity-30 tactile-press"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Explicit Save Status Readout */}
        <button
          type="button"
          onClick={() => manualSaveNow()}
          title="Click to save immediately (Ctrl/Cmd+S)"
          className="hidden md:inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-[6px] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)] whitespace-nowrap tactile-press"
        >
          {saveStatus === 'failed' ? (
            <AlertTriangle className="w-3 h-3 text-[var(--red-11)]" />
          ) : (
            <Check className="w-3 h-3 text-[var(--accent-primary)]" />
          )}
          <span>{saveLabel}</span>
        </button>

        {/* Intelligent Assistant Button */}
        {activeProject && (
          <button
            type="button"
            onClick={onOpenAssistant}
            className="inline-flex items-center gap-1.5 h-[30px] px-2.5 rounded-[6px] text-xs font-medium border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)] tactile-press whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Assistant</span>
          </button>
        )}
      </div>

      {/* Honest Native .mpp Sidecar Notice Dialog */}
      {mppNotice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setMppNotice(null)}
        >
          <div
            className="w-full max-w-lg tactile-modal p-6 space-y-4 animate-plane-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-[var(--amber-11)]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Native Binary .mpp Writer Requires External Sidecar
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMppNotice(null)}
                className="text-[var(--text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{mppNotice}</p>
            <div className="p-3 rounded-[6px] bg-[var(--ink-3)] text-[11px] font-mono text-[var(--text-primary)]">
              Technology decision: Configure{' '}
              <span className="text-[var(--accent-11)]">MPP_SIDECAR_URL</span> pointing to an
              Aspose.Tasks (.NET) service for binary .mpp write. MPXJ (Java) is read-only for .mpp.
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMppNotice(null)}
                className="h-[34px] px-3.5 text-xs font-medium tactile-btn-secondary"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setMppNotice(null);
                  handleExportXml();
                }}
                className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary"
              >
                Export Validated MSPDI .xml Instead
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Version History & Baseline Snapshots Modal */}
      {showVersionModal && activeProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4 overflow-y-auto"
          onClick={() => setShowVersionModal(false)}
        >
          <div
            className="w-full max-w-2xl tactile-modal overflow-hidden animate-plane-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Version History &amp; Baselines — {activeProject.name}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Save manual checkpoints for rollback or capture named baselines for Tracking Gantt
                  variance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVersionModal(false)}
                className="text-[var(--text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
              {/* Baselines Section */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Saved Baselines ({activeProject.baselines?.length || 0})
                </h4>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await saveBaselineSnapshot(
                      activeProject.id,
                      baselineName || `Baseline ${(activeProject.baselines?.length || 0) + 1}`
                    );
                    setBaselineName('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={baselineName}
                    onChange={(e) => setBaselineName(e.target.value)}
                    placeholder={`Baseline ${(activeProject.baselines?.length || 0) + 1} (e.g. Gate 2 Approved)`}
                    className="tactile-well flex-1 h-[34px] px-3 text-xs"
                  />
                  <button
                    type="submit"
                    className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary"
                  >
                    Capture Baseline
                  </button>
                </form>

                {(activeProject.baselines || []).length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">No baselines captured yet.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)]">
                    {(activeProject.baselines || []).map((b) => {
                      const isActive = activeProject.activeBaselineId === b.id;
                      return (
                        <div
                          key={b.id}
                          className="px-4 py-2.5 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-medium text-[var(--text-primary)]">
                              {b.name}{' '}
                              {isActive && (
                                <span className="font-mono text-[var(--accent-primary)] ml-1">
                                  [Active]
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                              {b.projectStartDate} → {b.projectEndDate} · {b.tasks.length} tasks ·{' '}
                              {new Date(b.createdAtIso).toLocaleDateString()}
                            </p>
                          </div>
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() =>
                                updateProject(activeProject.id, { activeBaselineId: b.id })
                              }
                              className="text-[var(--accent-primary)] hover:underline font-medium"
                            >
                              Compare against this
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Manual Version Checkpoints */}
              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Version Checkpoints ({projectCheckpoints.length})
                </h4>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveCheckpoint(activeProject.id, checkpointLabel);
                    setCheckpointLabel('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={checkpointLabel}
                    onChange={(e) => setCheckpointLabel(e.target.value)}
                    placeholder="Checkpoint label (e.g. Before schedule compression)"
                    className="tactile-well flex-1 h-[34px] px-3 text-xs"
                  />
                  <button
                    type="submit"
                    className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary"
                  >
                    Save Checkpoint
                  </button>
                </form>

                {projectCheckpoints.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No checkpoints saved yet for this project.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)]">
                    {projectCheckpoints.map((cp) => (
                      <div
                        key={cp.id}
                        className="px-4 py-2.5 flex items-center justify-between text-xs"
                      >
                        <div>
                          <p className="font-medium text-[var(--text-primary)]">{cp.label}</p>
                          <p className="font-mono text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
                            <Clock className="w-3 h-3" />
                            {new Date(cp.createdAtIso).toLocaleString()} · {cp.taskCount} tasks ·{' '}
                            {cp.authorName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await restoreCheckpoint(cp.id);
                            setShowVersionModal(false);
                          }}
                          className="px-3 py-1 border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-medium"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Project Properties & Calendar Configuration Modal */}
      {showPropertiesModal && activeProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4 overflow-y-auto"
          onClick={() => setShowPropertiesModal(false)}
        >
          <div
            className="w-full max-w-2xl tactile-modal overflow-hidden animate-plane-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent-primary)]" />
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    Project Properties &amp; Working Calendar
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Calendar working days &amp; holidays drive CPM scheduling and MSPDI XML export
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPropertiesModal(false)}
                className="text-[var(--text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={activeProject.startDate}
                    onChange={(e) => updateProject(activeProject.id, { startDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 font-mono border border-[var(--border-subtle)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Target Finish</label>
                  <input
                    type="date"
                    value={activeProject.targetEndDate}
                    onChange={(e) =>
                      updateProject(activeProject.id, { targetEndDate: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 font-mono border border-[var(--border-subtle)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Status Date</label>
                  <input
                    type="date"
                    value={activeProject.statusDate || todayIsoDate()}
                    onChange={(e) =>
                      updateProject(activeProject.id, { statusDate: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 font-mono border border-[var(--border-subtle)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Default Unit</label>
                  <select
                    value={activeProject.defaultDurationUnit || 'days'}
                    onChange={(e) =>
                      updateProject(activeProject.id, {
                        defaultDurationUnit: e.target.value as DurationUnit,
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  >
                    <option value="days">Working Days</option>
                    <option value="hours">Hours</option>
                    <option value="weeks">Weeks</option>
                    <option value="elapsed_days">Elapsed Days</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[var(--border-subtle)] pt-4">
                <div>
                  <label className="block font-semibold text-[var(--text-primary)] mb-2">
                    Working Days
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { d: 0, label: 'Sun' },
                      { d: 1, label: 'Mon' },
                      { d: 2, label: 'Tue' },
                      { d: 3, label: 'Wed' },
                      { d: 4, label: 'Thu' },
                      { d: 5, label: 'Fri' },
                      { d: 6, label: 'Sat' },
                    ].map(({ d, label }) => {
                      const active = activeCal.workingDays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => toggleWorkingDay(d)}
                          className={`px-2.5 py-1.5 font-mono border ${
                            active
                              ? 'bg-[var(--accent-primary)] text-white border-[var(--border-strong)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[var(--text-primary)] mb-2">
                    Working Hours / Day
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={activeCal.hoursPerDay}
                    onChange={(e) =>
                      updateProject(activeProject.id, {
                        calendar: {
                          ...activeCal,
                          hoursPerDay: Math.max(1, Math.min(24, Number(e.target.value) || 8)),
                        },
                      })
                    }
                    className="w-28 px-3 py-1.5 font-mono border border-[var(--border-subtle)]"
                  />
                </div>
              </div>

              {/* Holidays & Calendar Exceptions */}
              <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
                <h4 className="font-semibold text-[var(--text-primary)]">
                  Public Holidays &amp; Non-Working Exceptions ({activeCal.holidays.length})
                </h4>
                <form onSubmit={addHoliday} className="flex flex-wrap gap-2">
                  <input
                    type="date"
                    value={newHolidayDate}
                    onChange={(e) => setNewHolidayDate(e.target.value)}
                    className="px-2.5 py-1.5 font-mono border border-[var(--border-subtle)]"
                  />
                  <input
                    type="text"
                    value={newHolidayName}
                    onChange={(e) => setNewHolidayName(e.target.value)}
                    placeholder="Holiday or plant shutdown name"
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 border border-[var(--border-subtle)]"
                  />
                  <button
                    type="submit"
                    className="h-[32px] px-3.5 text-xs font-semibold tactile-btn-primary"
                  >
                    Add Holiday
                  </button>
                </form>

                {activeCal.holidays.length > 0 && (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border-subtle)]">
                    {activeCal.holidays.map((h) => (
                      <div key={h.id} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-mono text-[var(--text-secondary)] mr-2.5">
                            {h.date}
                          </span>
                          <span className="font-medium text-[var(--text-primary)]">{h.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeHoliday(h.id)}
                          className="text-[var(--red-11)] hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--ink-1-soft)] flex justify-end">
              <button
                type="button"
                onClick={() => setShowPropertiesModal(false)}
                className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
