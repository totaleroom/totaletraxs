import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Diamond, Pause, Play, Plus, Trash2 } from 'lucide-react';
import {
  PriorityLevel,
  Project,
  ScheduledTaskAnalysis,
  Task,
  TaskStatus,
} from '../../types/project';
import {
  addDays,
  buildOrderedTaskTree,
  formatCountdownToDate,
  formatShortDate,
  nextChildLevel,
  todayIsoDate,
} from '../../lib/scheduler';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  AsciiProgress,
  HalftoneEmptyState,
  PriorityText,
  StatusText,
} from '../ui/EditorialPrimitives';

interface TaskListViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  searchQuery: string;
  statusFilter: TaskStatus | 'all';
  priorityFilter: PriorityLevel | 'all';
  assigneeFilter: string;
  onlyCritical: boolean;
  onlyDelayed: boolean;
  onSelectTask: (task: Task) => void;
}

export const TaskListView: React.FC<TaskListViewProps> = ({
  project,
  tasks,
  analysisMap,
  searchQuery,
  statusFilter,
  priorityFilter,
  assigneeFilter,
  onlyCritical,
  onlyDelayed,
  onSelectTask,
}) => {
  const {
    createTask,
    updateTask,
    duplicateTask,
    deleteTask,
    activeTimers,
    startTimer,
    pauseTimer,
  } = useWorkspace();

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [quickAddName, setQuickAddName] = useState('');
  const [quickAddParentId, setQuickAddParentId] = useState<string>('');
  const [sortBy, setSortBy] = useState<'wbs' | 'start' | 'end' | 'progress'>('wbs');

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const orderedRows = useMemo(() => {
    const baseTree = buildOrderedTaskTree(tasks, collapsedIds);
    const q = searchQuery.trim().toLowerCase();

    const filtered = baseTree.filter(({ task }) => {
      const analysis = analysisMap.get(task.id);
      if (q && !task.name.toLowerCase().includes(q) && !task.wbsCode.toLowerCase().includes(q)) {
        return false;
      }
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'all' && task.assigneeName !== assigneeFilter) return false;
      if (onlyCritical && !analysis?.isCritical) return false;
      if (onlyDelayed && !analysis?.isDelayed) return false;
      return true;
    });

    if (sortBy === 'wbs') return filtered;
    return filtered.toSorted((a, b) => {
      if (sortBy === 'start') return a.task.startDate.localeCompare(b.task.startDate);
      if (sortBy === 'end') return a.task.endDate.localeCompare(b.task.endDate);
      return b.task.progress - a.task.progress;
    });
  }, [
    tasks,
    collapsedIds,
    searchQuery,
    statusFilter,
    priorityFilter,
    assigneeFilter,
    onlyCritical,
    onlyDelayed,
    analysisMap,
    sortBy,
  ]);

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickAddName.trim();
    if (!trimmed) return;
    const parent = tasks.find((t) => t.id === quickAddParentId);
    const today = todayIsoDate();
    const startDate = parent ? parent.startDate : project.startDate || today;
    const endDate = addDays(startDate, 4);
    const siblingCount = tasks.filter((t) => t.parentId === (parent?.id || '')).length;
    const wbsCode = parent ? `${parent.wbsCode}.${siblingCount + 1}` : `${siblingCount + 1}`;
    const level = parent ? nextChildLevel(parent.level) : 'phase';

    await createTask(project.id, {
      parentId: parent?.id || '',
      wbsCode,
      orderIndex: tasks.length,
      level,
      name: trimmed,
      description: '',
      startDate,
      endDate,
      baselineStartDate: startDate,
      baselineEndDate: endDate,
      durationDays: 5,
      assigneeName: project.ownerName,
      status: 'not_started',
      priority: 'medium',
      progress: 0,
      isMilestone: false,
      dependencies: [],
      estimatedHours: 16,
      actualHours: 0,
      checklist: [],
      comments: [],
      attachments: [],
    });
    setQuickAddName('');
    setQuickAddParentId('');
  };

  const handleAddChild = async (parent: Task) => {
    const siblingCount = tasks.filter((t) => t.parentId === parent.id).length;
    const wbsCode = `${parent.wbsCode}.${siblingCount + 1}`;
    const level = nextChildLevel(parent.level);
    const created = await createTask(project.id, {
      parentId: parent.id,
      wbsCode,
      orderIndex: parent.orderIndex + siblingCount + 1,
      level,
      name: `New ${level}`,
      description: '',
      startDate: parent.startDate,
      endDate: addDays(parent.startDate, 3),
      baselineStartDate: parent.startDate,
      baselineEndDate: addDays(parent.startDate, 3),
      durationDays: 4,
      assigneeName: parent.assigneeName,
      status: 'not_started',
      priority: parent.priority,
      progress: 0,
      isMilestone: false,
      dependencies: [],
      estimatedHours: 12,
      actualHours: 0,
      checklist: [],
      comments: [],
      attachments: [],
    });
    // Ensure parent is expanded
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      next.delete(parent.id);
      return next;
    });
    onSelectTask(created);
  };

  return (
    <div className="space-y-4">
      {/* Quick Add Bar */}
      <form
        onSubmit={handleQuickCreate}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2.5"
      >
        <input
          type="text"
          value={quickAddName}
          onChange={(e) => setQuickAddName(e.target.value)}
          placeholder="Add phase, activity, or subtask…"
          className="flex-1 min-w-0 px-3 py-2 text-sm bg-transparent text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
        />
        <div className="flex items-center gap-2">
          <select
            value={quickAddParentId}
            onChange={(e) => setQuickAddParentId(e.target.value)}
            aria-label="Parent activity"
            className="tactile-well px-2.5 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="">Top-level Phase</option>
            {tasks
              .filter((t) => t.status !== 'archived' && t.level !== 'subtask')
              .map((t) => (
                <option key={t.id} value={t.id}>
                  Under {t.wbsCode} {t.name.slice(0, 26)}
                </option>
              ))}
          </select>
          <button
            type="submit"
            className="tactile-btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Activity</span>
          </button>
        </div>
      </form>

      {orderedRows.length === 0 ? (
        <HalftoneEmptyState
          title="No activities match your current view"
          description="Adjust your filters above or add a new activity to start building your work breakdown structure."
        />
      ) : (
        <div className="tactile-card overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
                <th className="py-2.5 pl-4 pr-2 w-16 font-mono">
                  <button
                    type="button"
                    onClick={() => setSortBy('wbs')}
                    className={`hover:text-[var(--text-primary)] ${sortBy === 'wbs' ? 'text-[var(--text-primary)] underline' : ''}`}
                  >
                    WBS
                  </button>
                </th>
                <th className="py-2.5 px-3">Activity</th>
                <th className="py-2.5 px-3 w-36">Status</th>
                <th className="py-2.5 px-3 w-32">Assignee</th>
                <th className="py-2.5 px-3 w-40">
                  <button
                    type="button"
                    onClick={() => setSortBy(sortBy === 'start' ? 'end' : 'start')}
                    className={`hover:text-[var(--text-primary)] ${
                      sortBy === 'start' || sortBy === 'end'
                        ? 'text-[var(--text-primary)] underline'
                        : ''
                    }`}
                  >
                    Schedule
                  </button>
                </th>
                <th className="py-2.5 px-3 w-20">Priority</th>
                <th className="py-2.5 px-3 w-44">
                  <button
                    type="button"
                    onClick={() => setSortBy('progress')}
                    className={`hover:text-[var(--text-primary)] ${sortBy === 'progress' ? 'text-[var(--text-primary)] underline' : ''}`}
                  >
                    Progress
                  </button>
                </th>
                <th className="py-2.5 pl-2 pr-4 w-28 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {orderedRows.map(({ task, depth, hasChildren }) => {
                const analysis = analysisMap.get(task.id);
                const isSummary = analysis?.isSummary || hasChildren;
                const runningTimer = activeTimers.find((e) => e.taskId === task.id);
                const countdown = formatCountdownToDate(analysis?.effectiveEndDate || task.endDate);
                const effProgress = analysis?.effectiveProgress ?? task.progress;

                return (
                  <tr
                    key={task.id}
                    className={`group transition-colors hover:bg-[var(--bg-surface-hover)] ${
                      isSummary ? 'bg-[var(--bg-surface-subtle)]' : ''
                    }`}
                  >
                    <td className="py-3 pl-4 pr-2 font-mono text-xs text-[var(--text-secondary)] tabular-nums align-middle">
                      {task.wbsCode}
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <div
                        className="flex items-start gap-1.5"
                        style={{ paddingLeft: `${depth * 18}px` }}
                      >
                        {hasChildren ? (
                          <button
                            type="button"
                            onClick={() => toggleCollapse(task.id)}
                            aria-label={
                              collapsedIds.has(task.id) ? 'Expand group' : 'Collapse group'
                            }
                            className="mt-0.5 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            {collapsedIds.has(task.id) ? (
                              <ChevronRight className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0" />
                        )}

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onSelectTask(task)}
                            className={`text-left text-sm leading-snug hover:text-[var(--accent-primary)] transition-colors flex items-center gap-1.5 ${
                              isSummary
                                ? 'font-semibold text-[var(--text-primary)]'
                                : 'font-medium text-[var(--text-primary)]'
                            }`}
                          >
                            {task.isMilestone && (
                              <Diamond className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0 fill-[var(--accent-primary)]/15" />
                            )}
                            <span className="truncate max-w-[340px]">{task.name}</span>
                          </button>

                          {/* Unboxed editorial metadata line */}
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
                            <span className="capitalize">{task.level}</span>
                            {task.dependencies.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  {task.dependencies.length} pred
                                  {task.dependencies.length > 1 ? 's' : ''}
                                </span>
                              </>
                            )}
                            {analysis?.isCritical && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[var(--accent-primary)] font-medium">
                                  Critical path
                                </span>
                              </>
                            )}
                            {analysis?.isDelayed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-600 dark:text-red-400 font-medium">
                                  Delayed
                                  {analysis.baselineVarianceDays > 0
                                    ? ` (+${analysis.baselineVarianceDays}d)`
                                    : ''}
                                </span>
                              </>
                            )}
                            {analysis?.isBlocked && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-600 dark:text-red-400">Blocked</span>
                              </>
                            )}
                            {analysis?.canStart && !isSummary && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[var(--text-primary)]">Ready to start</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 align-middle">
                      {isSummary ? (
                        <StatusText status={task.status} />
                      ) : (
                        <select
                          value={task.status}
                          aria-label={`Status for ${task.name}`}
                          onChange={(e) =>
                            updateTask(
                              project.id,
                              task.id,
                              { status: e.target.value as TaskStatus },
                              { cascadeDependencies: false }
                            )
                          }
                          className="text-xs bg-transparent text-[var(--text-primary)] py-1 pr-2 border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none"
                        >
                          <option value="not_started">○ Not started</option>
                          <option value="in_progress">◐ In progress</option>
                          <option value="in_review">◑ In review</option>
                          <option value="blocked">× Blocked</option>
                          <option value="completed">● Completed</option>
                        </select>
                      )}
                    </td>

                    <td className="py-3 px-3 align-middle text-xs text-[var(--text-secondary)] truncate max-w-[120px]">
                      {task.assigneeName}
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <div className="font-mono text-xs text-[var(--text-primary)] tabular-nums">
                        {formatShortDate(analysis?.effectiveStartDate || task.startDate)}
                        {!task.isMilestone && (
                          <>
                            <span className="text-[var(--text-tertiary)] mx-1">→</span>
                            {formatShortDate(analysis?.effectiveEndDate || task.endDate)}
                          </>
                        )}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                        {task.isMilestone ? 'Milestone' : `${task.durationDays}d`}
                        <span className="mx-1.5">·</span>
                        <span
                          className={
                            countdown.isOverdue && task.status !== 'completed'
                              ? 'text-red-600 dark:text-red-400'
                              : ''
                          }
                        >
                          {task.status === 'completed' ? 'Done' : countdown.label}
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <PriorityText priority={task.priority} />
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <div className="flex flex-col gap-1">
                        <AsciiProgress
                          percent={effProgress}
                          slots={8}
                          showBar={false}
                          accent={analysis?.isCritical}
                          compact
                        />
                        {!isSummary && (
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={task.progress}
                            aria-label={`Progress for ${task.name}`}
                            onChange={(e) =>
                              updateTask(
                                project.id,
                                task.id,
                                { progress: Number(e.target.value) },
                                { cascadeDependencies: false }
                              )
                            }
                            className="w-28 h-1 accent-[var(--accent-primary)] opacity-60 group-hover:opacity-100 transition-opacity"
                          />
                        )}
                      </div>
                    </td>

                    <td className="py-3 pl-2 pr-4 align-middle text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {!isSummary && (
                          <button
                            type="button"
                            onClick={() =>
                              runningTimer
                                ? pauseTimer(runningTimer.id)
                                : startTimer(project.id, task.id)
                            }
                            title={runningTimer ? 'Pause timer' : 'Start timer'}
                            className={`p-1.5 transition-colors ${
                              runningTimer
                                ? 'text-[var(--accent-primary)] bg-[var(--accent-tint)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                            }`}
                          >
                            {runningTimer ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {task.level !== 'subtask' && (
                          <button
                            type="button"
                            onClick={() => handleAddChild(task)}
                            title={`Add child ${nextChildLevel(task.level)}`}
                            className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => duplicateTask(project.id, task.id)}
                          title="Duplicate activity"
                          className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTask(project.id, task.id)}
                          title="Delete activity"
                          className="p-1.5 text-[var(--text-secondary)] hover:text-red-600 dark:hover:text-red-400 hover:bg-[var(--bg-surface-hover)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
    </div>
  );
};
