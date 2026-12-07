import React from 'react';
import { Clock, Pause, Square } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useTimerClock } from '../context/TimerClockContext';
import { formatDurationSeconds } from '../lib/scheduler';
import { Task } from '../types/project';
import { Tooltip } from './ui/Tooltip';

interface ActiveTimerBarProps {
  variant: 'sidebar' | 'sidebar-collapsed' | 'mobile';
  onInspectTask: (task: Task) => void;
}

export const ActiveTimerBar: React.FC<ActiveTimerBarProps> = ({ variant, onInspectTask }) => {
  const { activeTimers, tasks, pauseTimer, stopTimer } = useWorkspace();
  const nowTick = useTimerClock();

  if (activeTimers.length === 0) return null;

  const primary = activeTimers[0];
  const elapsed =
    primary.durationSeconds +
    Math.max(0, Math.floor((nowTick - new Date(primary.startTimeIso).getTime()) / 1000));
  const linkedTask = tasks.find((t) => t.id === primary.taskId);

  if (variant === 'sidebar-collapsed') {
    const label = `${primary.taskName} · ${formatDurationSeconds(elapsed)}`;
    return (
      <div className="shrink-0 py-2 border-t border-[var(--border-subtle)] flex items-center justify-center">
        <Tooltip content={label} side="right">
          <button
            type="button"
            onClick={() => linkedTask && onInspectTask(linkedTask)}
            aria-label={label}
            className="relative w-9 h-9 rounded-[8px] border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)] flex items-center justify-center hover:brightness-95 tactile-press"
          >
            <Clock className="w-4 h-4" />
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] animate-pulse"
            />
          </button>
        </Tooltip>
      </div>
    );
  }

  if (variant === 'sidebar') {
    return (
      <div className="shrink-0 mx-3 mb-3 p-3 rounded-[8px] border border-[var(--accent-6)] bg-[var(--accent-tint)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono font-semibold text-[var(--accent-primary)] uppercase tracking-wider">
            Active Timer{activeTimers.length > 1 ? ` (+${activeTimers.length - 1})` : ''}
          </span>
          <span className="font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums">
            {formatDurationSeconds(elapsed)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => linkedTask && onInspectTask(linkedTask)}
          className="mt-1 text-left text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate block w-full"
        >
          {primary.taskName}
        </button>
        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => pauseTimer(primary.id)}
            className="tactile-btn-secondary flex-1 inline-flex items-center justify-center gap-1 py-1.5 text-[11px]"
          >
            <Pause className="w-3 h-3" /> Pause
          </button>
          <button
            type="button"
            onClick={() => stopTimer(primary.id)}
            className="tactile-btn-primary flex-1 inline-flex items-center justify-center gap-1 py-1.5 text-[11px]"
          >
            <Square className="w-3 h-3" /> Stop
          </button>
        </div>
      </div>
    );
  }

  // Compact mobile bar positioned cleanly above mobile bottom tab bar
  return (
    <div className="lg:hidden fixed bottom-[58px] left-3 right-3 z-30 tactile-menu rounded-[12px] px-3.5 py-2 flex items-center justify-between gap-3 backdrop-blur-md">
      <button
        type="button"
        onClick={() => linkedTask && onInspectTask(linkedTask)}
        className="min-w-0 flex-1 text-left"
      >
        <p className="text-xs font-medium text-[var(--text-primary)] truncate">
          {primary.taskName}
        </p>
      </button>
      <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] tabular-nums shrink-0">
        {formatDurationSeconds(elapsed)}
      </span>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => pauseTimer(primary.id)}
          aria-label="Pause active timer"
          className="tactile-btn-secondary min-w-[36px] min-h-[36px] flex items-center justify-center"
        >
          <Pause className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => stopTimer(primary.id)}
          aria-label="Stop and log active timer"
          className="tactile-btn-primary min-w-[36px] min-h-[36px] flex items-center justify-center"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
