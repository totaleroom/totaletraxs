import React, { memo, useCallback, useMemo, useState } from 'react';
import {
  Copy,
  Diamond,
  ExternalLink,
  Flag,
  Link2,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  DisplayOptions,
  PriorityLevel,
  Project,
  ScheduledTaskAnalysis,
  Task,
  TaskStatus,
} from '../../types/project';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  addDays,
  buildTaskRowNumberMap,
  formatShortDate,
  todayIsoDate,
} from '../../lib/scheduler';
import { getTaskCardHighlightClass } from '../../lib/taskHighlights';
import { AsciiProgress, PriorityText, StateIcon } from '../ui/EditorialPrimitives';
import { normalizeDisplayOptions, sortTasksByOption } from '../ui/DisplayOptionsPopover';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from '../ui/ProductivityContextMenu';

const COLUMNS: { status: TaskStatus; title: string }[] = [
  { status: 'not_started', title: 'Not Started' },
  { status: 'in_progress', title: 'In Progress' },
  { status: 'in_review', title: 'In Review' },
  { status: 'blocked', title: 'Blocked' },
  { status: 'completed', title: 'Completed' },
];

interface KanbanBoardViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  searchQuery: string;
  priorityFilter: PriorityLevel | 'all';
  assigneeFilter: string;
  onlyCritical: boolean;
  onlyDelayed: boolean;
  displayOptions?: DisplayOptions;
  onSelectTask: (task: Task) => void;
}

interface KanbanCardProps {
  task: Task;
  rowNumber: number;
  analysis?: ScheduledTaskAnalysis;
  isTimerRunning: boolean;
  density: 'compact' | 'comfortable';
  showWbs: boolean;
  showPriority: boolean;
  showAssignee: boolean;
  showDates: boolean;
  showProgress: boolean;
  showDeps: boolean;
  showHours: boolean;
  onDragStart: (taskId: string) => void;
  onDragEnd: () => void;
  onSelectTask: (task: Task) => void;
  onToggleTimer: (taskId: string) => void;
  onCardContextMenu: (e: React.MouseEvent, task: Task) => void;
}

