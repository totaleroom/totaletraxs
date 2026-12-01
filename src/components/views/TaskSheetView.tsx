import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Diamond,
  IndentDecrease,
  IndentIncrease,
  Link2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConstraintType,
  DependencyType,
  DisplayOptions,
  PriorityLevel,
  Project,
  ScheduledTaskAnalysis,
  SchedulingMode,
  Task,
  TaskStatus,
} from '../../types/project';
import {
  addWorkingDays,
  buildOrderedTaskTree,
  formatPredecessorFormula,
  getProjectCalendar,
  parsePredecessorFormula,
  todayIsoDate,
} from '../../lib/scheduler';
import { translate } from '../../lib/i18n';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Tooltip } from '../ui/Tooltip';
import { PriorityText, StateIcon } from '../ui/EditorialPrimitives';
import { StippleEmptyState } from '../ui/KineticPrimitives';
import {
  groupTasksByOption,
  normalizeDisplayOptions,
  sortTasksByOption,
} from '../ui/DisplayOptionsPopover';

interface TaskSheetViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  searchQuery: string;
  priorityFilter?: PriorityLevel | 'all';
  assigneeFilter?: string;
  onlyCritical: boolean;
  onlyDelayed: boolean;
  displayOptions?: DisplayOptions;
  onSelectTask: (task: Task) => void;
}

interface PendingLinkModal {
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  lagDays: number;
}

interface VisiblePropertyFlags {
  wbs: boolean;
  priority: boolean;
  assignee: boolean;
  dates: boolean;
  progress: boolean;
  dependencies: boolean;
  hours: boolean;
}

interface TaskSheetRowProps {
  task: Task;
  depth: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  analysis?: ScheduledTaskAnalysis;
  predFormula: string;
  isSelected: boolean;
  isDragSource: boolean;
  isDropTarget: boolean;
  isEditingPred: boolean;
  predDraft: string;
  isComfortable: boolean;
  isComfortableTouch: boolean;
  showProps: VisiblePropertyFlags;
  onToggleSelect: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  onStartLinkDrag: (e: React.PointerEvent, id: string) => void;
  onSelectTask: (task: Task) => void;
  onToggleMode: (task: Task) => void;
  onChangeDuration: (task: Task, dur: number) => void;
  onChangeStart: (task: Task, date: string) => void;
  onChangeEnd: (task: Task, date: string) => void;
  onBeginEditPred: (taskId: string, formula: string) => void;
  onChangePredDraft: (val: string) => void;
  onCommitPred: (task: Task) => void;
  onCancelPred: () => void;
  onChangeConstraint: (task: Task, c: ConstraintType) => void;
  onChangeProgress: (task: Task, val: number) => void;
  onDeleteTask: (taskId: string) => void;
}

