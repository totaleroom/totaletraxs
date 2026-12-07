import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Copy,
  Diamond,
  GanttChartSquare,
  Kanban,
  Pause,
  PauseCircle,
  Play,
  Plus,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Project, Task } from '../types/project';
import { useWorkspace } from '../context/WorkspaceContext';
import { addDays, formatCountdownToDate, formatShortDate, todayIsoDate } from '../lib/scheduler';
import { AsciiProgress, AsciiSkeleton, PriorityText, StatusText } from './ui/EditorialPrimitives';
import { DitherSurface } from './ui/DitherSurface';
import { HoverProjectPreview, KineticNumber, StippleEmptyState } from './ui/KineticPrimitives';
import { OrbitMap } from './ui/OrbitMap';
import { MarqueeText } from './ui/MarqueeText';
import { useVisualStudio } from '../context/VisualStudioContext';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from './ui/ProductivityContextMenu';

type DrilldownKind =
  | null
  | 'active_projects'
  | 'at_risk_projects'
  | 'completed_tasks'
  | 'in_progress_tasks'
  | 'blocked_tasks'
  | 'delayed_tasks';

interface OverviewPageProps {
  onOpenProject: (
    projectId: string,
    initialView?: 'list' | 'board' | 'gantt' | 'calendar' | 'timeline'
  ) => void;
  onSelectTask: (task: Task) => void;
  onOpenImport: () => void;
  onCreateNewProject: () => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  onOpenProject,
  onSelectTask,
  onOpenImport,
  onCreateNewProject,
}) => {
  const {
    isLoading,
    projects,
    tasks,
    activityLogs,
    projectHealthMap,
    taskAnalysisByProject,
    activeTimers,
    startTimer,
    pauseTimer,
    duplicateProject,
    updateProject,
    deleteProject,
    preferences,
  } = useWorkspace();
  const { settings: visualSettings } = useVisualStudio();

  const [drilldown, setDrilldown] = useState<DrilldownKind>(null);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [projectContext, setProjectContext] = useState<{
    projectId: string;
    x: number;
    y: number;
  } | null>(null);
  const today = todayIsoDate();
  const nextWeek = addDays(today, 7);

  const openProjectContextMenu = (e: React.MouseEvent, projectId: string) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setProjectContext({ projectId, x: e.clientX, y: e.clientY });
  };

  const activeProjects = useMemo(() => projects.filter((p) => p.status !== 'archived'), [projects]);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  // Aggregate real actionable portfolio stats
  const summary = useMemo(() => {
    let onTrack = 0;
    let atRisk = 0;
    let overdue = 0;
    let completedTasks = 0;
    let inProgressTasks = 0;
    let blockedTasks = 0;
    let delayedTasks = 0;
    let totalLeafTasks = 0;
    let weightedSum = 0;

    for (const p of activeProjects) {
      const h = projectHealthMap.get(p.id);
      if (!h) continue;
      if (h.healthState === 'on_track' || h.healthState === 'completed') onTrack++;
      else if (h.healthState === 'at_risk') atRisk++;
      else if (h.healthState === 'overdue') overdue++;

      completedTasks += h.completedTasks;
      inProgressTasks += h.inProgressTasks;
      blockedTasks += h.blockedTasks;
      delayedTasks += h.delayedTasks;
      totalLeafTasks += h.totalTasks;
      weightedSum += h.completionPercent * Math.max(1, h.totalTasks);
    }

    const overallCompletion =
      totalLeafTasks > 0
        ? Math.round(weightedSum / Math.max(1, totalLeafTasks))
        : activeProjects.length > 0
          ? Math.round(
              activeProjects.reduce(
                (s, p) => s + (projectHealthMap.get(p.id)?.completionPercent ?? 0),
                0
              ) / activeProjects.length
            )
          : 0;

    return {
      activeCount: activeProjects.length,
      overallCompletion,
      onTrack,
      atRisk,
      overdue,
      completedTasks,
      inProgressTasks,
      blockedTasks,
      delayedTasks,
      totalLeafTasks,
    };
  }, [activeProjects, projectHealthMap]);

  // Actionable leaf tasks with analysis attached
  const enrichedLeafTasks = useMemo(() => {
    return tasks
      .filter((t) => {
        if (t.status === 'archived') return false;
        const proj = projectById.get(t.projectId);
        if (!proj || proj.status === 'archived') return false;
        const a = taskAnalysisByProject.get(t.projectId)?.get(t.id);
        return !a?.isSummary;
      })
      .map((t) => ({
        task: t,
        project: projectById.get(t.projectId)!,
        analysis: taskAnalysisByProject.get(t.projectId)?.get(t.id),
      }));
  }, [tasks, projectById, taskAnalysisByProject]);

  const todaysPriorities = useMemo(() => {
    return enrichedLeafTasks
      .filter(({ task, analysis }) => {
        if (task.status === 'completed') return false;
        return (
          analysis?.isDelayed ||
          analysis?.isBlocked ||
          task.priority === 'critical' ||
          task.endDate <= nextWeek
        );
      })
      .toSorted((a, b) => {
        const aUrg = (a.analysis?.isDelayed ? 0 : 1) + (a.analysis?.isBlocked ? 0 : 1);
        const bUrg = (b.analysis?.isDelayed ? 0 : 1) + (b.analysis?.isBlocked ? 0 : 1);
        if (aUrg !== bUrg) return aUrg - bUrg;
        return a.task.endDate.localeCompare(b.task.endDate);
      })
      .slice(0, 8);
  }, [enrichedLeafTasks, nextWeek]);

  const upcomingMilestones = useMemo(() => {
    return enrichedLeafTasks
      .filter(({ task }) => task.isMilestone && task.status !== 'completed')
      .toSorted((a, b) => a.task.endDate.localeCompare(b.task.endDate))
      .slice(0, 5);
  }, [enrichedLeafTasks]);

  const drilldownItems = useMemo(() => {
    if (!drilldown) return [];
    if (drilldown === 'completed_tasks') {
      return enrichedLeafTasks.filter(
        ({ task }) => task.status === 'completed' || task.progress === 100
      );
    }
    if (drilldown === 'in_progress_tasks') {
      return enrichedLeafTasks.filter(
        ({ task }) => task.status === 'in_progress' || task.status === 'in_review'
      );
    }
    if (drilldown === 'blocked_tasks') {
      return enrichedLeafTasks.filter(({ analysis }) => analysis?.isBlocked);
    }
    if (drilldown === 'delayed_tasks') {
      return enrichedLeafTasks.filter(({ analysis }) => analysis?.isDelayed);
    }
    return [];
  }, [drilldown, enrichedLeafTasks]);

  const drilldownProjects = useMemo(() => {
    if (drilldown === 'active_projects') return activeProjects;
    if (drilldown === 'at_risk_projects') {
      return activeProjects.filter((p) => {
        const h = projectHealthMap.get(p.id);
        return h?.healthState === 'at_risk' || h?.healthState === 'overdue';
      });
    }
    return [];
  }, [drilldown, activeProjects, projectHealthMap]);

  const lang = preferences.language || 'en';
  const [todayLabel] = useState(() =>
    new Date().toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })
  );

  const [currentHour] = useState(() => new Date().getHours());

  const greetingHeading = useMemo(() => {
    const name = (preferences.displayName || '').split(' ')[0];
    if (lang === 'id') {
      const part =
        currentHour < 11
          ? 'Selamat pagi'
          : currentHour < 15
            ? 'Selamat siang'
            : currentHour < 19
              ? 'Selamat sore'
              : 'Selamat malam';
      return name ? `${part}, ${name}.` : `${part}, Studio.`;
    }
    const part =
      currentHour < 12 ? 'Good morning' : currentHour < 18 ? 'Good afternoon' : 'Good evening';
    return name ? `${part}, ${name}.` : `${part}, Studio.`;
  }, [lang, preferences.displayName, currentHour]);

  if (isLoading) {
    return <AsciiSkeleton rows={6} title="Loading Totale Traxs Studio Overview" />;
  }

  return (
    <div className="space-y-5">
      {/* Living Editorial Atmospheric Dither Masthead */}
      <section className="tactile-card relative overflow-hidden">
        {visualSettings.ditherEnabled && (
          <div
            className="absolute inset-0 pointer-events-none transition-opacity duration-300"
            style={{ opacity: Math.min(0.95, 0.45 + visualSettings.ditherIntensity * 0.5) }}
          >
            <DitherSurface
              preset="vermilion-horizon"
              seed={15}
              animated
              pixelScale={3}
              speed={visualSettings.ditherSpeed}
              intensity={visualSettings.ditherIntensity}
            />
          </div>
        )}
        {/* Asymmetric archival paper veil: high-contrast typography on left, living halftone breathing on right */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: visualSettings.ditherEnabled
              ? 'linear-gradient(102deg, color-mix(in srgb, var(--bg-surface) 94%, transparent) 0%, color-mix(in srgb, var(--bg-surface) 76%, transparent) 48%, color-mix(in srgb, var(--bg-surface) 18%, transparent) 100%)'
              : 'var(--bg-surface)',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 px-5 sm:px-6 py-5 sm:py-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent-primary)] mb-1.5">
              {todayLabel} · Studio Desk
            </p>
            <h1 className="font-editorial text-2xl sm:text-[32px] font-medium tracking-tight text-[var(--text-primary)] leading-[1.12] text-balance">
              {greetingHeading}
            </h1>
            <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              {lang === 'id'
                ? 'Semua jadwal, jalur kritis, dan ritme tim tersusun rapi di atas satu meja kerja. Klik angka mana saja untuk membedah detailnya.'
                : 'Every schedule, critical path, and team rhythm laid out on one calm drafting table. Click any metric below to inspect the work behind it.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-2 h-[36px] px-3.5 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Impor Jadwal' : 'Import Schedule'}</span>
            </button>
            <button
              type="button"
              onClick={onCreateNewProject}
              className="inline-flex items-center gap-2 h-[36px] px-3.5 text-xs font-semibold tactile-btn-primary whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Proyek Baru' : 'New Project'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Actionable Portfolio Metrics Strip with Kinetic Odometer Numerals */}
      <section aria-label="Portfolio health metrics">
        <div className="grid grid-cols-2 lg:grid-cols-6 tactile-card overflow-hidden divide-x divide-y lg:divide-y-0 divide-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setDrilldown(drilldown === 'active_projects' ? null : 'active_projects')}
            className={`p-4 text-left transition-colors hover:bg-[var(--ink-3)]/50 ${
              drilldown === 'active_projects' ? 'bg-[var(--accent-tint)]' : ''
            }`}
          >
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'id' ? 'Proyek Aktif' : 'Active Projects'}
            </p>
            <p className="mt-1.5 text-[28px] leading-none font-editorial font-medium text-[var(--text-primary)]">
              <KineticNumber value={summary.activeCount} />
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono tabular-nums">
              {summary.onTrack} {lang === 'id' ? 'sesuai jalur' : 'on track'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown(drilldown === 'active_projects' ? null : 'active_projects')}
            className="p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)]"
          >
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'id' ? 'Progres Total' : 'Overall Completion'}
            </p>
            <p className="mt-1.5 text-[28px] leading-none font-editorial font-medium text-[var(--accent-primary)]">
              <KineticNumber value={summary.overallCompletion} suffix="%" />
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] capitalize">
              {preferences.progressRollupMode} rollup
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown(drilldown === 'at_risk_projects' ? null : 'at_risk_projects')
            }
            className={`p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
              drilldown === 'at_risk_projects' ? 'bg-[var(--accent-tint)]' : ''
            }`}
          >
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'id' ? 'Perlu Perhatian' : 'At Risk / Overdue'}
            </p>
            <p
              className={`mt-1.5 text-[28px] leading-none font-editorial font-medium ${
                summary.atRisk + summary.overdue > 0
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              <KineticNumber value={summary.atRisk + summary.overdue} />
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono tabular-nums">
              {summary.atRisk} risk · {summary.overdue} overdue
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown(drilldown === 'in_progress_tasks' ? null : 'in_progress_tasks')
            }
            className={`p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
              drilldown === 'in_progress_tasks' ? 'bg-[var(--accent-tint)]' : ''
            }`}
          >
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'id' ? 'Sedang Berjalan' : 'In Progress'}
            </p>
            <p className="mt-1.5 text-[28px] leading-none font-editorial font-medium text-[var(--text-primary)]">
              <KineticNumber value={summary.inProgressTasks} />
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono tabular-nums">
              {summary.completedTasks} {lang === 'id' ? 'selesai' : 'completed'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown(drilldown === 'blocked_tasks' ? null : 'blocked_tasks')}
            className={`p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
              drilldown === 'blocked_tasks' ? 'bg-[var(--accent-tint)]' : ''
            }`}
          >
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'id' ? 'Tertahan' : 'Blocked Activities'}
            </p>
            <p
              className={`mt-1.5 text-[28px] leading-none font-editorial font-medium ${
                summary.blockedTasks > 0
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              <KineticNumber value={summary.blockedTasks} />
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
              {lang === 'id' ? 'Menunggu pendahulu' : 'Waiting on predecessors'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown(drilldown === 'delayed_tasks' ? null : 'delayed_tasks')}
            className={`p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
              drilldown === 'delayed_tasks' ? 'bg-[var(--accent-tint)]' : ''
            }`}
          >
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'id' ? 'Terlambat' : 'Delayed Activities'}
            </p>
            <p
              className={`mt-1.5 text-[28px] leading-none font-editorial font-medium ${
                summary.delayedTasks > 0
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              <KineticNumber value={summary.delayedTasks} />
            </p>
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
              {lang === 'id' ? 'Lewat baseline / target' : 'Behind baseline / due'}
            </p>
          </button>
        </div>

        {/* Interactive Metric Drilldown Panel */}
        {drilldown && (
          <div className="mt-4 tactile-card border border-[var(--accent-6)] p-5 animate-plane-modal">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {drilldown === 'active_projects' && 'All Active Projects'}
                {drilldown === 'at_risk_projects' &&
                  'Projects Requiring Attention (At Risk / Overdue)'}
                {drilldown === 'completed_tasks' && 'Completed Activities'}
                {drilldown === 'in_progress_tasks' && 'Activities Currently In Progress'}
                {drilldown === 'blocked_tasks' && 'Dependency-Blocked Activities'}
                {drilldown === 'delayed_tasks' && 'Delayed & Overdue Activities'}
              </h2>
              <button
                type="button"
                onClick={() => setDrilldown(null)}
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Close drilldown"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {drilldown === 'active_projects' || drilldown === 'at_risk_projects' ? (
              drilldownProjects.length === 0 ? (
                <p className="py-6 text-xs text-[var(--text-secondary)]">
                  No projects in this category.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] mt-2">
                  {drilldownProjects.map((p) => {
                    const h = projectHealthMap.get(p.id);
                    return (
                      <div
                        key={p.id}
                        onContextMenu={(e) => openProjectContextMenu(e, p.id)}
                        className="py-3 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenProject(p.id, 'gantt')}
                            className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                          >
                            {p.name}
                          </button>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                            {p.category} · Target {formatShortDate(p.targetEndDate)}
                            {h?.scheduleVarianceDays ? (
                              <span className="text-red-600 dark:text-red-400 ml-2">
                                {h.scheduleVarianceDays > 0
                                  ? `+${h.scheduleVarianceDays}d vs baseline`
                                  : `${h.scheduleVarianceDays}d ahead`}
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <AsciiProgress
                            percent={h?.completionPercent ?? 0}
                            slots={8}
                            showBar={false}
                            compact
                          />
                          <button
                            type="button"
                            onClick={() => onOpenProject(p.id, 'gantt')}
                            className="text-xs font-medium text-[var(--accent-primary)] hover:underline whitespace-nowrap"
                          >
                            Open Gantt →
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : drilldownItems.length === 0 ? (
              <p className="py-6 text-xs text-[var(--text-secondary)]">
                No activities currently match this filter.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] mt-2">
                {drilldownItems.map(({ task, project, analysis }) => (
                  <div
                    key={task.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] text-left"
                      >
                        {task.name}
                      </button>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {project.name} · {task.assigneeName} · Due {formatShortDate(task.endDate)}
                        {analysis?.blockedByIds.length ? (
                          <span className="text-red-600 dark:text-red-400 ml-2">
                            Waiting on {analysis.blockedByIds.length} predecessor(s)
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <StatusText status={task.status} />
                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        Inspect
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Signature Radial Studio Orbit Map + Live Priorities & Milestones */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7">
          <OrbitMap
            mode="portfolio"
            centerTitle={lang === 'id' ? 'Inti Studio' : 'Studio Core'}
            centerMetric={`${summary.overallCompletion}%`}
            centerSublabel={`${summary.activeCount} ${lang === 'id' ? 'proyek aktif' : 'active projects'}`}
            projects={activeProjects}
            projectHealthMap={projectHealthMap}
            tasks={tasks}
            lang={lang}
            onOpenProject={(pid) => onOpenProject(pid, 'gantt')}
            onSelectTask={onSelectTask}
          />
        </div>

        {/* Today's Priorities & Attention Needed */}
        <section className="xl:col-span-5 tactile-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Today&apos;s Priorities &amp; Attention Required
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Delayed, blocked, critical, or due within the next 7 days
              </p>
            </div>
            <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
              {todaysPriorities.length} items
            </span>
          </div>

          {todaysPriorities.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-secondary)]">
              All immediate priorities are clear and on schedule.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {todaysPriorities.map(({ task, project, analysis }) => {
                const runningTimer = activeTimers.find((e) => e.taskId === task.id);
                const countdown = formatCountdownToDate(task.endDate);

                return (
                  <div
                    key={task.id}
                    className="px-5 py-3.5 hover:bg-[var(--bg-surface-hover)] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id, 'list')}
                          className="hover:text-[var(--text-primary)] font-medium"
                        >
                          {project.name}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{task.wbsCode}</span>
                        {analysis?.isDelayed && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-red-600 dark:text-red-400 font-medium">
                              Delayed
                            </span>
                          </>
                        )}
                        {analysis?.isBlocked && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-red-600 dark:text-red-400">Blocked</span>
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
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="mt-0.5 text-left text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] flex items-center gap-1.5 w-full min-w-0"
                      >
                        {task.isMilestone && (
                          <Diamond className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                        )}
                        <MarqueeText className="flex-1">{task.name}</MarqueeText>
                      </button>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                      <PriorityText priority={task.priority} />
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          countdown.isOverdue
                            ? 'text-red-600 dark:text-red-400 font-medium'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {countdown.label}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          runningTimer
                            ? pauseTimer(runningTimer.id)
                            : startTimer(project.id, task.id)
                        }
                        title={runningTimer ? 'Pause timer' : 'Start timer'}
                        className={`w-[30px] h-[30px] inline-flex items-center justify-center rounded-[6px] tactile-press ${
                          runningTimer
                            ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)]'
                            : 'tactile-btn-secondary text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {runningTimer ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Milestones & Studio Log Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="tactile-card p-5">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Upcoming Milestones
            </h2>
            <span className="font-mono text-xs text-[var(--text-tertiary)]">
              {upcomingMilestones.length}
            </span>
          </div>
          {upcomingMilestones.length === 0 ? (
            <p className="py-5 text-xs text-[var(--text-secondary)]">No upcoming milestones.</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] mt-1">
              {upcomingMilestones.map(({ task, project }) => {
                const cd = formatCountdownToDate(task.endDate);
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="w-full py-3 text-left flex items-start justify-between gap-3 hover:text-[var(--accent-primary)]"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Diamond className="w-3.5 h-3.5 mt-0.5 text-[var(--accent-primary)] shrink-0 fill-[var(--accent-primary)]/15" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {task.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                          {project.name}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-xs text-[var(--text-primary)] tabular-nums">
                        {formatShortDate(task.endDate)}
                      </p>
                      <p
                        className={`font-mono text-[10px] tabular-nums ${
                          cd.isOverdue
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {cd.label}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="tactile-card p-5">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Activity</h2>
            <span className="font-mono text-xs text-[var(--text-tertiary)]">Latest</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] mt-1">
            {activityLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="py-3">
                <p className="text-xs text-[var(--text-primary)] leading-relaxed">{log.summary}</p>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)] font-mono">
                  {log.actorName} · {new Date(log.createdAtIso).toLocaleDateString()}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Project Portfolio Health Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
              {lang === 'id' ? 'Portofolio & Kesehatan Proyek' : 'Project Portfolio Ledger'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {lang === 'id'
                ? 'Progres terhitung otomatis dari seluruh lembar aktivitas di bawahnya.'
                : 'Schedule progress rolled up directly from underlying activities — hover to preview.'}
            </p>
          </div>
        </div>

        {activeProjects.length === 0 ? (
          <div className="tactile-card overflow-hidden">
            <StippleEmptyState
              eyebrow="STUDIO FOLIO · 00"
              title={
                lang === 'id'
                  ? 'Meja kerja Anda siap untuk proyek pertama.'
                  : 'Your drafting table is ready for its first project.'
              }
              description={
                lang === 'id'
                  ? 'Mulai proyek baru dari awal atau impor berkas jadwal Microsoft Project (.mpp / .xml), Excel, maupun CSV.'
                  : 'Draft a project from scratch or bring in an existing Microsoft Project (.mpp / .xml), Excel, or CSV schedule.'
              }
              primaryActionLabel={lang === 'id' ? '+ Proyek Baru' : '+ New Project'}
              onPrimaryAction={onCreateNewProject}
              secondaryActionLabel={lang === 'id' ? 'Impor Jadwal' : 'Import Schedule'}
              onSecondaryAction={onOpenImport}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {activeProjects.map((project: Project, idx: number) => {
              const health = projectHealthMap.get(project.id);
              const imgFailed = failedImages.has(project.id) || !project.coverUrl;
              const coverSeed = project.id
                .split('')
                .reduce((acc, ch) => acc + ch.charCodeAt(0), 23 + idx * 7);

              return (
                <HoverProjectPreview key={project.id} project={project} health={health}>
                  <article
                    onContextMenu={(e) => openProjectContextMenu(e, project.id)}
                    className="tactile-card transition-shadow hover:shadow-md flex flex-col overflow-hidden h-full"
                  >
                    {/* Editorial Dither Print Cover Strip */}
                    <div
                      onClick={() => onOpenProject(project.id, 'gantt')}
                      className="h-36 w-full relative overflow-hidden bg-[var(--ink-2)] cursor-pointer border-b border-[var(--border-subtle)] group"
                    >
                      {!imgFailed ? (
                        <img
                          src={project.coverUrl}
                          alt={project.name}
                          referrerPolicy="no-referrer"
                          onError={() => setFailedImages((prev) => new Set(prev).add(project.id))}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <DitherSurface
                          preset="cover-print"
                          seed={coverSeed}
                          animated={false}
                          pixelScale={3}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
                      <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2 text-white">
                        <span className="text-[11px] font-mono opacity-90 truncate">
                          {project.workspaceName} / {project.category}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums opacity-95 shrink-0">
                          Due {formatShortDate(project.targetEndDate)}
                        </span>
                      </div>
                    </div>

                    {/* Card Body */}
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-start justify-between gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenProject(project.id, 'list')}
                            className="text-left text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors min-w-0 flex-1"
                          >
                            <MarqueeText>{project.name}</MarqueeText>
                          </button>
                          <StatusText status={project.status} />
                        </div>
                        <p className="mt-1.5 text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                          {project.description}
                        </p>
                      </div>

                      <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
                        <div className="flex items-center justify-between gap-2">
                          <AsciiProgress
                            percent={health?.completionPercent ?? 0}
                            slots={10}
                            accent={health?.healthState === 'on_track'}
                          />
                          <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                            {health?.completedTasks ?? 0}/{health?.totalTasks ?? 0} done
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <span>{project.ownerName}</span>
                            {health?.delayedTasks ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-600 dark:text-red-400 font-medium">
                                  {health.delayedTasks} delayed
                                </span>
                              </>
                            ) : null}
                            {health?.blockedTasks ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-600 dark:text-red-400">
                                  {health.blockedTasks} blocked
                                </span>
                              </>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.id, 'gantt')}
                              className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                            >
                              Gantt
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.id, 'list')}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                            >
                              <span>Open</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                </HoverProjectPreview>
              );
            })}
          </div>
        )}
      </section>

      {/* Project Right-Click Productivity Context Menu */}
      {projectContext &&
        (() => {
          const ctxProj = projects.find((p) => p.id === projectContext.projectId);
          if (!ctxProj) return null;
          const items: ContextMenuItem[] = [
            {
              id: 'open-list',
              label: lang === 'id' ? 'Buka Work Items' : 'Open Work Items',
              icon: <Table2 className="w-3.5 h-3.5" />,
              onSelect: () => onOpenProject(ctxProj.id, 'list'),
            },
            {
              id: 'open-gantt',
              label: lang === 'id' ? 'Buka Gantt Chart' : 'Open Gantt Chart',
              icon: <GanttChartSquare className="w-3.5 h-3.5" />,
              onSelect: () => onOpenProject(ctxProj.id, 'gantt'),
            },
            {
              id: 'open-board',
              label: lang === 'id' ? 'Buka Kanban Board' : 'Open Kanban Board',
              icon: <Kanban className="w-3.5 h-3.5" />,
              onSelect: () => onOpenProject(ctxProj.id, 'board'),
            },
            {
              id: 'duplicate',
              label: lang === 'id' ? 'Duplikat Proyek' : 'Duplicate Project',
              icon: <Copy className="w-3.5 h-3.5" />,
              dividerBefore: true,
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
              label: lang === 'id' ? 'Arsipkan Proyek' : 'Archive Project',
              icon: <Archive className="w-3.5 h-3.5" />,
              dividerBefore: true,
              onSelect: () => void updateProject(ctxProj.id, { status: 'archived' }),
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
              x={projectContext.x}
              y={projectContext.y}
              title={ctxProj.name}
              subtitle={`${ctxProj.workspaceName} / ${ctxProj.category}`}
              items={items}
              onClose={() => setProjectContext(null)}
            />
          );
        })()}
    </div>
  );
};