const KanbanCard = memo<KanbanCardProps>(
  ({
    task,
    rowNumber,
    analysis,
    isTimerRunning,
    density,
    showWbs,
    showPriority,
    showAssignee,
    showDates,
    showProgress,
    showDeps,
    showHours,
    onDragStart,
    onDragEnd,
    onSelectTask,
    onToggleTimer,
    onCardContextMenu,
  }) => {
    const padClass = density === 'comfortable' ? 'p-3 md:p-4' : 'p-2.5 md:p-3';
    const highlightClass = getTaskCardHighlightClass(task.highlightColor);

    return (
      <div
        draggable
        onDragStart={() => onDragStart(task.id)}
        onDragEnd={onDragEnd}
        onContextMenu={(e) => onCardContextMenu(e, task)}
        className={`tactile-card ${padClass} ${highlightClass} hover:border-[var(--border-strong)] transition-all cursor-grab active:cursor-grabbing`}
      >
        {(showWbs || showPriority) && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] mb-1.5">
            {showWbs ? (
              <span className="font-mono tabular-nums">
                #{rowNumber} · {task.wbsCode}
              </span>
            ) : (
              <span className="font-mono tabular-nums">#{rowNumber}</span>
            )}
            {showPriority && <PriorityText priority={task.priority} />}
          </div>
        )}

        <button
          type="button"
          onClick={() => onSelectTask(task)}
          className="text-left text-xs sm:text-[13px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] leading-snug flex items-start gap-1.5 w-full transition-colors"
        >
          {task.isMilestone && (
            <Diamond className="w-3.5 h-3.5 mt-0.5 text-[var(--accent-primary)] shrink-0" />
          )}
          <span>{task.name}</span>
        </button>

        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
          {showAssignee && <span>{task.assigneeName}</span>}
          {showDates && (
            <span className="font-mono tabular-nums">{formatShortDate(task.endDate)}</span>
          )}
          {showHours && (
            <span className="font-mono tabular-nums">
              {task.actualHours}/{task.estimatedHours}h
            </span>
          )}
          {showDeps && task.dependencies.length > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono">
              <Link2 className="w-3 h-3" />
              {task.dependencies.length}
            </span>
          )}
          {analysis?.isCritical && (
            <span className="text-[var(--accent-primary)] font-medium">Critical</span>
          )}
          {analysis?.isDelayed && (
            <span className="text-red-600 dark:text-red-400 font-medium">Delayed</span>
          )}
        </div>

        <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          {showProgress ? (
            <AsciiProgress
              percent={task.progress}
              slots={6}
              showBar={false}
              accent={analysis?.isCritical}
              compact
            />
          ) : (
            <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
              {task.durationDays}d
            </span>
          )}
          <button
            type="button"
            onClick={() => onToggleTimer(task.id)}
            title={isTimerRunning ? 'Pause timer' : 'Start timer'}
            className={`p-1.5 rounded-md transition-colors ${
              isTimerRunning
                ? 'text-[var(--accent-primary)] bg-[var(--accent-tint)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            {isTimerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    );
  }
);

KanbanCard.displayName = 'KanbanCard';

export const KanbanBoardView: React.FC<KanbanBoardViewProps> = ({
  project,
  tasks,
  analysisMap,
  searchQuery,
  priorityFilter,
  assigneeFilter,
  onlyCritical,
  onlyDelayed,
  displayOptions: rawDisplayOptions,
  onSelectTask,
}) => {
  const {
    preferences,
    updateTask,
    createTask,
    deleteTask,
    duplicateTask,
    activeTimers,
    startTimer,
    pauseTimer,
  } = useWorkspace();
  const lang = preferences.language || 'en';
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [addingColumn, setAddingColumn] = useState<TaskStatus | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [mobileStatus, setMobileStatus] = useState<TaskStatus>('in_progress');
  const [contextMenu, setContextMenu] = useState<{ taskId: string; x: number; y: number } | null>(
    null
  );

  const displayOptions = useMemo(
    () => normalizeDisplayOptions(rawDisplayOptions),
    [rawDisplayOptions]
  );

  const propSet = useMemo(
    () => new Set(displayOptions.showProperties),
    [displayOptions.showProperties]
  );

  const rowNumberById = useMemo(() => buildTaskRowNumberMap(tasks), [tasks]);
  const taskById = useMemo(() => new Map(tasks.map((tk) => [tk.id, tk])), [tasks]);

  const runningTimerByTaskId = useMemo(
    () => new Map(activeTimers.map((t) => [t.taskId, t.id])),
    [activeTimers]
  );

  const handleCardContextMenu = useCallback((e: React.MouseEvent, task: Task) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ taskId: task.id, x: e.clientX, y: e.clientY });
  }, []);

  // Show actionable (non-phase summary) work items sorted by DisplayOptions
  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (t.status === 'archived') return false;
      const analysis = analysisMap.get(t.id);
      if (analysis?.isSummary) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.wbsCode.toLowerCase().includes(q)) {
        return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'all' && t.assigneeName !== assigneeFilter) return false;
      if (onlyCritical && !analysis?.isCritical) return false;
      if (onlyDelayed && !analysis?.isDelayed) return false;
      return true;
    });
    return sortTasksByOption(list, displayOptions.orderBy);
  }, [
    tasks,
    analysisMap,
    searchQuery,
    priorityFilter,
    assigneeFilter,
    onlyCritical,
    onlyDelayed,
    displayOptions.orderBy,
  ]);

  const handleDropOnColumn = async (targetStatus: TaskStatus) => {
    if (!dragTaskId) return;
    const task = tasks.find((t) => t.id === dragTaskId);
    setDragTaskId(null);
    setDragOverStatus(null);
    if (!task || task.status === targetStatus) return;

    await updateTask(
      project.id,
      task.id,
      {
        status: targetStatus,
        progress:
          targetStatus === 'completed'
            ? 100
            : targetStatus === 'not_started'
            ? 0
            : Math.max(10, task.progress),
      },
      { cascadeDependencies: false }
    );
  };

  const handleQuickAdd = async (status: TaskStatus) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const today = todayIsoDate();
    await createTask(project.id, {
      parentId: '',
      wbsCode: `${tasks.length + 1}`,
      orderIndex: tasks.length,
      level: 'activity',
      name: trimmed,
      description: '',
      startDate: today,
      endDate: addDays(today, 4),
      baselineStartDate: today,
      baselineEndDate: addDays(today, 4),
      durationDays: 5,
      assigneeName: project.ownerName,
      status,
      priority: 'medium',
      progress: status === 'completed' ? 100 : status === 'in_progress' ? 25 : 0,
      isMilestone: false,
      dependencies: [],
      estimatedHours: 12,
      actualHours: 0,
      checklist: [],
      comments: [],
      attachments: [],
    });
    setNewTitle('');
    setAddingColumn(null);
  };

  const handleToggleTimer = useCallback(
    (taskId: string) => {
      const runningId = runningTimerByTaskId.get(taskId);
      if (runningId) pauseTimer(runningId);
      else startTimer(project.id, taskId);
    },
    [runningTimerByTaskId, pauseTimer, startTimer, project.id]
  );

  const contextTask = contextMenu ? taskById.get(contextMenu.taskId) ?? null : null;
  const boardContextItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextTask) return [];
    const isRunning = runningTimerByTaskId.has(contextTask.id);
    const nextPriorityMap: Record<PriorityLevel, PriorityLevel> = {
      low: 'medium',
      medium: 'high',
      high: 'critical',
      critical: 'low',
    };
    const nextPrio = nextPriorityMap[contextTask.priority];

    const statusItems: ContextMenuItem[] = COLUMNS.map((col, idx) => ({
      id: `status_${col.status}`,
      label: col.title,
      icon: <StateIcon status={col.status} className="w-3.5 h-3.5" />,
      active: contextTask.status === col.status,
      dividerBefore: idx === 0,
      onSelect: () => {
        if (contextTask.status === col.status) return;
        void updateTask(
          project.id,
          contextTask.id,
          {
            status: col.status,
            progress:
              col.status === 'completed'
                ? 100
                : col.status === 'not_started'
                ? 0
                : Math.max(10, contextTask.progress),
          },
          { cascadeDependencies: false }
        );
      },
    }));

    return [
      {
        id: 'open',
        label: lang === 'id' ? 'Buka Detail Kartu' : 'Open Card Details',
        icon: <ExternalLink className="w-3.5 h-3.5" />,
        onSelect: () => onSelectTask(contextTask),
      },
      {
        id: 'timer',
        label: isRunning
          ? lang === 'id'
            ? 'Jeda Timer'
            : 'Pause Timer'
          : lang === 'id'
          ? 'Mulai Timer'
          : 'Start Timer',
        icon: isRunning ? (
          <Pause className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
        ) : (
          <Play className="w-3.5 h-3.5" />
        ),
        active: isRunning,
        onSelect: () => handleToggleTimer(contextTask.id),
      },
      ...statusItems,
      {
        id: 'cycle-priority',
        label:
          lang === 'id'
            ? `Ubah Prioritas → ${nextPrio.toUpperCase()}`
            : `Set Priority → ${nextPrio.toUpperCase()}`,
        icon: <Flag className="w-3.5 h-3.5" />,
        dividerBefore: true,
        hint: contextTask.priority.toUpperCase(),
        onSelect: () =>
          void updateTask(
            project.id,
            contextTask.id,
            { priority: nextPrio },
            { cascadeDependencies: false }
          ),
      },
      {
        id: 'duplicate',
        label: lang === 'id' ? 'Duplikat Kartu' : 'Duplicate Card',
        icon: <Copy className="w-3.5 h-3.5" />,
        onSelect: () => void duplicateTask(project.id, contextTask.id),
      },
      {
        id: 'delete',
        label: lang === 'id' ? 'Hapus Kartu' : 'Delete Card',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        dividerBefore: true,
        onSelect: () => void deleteTask(project.id, contextTask.id),
      },
    ];
  }, [
    contextTask,
    runningTimerByTaskId,
    lang,
    onSelectTask,
    handleToggleTimer,
    updateTask,
    project.id,
    duplicateTask,
    deleteTask,
  ]);

  const activeMobileCol = COLUMNS.find((c) => c.status === mobileStatus) || COLUMNS[0];
  const activeMobileTasks = filteredTasks.filter((t) => t.status === activeMobileCol.status);
  const isDesktopViewport = typeof window !== 'undefined' && window.innerWidth >= 768;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* MOBILE 1-ROW STATUS STRIP + SINGLE FOCUSED COLUMN (< md) */}
      <div className="md:hidden flex-1 min-h-0 flex flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] overflow-hidden">
        <div className="shrink-0 px-2 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-1.5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0">
            {COLUMNS.map((col) => {
              const count = filteredTasks.filter((t) => t.status === col.status).length;
              const active = col.status === mobileStatus;
              return (
                <button
                  key={`mtab_${col.status}`}
                  type="button"
                  onClick={() => {
                    setMobileStatus(col.status);
                    setAddingColumn(null);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--accent-6)] font-semibold'
                      : 'text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <StateIcon status={col.status} className="w-3 h-3 shrink-0" />
                  <span>{col.title}</span>
                  <span className="font-mono text-[10px] opacity-80 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setAddingColumn(
                addingColumn === activeMobileCol.status ? null : activeMobileCol.status
              );
              setNewTitle('');
            }}
            aria-label={`Add to ${activeMobileCol.title}`}
            className="tactile-btn-primary h-[30px] w-[30px] shrink-0 flex items-center justify-center"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-2 space-y-2 flex-1 min-h-0 overflow-y-auto">
          {addingColumn === activeMobileCol.status && (
            <div className="tactile-card p-2.5 space-y-2 border-[var(--accent-6)]">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleQuickAdd(activeMobileCol.status);
                  if (e.key === 'Escape') setAddingColumn(null);
                }}
                placeholder="Work item title…"
                className="tactile-well w-full min-h-[38px] px-2.5 text-xs"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddingColumn(null)}
                  className="text-xs text-[var(--text-secondary)] px-2.5 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickAdd(activeMobileCol.status)}
                  className="tactile-btn-primary px-3 py-1.5 text-xs"
                >
                  Add
                </button>
              </div>
            </div>
          )}

          {activeMobileTasks.length === 0 && addingColumn !== activeMobileCol.status ? (
            <div className="py-10 text-center text-xs text-[var(--text-tertiary)]">
              No work items in {activeMobileCol.title}
            </div>
          ) : (
            activeMobileTasks.map((task) => (
              <KanbanCard
                key={`m_${task.id}`}
                task={task}
                rowNumber={rowNumberById.get(task.id) ?? 0}
                analysis={analysisMap.get(task.id)}
                isTimerRunning={runningTimerByTaskId.has(task.id)}
                density="compact"
                showWbs={propSet.has('wbs')}
                showPriority={propSet.has('priority')}
                showAssignee={propSet.has('assignee')}
                showDates={propSet.has('dates')}
                showProgress={propSet.has('progress')}
                showDeps={propSet.has('dependencies')}
                showHours={propSet.has('hours')}
                onDragStart={setDragTaskId}
                onDragEnd={() => {
                  setDragTaskId(null);
                  setDragOverStatus(null);
                }}
                onSelectTask={onSelectTask}
                onToggleTimer={handleToggleTimer}
                onCardContextMenu={handleCardContextMenu}
              />
            ))
          )}
        </div>
      </div>

      {/* DESKTOP MULTI-COLUMN BOARD (md+) */}
      <div className="hidden md:grid flex-1 min-h-0 grid-cols-2 xl:grid-cols-5 gap-3.5 items-stretch overflow-hidden">
        {COLUMNS.map((col) => {
          const colTasks = filteredTasks.filter((t) => t.status === col.status);
          const isOver = dragOverStatus === col.status;

          return (
            <div
              key={col.status}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverStatus(col.status);
              }}
              onDragLeave={() => setDragOverStatus(null)}
              onDrop={() => handleDropOnColumn(col.status)}
              className={`rounded-lg border transition-colors min-h-0 h-full flex flex-col overflow-hidden ${
                isOver
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]/50'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]'
              }`}
            >
              {/* Editorial Column Header */}
              <div className="shrink-0 px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] rounded-t-lg flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <StateIcon status={col.status} className="w-3.5 h-3.5" />
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">{col.title}</h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-[var(--text-tertiary)] tabular-nums">
                    {colTasks.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingColumn(addingColumn === col.status ? null : col.status);
                      setNewTitle('');
                    }}
                    title={`Add to ${col.title}`}
                    className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-2.5 space-y-2 flex-1 overflow-y-auto">
                {addingColumn === col.status && (
                  <div className="tactile-card p-2.5 space-y-2 border-[var(--accent-6)]">
                    <input
                      autoFocus={isDesktopViewport}
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleQuickAdd(col.status);
                        if (e.key === 'Escape') setAddingColumn(null);
                      }}
                      placeholder="Work item title…"
                      className="tactile-well w-full px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAddingColumn(null)}
                        className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAdd(col.status)}
                        className="tactile-btn-primary px-2.5 py-1 text-[11px]"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                )}

                {colTasks.length === 0 && addingColumn !== col.status ? (
                  <div className="py-8 text-center text-xs text-[var(--text-tertiary)]">
                    No work items
                  </div>
                ) : (
                  colTasks.map((task) => (
                    <KanbanCard
                      key={task.id}
                      task={task}
                      rowNumber={rowNumberById.get(task.id) ?? 0}
                      analysis={analysisMap.get(task.id)}
                      isTimerRunning={runningTimerByTaskId.has(task.id)}
                      density={displayOptions.density}
                      showWbs={propSet.has('wbs')}
                      showPriority={propSet.has('priority')}
                      showAssignee={propSet.has('assignee')}
                      showDates={propSet.has('dates')}
                      showProgress={propSet.has('progress')}
                      showDeps={propSet.has('dependencies')}
                      showHours={propSet.has('hours')}
                      onDragStart={setDragTaskId}
                      onDragEnd={() => {
                        setDragTaskId(null);
                        setDragOverStatus(null);
                      }}
                      onSelectTask={onSelectTask}
                      onToggleTimer={handleToggleTimer}
                      onCardContextMenu={handleCardContextMenu}
                    />
                  ))
                )}

                {/* Plane Inline "+ Add work item" footer trigger */}
                {addingColumn !== col.status && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddingColumn(col.status);
                      setNewTitle('');
                    }}
                    className="w-full py-2 px-2.5 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add work item</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Right-Click Productivity Context Menu */}
      {contextMenu && contextTask && (
        <ProductivityContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          title={contextTask.name}
          subtitle={`#${rowNumberById.get(contextTask.id) ?? '?'} · WBS ${contextTask.wbsCode}`}
          highlightColor={contextTask.highlightColor}
          highlightLabel={lang === 'id' ? 'Warna Highlight Kartu' : 'Card Highlight'}
          onSelectHighlight={(color) =>
            void updateTask(
              project.id,
              contextTask.id,
              { highlightColor: color },
              { cascadeDependencies: false }
            )
          }
          items={boardContextItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
