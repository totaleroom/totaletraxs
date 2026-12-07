import React, { useMemo } from 'react';
import { Diamond } from 'lucide-react';
import { Project, ScheduledTaskAnalysis, Task } from '../../types/project';
import { diffDays, formatFullDate, formatShortDate } from '../../lib/scheduler';
import { AsciiProgress, StatusText } from '../ui/EditorialPrimitives';

interface TimelineSummaryViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  onSelectTask: (task: Task) => void;
}

export const TimelineSummaryView: React.FC<TimelineSummaryViewProps> = ({
  project,
  tasks,
  analysisMap,
  onSelectTask,
}) => {
  const activeTasks = useMemo(() => tasks.filter((t) => t.status !== 'archived'), [tasks]);

  const phases = useMemo(() => {
    const topPhases = activeTasks.filter((t) => t.level === 'phase' || !t.parentId);
    return topPhases.toSorted((a, b) => a.orderIndex - b.orderIndex);
  }, [activeTasks]);

  const milestones = useMemo(
    () =>
      activeTasks
        .filter((t) => t.isMilestone)
        .toSorted((a, b) => a.endDate.localeCompare(b.endDate)),
    [activeTasks]
  );

  const criticalChain = useMemo(
    () =>
      activeTasks
        .filter((t) => analysisMap.get(t.id)?.isCritical)
        .toSorted((a, b) => a.startDate.localeCompare(b.startDate)),
    [activeTasks, analysisMap]
  );

  const workloadByOwner = useMemo(() => {
    const map = new Map<
      string,
      { total: number; completed: number; estHours: number; actHours: number }
    >();
    for (const t of activeTasks) {
      if (analysisMap.get(t.id)?.isSummary) continue;
      const key = t.assigneeName || 'Unassigned';
      const cur = map.get(key) || { total: 0, completed: 0, estHours: 0, actHours: 0 };
      cur.total++;
      if (t.status === 'completed' || t.progress === 100) cur.completed++;
      cur.estHours += t.estimatedHours || 0;
      cur.actHours += t.actualHours || 0;
      map.set(key, cur);
    }
    return Array.from(map.entries()).toSorted((a, b) => b[1].total - a[1].total);
  }, [activeTasks, analysisMap]);

  const spanStart = activeTasks.reduce(
    (min, t) => (t.startDate < min ? t.startDate : min),
    project.startDate
  );
  const spanEnd = activeTasks.reduce(
    (max, t) => (t.endDate > max ? t.endDate : max),
    project.targetEndDate
  );
  const totalSpanDays = Math.max(1, diffDays(spanStart, spanEnd) + 1);

  return (
    <div className="space-y-6">
      {/* Executive Phase Roadmap */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Phase & Deliverable Timeline
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 font-mono tabular-nums">
              {formatFullDate(spanStart)} → {formatFullDate(spanEnd)} ({totalSpanDays} calendar
              days)
            </p>
          </div>
          <span className="text-xs text-[var(--text-secondary)]">
            {phases.length} workstreams · {milestones.length} milestones
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {phases.map((phase) => {
            const analysis = analysisMap.get(phase.id);
            const effStart = analysis?.effectiveStartDate || phase.startDate;
            const effEnd = analysis?.effectiveEndDate || phase.endDate;
            const leftPct = Math.max(0, (diffDays(spanStart, effStart) / totalSpanDays) * 100);
            const widthPct = Math.max(3, ((diffDays(effStart, effEnd) + 1) / totalSpanDays) * 100);
            const effProg = analysis?.effectiveProgress ?? phase.progress;

            return (
              <div
                key={phase.id}
                onClick={() => onSelectTask(phase)}
                className="p-5 hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs text-[var(--text-tertiary)]">
                      {phase.wbsCode}
                    </span>
                    <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {phase.name}
                    </span>
                    <StatusText status={phase.status} />
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                      {formatShortDate(effStart)} – {formatShortDate(effEnd)}
                    </span>
                    <AsciiProgress percent={effProg} slots={8} showBar={false} compact />
                  </div>
                </div>

                {/* Proportional Span Bar */}
                <div className="relative h-3 bg-[var(--bg-surface-hover)] w-full overflow-hidden">
                  <div
                    style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                    className="absolute inset-y-0 bg-[var(--accent-primary)]/15 border border-[var(--border-strong)]"
                  >
                    <div
                      className={`h-full ${
                        analysis?.isDelayed ? 'bg-[#991B1B]' : 'bg-[var(--accent-primary)]'
                      }`}
                      style={{ width: `${effProg}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Milestones Track */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-3 border-b border-[var(--border-subtle)]">
            Project Milestones
          </h3>
          {milestones.length === 0 ? (
            <p className="py-6 text-xs text-[var(--text-secondary)]">
              No milestones designated yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] mt-2">
              {milestones.map((m) => {
                const a = analysisMap.get(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectTask(m)}
                    className="w-full py-3 flex items-start justify-between gap-3 text-left hover:text-[var(--accent-primary)]"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Diamond className="w-3.5 h-3.5 mt-0.5 text-[var(--accent-primary)] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {m.name}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {m.assigneeName}
                          {a?.baselineVarianceDays ? (
                            <span className="text-red-600 dark:text-red-400 ml-2">
                              +{a.baselineVarianceDays}d vs baseline
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-[var(--text-primary)] tabular-nums shrink-0">
                      {formatShortDate(m.endDate)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Critical Path Chain */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-3 border-b border-[var(--border-subtle)]">
            Critical Path Sequence
          </h3>
          {criticalChain.length === 0 ? (
            <p className="py-6 text-xs text-[var(--text-secondary)]">
              All activities currently have schedule buffer or are completed.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] mt-2">
              {criticalChain.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTask(t)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:text-[var(--accent-primary)]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      <span className="font-mono text-xs text-[var(--accent-primary)] mr-2">
                        {t.wbsCode}
                      </span>
                      {t.name}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 font-mono tabular-nums">
                      0d float · {t.durationDays}d · {t.progress}%
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[var(--text-secondary)] shrink-0">
                    {formatShortDate(t.endDate)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Team Workload & Hours */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-3 border-b border-[var(--border-subtle)]">
            Team Allocation & Hours
          </h3>
          <div className="divide-y divide-[var(--border-subtle)] mt-2">
            {workloadByOwner.map(([owner, stats]) => (
              <div key={owner} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{owner}</p>
                  <p className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                    {stats.completed}/{stats.total} completed
                  </p>
                </div>
                <div className="text-right font-mono text-xs tabular-nums">
                  <span className="text-[var(--text-primary)] font-medium">
                    {stats.actHours.toFixed(1)}h
                  </span>
                  <span className="text-[var(--text-tertiary)]">
                    {' '}
                    / {stats.estHours.toFixed(0)}h
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