const TaskSheetRow = memo<TaskSheetRowProps>(
  ({
    task,
    depth,
    hasChildren,
    isCollapsed,
    analysis,
    predFormula,
    isSelected,
    isDragSource,
    isDropTarget,
    isEditingPred,
    predDraft,
    isComfortable,
    isComfortableTouch,
    showProps,
    onToggleSelect,
    onToggleCollapse,
    onStartLinkDrag,
    onSelectTask,
    onToggleMode,
    onChangeDuration,
    onChangeStart,
    onChangeEnd,
    onBeginEditPred,
    onChangePredDraft,
    onCommitPred,
    onCancelPred,
    onChangeConstraint,
    onChangeProgress,
    onDeleteTask,
  }) => {
    const isSummary = analysis?.isSummary || hasChildren;
    const cellPy = isComfortable ? 'py-2.5' : 'py-1.5';

    return (
      <tr
        data-task-row-id={task.id}
        className={`transition-colors ${
          isDropTarget
            ? 'bg-[var(--accent-tint)] ring-1 ring-inset ring-[var(--accent-primary)]'
            : isDragSource
            ? 'bg-[var(--bg-surface-hover)] opacity-70'
            : isSelected
            ? 'bg-[var(--accent-tint)]/60'
            : isSummary
            ? 'bg-[var(--bg-surface-subtle)]/70'
            : 'hover:bg-[var(--bg-surface-hover)]'
        }`}
      >
        <td className={`${cellPy} pl-3 pr-1.5`}>
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(task.id)}
            className="accent-[var(--accent-primary)] rounded"
          />
        </td>

        {/* Visual Drag-to-Link Predecessor Handle */}
        <td className={`${cellPy} px-1 text-center`}>
          <Tooltip content="Drag onto another task row to link as predecessor" side="right">
            <button
              type="button"
              onPointerDown={(e) => onStartLinkDrag(e, task.id)}
              aria-label={`Drag ${task.name} to link predecessor`}
              className={`inline-flex items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] cursor-grab active:cursor-grabbing touch-none transition-colors ${
                isComfortableTouch ? 'w-9 h-9' : 'w-7 h-7'
              } ${
                isDragSource
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                  : ''
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </td>

        {showProps.wbs && (
          <td className={`${cellPy} px-2 font-mono text-[var(--text-tertiary)] tabular-nums`}>
            {task.wbsCode}
          </td>
        )}

        <td className={`${cellPy} px-2`}>
          <button
            type="button"
            onClick={() => onToggleMode(task)}
            title="Toggle Automatic vs Manual scheduling"
            className={`font-mono text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
              task.schedulingMode === 'manual'
                ? 'border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] bg-[var(--bg-surface)]'
            }`}
          >
            {task.schedulingMode === 'manual' ? 'MAN' : 'AUTO'}
          </button>
        </td>

        <td className={`${cellPy} px-2`}>
          <div className="flex items-center gap-1.5" style={{ paddingLeft: `${depth * 14}px` }}>
            {hasChildren ? (
              <button
                type="button"
                onClick={() => onToggleCollapse(task.id)}
                className="p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <StateIcon status={task.status} className="w-3.5 h-3.5" />
            )}
            {task.isMilestone && (
              <Diamond className="w-3 h-3 text-[var(--accent-primary)] fill-[var(--accent-primary)] shrink-0" />
            )}
            <button
              type="button"
              onClick={() => onSelectTask(task)}
              className={`text-left truncate hover:text-[var(--accent-primary)] transition-colors ${
                isSummary
                  ? 'font-semibold text-[var(--text-primary)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {task.name}
            </button>
          </div>
        </td>

        {showProps.priority && (
          <td className={`${cellPy} px-2`}>
            <PriorityText priority={task.priority} />
          </td>
        )}

        {showProps.dates && (
          <>
            <td className={`${cellPy} px-2 font-mono tabular-nums text-[var(--text-primary)]`}>
              {isSummary ? (
                <span className="text-[var(--text-secondary)]">{task.durationDays}d</span>
              ) : (
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={task.durationDays}
                  onChange={(e) => onChangeDuration(task, Math.max(0, Number(e.target.value) || 0))}
                  className="w-12 px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[var(--text-primary)] focus:outline-none"
                />
              )}
            </td>

            <td className={`${cellPy} px-2 font-mono`}>
              {isSummary ? (
                <span className="text-[var(--text-secondary)]">
                  {analysis?.effectiveStartDate || task.startDate}
                </span>
              ) : (
                <input
                  type="date"
                  value={task.startDate}
                  onChange={(e) => onChangeStart(task, e.target.value)}
                  className="px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[11px] text-[var(--text-primary)] focus:outline-none"
                />
              )}
            </td>

            <td className={`${cellPy} px-2 font-mono`}>
              {isSummary ? (
                <span className="text-[var(--text-secondary)]">
                  {analysis?.effectiveEndDate || task.endDate}
                </span>
              ) : (
                <input
                  type="date"
                  value={task.endDate}
                  disabled={task.isMilestone}
                  onChange={(e) => onChangeEnd(task, e.target.value)}
                  className="px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[11px] text-[var(--text-primary)] disabled:opacity-50 focus:outline-none"
                />
              )}
            </td>
          </>
        )}

        {showProps.dependencies && (
          <td className={`${cellPy} px-2 font-mono`}>
            {isEditingPred ? (
              <input
                autoFocus
                type="text"
                value={predDraft}
                onChange={(e) => onChangePredDraft(e.target.value)}
                onBlur={() => onCommitPred(task)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onCommitPred(task);
                  if (e.key === 'Escape') onCancelPred();
                }}
                placeholder="e.g. 1.1FS+2d"
                className="w-full px-1.5 py-0.5 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[11px] focus:outline-none"
              />
            ) : (
              <Tooltip
                content="Click to type formula (1.1FS+2d) or drag the Link icon on any row"
                side="top"
              >
                <button
                  type="button"
                  onClick={() => onBeginEditPred(task.id, predFormula)}
                  className="w-full text-left text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] truncate"
                >
                  {predFormula || '—'}
                </button>
              </Tooltip>
            )}
          </td>
        )}

        <td className={`${cellPy} px-2`}>
          <select
            value={task.constraintType || 'ASAP'}
            onChange={(e) => onChangeConstraint(task, e.target.value as ConstraintType)}
            className="text-[11px] font-mono bg-transparent text-[var(--text-secondary)] border border-transparent hover:border-[var(--border-subtle)] rounded focus:outline-none"
          >
            {(['ASAP', 'ALAP', 'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT'] as ConstraintType[]).map(
              (c) => (
                <option key={c} value={c} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                  {c}
                </option>
              )
            )}
          </select>
        </td>

        <td className={`${cellPy} px-2 font-mono text-right tabular-nums`}>
          <span
            className={
              analysis?.isCritical
                ? 'text-[var(--accent-primary)] font-semibold'
                : analysis?.isNearCritical
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-[var(--text-secondary)]'
            }
            title={`Total Slack: ${analysis?.floatDays ?? 0}d · Free Slack: ${analysis?.freeSlackDays ?? 0}d`}
          >
            {analysis ? `${analysis.floatDays}d` : '—'}
          </span>
        </td>

        {showProps.progress && (
          <td className={`${cellPy} px-2 font-mono text-right tabular-nums`}>
            {isSummary ? (
              <span className="text-[var(--text-secondary)]">
                {analysis?.effectiveProgress ?? task.progress}%
              </span>
            ) : (
              <input
                type="number"
                min={0}
                max={100}
                value={task.progress}
                onChange={(e) =>
                  onChangeProgress(task, Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                }
                className="w-12 text-right px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[var(--text-primary)] focus:outline-none"
              />
            )}
          </td>
        )}

        {showProps.hours && (
          <td className={`${cellPy} px-2 font-mono text-right tabular-nums text-[var(--text-secondary)]`}>
            {task.actualHours}/{task.estimatedHours}h
          </td>
        )}

        {showProps.assignee && (
          <td className={`${cellPy} px-2 truncate text-[var(--text-secondary)] max-w-[120px]`}>
            {task.assigneeName}
          </td>
        )}

        <td className={`${cellPy} pl-2 pr-3 text-right`}>
          <button
            type="button"
            onClick={() => onDeleteTask(task.id)}
            className="p-1 rounded text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
            title="Delete work item"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </td>
      </tr>
    );
  }
);

