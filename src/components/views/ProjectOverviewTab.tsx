import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Diamond,
  FileCheck2,
  Plus,
  RefreshCw,
  Server,
} from 'lucide-react';
import {
  DocumentEngineStatus,
  PriorityLevel,
  Project,
  ProjectHealthMetrics,
  RoundTripComparisonReport,
  ScheduledTaskAnalysis,
  Task,
  TaskStatus,
} from '../../types/project';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  addDays,
  formatFullDate,
  formatShortDate,
  getProjectCalendar,
  todayIsoDate,
} from '../../lib/scheduler';
import { runBackendRoundTripCheck, validateAndExportMsProjectXml } from '../../lib/importers';
import { AsciiProgress, StatusText } from '../ui/EditorialPrimitives';
import { KineticNumber } from '../ui/KineticPrimitives';
import { OrbitMap } from '../ui/OrbitMap';

interface ProjectOverviewTabProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  health: ProjectHealthMetrics | null;
  onSelectTask: (task: Task) => void;
  onOpenAssistant: () => void;
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  in_review: 'In Review',
  blocked: 'Blocked',
  completed: 'Completed',
  archived: 'Archived',
};

const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const ProjectOverviewTab: React.FC<ProjectOverviewTabProps> = ({
  project,
  tasks,
  analysisMap,
  health,
  onSelectTask,
  onOpenAssistant,
}) => {
  const { sessionToken } = useAuth();
  const { activityLogs, preferences, createTask, saveBaselineSnapshot, pushToast } = useWorkspace();
  const lang = preferences.language || 'en';
  const [engineStatus, setEngineStatus] = useState<DocumentEngineStatus | null>(null);
  const [rtLoading, setRtLoading] = useState(false);
  const [rtReport, setRtReport] = useState<{
    report: RoundTripComparisonReport;
    xmlBytes: number;
  } | null>(null);
  const [rtError, setRtError] = useState<string | null>(null);

  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [quickTaskName, setQuickTaskName] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/health', {
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : undefined,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.engine) setEngineStatus(data.engine as DocumentEngineStatus);
      })
      .catch(() => {
        // Offline mode
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  const today = todayIsoDate();
  const weekAhead = addDays(today, 7);
  const weekAgo = addDays(today, -7);

  const activeTasks = useMemo(() => tasks.filter((t) => t.status !== 'archived'), [tasks]);
  const openTasks = useMemo(
    () => activeTasks.filter((t) => t.status !== 'completed'),
    [activeTasks]
  );
  const overdueTasks = useMemo(
    () => openTasks.filter((t) => t.endDate < today),
    [openTasks, today]
  );

  const dueThisWeek = useMemo(
    () =>
      openTasks
        .filter((t) => t.endDate >= today && t.endDate <= weekAhead)
        .toSorted((a, b) => a.endDate.localeCompare(b.endDate)),
    [openTasks, today, weekAhead]
  );

  const workedOnThisWeek = useMemo(
    () =>
      activeTasks
        .filter(
          (t) =>
            t.status === 'in_progress' ||
            t.status === 'in_review' ||
            (t.startDate <= today &&
              t.endDate >= weekAgo &&
              t.progress > 0 &&
              t.status !== 'completed')
        )
        .slice(0, 5),
    [activeTasks, today, weekAgo]
  );

  const completedThisWeek = useMemo(
    () => activeTasks.filter((t) => t.status === 'completed' && t.endDate >= weekAgo).slice(0, 5),
    [activeTasks, weekAgo]
  );

  const statusBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of activeTasks) {
      counts[t.status] = (counts[t.status] || 0) + 1;
    }
    return (['in_progress', 'not_started', 'in_review', 'blocked', 'completed'] as TaskStatus[])
      .map((status) => ({
        status,
        label: STATUS_LABELS[status],
        count: counts[status] || 0,
      }))
      .filter((r) => r.count > 0);
  }, [activeTasks]);

  const openByAssignee = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of openTasks) {
      const name = t.assigneeName || 'Unassigned';
      map.set(name, (map.get(name) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .toSorted((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [openTasks]);

  const priorityBreakdown = useMemo(() => {
    const counts: Record<PriorityLevel, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    };
    for (const t of activeTasks) {
      counts[t.priority] = (counts[t.priority] || 0) + 1;
    }
    return (['critical', 'high', 'medium', 'low'] as PriorityLevel[])
      .map((p) => ({ priority: p, label: PRIORITY_LABELS[p], count: counts[p] }))
      .filter((r) => r.count > 0);
  }, [activeTasks]);

  const projectActivity = useMemo(
    () => activityLogs.filter((a) => !a.projectId || a.projectId === project.id).slice(0, 5),
    [activityLogs, project.id]
  );

  const calendar = getProjectCalendar(project);

  const activeBaseline = useMemo(() => {
    if (!project.baselines || project.baselines.length === 0) return null;
    return (
      project.baselines.find((b) => b.id === project.activeBaselineId) ||
      project.baselines[project.baselines.length - 1]
    );
  }, [project.baselines, project.activeBaselineId]);

  const varianceRows = useMemo(() => {
    const baseById = new Map((activeBaseline?.tasks || []).map((b) => [b.taskId, b]));
    return activeTasks
      .map((t) => {
        const a = analysisMap.get(t.id);
        const baseRec = baseById.get(t.id);
        const baseEnd = baseRec?.endDate || t.baselineEndDate || t.endDate;
        const varianceDays = a?.baselineVarianceDays ?? 0;
        return { task: t, analysis: a, baseEnd, varianceDays };
      })
      .filter((r) => r.varianceDays !== 0 || r.task.isMilestone || r.analysis?.isCritical)
      .slice(0, 14);
  }, [activeTasks, analysisMap, activeBaseline]);

  const handleQuickCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = quickTaskName.trim();
    if (!name) return;
    const due = addDays(today, 3);
    await createTask(project.id, {
      parentId: '',
      wbsCode: String(activeTasks.length + 1),
      outlineLevel: 1,
      orderIndex: activeTasks.length,
      level: 'activity',
      name,
      description: '',
      schedulingMode: 'auto',
      startDate: today,
      endDate: due,
      baselineStartDate: today,
      baselineEndDate: due,
      durationDays: 4,
      durationUnit: 'days',
      constraintType: 'ASAP',
      assigneeName: project.ownerName || 'Unassigned',
      status: 'not_started',
      priority: 'medium',
      progress: 0,
      isMilestone: false,
      dependencies: [],
      estimatedHours: 32,
      actualHours: 0,
      checklist: [],
      comments: [],
      attachments: [],
    });
    setQuickTaskName('');
    setShowQuickCreate(false);
    pushToast('Task created', `"${name}" due ${formatShortDate(due)}.`, 'accent');
  };

  const handleRunRoundTripTest = async () => {
    setRtLoading(true);
    setRtError(null);
    try {
      const result = await runBackendRoundTripCheck(project, activeTasks);
      setRtReport(result);
    } catch (err) {
      setRtError(
        err instanceof Error ? err.message : 'Unable to reach Layer 3 Document Processing API.'
      );
    } finally {
      setRtLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Project Radial Critical Path & Resource Orbit Map */}
      <OrbitMap
        mode="project"
        centerTitle={project.name}
        centerMetric={`${health?.completionPercent ?? 0}%`}
        centerSublabel={`${openTasks.length} ${lang === 'id' ? 'item aktif' : 'open items'}`}
        tasks={activeTasks}
        analysisMap={analysisMap}
        lang={lang}
        onSelectTask={onSelectTask}
      />

      {/* Editorial Bento Analytics Grid (Workload, Assignees, Overdue/Total/Open KPIs, Priority, Weekly Activity) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        {/* Workload by Status */}
        <div className="md:col-span-4 tactile-card p-5 flex flex-col justify-between min-h-[188px]">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Workload by Status</h3>
          {statusBreakdown.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center my-auto py-6">
              No Results
            </p>
          ) : (
            <div className="space-y-2.5 mt-3">
              {statusBreakdown.map((item) => {
                const pct = Math.round((item.count / Math.max(1, activeTasks.length)) * 100);
                return (
                  <div key={item.status} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--text-primary)] font-medium">{item.label}</span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 bg-[var(--ink-3)] overflow-hidden rounded-full">
                      <div
                        className={
                          item.status === 'blocked'
                            ? 'h-full bg-[var(--red-9)]'
                            : item.status === 'in_progress'
                              ? 'h-full bg-[var(--accent-primary)]'
                              : 'h-full bg-[var(--text-primary)]'
                        }
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Open Tasks by Assignee */}
        <div className="md:col-span-4 tactile-card p-5 flex flex-col justify-between min-h-[188px]">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Open Tasks by Assignee
          </h3>
          {openByAssignee.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center my-auto py-6">
              No Results
            </p>
          ) : (
            <div className="space-y-2 mt-3">
              {openByAssignee.map((row) => {
                const pct = Math.round((row.count / Math.max(1, openTasks.length)) * 100);
                return (
                  <div key={row.name} className="flex items-center gap-3 text-[11px]">
                    <span className="w-28 truncate text-[var(--text-primary)] font-medium">
                      {row.name}
                    </span>
                    <div className="flex-1 h-1.5 bg-[var(--ink-3)] overflow-hidden rounded-full">
                      <div
                        className="h-full bg-[var(--accent-primary)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono text-[var(--text-secondary)] w-6 text-right tabular-nums">
                      {row.count}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Overdue Tasks Big Metric */}
        <div className="md:col-span-2 tactile-card p-5 flex flex-col justify-between min-h-[188px]">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Overdue Tasks</h3>
          <div className="my-auto text-center">
            <span
              className={`font-editorial text-4xl font-medium ${
                overdueTasks.length > 0
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              <KineticNumber value={overdueTasks.length} />
            </span>
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] font-mono text-center">
            {health?.criticalTasks ?? 0} critical
          </span>
        </div>

        {/* Total Tasks + Open Tasks Stacked */}
        <div className="md:col-span-2 flex flex-col gap-4">
          <div className="flex-1 tactile-card p-4 flex flex-col justify-between">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Total Tasks</h3>
            <span className="font-editorial text-3xl font-medium text-[var(--text-primary)] text-center my-1">
              <KineticNumber value={activeTasks.length} />
            </span>
          </div>
          <div className="flex-1 tactile-card p-4 flex flex-col justify-between">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Open Tasks</h3>
            <span className="font-editorial text-3xl font-medium text-[var(--accent-primary)] text-center my-1">
              <KineticNumber value={openTasks.length} />
            </span>
          </div>
        </div>

        {/* Priority Breakdown */}
        <div className="md:col-span-4 tactile-card p-5 flex flex-col justify-between min-h-[188px]">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Priority Breakdown</h3>
          {priorityBreakdown.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center my-auto py-6">
              No Results
            </p>
          ) : (
            <div className="space-y-2.5 mt-3">
              {priorityBreakdown.map((item) => {
                const pct = Math.round((item.count / Math.max(1, activeTasks.length)) * 100);
                return (
                  <div key={item.priority} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--text-primary)] font-medium">{item.label}</span>
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-1.5 bg-[var(--ink-3)] overflow-hidden rounded-full">
                      <div
                        className={
                          item.priority === 'critical'
                            ? 'h-full bg-[var(--red-9)]'
                            : item.priority === 'high'
                              ? 'h-full bg-[var(--accent-primary)]'
                              : 'h-full bg-[var(--text-secondary)]'
                        }
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Tasks Due This Week (with + Create task) */}
        <div className="md:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 flex flex-col min-h-[188px]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Tasks Due This Week
            </h3>
            <button
              type="button"
              onClick={() => setShowQuickCreate((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" /> Create task
            </button>
          </div>

          {showQuickCreate && (
            <form onSubmit={handleQuickCreateTask} className="flex items-center gap-2 mb-3">
              <input
                autoFocus
                type="text"
                value={quickTaskName}
                onChange={(e) => setQuickTaskName(e.target.value)}
                placeholder="New task due this week…"
                className="tactile-well flex-1 px-2.5 py-1.5 text-xs"
              />
              <button type="submit" className="tactile-btn-primary px-3 py-1.5 text-xs">
                Add
              </button>
            </form>
          )}

          {dueThisWeek.length === 0 ? (
            <div className="my-auto py-4 text-center space-y-2">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                No tasks due in the next 7 days.
              </p>
              <button
                type="button"
                onClick={() => setShowQuickCreate(true)}
                className="tactile-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> Create task
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] max-h-40 overflow-y-auto">
              {dueThisWeek.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => onSelectTask(tk)}
                  className="w-full py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between gap-3 text-xs"
                >
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    <span className="font-mono text-[var(--text-tertiary)] mr-2">{tk.wbsCode}</span>
                    {tk.name}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)] shrink-0">
                    {formatShortDate(tk.endDate)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Row 3: Worked On This Week / Completed This Week / Latest Activity */}
        <div className="md:col-span-4 tactile-card p-5 min-h-[156px] flex flex-col">
          <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2.5">
            Worked On This Week
          </h3>
          {workedOnThisWeek.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center my-auto">No Results</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {workedOnThisWeek.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => onSelectTask(tk)}
                  className="w-full py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate text-[var(--text-primary)]">{tk.name}</span>
                  <span className="font-mono text-[11px] text-[var(--accent-primary)] shrink-0">
                    {tk.progress}%
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="md:col-span-4 tactile-card p-5 min-h-[156px] flex flex-col">
          <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2.5">
            Completed This Week
          </h3>
          {completedThisWeek.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center my-auto">No Results</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {completedThisWeek.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => onSelectTask(tk)}
                  className="w-full py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate text-[var(--text-primary)] line-through">
                    {tk.name}
                  </span>
                  <StatusText status={tk.status} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="md:col-span-4 tactile-card p-5 min-h-[156px] flex flex-col">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Latest Activity</h3>
            <Activity className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
          </div>
          {projectActivity.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] text-center my-auto">
              No recent updates
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {projectActivity.map((log) => (
                <div key={log.id} className="py-1.5 text-[11px]">
                  <p className="text-[var(--text-primary)] line-clamp-1">{log.summary}</p>
                  <p className="font-mono text-[10px] text-[var(--text-tertiary)]">
                    {log.actorName}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main 2-Column Editorial Schedule & Round-Trip Engine Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Baseline Variance & Key Milestones */}
        <div className="lg:col-span-7 tactile-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Baseline vs Actual Schedule Variance
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Active Baseline: {activeBaseline ? activeBaseline.name : 'Initial Task Baselines'} ·
                Computed finish {formatFullDate(health?.computedEndDate || project.targetEndDate)}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                saveBaselineSnapshot(project.id, `Baseline ${(project.baselines?.length || 0) + 1}`)
              }
              className="tactile-btn-primary px-3 py-1.5 text-xs"
            >
              Capture Baseline
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] bg-[var(--bg-surface)]">
                  <th className="py-2.5 pl-5 pr-2 font-mono">WBS</th>
                  <th className="py-2.5 px-2">Activity / Milestone</th>
                  <th className="py-2.5 px-2 font-mono">Baseline</th>
                  <th className="py-2.5 px-2 font-mono">Current</th>
                  <th className="py-2.5 px-2 text-right font-mono">Variance</th>
                  <th className="py-2.5 pl-2 pr-5 text-right">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {varianceRows.map(({ task, analysis, baseEnd, varianceDays }) => (
                  <tr
                    key={task.id}
                    onClick={() => onSelectTask(task)}
                    className="hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    <td className="py-2.5 pl-5 pr-2 font-mono text-[var(--text-secondary)]">
                      {task.wbsCode}
                    </td>
                    <td className="py-2.5 px-2 font-medium text-[var(--text-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        {task.isMilestone && (
                          <Diamond className="w-3 h-3 text-[var(--accent-primary)] fill-[var(--accent-primary)] shrink-0" />
                        )}
                        <span className="truncate max-w-[220px]">{task.name}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[var(--text-secondary)] whitespace-nowrap">
                      {formatShortDate(baseEnd)}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[var(--text-primary)] whitespace-nowrap">
                      {formatShortDate(task.endDate)}
                    </td>
                    <td
                      className={`py-2.5 px-2 font-mono text-right whitespace-nowrap ${
                        varianceDays > 0
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : varianceDays < 0
                            ? 'text-[var(--accent-primary)] font-medium'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {varianceDays > 0
                        ? `+${varianceDays}d`
                        : varianceDays < 0
                          ? `${varianceDays}d`
                          : '0d'}
                    </td>
                    <td className="py-2.5 pl-2 pr-5 text-right">
                      <AsciiProgress
                        percent={analysis?.effectiveProgress ?? task.progress}
                        slots={6}
                        showBar={false}
                        compact
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Calendar Summary + Layer 3 Compatibility & Round-Trip Verification */}
        <div className="lg:col-span-5 space-y-5">
          <div className="tactile-card p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Schedule &amp; Calendar Profile
              </h3>
              <button
                type="button"
                onClick={onOpenAssistant}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
              >
                Run Schedule Audit →
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <span className="text-[var(--text-secondary)] block">Calendar</span>
                <span className="font-medium text-[var(--text-primary)]">{calendar.name}</span>
              </div>
              <div>
                <span className="text-[var(--text-secondary)] block">Working Week</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {calendar.workingDays.length}d / wk · {calendar.hoursPerDay}h/d
                </span>
              </div>
              <div>
                <span className="text-[var(--text-secondary)] block">Public Holidays</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {calendar.holidays.length} configured
                </span>
              </div>
              <div>
                <span className="text-[var(--text-secondary)] block">Planned Cost</span>
                <span className="font-mono text-[var(--text-primary)]">
                  ${(health?.totalPlannedCost ?? 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          <div className="tactile-card p-5 space-y-4 text-xs">
            <div>
              <div className="flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  MS Project Compatibility &amp; Round-Trip Engine
                </h3>
              </div>
              <p className="text-[var(--text-secondary)] mt-0.5">
                Native OLE2 .mpp extraction + MSPDI XML round-trip fidelity verifier
              </p>
            </div>

            {engineStatus && (
              <div className="grid grid-cols-2 gap-2 p-3 rounded-[7px] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-mono text-[11px]">
                <div>
                  MSPDI .xml: <strong className="text-[var(--text-primary)]">Native</strong>
                </div>
                <div>
                  Binary .mpp Import:{' '}
                  <strong className="text-[var(--accent-primary)]">Native CFBF</strong>
                </div>
                <div>
                  Excel / CSV / SVG: <strong className="text-[var(--text-primary)]">Native</strong>
                </div>
                <div>
                  Binary .mpp Export:{' '}
                  <strong
                    className={
                      engineStatus.mppSidecarConfigured
                        ? 'text-[var(--accent-primary)]'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {engineStatus.mppSidecarConfigured ? 'Sidecar Connected' : 'Sidecar Optional'}
                  </strong>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={rtLoading}
                onClick={handleRunRoundTripTest}
                className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rtLoading ? 'animate-spin' : ''}`} />
                <span>{rtLoading ? 'Verifying…' : 'Run MSPDI XML Round-Trip Test'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const { validation } = await validateAndExportMsProjectXml(project, activeTasks);
                  pushToast(
                    'Exported Validated XML',
                    validation
                      ? `Validated ${validation.taskCount} tasks, ${validation.dependencyCount} links.`
                      : 'Downloaded MSPDI XML.',
                    'accent'
                  );
                }}
                className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>Export Validated .xml</span>
              </button>
            </div>

            {rtError && (
              <div className="p-3 bg-red-500/10 border border-[#FECACA] text-red-600 dark:text-red-400 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{rtError}</span>
              </div>
            )}

            {rtReport && (
              <div className="p-3.5 border border-[var(--accent-primary)]/40 bg-[#FAFBFD] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>
                      Status:{' '}
                      <span className="font-mono uppercase text-[var(--accent-primary)]">
                        {rtReport.report.overallStatus.replace(/_/g, ' ')}
                      </span>
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {(rtReport.xmlBytes / 1024).toFixed(1)} KB XML
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono text-[11px] pt-1 border-t border-[var(--border-subtle)]">
                  <div>
                    Tasks:{' '}
                    <strong>
                      {rtReport.report.matchedTasks}/{rtReport.report.sourceTaskCount}
                    </strong>
                  </div>
                  <div>
                    Links: <strong>{rtReport.report.dependencyMatchCount}</strong> ok
                    {rtReport.report.dependencyMismatchCount > 0 && (
                      <span className="text-red-600 dark:text-red-400">
                        {' '}
                        ({rtReport.report.dependencyMismatchCount} diff)
                      </span>
                    )}
                  </div>
                  <div>
                    Field diffs: <strong>{rtReport.report.fieldDiffs.length}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
