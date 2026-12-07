import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AppWindow,
  Check,
  Clock,
  Copy,
  Diamond,
  Link2,
  Maximize2,
  PanelRight,
  Paperclip,
  Pause,
  Play,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConstraintType,
  DependencyType,
  PeekMode,
  PriorityLevel,
  SchedulingMode,
  Task,
  TaskLevel,
  TaskStatus,
} from '../types/project';
import { useWorkspace } from '../context/WorkspaceContext';
import { useTimerClock } from '../context/TimerClockContext';
import {
  dependencyTypeLabel,
  formatCountdownToDate,
  formatDurationSeconds,
  formatShortDate,
} from '../lib/scheduler';
import { AsciiProgress, StateIcon } from './ui/EditorialPrimitives';
import { MobileGenieSheet } from './ui/MobileGenieSheet';
import { TACTILE_WELL_COMPACT, TACTILE_WELL_INPUT, TactileSegmented } from './ui/TactileUI';

interface TaskInspectorDrawerProps {
  task: Task | null;
  onClose: () => void;
}

const INPUT_CLS = TACTILE_WELL_INPUT;

const COMPACT_INPUT_CLS = TACTILE_WELL_COMPACT;

export const TaskInspectorDrawer: React.FC<TaskInspectorDrawerProps> = ({ task, onClose }) => {
  const {
    projects,
    tasks,
    timeEntries,
    taskAnalysisByProject,
    activeTimers,
    updateTask,
    deleteTask,
    addDependency,
    removeDependency,
    startTimer,
    pauseTimer,
    stopTimer,
    addManualTimeEntry,
    preferences,
    updatePreferences,
  } = useWorkspace();

  const nowTick = useTimerClock();

  const [activeTab, setActiveTab] = useState<'details' | 'dependencies' | 'time' | 'notes'>(
    'details'
  );
  const [newPredId, setNewPredId] = useState('');
  const [newPredType, setNewPredType] = useState<DependencyType>('FS');
  const [newPredLag, setNewPredLag] = useState<number>(0);
  const [depError, setDepError] = useState<string | null>(null);

  const [newChecklistText, setNewChecklistText] = useState('');
  const [newCommentText, setNewCommentText] = useState('');
  const [manualMinutes, setManualMinutes] = useState<number>(30);
  const [manualNote, setManualNote] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  // Plane Desktop Peek Mode & Resizable Side-Peek Width
  const peekMode: PeekMode = preferences.peekMode || 'side';
  const [sideWidth, setSideWidth] = useState<number>(580);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const resizingRef = useRef<{ startX: number; startW: number } | null>(null);

  useEffect(() => {
    const sync = () => setIsMobile(window.innerWidth < 768);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  useEffect(() => {
    if (!task) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [task, onClose]);

  const handleStartResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizingRef.current = { startX: e.clientX, startW: sideWidth };
    const onMove = (ev: PointerEvent) => {
      if (!resizingRef.current) return;
      const delta = resizingRef.current.startX - ev.clientX;
      const next = Math.min(860, Math.max(440, resizingRef.current.startW + delta));
      setSideWidth(next);
    };
    const onUp = () => {
      resizingRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Always read latest synced task state
  const liveTask = useMemo(
    () =>
      task ? tasks.find((t) => t.id === task.id && t.projectId === task.projectId) || task : null,
    [task, tasks]
  );

  if (!liveTask) return null;

  const project = projects.find((p) => p.id === liveTask.projectId);
  const projectTasks = tasks.filter(
    (t) => t.projectId === liveTask.projectId && t.status !== 'archived'
  );
  const analysisMap = taskAnalysisByProject.get(liveTask.projectId);
  const analysis = analysisMap?.get(liveTask.id);
  const taskById = new Map(projectTasks.map((t) => [t.id, t]));

  const runningTimer = activeTimers.find((e) => e.taskId === liveTask.id);
  const taskTimeLogs = timeEntries.filter((e) => e.taskId === liveTask.id);
  const liveSeconds = runningTimer
    ? runningTimer.durationSeconds +
      Math.max(0, Math.floor((nowTick - new Date(runningTimer.startTimeIso).getTime()) / 1000))
    : 0;

  const countdown = formatCountdownToDate(liveTask.endDate);
  const workItemIdentifier = `WBS-${liveTask.wbsCode}`;

  const handleCopyIdentifier = () => {
    try {
      navigator.clipboard?.writeText(`${workItemIdentifier}: ${liveTask.name}`);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1600);
    } catch {
      // clipboard blocked
    }
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepError(null);
    if (!newPredId) return;
    const res = await addDependency(
      liveTask.projectId,
      liveTask.id,
      {
        predecessorId: newPredId,
        type: newPredType,
        lagDays: Number(newPredLag) || 0,
      },
      true
    );
    if (!res.ok) {
      setDepError(res.error || 'Could not link dependency.');
    } else {
      setNewPredId('');
      setNewPredLag(0);
    }
  };

  const handleAddChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newChecklistText.trim();
    if (!text) return;
    const next = [...liveTask.checklist, { id: `chk_${Date.now()}`, text, done: false }];
    await updateTask(
      liveTask.projectId,
      liveTask.id,
      { checklist: next },
      { cascadeDependencies: false }
    );
    setNewChecklistText('');
  };

  const handleToggleChecklist = async (id: string) => {
    const next = liveTask.checklist.map((c) => (c.id === id ? { ...c, done: !c.done } : c));
    await updateTask(
      liveTask.projectId,
      liveTask.id,
      { checklist: next },
      { cascadeDependencies: false }
    );
  };

  const handleDeleteChecklist = async (id: string) => {
    const next = liveTask.checklist.filter((c) => c.id !== id);
    await updateTask(
      liveTask.projectId,
      liveTask.id,
      { checklist: next },
      { cascadeDependencies: false }
    );
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newCommentText.trim();
    if (!text) return;
    const next = [
      ...liveTask.comments,
      {
        id: `cmt_${Date.now()}`,
        authorName: preferences.displayName || 'Workspace Owner',
        text,
        createdAtIso: new Date().toISOString(),
      },
    ];
    await updateTask(
      liveTask.projectId,
      liveTask.id,
      { comments: next },
      { cascadeDependencies: false }
    );
    setNewCommentText('');
  };

  const handleAttachReference = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const next = [
      ...liveTask.attachments,
      {
        id: `att_${Date.now()}`,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        addedAtIso: new Date().toISOString(),
        note: 'Reference attachment',
      },
    ];
    await updateTask(
      liveTask.projectId,
      liveTask.id,
      { attachments: next },
      { cascadeDependencies: false }
    );
    e.target.value = '';
  };

  const handleManualTimeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manualMinutes <= 0) return;
    await addManualTimeEntry(liveTask.projectId, liveTask.id, manualMinutes, manualNote);
    setManualNote('');
  };

  const headerMetaBar = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] mb-1.5">
      <StateIcon status={liveTask.status} />
      <span className="truncate max-w-[160px]">{project?.name}</span>
      <span aria-hidden="true">/</span>
      <button
        type="button"
        onClick={handleCopyIdentifier}
        className="inline-flex items-center gap-1 font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors"
      >
        <span>{workItemIdentifier}</span>
        {copiedId ? (
          <Check className="w-3 h-3 text-emerald-500" />
        ) : (
          <Copy className="w-2.5 h-2.5 text-[var(--text-tertiary)]" />
        )}
      </button>
      <span aria-hidden="true">·</span>
      <span className="capitalize">{liveTask.level}</span>
      {analysis?.isCritical && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-[var(--accent-primary)] font-medium">Critical path</span>
        </>
      )}
    </div>
  );

  const timerAndTabs = (
    <>
      {/* Live Timer & Countdown Strip */}
      <div className="px-5 sm:px-6 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          {runningTimer ? (
            <>
              <span className="font-mono text-sm font-semibold text-[var(--accent-primary)] tabular-nums">
                {formatDurationSeconds(liveSeconds)}
              </span>
              <button
                type="button"
                onClick={() => pauseTimer(runningTimer.id)}
                className="inline-flex items-center gap-1 h-[30px] px-2.5 text-xs font-medium tactile-btn-secondary"
              >
                <Pause className="w-3 h-3" /> Pause
              </button>
              <button
                type="button"
                onClick={() => stopTimer(runningTimer.id)}
                className="inline-flex items-center gap-1 h-[30px] px-3 text-xs font-semibold tactile-btn-primary"
              >
                <Square className="w-3 h-3" /> Stop &amp; Log
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => startTimer(liveTask.projectId, liveTask.id)}
              className="inline-flex items-center gap-1.5 h-[30px] px-3 text-xs font-semibold tactile-btn-primary"
            >
              <Play className="w-3 h-3" /> Start Timer
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
          <span>
            {liveTask.actualHours.toFixed(1)}h / {liveTask.estimatedHours}h est
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              countdown.isOverdue && liveTask.status !== 'completed'
                ? 'text-red-600 dark:text-red-400 font-medium'
                : 'text-[var(--text-primary)]'
            }
          >
            {liveTask.status === 'completed' ? 'Completed' : countdown.label}
          </span>
        </div>
      </div>

      {/* Inspector Sub-Navigation */}
      <div className="px-5 sm:px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center gap-5 text-xs font-medium overflow-x-auto">
        {(
          [
            { id: 'details', label: 'Details' },
            { id: 'dependencies', label: `Dependencies (${liveTask.dependencies.length})` },
            { id: 'time', label: `Time (${taskTimeLogs.length})` },
            {
              id: 'notes',
              label: `Checklist & Notes (${liveTask.checklist.length + liveTask.comments.length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`py-2.5 border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </>
  );

  const mainContent = (
    <div className="space-y-5">
      {activeTab === 'details' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                State
              </label>
              <select
                value={liveTask.status}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { status: e.target.value as TaskStatus },
                    { cascadeDependencies: false }
                  )
                }
                className={INPUT_CLS}
              >
                <option value="not_started">Not started</option>
                <option value="in_progress">In progress</option>
                <option value="in_review">In review</option>
                <option value="blocked">Blocked</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Priority
              </label>
              <select
                value={liveTask.priority}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { priority: e.target.value as PriorityLevel },
                    { cascadeDependencies: false }
                  )
                }
                className={INPUT_CLS}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Urgent / Critical</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Start Date (cascades dependents)
              </label>
              <input
                type="date"
                value={liveTask.startDate}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { startDate: e.target.value },
                    { cascadeDependencies: true }
                  )
                }
                className={`${INPUT_CLS} font-mono`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                End Date (cascades dependents)
              </label>
              <input
                type="date"
                value={liveTask.endDate}
                disabled={liveTask.isMilestone}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { endDate: e.target.value },
                    { cascadeDependencies: true }
                  )
                }
                className={`${INPUT_CLS} font-mono disabled:opacity-50`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Assignee
              </label>
              <input
                type="text"
                value={liveTask.assigneeName}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { assigneeName: e.target.value },
                    { cascadeDependencies: false }
                  )
                }
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                WBS Level
              </label>
              <select
                value={liveTask.level}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { level: e.target.value as TaskLevel },
                    { cascadeDependencies: false }
                  )
                }
                className={INPUT_CLS}
              >
                <option value="phase">Phase</option>
                <option value="activity">Activity</option>
                <option value="subactivity">Subactivity</option>
                <option value="subtask">Subtask</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Estimated Hours
              </label>
              <input
                type="number"
                min={0}
                step={0.5}
                value={liveTask.estimatedHours}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { estimatedHours: Number(e.target.value) || 0 },
                    { cascadeDependencies: false }
                  )
                }
                className={`${INPUT_CLS} font-mono`}
              />
            </div>

            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-sm text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveTask.isMilestone}
                  onChange={(e) =>
                    updateTask(
                      liveTask.projectId,
                      liveTask.id,
                      { isMilestone: e.target.checked, endDate: liveTask.startDate },
                      { cascadeDependencies: true }
                    )
                  }
                  className="w-4 h-4 accent-[var(--accent-primary)]"
                />
                <Diamond className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <span>Designate as milestone</span>
              </label>
            </div>
          </div>

          {/* Completion Progress */}
          <div className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--ink-1-soft)]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Completion Progress
                {analysis?.isSummary && (
                  <span className="text-[var(--text-secondary)] font-normal ml-1.5">
                    (Rolled up from {analysis.childCount} child items)
                  </span>
                )}
              </span>
              <AsciiProgress
                percent={analysis?.effectiveProgress ?? liveTask.progress}
                slots={10}
                showBar={false}
                accent={analysis?.isCritical}
                compact
              />
            </div>
            {!analysis?.isSummary && (
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={liveTask.progress}
                onChange={(e) =>
                  updateTask(
                    liveTask.projectId,
                    liveTask.id,
                    { progress: Number(e.target.value) },
                    { cascadeDependencies: false }
                  )
                }
                className="w-full tactile-range"
              />
            )}
          </div>

          {/* Scheduling Mode, Constraints, Deadline & Actuals */}
          <div className="p-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3 text-xs">
            <p className="font-semibold text-[var(--text-primary)]">
              Scheduling Mode, Constraints &amp; Deadline
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Scheduling Mode</label>
                <select
                  value={liveTask.schedulingMode || 'auto'}
                  onChange={(e) =>
                    updateTask(
                      liveTask.projectId,
                      liveTask.id,
                      { schedulingMode: e.target.value as SchedulingMode },
                      { cascadeDependencies: true }
                    )
                  }
                  className={COMPACT_INPUT_CLS}
                >
                  <option value="auto">Auto-Scheduled (CPM)</option>
                  <option value="manual">Manual (Pinned Dates)</option>
                </select>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Constraint Type</label>
                <select
                  value={liveTask.constraintType || 'ASAP'}
                  onChange={(e) =>
                    updateTask(
                      liveTask.projectId,
                      liveTask.id,
                      {
                        constraintType: e.target.value as ConstraintType,
                        constraintDate:
                          e.target.value === 'ASAP' || e.target.value === 'ALAP'
                            ? ''
                            : liveTask.constraintDate || liveTask.startDate,
                      },
                      { cascadeDependencies: true }
                    )
                  }
                  className={COMPACT_INPUT_CLS}
                >
                  <option value="ASAP">ASAP — As Soon As Possible</option>
                  <option value="ALAP">ALAP — As Late As Possible</option>
                  <option value="SNET">SNET — Start No Earlier Than</option>
                  <option value="SNLT">SNLT — Start No Later Than</option>
                  <option value="FNET">FNET — Finish No Earlier Than</option>
                  <option value="FNLT">FNLT — Finish No Later Than</option>
                  <option value="MSO">MSO — Must Start On</option>
                  <option value="MFO">MFO — Must Finish On</option>
                </select>
              </div>

              {liveTask.constraintType &&
                liveTask.constraintType !== 'ASAP' &&
                liveTask.constraintType !== 'ALAP' && (
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">
                      Constraint Date
                    </label>
                    <input
                      type="date"
                      value={liveTask.constraintDate || ''}
                      onChange={(e) =>
                        updateTask(
                          liveTask.projectId,
                          liveTask.id,
                          { constraintDate: e.target.value },
                          { cascadeDependencies: true }
                        )
                      }
                      className={`${COMPACT_INPUT_CLS} font-mono`}
                    />
                  </div>
                )}

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">
                  Independent Deadline
                </label>
                <input
                  type="date"
                  value={liveTask.deadline || ''}
                  onChange={(e) =>
                    updateTask(
                      liveTask.projectId,
                      liveTask.id,
                      { deadline: e.target.value },
                      { cascadeDependencies: false }
                    )
                  }
                  className={`${COMPACT_INPUT_CLS} font-mono`}
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Actual Start</label>
                <input
                  type="date"
                  value={liveTask.actualStartDate || ''}
                  onChange={(e) =>
                    updateTask(
                      liveTask.projectId,
                      liveTask.id,
                      { actualStartDate: e.target.value },
                      { cascadeDependencies: false }
                    )
                  }
                  className={`${COMPACT_INPUT_CLS} font-mono`}
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Actual Finish</label>
                <input
                  type="date"
                  value={liveTask.actualFinishDate || ''}
                  onChange={(e) =>
                    updateTask(
                      liveTask.projectId,
                      liveTask.id,
                      { actualFinishDate: e.target.value },
                      { cascadeDependencies: false }
                    )
                  }
                  className={`${COMPACT_INPUT_CLS} font-mono`}
                />
              </div>
            </div>

            {(analysis?.constraintWarning || analysis?.deadlineViolated) && (
              <div className="p-2.5 rounded-md bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 space-y-1">
                {analysis?.constraintWarning && <p>{analysis.constraintWarning}</p>}
                {analysis?.deadlineViolated && (
                  <p>
                    Deadline ({liveTask.deadline}) exceeded by {analysis.deadlineVarianceDays}d.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Baseline & CPM Schedule Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-y border-[var(--border-subtle)] py-3.5 text-xs">
            <div>
              <span className="text-[var(--text-secondary)] block">Baseline Finish</span>
              <span className="font-mono text-[var(--text-primary)] mt-0.5 block">
                {formatShortDate(liveTask.baselineEndDate)}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] block">Schedule Variance</span>
              <span
                className={`font-mono mt-0.5 block ${
                  (analysis?.baselineVarianceDays || 0) > 0
                    ? 'text-red-600 dark:text-red-400 font-medium'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {analysis?.baselineVarianceDays
                  ? `${analysis.baselineVarianceDays > 0 ? '+' : ''}${
                      analysis.baselineVarianceDays
                    }d`
                  : 'On baseline'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] block">Total Slack</span>
              <span className="font-mono text-[var(--text-primary)] mt-0.5 block">
                {analysis ? `${analysis.floatDays}d` : '—'}
                {analysis?.isCritical ? ' (Crit)' : ''}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] block">Free Slack</span>
              <span className="font-mono text-[var(--text-primary)] mt-0.5 block">
                {analysis ? `${analysis.freeSlackDays}d` : '—'}
              </span>
            </div>
          </div>

          {/* Quick Inline Note (synced with Work Items Notes column) */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Quick Note (Work Items Column)
            </label>
            <input
              type="text"
              value={liveTask.note || ''}
              onChange={(e) =>
                updateTask(
                  liveTask.projectId,
                  liveTask.id,
                  { note: e.target.value },
                  { cascadeDependencies: false }
                )
              }
              placeholder="Short inline note shown directly in the Work Items table…"
              className="tactile-well w-full h-[34px] px-3 text-xs text-[var(--text-field)]"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Description &amp; Scope
            </label>
            <textarea
              rows={4}
              value={liveTask.description}
              onChange={(e) =>
                updateTask(
                  liveTask.projectId,
                  liveTask.id,
                  { description: e.target.value },
                  { cascadeDependencies: false }
                )
              }
              placeholder="Describe deliverables, acceptance criteria, or technical specs…"
              className="tactile-well w-full px-3 py-2 text-[var(--text-field)] leading-relaxed"
            />
          </div>
        </>
      )}

      {activeTab === 'dependencies' && (
        <div className="space-y-5">
          <div className="p-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/60 text-xs space-y-1.5">
            <p className="font-semibold text-[var(--text-primary)]">Scheduling Readiness</p>
            {analysis?.isBlocked ? (
              <p className="text-red-600 dark:text-red-400">
                Blocked by {analysis.blockedByIds.length} incomplete predecessor
                {analysis.blockedByIds.length === 1 ? '' : 's'}.
              </p>
            ) : analysis?.canStart ? (
              <p className="text-[var(--text-primary)]">
                All upstream dependencies are satisfied — this work item is ready to start.
              </p>
            ) : (
              <p className="text-[var(--text-secondary)]">
                Current state: {liveTask.status.replace('_', ' ')}.
                {analysis?.impactsProjectEnd
                  ? ' Delays here directly push out the project completion date.'
                  : ` Has ${analysis?.floatDays ?? 0}d of schedule float before impacting project end.`}
              </p>
            )}
          </div>

          <form
            onSubmit={handleAddDependency}
            className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-4"
          >
            <h4 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>Add Predecessor Link</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <select
                value={newPredId}
                onChange={(e) => {
                  setNewPredId(e.target.value);
                  setDepError(null);
                }}
                className={`sm:col-span-6 ${COMPACT_INPUT_CLS}`}
              >
                <option value="">Select predecessor work item…</option>
                {projectTasks
                  .filter((t) => t.id !== liveTask.id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.wbsCode} · {t.name}
                    </option>
                  ))}
              </select>

              <select
                value={newPredType}
                onChange={(e) => setNewPredType(e.target.value as DependencyType)}
                className={`sm:col-span-3 ${COMPACT_INPUT_CLS}`}
              >
                <option value="FS">FS (Finish-Start)</option>
                <option value="SS">SS (Start-Start)</option>
                <option value="FF">FF (Finish-Finish)</option>
                <option value="SF">SF (Start-Finish)</option>
              </select>

              <input
                type="number"
                value={newPredLag}
                onChange={(e) => setNewPredLag(Number(e.target.value))}
                placeholder="Lag (d)"
                title="Positive for lag days, negative for lead days"
                className={`sm:col-span-3 ${COMPACT_INPUT_CLS} font-mono`}
              />
            </div>

            {depError && (
              <div className="p-3 rounded-md bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{depError}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[var(--text-secondary)]">
                Negative days = lead time. Circular loops are blocked automatically.
              </span>
              <button
                type="submit"
                disabled={!newPredId}
                className="h-[30px] px-3.5 text-xs font-semibold tactile-btn-primary disabled:opacity-40 whitespace-nowrap"
              >
                Link &amp; Schedule
              </button>
            </div>
          </form>

          <div>
            <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-2">
              Depends On (Predecessors)
            </h4>
            {liveTask.dependencies.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-3 border-t border-[var(--border-subtle)]">
                No predecessors linked. This work item can start independently.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]/70 border-y border-[var(--border-subtle)]">
                {liveTask.dependencies.map((dep) => {
                  const pred = taskById.get(dep.predecessorId);
                  return (
                    <div
                      key={dep.predecessorId}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                          <span className="font-mono text-xs text-[var(--text-tertiary)] mr-2">
                            {pred?.wbsCode || '—'}
                          </span>
                          {pred?.name || dep.predecessorId}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] font-mono mt-0.5">
                          {dependencyTypeLabel(dep.type)}
                          {dep.lagDays !== 0
                            ? ` · ${dep.lagDays > 0 ? `+${dep.lagDays}d lag` : `${dep.lagDays}d lead`}`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          removeDependency(liveTask.projectId, liveTask.id, dep.predecessorId)
                        }
                        className="p-1.5 rounded-md text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400 hover:bg-[var(--bg-surface-subtle)]"
                        title="Remove dependency"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-2">
              Blocking (Downstream Successors)
            </h4>
            {!analysis || analysis.blockingIds.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-3 border-t border-[var(--border-subtle)]">
                No downstream work items depend on this item.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]/70 border-y border-[var(--border-subtle)]">
                {analysis.blockingIds.map((succId) => {
                  const succ = taskById.get(succId);
                  if (!succ) return null;
                  return (
                    <div
                      key={succId}
                      className="py-2.5 flex items-center justify-between text-xs gap-2"
                    >
                      <span className="font-medium text-[var(--text-primary)] truncate">
                        <span className="font-mono text-[var(--text-tertiary)] mr-2">
                          {succ.wbsCode}
                        </span>
                        {succ.name}
                      </span>
                      <span className="font-mono text-[var(--text-secondary)] shrink-0">
                        Starts {formatShortDate(succ.startDate)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'time' && (
        <div className="space-y-5">
          <form
            onSubmit={handleManualTimeSubmit}
            className="rounded-lg border border-[var(--border-subtle)] p-4 space-y-3"
          >
            <h4 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>Log Manual Time</span>
            </h4>
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-4">
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Minutes
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={manualMinutes}
                  onChange={(e) => setManualMinutes(Number(e.target.value))}
                  className={`${COMPACT_INPUT_CLS} font-mono`}
                />
              </div>
              <div className="col-span-8">
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Work note
                </label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="What was completed?"
                  className={COMPACT_INPUT_CLS}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="h-[30px] px-3.5 text-xs font-semibold tactile-btn-primary"
              >
                Add Time Entry
              </button>
            </div>
          </form>

          <div>
            <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-2">
              Time Tracking History
            </h4>
            {taskTimeLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-4 border-t border-[var(--border-subtle)]">
                No time logged yet. Start the timer above or log manual hours.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]/70 border-y border-[var(--border-subtle)]">
                {taskTimeLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        {log.note ||
                          (log.entryType === 'manual' ? 'Manual time entry' : 'Timer session')}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--text-secondary)] mt-0.5">
                        {new Date(log.startTimeIso).toLocaleString()} · {log.entryType}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums shrink-0">
                      {log.isRunning ? 'Running' : formatDurationSeconds(log.durationSeconds)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="space-y-5">
          {/* Checklist */}
          <div>
            <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-2">Checklist</h4>
            <form onSubmit={handleAddChecklist} className="flex gap-2 mb-3">
              <input
                type="text"
                value={newChecklistText}
                onChange={(e) => setNewChecklistText(e.target.value)}
                placeholder="Add checklist step…"
                className={`flex-1 ${COMPACT_INPUT_CLS}`}
              />
              <button
                type="submit"
                className="h-[30px] px-3 text-xs font-semibold tactile-btn-primary"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>
            <div className="divide-y divide-[var(--border-subtle)]/70">
              {liveTask.checklist.map((item) => (
                <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleChecklist(item.id)}
                    className="flex items-center gap-2.5 text-left text-sm flex-1"
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        item.done
                          ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                          : 'border-[var(--border-strong)]'
                      }`}
                    >
                      {item.done && <Check className="w-3 h-3" />}
                    </span>
                    <span
                      className={
                        item.done
                          ? 'line-through text-[var(--text-tertiary)]'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {item.text}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteChecklist(item.id)}
                    className="p-1 text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Reference Attachments */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                Reference Attachments
              </h4>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" />
                <span>Attach file</span>
                <input type="file" onChange={handleAttachReference} className="hidden" />
              </label>
            </div>
            {liveTask.attachments.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">No reference files attached.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]/70 border-y border-[var(--border-subtle)]">
                {liveTask.attachments.map((att) => (
                  <div key={att.id} className="py-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {att.name}
                    </span>
                    <span className="font-mono text-[var(--text-secondary)] shrink-0">
                      {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Comments */}
          <div>
            <h4 className="text-xs font-semibold text-[var(--text-primary)] mb-2">Comments</h4>
            <form onSubmit={handleAddComment} className="flex gap-2 mb-3">
              <input
                type="text"
                value={newCommentText}
                onChange={(e) => setNewCommentText(e.target.value)}
                placeholder="Write an update or field note…"
                className={`flex-1 ${COMPACT_INPUT_CLS}`}
              />
              <button
                type="submit"
                className="h-[30px] px-3.5 text-xs font-semibold tactile-btn-primary"
              >
                Post
              </button>
            </form>
            <div className="space-y-2.5">
              {liveTask.comments.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-lg bg-[var(--bg-surface-subtle)]/70 border border-[var(--border-subtle)]"
                >
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">{c.authorName}</span>
                    <span className="font-mono">
                      {new Date(c.createdAtIso).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-primary)] mt-1 leading-relaxed">
                    {c.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const footerActions = (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={async () => {
          await deleteTask(liveTask.projectId, liveTask.id);
          onClose();
        }}
        className="inline-flex items-center gap-1.5 h-[32px] px-3 text-xs font-medium tactile-btn-secondary text-[var(--red-11)] hover:bg-[var(--red-3)]"
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span>Delete work item</span>
      </button>

      <button
        type="button"
        onClick={onClose}
        className="h-[32px] px-4 text-xs font-semibold tactile-btn-primary"
      >
        Done
      </button>
    </div>
  );

  // Mobile: DieCut.Room MobileGenieSheet
  if (isMobile) {
    return (
      <MobileGenieSheet
        open={Boolean(liveTask)}
        onClose={onClose}
        title={liveTask.name}
        subtitle={`${project?.name || ''} · ${workItemIdentifier}`}
        footer={footerActions}
        maxHeightClass="max-h-[90dvh]"
      >
        <div className="-mx-4 -mt-3.5">
          <div className="px-4 pt-3 pb-2 border-b border-[var(--border-subtle)]">
            {headerMetaBar}
            <input
              type="text"
              value={liveTask.name}
              onChange={(e) =>
                updateTask(
                  liveTask.projectId,
                  liveTask.id,
                  { name: e.target.value },
                  { cascadeDependencies: false }
                )
              }
              className="w-full text-base font-semibold text-[var(--text-primary)] bg-transparent focus:outline-none"
            />
          </div>
          {timerAndTabs}
          <div className="px-4 py-4">{mainContent}</div>
        </div>
      </MobileGenieSheet>
    );
  }

  // Desktop: Plane Side Peek (resizable) | Center Modal | Full Screen
  const containerOverlayClass =
    peekMode === 'side'
      ? 'justify-end'
      : peekMode === 'modal'
        ? 'items-center justify-center p-6'
        : 'items-stretch justify-stretch p-3';

  const panelClass =
    peekMode === 'side'
      ? 'h-full border-l border-[var(--border-subtle)] animate-plane-peek'
      : peekMode === 'modal'
        ? 'w-full max-w-3xl max-h-[88vh] rounded-xl border border-[var(--border-subtle)] shadow-2xl animate-plane-modal'
        : 'w-full h-full rounded-xl border border-[var(--border-subtle)] shadow-2xl animate-plane-modal';

  return (
    <div
      className={`fixed inset-0 z-50 flex bg-black/35 backdrop-blur-[1.5px] ${containerOverlayClass}`}
      onClick={onClose}
    >
      <div
        className={`relative bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col overflow-hidden ${panelClass}`}
        style={peekMode === 'side' ? { width: `${sideWidth}px`, maxWidth: '92vw' } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Resizable Left Edge Grip in Side-Peek Mode */}
        {peekMode === 'side' && (
          <div
            onPointerDown={handleStartResize}
            title="Drag to resize side peek"
            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--accent-primary)]/40 transition-colors z-20"
          />
        )}

        {/* Plane Peek Header with Mode Switcher */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-4 bg-[var(--bg-sidebar)]">
          <div className="min-w-0 flex-1">
            {headerMetaBar}
            <input
              type="text"
              value={liveTask.name}
              onChange={(e) =>
                updateTask(
                  liveTask.projectId,
                  liveTask.id,
                  { name: e.target.value },
                  { cascadeDependencies: false }
                )
              }
              className="w-full text-lg font-semibold text-[var(--text-primary)] bg-transparent rounded px-1 -mx-1 focus:outline-none focus:bg-[var(--bg-surface)]"
            />
          </div>

          {/* DieCut.Room Spring-Animated Peek Mode Switcher + Close */}
          <div className="flex items-center gap-1.5 shrink-0">
            <TactileSegmented<PeekMode>
              layoutId="inspector-peek-mode"
              size="xs"
              iconOnly
              value={peekMode}
              onChange={(mode) => updatePreferences({ peekMode: mode })}
              options={[
                { value: 'side', label: 'Side peek', icon: <PanelRight className="w-3.5 h-3.5" /> },
                {
                  value: 'modal',
                  label: 'Modal view',
                  icon: <AppWindow className="w-3.5 h-3.5" />,
                },
                {
                  value: 'full',
                  label: 'Full screen',
                  icon: <Maximize2 className="w-3.5 h-3.5" />,
                },
              ]}
            />

            <button
              type="button"
              onClick={onClose}
              aria-label="Close work item inspector"
              className="w-[30px] h-[30px] rounded-[6px] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)] tactile-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {timerAndTabs}

        {/* Scrollable Content */}
        <div
          className={`flex-1 overflow-y-auto p-6 ${
            peekMode === 'full' ? 'max-w-4xl mx-auto w-full' : ''
          }`}
        >
          {mainContent}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
          {footerActions}
        </div>
      </div>
    </div>
  );
};
