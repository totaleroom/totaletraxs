import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, SlidersHorizontal } from 'lucide-react';
import { Project, ScheduledTaskAnalysis, Task } from '../../types/project';
import {
  analyzeResourceWorkloads,
  formatShortDate,
  generateLevelingSuggestions,
} from '../../lib/scheduler';
import { useWorkspace } from '../../context/WorkspaceContext';

interface ResourceUsageViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  onSelectTask: (task: Task) => void;
}

export const ResourceUsageView: React.FC<ResourceUsageViewProps> = ({
  project,
  tasks,
  analysisMap,
  onSelectTask,
}) => {
  const { updateTask, pushToast } = useWorkspace();

  const workloads = useMemo(() => analyzeResourceWorkloads(project, tasks), [project, tasks]);
  const levelingSuggestions = useMemo(
    () => generateLevelingSuggestions(project, tasks, analysisMap),
    [project, tasks, analysisMap]
  );

  // Collect up to 28 active working dates across all resources
  const dateColumns = useMemo(() => {
    const allDates = new Set<string>();
    for (const rw of workloads) {
      for (const d of rw.daily) allDates.add(d.date);
    }
    return Array.from(allDates).toSorted().slice(0, 28);
  }, [workloads]);

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  return (
    <div className="space-y-5">
      {/* Resource Leveling Suggestions Banner */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Resource Leveling Analysis
            </h3>
          </div>
          <span className="font-mono text-xs text-[var(--text-secondary)]">
            {levelingSuggestions.length} conflict{levelingSuggestions.length === 1 ? '' : 's'}{' '}
            detected
          </span>
        </div>

        {levelingSuggestions.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <CheckCircle2 className="w-4 h-4 text-[var(--accent-primary)]" />
            <span>No resource over-allocations detected across active working days.</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {levelingSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="p-3.5 border border-[#FDE68A] bg-amber-500/10/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {sug.resourceName} over-allocated on {sug.conflictDate}
                    </span>
                  </div>
                  <p className="text-[var(--text-primary)] leading-relaxed">{sug.explanation}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await updateTask(
                      project.id,
                      sug.taskId,
                      { startDate: sug.proposedStart, endDate: sug.proposedEnd },
                      { cascadeDependencies: true }
                    );
                    pushToast(
                      'Resource leveled',
                      `Shifted "${sug.taskName}" to ${sug.proposedStart} → ${sug.proposedEnd}.`,
                      'accent'
                    );
                  }}
                  className="tactile-btn-primary px-3.5 py-1.5 whitespace-nowrap shrink-0"
                >
                  Approve &amp; Level
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Time-Phased Allocation Matrix */}
      <div className="tactile-card overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Time-Phased Resource Usage Matrix (% Allocation per Working Day)
          </span>
          <span className="font-mono text-[11px] text-red-600 dark:text-red-400">
            Red = Over Max Capacity
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[10px] font-mono text-[var(--text-secondary)]">
                <th className="py-2.5 pl-4 pr-3 sticky left-0 bg-[var(--bg-surface-subtle)] border-r border-[var(--border-subtle)] min-w-[180px]">
                  Resource / Assigned Tasks
                </th>
                <th className="py-2.5 px-2 text-right border-r border-[var(--border-subtle)] whitespace-nowrap">
                  Peak / Max
                </th>
                {dateColumns.map((dt) => (
                  <th
                    key={dt}
                    className="py-2.5 px-1.5 text-center border-r border-[var(--border-subtle)] whitespace-nowrap"
                  >
                    {formatShortDate(dt)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {workloads.map((rw) => {
                const dailyMap = new Map(rw.daily.map((d) => [d.date, d]));
                return (
                  <React.Fragment key={rw.resource.id}>
                    <tr className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="py-2.5 pl-4 pr-3 sticky left-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)]">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {rw.resource.name}
                        </p>
                        <p className="text-[10px] text-[var(--text-secondary)]">
                          {rw.assignedTaskIds.length} active tasks · {rw.totalHours}h
                        </p>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-right border-r border-[var(--border-subtle)] whitespace-nowrap">
                        <span
                          className={
                            rw.overallocatedDates.length > 0
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : 'text-[var(--text-primary)]'
                          }
                        >
                          {rw.peakUnits}%
                        </span>
                        <span className="text-[var(--text-tertiary)]">
                          /{rw.resource.maxUnits}%
                        </span>
                      </td>
                      {dateColumns.map((dt) => {
                        const cell = dailyMap.get(dt);
                        if (!cell) {
                          return (
                            <td
                              key={dt}
                              className="py-2.5 px-1.5 text-center font-mono text-[10px] text-[#D5D3CB] border-r border-[#F5F4F0]"
                            >
                              ·
                            </td>
                          );
                        }
                        return (
                          <td
                            key={dt}
                            title={`${rw.resource.name} on ${dt}: ${cell.totalUnits}% (${cell.hours}h across ${cell.taskIds.length} task(s))`}
                            className={`py-2.5 px-1.5 text-center font-mono text-[10px] border-r border-[#F5F4F0] ${
                              cell.isOverallocated
                                ? 'bg-red-500/10 text-red-600 dark:text-red-400 font-semibold'
                                : 'bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                            }`}
                          >
                            {cell.totalUnits}%
                          </td>
                        );
                      })}
                    </tr>

                    {/* Assigned task chips under resource */}
                    {rw.assignedTaskIds.length > 0 && (
                      <tr className="bg-[var(--bg-surface-subtle)]">
                        <td
                          colSpan={dateColumns.length + 2}
                          className="py-1.5 pl-8 pr-4 text-[11px] text-[var(--text-secondary)]"
                        >
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            {rw.assignedTaskIds.map((tid) => {
                              const t = taskById.get(tid);
                              if (!t) return null;
                              return (
                                <button
                                  key={tid}
                                  type="button"
                                  onClick={() => onSelectTask(t)}
                                  className="hover:text-[var(--accent-primary)] hover:underline"
                                >
                                  <span className="font-mono text-[var(--text-tertiary)] mr-1">
                                    {t.wbsCode}
                                  </span>
                                  {t.name}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
