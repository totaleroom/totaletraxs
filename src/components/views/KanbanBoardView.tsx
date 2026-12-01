import React, { memo, useMemo, useState } from 'react';
import { Diamond, Link2, Pause, Play, Plus } from 'lucide-react';
import {
  DisplayOptions,
  PriorityLevel,
  Project,
  ScheduledTaskAnalysis,
  Task,
  TaskStatus,
} from '../../types/project';
import { useWorkspace } from '../../context/WorkspaceContext';
import { addDays, formatShortDate, todayIsoDate } from '../../lib/scheduler';
import { AsciiProgress, PriorityText, StateIcon } from '../ui/EditorialPrimitives';
import { normalizeDisplayOptions, sortTasksByOption } from '../ui/DisplayOptionsPopover';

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
}

const KanbanCard = memo<KanbanCardProps>(
  ({
    task,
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
  }) => {
    const padClass = density === 'comfortable' ? 'p-4' : 'p-3';

    return (
      <div
        draggable
        onDragStart={() => onDragStart(task.id)}
        onDragEnd={onDragEnd}
        className={`tactile-card ${padClass} hover:border-[var(--border-strong)] transition-all cursor-grab active:cursor-grabbing`}
      >
        {(showWbs || showPriority) && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] mb-1.5">
            {showWbs ? (
              <span className="font-mono tabular-nums">{task.wbsCode}</span>
            ) : (
              <span />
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
  const { updateTask, createTask, activeTimers, startTimer, pauseTimer } = useWorkspace();
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [addingColumn, setAddingColumn] = useState<TaskStatus | null>(null);
  const [newTitle, setNewTitle] = useState('');

  const displayOptions = useMemo(
    () => normalizeDisplayOptions(rawDisplayOptions),
    [rawDisplayOptions]
  );

  const propSet = useMemo(
    () => new Set(displayOptions.showProperties),
    [displayOptions.showProperties]
  );

  const runningTimerByTaskId = useMemo(
    () => new Map(activeTimers.map((t) => [t.taskId, t.id])),
    [activeTimers]
  );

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

  const handleToggleTimer = (taskId: string) => {
    const runningId = runningTimerByTaskId.get(taskId);
    if (runningId) pauseTimer(runningId);
    else startTimer(project.id, taskId);
  };

  return (
    <div className="flex-1 min-h-[540px] md:min-h-0 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5 items-stretch md:overflow-hidden">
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
            className={`rounded-lg border transition-colors min-h-[280px] md:min-h-0 h-full flex flex-col overflow-hidden ${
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
                    autoFocus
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
  );
};