TaskSheetRow.displayName = 'TaskSheetRow';

export const TaskSheetView: React.FC<TaskSheetViewProps> = ({
  project,
  tasks,
  analysisMap,
  searchQuery,
  priorityFilter = 'all',
  assigneeFilter = 'all',
  onlyCritical,
  onlyDelayed,
  displayOptions: rawDisplayOptions,
  onSelectTask,
}) => {
  const {
    preferences,
    createTask,
    updateTask,
    deleteTask,
    addDependency,
    indentTask,
    outdentTask,
    moveTaskOrder,
    bulkUpdateTasks,
    pushToast,
  } = useWorkspace();

  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);
  const isComfortableTouch = preferences.touchMode === 'comfortable';
  const displayOptions = useMemo(
    () => normalizeDisplayOptions(rawDisplayOptions),
    [rawDisplayOptions]
  );

  const showProps = useMemo<VisiblePropertyFlags>(() => {
    const set = new Set(displayOptions.showProperties);
    return {
      wbs: set.has('wbs'),
      priority: set.has('priority'),
      assignee: set.has('assignee'),
      dates: set.has('dates'),
      progress: set.has('progress'),
      dependencies: set.has('dependencies'),
      hours: set.has('hours'),
    };
  }, [displayOptions.showProperties]);

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingPredId, setEditingPredId] = useState<string | null>(null);
  const [predDraft, setPredDraft] = useState('');
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskDur, setNewTaskDur] = useState(5);

  // Visual Drag-and-Drop Predecessor Linking (Mouse + Touch)
  const [dragSourceId, setDragSourceId] = useState<string | null>(null);
  const [dragHoverId, setDragHoverId] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState<PendingLinkModal | null>(null);
  const dragHoverRef = useRef<string | null>(null);

  const quickAddInputRef = useRef<HTMLInputElement | null>(null);
  const calendar = useMemo(() => getProjectCalendar(project), [project]);
  const ordered = useMemo(
    () => buildOrderedTaskTree(tasks, collapsedIds, false),
    [tasks, collapsedIds]
  );

  const taskById = useMemo(() => new Map(tasks.map((tk) => [tk.id, tk])), [tasks]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = ordered.filter(({ task }) => {
      const a = analysisMap.get(task.id);
      if (onlyCritical && !a?.isCritical) return false;
      if (onlyDelayed && !a?.isDelayed) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'all' && task.assigneeName !== assigneeFilter) return false;
      if (
        q &&
        !task.name.toLowerCase().includes(q) &&
        !task.wbsCode.toLowerCase().includes(q) &&
        !task.assigneeName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (displayOptions.groupBy === 'none' && displayOptions.orderBy !== 'manual') {
      const sortedTasks = sortTasksByOption(
        filtered.map((r) => r.task),
        displayOptions.orderBy
      );
      const rowMeta = new Map(filtered.map((r) => [r.task.id, r]));
      return sortedTasks.map((tk) => rowMeta.get(tk.id)!);
    }

    return filtered;
  }, [
    ordered,
    analysisMap,
    searchQuery,
    priorityFilter,
    assigneeFilter,
    onlyCritical,
    onlyDelayed,
    displayOptions.groupBy,
    displayOptions.orderBy,
  ]);

  const groupedBuckets = useMemo(() => {
    if (displayOptions.groupBy === 'none') return null;
    return groupTasksByOption(
      visibleRows.map((r) => r.task),
      tasks,
      displayOptions
    );
  }, [visibleRows, tasks, displayOptions]);

  const rowMetaById = useMemo(
    () => new Map(visibleRows.map((r) => [r.task.id, r])),
    [visibleRows]
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = () => {
    if (selectedIds.size === visibleRows.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleRows.map((r) => r.task.id)));
    }
  };

  const collapseAll = () => {
    const parents = ordered.filter((r) => r.hasChildren).map((r) => r.task.id);
    setCollapsedIds(new Set(parents));
  };

  const expandAll = () => setCollapsedIds(new Set());

  const handleStartRowLinkDrag = useCallback((e: React.PointerEvent, sourceTaskId: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    setDragSourceId(sourceTaskId);
    setDragHoverId(null);
    dragHoverRef.current = null;

    const handleMove = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const row = el?.closest('tr[data-task-row-id]') as HTMLElement | null;
      const targetId = row?.getAttribute('data-task-row-id') || null;
      const validTarget = targetId && targetId !== sourceTaskId ? targetId : null;
      dragHoverRef.current = validTarget;
      setDragHoverId(validTarget);
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      const targetId = dragHoverRef.current;
      setDragSourceId(null);
      setDragHoverId(null);
      dragHoverRef.current = null;

      if (targetId && targetId !== sourceTaskId) {
        setPendingLink({
          predecessorId: sourceTaskId,
          successorId: targetId,
          type: 'FS',
          lagDays: 0,
        });
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  }, []);

  const handleConfirmVisualLink = async () => {
    if (!pendingLink) return;
    const predTask = taskById.get(pendingLink.predecessorId);
    const succTask = taskById.get(pendingLink.successorId);
    const res = await addDependency(
      project.id,
      pendingLink.successorId,
      {
        predecessorId: pendingLink.predecessorId,
        type: pendingLink.type,
        lagDays: pendingLink.lagDays,
      },
      true
    );
    if (!res.ok) {
      pushToast('Cannot connect dependency', res.error || 'Circular dependency detected.', 'warning');
    } else if (predTask && succTask) {
      pushToast(
        'Predecessor linked',
        `${predTask.wbsCode} → ${succTask.wbsCode} (${pendingLink.type}${
          pendingLink.lagDays
            ? pendingLink.lagDays > 0
              ? `+${pendingLink.lagDays}d`
              : `${pendingLink.lagDays}d`
            : ''
        })`,
        'accent'
      );
    }
    setPendingLink(null);
  };

  const handleCommitPredecessors = useCallback(
    async (task: Task) => {
      setEditingPredId(null);
      const parsed = parsePredecessorFormula(predDraft, task.id, tasks);
      if (parsed.error) {
        pushToast('Invalid predecessor formula', parsed.error, 'warning');
        return;
      }
      await updateTask(
        project.id,
        task.id,
        { dependencies: parsed.links },
        { cascadeDependencies: true }
      );
    },
    [predDraft, tasks, pushToast, updateTask, project.id]
  );

  const handleToggleMode = useCallback(
    (task: Task) => {
      updateTask(
        project.id,
        task.id,
        { schedulingMode: task.schedulingMode === 'manual' ? 'auto' : 'manual' },
        { cascadeDependencies: false }
      );
    },
    [updateTask, project.id]
  );

  const handleChangeDuration = useCallback(
    (task: Task, dur: number) => {
      const isMs = dur === 0;
      const nextEnd = isMs
        ? task.startDate
        : addWorkingDays(task.startDate, Math.max(0, dur - 1), calendar);
      updateTask(
        project.id,
        task.id,
        { durationDays: dur, isMilestone: isMs, endDate: nextEnd },
        { cascadeDependencies: true }
      );
    },
    [calendar, updateTask, project.id]
  );

  const handleChangeStart = useCallback(
    (task: Task, date: string) => {
      updateTask(project.id, task.id, { startDate: date }, { cascadeDependencies: true });
    },
    [updateTask, project.id]
  );

  const handleChangeEnd = useCallback(
    (task: Task, date: string) => {
      updateTask(project.id, task.id, { endDate: date }, { cascadeDependencies: true });
    },
    [updateTask, project.id]
  );

  const handleBeginEditPred = useCallback((taskId: string, formula: string) => {
    setEditingPredId(taskId);
    setPredDraft(formula);
  }, []);

  const handleCancelPred = useCallback(() => setEditingPredId(null), []);

  const handleChangeConstraint = useCallback(
    (task: Task, c: ConstraintType) => {
      updateTask(
        project.id,
        task.id,
        {
          constraintType: c,
          constraintDate: c === 'ASAP' || c === 'ALAP' ? '' : task.constraintDate || task.startDate,
        },
        { cascadeDependencies: false }
      );
    },
    [updateTask, project.id]
  );

  const handleChangeProgress = useCallback(
    (task: Task, val: number) => {
      updateTask(project.id, task.id, { progress: val }, { cascadeDependencies: false });
    },
    [updateTask, project.id]
  );

  const handleDeleteTask = useCallback(
    (taskId: string) => {
      deleteTask(project.id, taskId);
    },
    [deleteTask, project.id]
  );

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTaskName.trim();
    if (!name) return;
    const active = tasks.filter((tk) => tk.status !== 'archived');
    const start = active[active.length - 1]?.endDate
      ? addWorkingDays(active[active.length - 1].endDate, 1, calendar)
      : project.startDate || todayIsoDate();
    const dur = Math.max(0, Number(newTaskDur) || 0);
    const isMilestone = dur === 0;
    const end = isMilestone ? start : addWorkingDays(start, Math.max(0, dur - 1), calendar);

    await createTask(project.id, {
      parentId: '',
      wbsCode: String(active.length + 1),
      outlineLevel: 1,
      orderIndex: active.length,
      level: 'activity',
      name,
      description: '',
      schedulingMode: 'auto',
      startDate: start,
      endDate: end,
      baselineStartDate: start,
      baselineEndDate: end,
      durationDays: dur,
      durationUnit: 'days',
      constraintType: 'ASAP',
      assigneeName: project.ownerName || 'Unassigned',
      status: 'not_started',
      priority: 'medium',
      progress: 0,
      isMilestone,
      dependencies: [],
      estimatedHours: dur * calendar.hoursPerDay,
      actualHours: 0,
      checklist: [],
      comments: [],
      attachments: [],
    });
    setNewTaskName('');
  };

  const selectedArray = Array.from(selectedIds);
  const dragSourceTask = dragSourceId ? taskById.get(dragSourceId) : null;
  const dragHoverTask = dragHoverId ? taskById.get(dragHoverId) : null;
  const pendingPredTask = pendingLink ? taskById.get(pendingLink.predecessorId) : null;
  const pendingSuccTask = pendingLink ? taskById.get(pendingLink.successorId) : null;

  const colCount =
    6 +
    (showProps.wbs ? 1 : 0) +
    (showProps.priority ? 1 : 0) +
    (showProps.dates ? 3 : 0) +
    (showProps.dependencies ? 1 : 0) +
    (showProps.progress ? 1 : 0) +
    (showProps.hours ? 1 : 0) +
    (showProps.assignee ? 1 : 0);

  const renderRow = (task: Task, depth: number, hasChildren: boolean) => (
    <TaskSheetRow
      key={task.id}
      task={task}
      depth={displayOptions.groupBy === 'none' ? depth : 0}
      hasChildren={displayOptions.groupBy === 'none' ? hasChildren : false}
      isCollapsed={collapsedIds.has(task.id)}
      analysis={analysisMap.get(task.id)}
      predFormula={formatPredecessorFormula(task, tasks)}
      isSelected={selectedIds.has(task.id)}
      isDragSource={dragSourceId === task.id}
      isDropTarget={dragHoverId === task.id && dragSourceId !== task.id}
      isEditingPred={editingPredId === task.id}
      predDraft={editingPredId === task.id ? predDraft : ''}
      isComfortable={displayOptions.density === 'comfortable'}
      isComfortableTouch={isComfortableTouch}
      showProps={showProps}
      onToggleSelect={toggleSelect}
      onToggleCollapse={toggleCollapse}
      onStartLinkDrag={handleStartRowLinkDrag}
      onSelectTask={onSelectTask}
      onToggleMode={handleToggleMode}
      onChangeDuration={handleChangeDuration}
      onChangeStart={handleChangeStart}
      onChangeEnd={handleChangeEnd}
      onBeginEditPred={handleBeginEditPred}
      onChangePredDraft={setPredDraft}
      onCommitPred={handleCommitPredecessors}
      onCancelPred={handleCancelPred}
      onChangeConstraint={handleChangeConstraint}
      onChangeProgress={handleChangeProgress}
      onDeleteTask={handleDeleteTask}
    />
  );

  return (
    <div className="tactile-card overflow-hidden relative flex-1 min-h-[540px] md:min-h-0 flex flex-col">
      {/* Live Drag-to-Link Predecessor Banner */}
      {dragSourceTask && (
        <div className="shrink-0 px-4 py-2.5 bg-[var(--accent-primary)] text-white text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono">
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Predecessor:{' '}
              <strong>
                {dragSourceTask.wbsCode} {dragSourceTask.name}
              </strong>
              {dragHoverTask ? (
                <>
                  {' '}
                  → Drop on{' '}
                  <strong>
                    {dragHoverTask.wbsCode} {dragHoverTask.name}
                  </strong>
                </>
              ) : (
                ' → Drag and drop onto any other work item row'
              )}
            </span>
          </div>
          <span className="text-[11px] opacity-85">Release to connect</span>
        </div>
      )}

      {/* Utility Bar */}
      <div className="shrink-0 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {displayOptions.groupBy === 'none' && (
            <>
              <button
                type="button"
                onClick={expandAll}
                className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                Collapse All
              </button>
            </>
          )}

          <span className="hidden md:inline-flex items-center gap-1.5 ml-2 text-[11px] text-[var(--text-secondary)]">
            <Link2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>{t('sheet.drag_link_hint')}</span>
          </span>

          {selectedArray.length === 1 && (
            <>
              <button
                type="button"
                onClick={() => outdentTask(project.id, selectedArray[0])}
                title="Outdent selected task"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <IndentDecrease className="w-3.5 h-3.5" /> Outdent
              </button>
              <button
                type="button"
                onClick={() => indentTask(project.id, selectedArray[0])}
                title="Indent selected task"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <IndentIncrease className="w-3.5 h-3.5" /> Indent
              </button>
              <button
                type="button"
                onClick={() => moveTaskOrder(project.id, selectedArray[0], 'up')}
                className="p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                title="Move up"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => moveTaskOrder(project.id, selectedArray[0], 'down')}
                className="p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                title="Move down"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Multi-Select Bulk Edit Bar */}
        {selectedArray.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--accent-tint)] border border-[var(--accent-primary)]/30 px-2.5 py-1">
            <span className="font-mono text-[var(--accent-primary)] font-semibold">
              {selectedArray.length} selected
            </span>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, { status: e.target.value as TaskStatus });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Set state…</option>
              <option value="not_started">Not started</option>
              <option value="in_progress">In progress</option>
              <option value="in_review">In review</option>
              <option value="blocked">Blocked</option>
              <option value="completed">Completed</option>
            </select>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, {
                  schedulingMode: e.target.value as SchedulingMode,
                });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Set mode…</option>
              <option value="auto">Auto scheduled</option>
              <option value="manual">Manual scheduled</option>
            </select>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, {
                  priority: e.target.value as PriorityLevel,
                });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Set priority…</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* High-Density Full-Height Work Items Sheet */}
      <div className="flex-1 min-h-0 overflow-auto flex flex-col bg-[var(--bg-surface)]">
        <table className="w-full text-left border-collapse min-w-[960px] text-xs">
          <thead className="sticky top-0 z-10 shadow-[0_1px_0_var(--border-subtle)]">
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
              <th className="py-2.5 pl-3 pr-1.5 w-8">
                <input
                  type="checkbox"
                  checked={visibleRows.length > 0 && selectedIds.size === visibleRows.length}
                  onChange={toggleAll}
                  aria-label="Select all work items"
                  className="accent-[var(--accent-primary)]"
                />
              </th>
              <th className="py-2.5 px-1.5 w-10 text-center">
                <Tooltip content={t('sheet.drag_link_hint')} side="bottom">
                  <span className="inline-flex items-center justify-center text-[var(--accent-primary)]">
                    <Link2 className="w-3.5 h-3.5" />
                  </span>
                </Tooltip>
              </th>
              {showProps.wbs && <th className="py-2.5 px-2 font-mono w-14">WBS</th>}
              <th className="py-2.5 px-2 w-16">Mode</th>
              <th className="py-2.5 px-2 min-w-[240px]">Work Item</th>
              {showProps.priority && <th className="py-2.5 px-2 w-24">Priority</th>}
              {showProps.dates && (
                <>
                  <th className="py-2.5 px-2 font-mono w-16">Dur</th>
                  <th className="py-2.5 px-2 font-mono w-28">Start</th>
                  <th className="py-2.5 px-2 font-mono w-28">Finish</th>
                </>
              )}
              {showProps.dependencies && <th className="py-2.5 px-2 font-mono w-32">Predecessors</th>}
              <th className="py-2.5 px-2 w-20">Constraint</th>
              <th className="py-2.5 px-2 font-mono w-16 text-right">Slack</th>
              {showProps.progress && <th className="py-2.5 px-2 font-mono w-16 text-right">% Done</th>}
              {showProps.hours && <th className="py-2.5 px-2 font-mono w-20 text-right">Hours</th>}
              {showProps.assignee && <th className="py-2.5 px-2 w-28">Assignee</th>}
              <th className="py-2.5 pl-2 pr-3 w-10 text-right">Act</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--border-subtle)]">
            {groupedBuckets
              ? groupedBuckets.map((bucket) => {
                  const isGroupCollapsed = collapsedGroups.has(bucket.key);
                  return (
                    <React.Fragment key={bucket.key}>
                      <tr className="bg-[var(--bg-surface-subtle)] border-y border-[var(--border-subtle)]">
                        <td colSpan={colCount} className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => {
                                const next = new Set(prev);
                                if (next.has(bucket.key)) next.delete(bucket.key);
                                else next.add(bucket.key);
                                return next;
                              })
                            }
                            className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]"
                          >
                            {isGroupCollapsed ? (
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                            )}
                            {displayOptions.groupBy === 'status' && (
                              <StateIcon status={bucket.key as TaskStatus} className="w-3.5 h-3.5" />
                            )}
                            <span>{bucket.label}</span>
                            <span className="font-mono text-[11px] font-normal text-[var(--text-tertiary)] tabular-nums">
                              {bucket.tasks.length}
                            </span>
                          </button>
                        </td>
                      </tr>
                      {!isGroupCollapsed &&
                        bucket.tasks.map((task) => {
                          const meta = rowMetaById.get(task.id);
                          return renderRow(task, meta?.depth ?? 0, meta?.hasChildren ?? false);
                        })}
                    </React.Fragment>
                  );
                })
              : visibleRows.map(({ task, depth, hasChildren }) =>
                  renderRow(task, depth, hasChildren)
                )}
          </tbody>
        </table>

        {visibleRows.length === 0 && (
          <StippleEmptyState
            eyebrow={
              tasks.filter((tk) => tk.status !== 'archived').length === 0
                ? lang === 'id'
                  ? 'LEMBAR KERJA · BARU'
                  : 'WORK SHEET · FRESH PAGE'
                : lang === 'id'
                ? 'FILTER AKTIF'
                : 'FILTERED VIEW'
            }
            title={
              tasks.filter((tk) => tk.status !== 'archived').length === 0
                ? lang === 'id'
                  ? 'Halaman kerja masih bersih dan lega.'
                  : 'A fresh work sheet, ready for the first line.'
                : lang === 'id'
                ? 'Tidak ada item yang cocok dengan filter.'
                : 'No work items match the current filter.'
            }
            description={
              tasks.filter((tk) => tk.status !== 'archived').length === 0
                ? lang === 'id'
                  ? 'Ketik item kerja pertama di bawah untuk mulai menyusun WBS, durasi, dan ketergantungan proyek.'
                  : 'Type your first work item below to start structuring WBS levels, working durations, and predecessor links.'
                : lang === 'id'
                ? 'Coba longgarkan pencarian atau filter prioritas di atas, atau langsung tambahkan item baru di bawah.'
                : 'Try clearing a filter above or add a fresh work item directly in the footer strip.'
            }
            primaryActionLabel={
              lang === 'id' ? '+ Tambah Item Kerja' : '+ Add First Work Item'
            }
            onPrimaryAction={() => quickAddInputRef.current?.focus()}
            className="flex-1 bg-[var(--bg-surface)]"
          />
        )}
      </div>

      {/* Inline Quick-Add Footer pinned cleanly to bottom */}
      <form
        onSubmit={handleQuickAdd}
        className="shrink-0 mt-auto px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center gap-2 text-xs"
      >
        <input
          ref={quickAddInputRef}
          type="text"
          value={newTaskName}
          onChange={(e) => setNewTaskName(e.target.value)}
          placeholder="Add new work item (enter 0 duration for milestone)…"
          className="tactile-well flex-1 min-w-[200px] px-3 py-1.5"
        />
        <input
          type="number"
          min={0}
          max={365}
          value={newTaskDur}
          onChange={(e) => setNewTaskDur(Number(e.target.value))}
          className="tactile-well w-20 px-2.5 py-1.5 font-mono"
          title="Working duration in days (0 = Milestone)"
        />
        <button
          type="submit"
          className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Add Item
        </button>
      </form>

      {/* Quick Dependency Relationship Modal (opened on visual drag-and-drop) */}
      {pendingLink && pendingPredTask && pendingSuccTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
          onClick={() => setPendingLink(null)}
        >
          <div
            className="tactile-modal w-full max-w-md overflow-hidden animate-plane-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[var(--accent-primary)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Connect Predecessor
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingLink(null)}
                className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] block">
                    PREDECESSOR
                  </span>
                  <p className="font-semibold text-[var(--text-primary)] truncate">
                    {pendingPredTask.wbsCode} · {pendingPredTask.name}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] block">
                    SUCCESSOR
                  </span>
                  <p className="font-semibold text-[var(--text-primary)] truncate">
                    {pendingSuccTask.wbsCode} · {pendingSuccTask.name}
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Relationship Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['FS', 'Finish-to-Start (Default)'],
                      ['SS', 'Start-to-Start'],
                      ['FF', 'Finish-to-Finish'],
                      ['SF', 'Start-to-Finish'],
                    ] as [DependencyType, string][]
                  ).map(([code, desc]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setPendingLink({ ...pendingLink, type: code })}
                      className={`p-2.5 rounded-lg text-left border transition-colors ${
                        pendingLink.type === code
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      <span className="font-mono font-semibold block">{code}</span>
                      <span className="text-[11px] text-[var(--text-secondary)]">{desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Lag / Lead (Working Days)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingLink({ ...pendingLink, lagDays: pendingLink.lagDays - 1 })
                    }
                    className="w-9 h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono hover:bg-[var(--bg-surface-hover)]"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    value={pendingLink.lagDays}
                    onChange={(e) =>
                      setPendingLink({
                        ...pendingLink,
                        lagDays: Number(e.target.value) || 0,
                      })
                    }
                    className="w-20 h-9 px-2 rounded-md text-center font-mono bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingLink({ ...pendingLink, lagDays: pendingLink.lagDays + 1 })
                    }
                    className="w-9 h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono hover:bg-[var(--bg-surface-hover)]"
                  >
                    +
                  </button>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {pendingLink.lagDays === 0
                      ? 'No lag'
                      : pendingLink.lagDays > 0
                      ? `+${pendingLink.lagDays}d delay`
                      : `${pendingLink.lagDays}d overlap (lead)`}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingLink(null)}
                className="tactile-btn-secondary px-3.5 py-2 text-xs"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmVisualLink}
                className="tactile-btn-primary px-4 py-2 text-xs"
              >
                Connect Dependency
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
