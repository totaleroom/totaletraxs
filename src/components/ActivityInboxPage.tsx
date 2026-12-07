import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, Clock, Diamond, Link2, AlertTriangle } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { Task } from '../types/project';
import { addDays, formatCountdownToDate, formatShortDate, todayIsoDate } from '../lib/scheduler';
import { HalftoneEmptyState } from './ui/EditorialPrimitives';

interface ActivityInboxPageProps {
  onSelectTask: (task: Task) => void;
  onOpenProject: (projectId: string) => void;
}

export const ActivityInboxPage: React.FC<ActivityInboxPageProps> = ({
  onSelectTask,
  onOpenProject,
}) => {
  const {
    projects,
    tasks,
    activityLogs,
    taskAnalysisByProject,
    markActivityRead,
    markAllActivitiesRead,
    preferences,
    pushToast,
  } = useWorkspace();

  const [filter, setFilter] = useState<'all' | 'unread' | 'alerts' | 'dependencies' | 'timer'>(
    'all'
  );
  const today = todayIsoDate();
  const soon = addDays(today, 5);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  // Live computed schedule alerts (deadlines, overdue, blocked, upcoming milestones)
  const liveAlerts = useMemo(() => {
    const items: {
      id: string;
      kind: 'overdue' | 'blocked' | 'milestone' | 'deadline';
      title: string;
      detail: string;
      task: Task;
      projectName: string;
    }[] = [];

    for (const t of tasks) {
      if (t.status === 'archived' || t.status === 'completed') continue;
      const proj = projectById.get(t.projectId);
      if (!proj || proj.status === 'archived') continue;
      const analysis = taskAnalysisByProject.get(t.projectId)?.get(t.id);
      if (analysis?.isSummary) continue;

      if (preferences.notificationPrefs.overdueAlerts && t.endDate < today) {
        const cd = formatCountdownToDate(t.endDate);
        items.push({
          id: `al_od_${t.id}`,
          kind: 'overdue',
          title: `Overdue: ${t.name}`,
          detail: `${proj.name} · ${cd.label} (Due ${formatShortDate(t.endDate)})`,
          task: t,
          projectName: proj.name,
        });
      } else if (preferences.notificationPrefs.dependencyBlockedAlerts && analysis?.isBlocked) {
        items.push({
          id: `al_blk_${t.id}`,
          kind: 'blocked',
          title: `Blocked by predecessor: ${t.name}`,
          detail: `${proj.name} · Waiting on ${analysis.blockedByIds.length} upstream activity`,
          task: t,
          projectName: proj.name,
        });
      } else if (
        preferences.notificationPrefs.milestoneAlerts &&
        t.isMilestone &&
        t.endDate <= addDays(today, 14)
      ) {
        items.push({
          id: `al_ms_${t.id}`,
          kind: 'milestone',
          title: `Upcoming milestone: ${t.name}`,
          detail: `${proj.name} · Target ${formatShortDate(t.endDate)}`,
          task: t,
          projectName: proj.name,
        });
      } else if (
        preferences.notificationPrefs.deadlineReminders &&
        t.endDate >= today &&
        t.endDate <= soon
      ) {
        items.push({
          id: `al_dl_${t.id}`,
          kind: 'deadline',
          title: `Approaching deadline: ${t.name}`,
          detail: `${proj.name} · Due ${formatShortDate(t.endDate)}`,
          task: t,
          projectName: proj.name,
        });
      }
    }
    return items;
  }, [tasks, projectById, taskAnalysisByProject, preferences.notificationPrefs, today, soon]);

  const filteredLogs = useMemo(() => {
    return activityLogs.filter((log) => {
      if (filter === 'unread') return !log.isRead;
      if (filter === 'dependencies')
        return log.actionType === 'dependency' || log.actionType === 'schedule';
      if (filter === 'timer') return log.actionType === 'timer';
      return true;
    });
  }, [activityLogs, filter]);

  const unreadCount = activityLogs.filter((a) => !a.isRead).length;

  const requestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      pushToast(
        'Notifications unavailable',
        'This browser does not support Web Notifications.',
        'warning'
      );
      return;
    }
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      pushToast(
        'Browser notifications enabled',
        'Totale Traxs will notify you on timer stops and reminders.',
        'accent'
      );
    } else {
      pushToast(
        'Permission not granted',
        'You can enable notifications anytime in browser settings.',
        'warning'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Inbox &amp; Activity
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Live dependency alerts, approaching deadlines, milestones, and workspace history
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission !== 'granted' && (
              <button
                type="button"
                onClick={requestNotifications}
                className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Enable Alerts</span>
              </button>
            )}
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllActivitiesRead}
              className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read ({unreadCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Segmented Bar */}
      <div className="flex flex-wrap items-center gap-1 rounded-[9px] bg-[var(--ink-3)] border border-[var(--ink-4)] p-[3px] w-fit">
        {(
          [
            { id: 'all', label: 'All Activity' },
            { id: 'alerts', label: `Live Alerts (${liveAlerts.length})` },
            { id: 'unread', label: `Unread (${unreadCount})` },
            { id: 'dependencies', label: 'Schedule & Dependencies' },
            { id: 'timer', label: 'Time Logs' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition-all whitespace-nowrap tactile-press ${
              filter === tab.id
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Live Alerts Section */}
      {(filter === 'all' || filter === 'alerts') && liveAlerts.length > 0 && (
        <section className="tactile-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              Active Schedule Alerts ({liveAlerts.length})
            </h2>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Computed live from project schedules
            </span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {liveAlerts.map((al) => (
              <button
                key={al.id}
                type="button"
                onClick={() => onSelectTask(al.task)}
                className="w-full px-5 py-3.5 text-left hover:bg-[var(--bg-surface-hover)] flex items-start justify-between gap-4 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {al.kind === 'overdue' && (
                    <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                  )}
                  {al.kind === 'blocked' && (
                    <Link2 className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                  )}
                  {al.kind === 'milestone' && (
                    <Diamond className="w-4 h-4 text-[var(--accent-primary)] mt-0.5 shrink-0" />
                  )}
                  {al.kind === 'deadline' && (
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)]">{al.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">{al.detail}</p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--accent-primary)] shrink-0">
                  Inspect →
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Chronological Activity History */}
      {filter !== 'alerts' && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              Workspace Activity Stream
            </h2>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-6">
              <HalftoneEmptyState
                title="Inbox is caught up"
                description="Activity updates, schedule shifts, dependency changes, and logged timer sessions will appear here."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {filteredLogs.map((log) => {
                const linkedTask = log.taskId ? tasks.find((t) => t.id === log.taskId) : undefined;
                const linkedProj = log.projectId ? projectById.get(log.projectId) : undefined;

                return (
                  <div
                    key={log.id}
                    className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      !log.isRead ? 'bg-[var(--accent-tint)]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] mb-0.5">
                        <span className="font-mono capitalize">{log.actionType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{log.actorName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          {new Date(log.createdAtIso).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-sm text-[var(--text-primary)]">{log.summary}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {linkedTask ? (
                        <button
                          type="button"
                          onClick={() => {
                            markActivityRead(log.id);
                            onSelectTask(linkedTask);
                          }}
                          className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          Open Activity
                        </button>
                      ) : linkedProj ? (
                        <button
                          type="button"
                          onClick={() => {
                            markActivityRead(log.id);
                            onOpenProject(linkedProj.id);
                          }}
                          className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          Open Project
                        </button>
                      ) : null}

                      {!log.isRead && (
                        <button
                          type="button"
                          onClick={() => markActivityRead(log.id)}
                          className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
