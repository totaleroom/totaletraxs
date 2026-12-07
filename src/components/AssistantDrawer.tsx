import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  Send,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  AssistantProposedCommand,
  Project,
  ScheduledTaskAnalysis,
  Task,
  WhatIfAction,
  WhatIfSimulationResult,
} from '../types/project';
import {
  addWorkingDays,
  generateRecoverySuggestions,
  getProjectCalendar,
  propagateScheduleChanges,
  runScheduleDiagnostics,
  simulateWhatIf,
} from '../lib/scheduler';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';

interface AssistantDrawerProps {
  isOpen: boolean;
  project: Project | null;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  onClose: () => void;
  onSelectTask: (task: Task) => void;
}

export const AssistantDrawer: React.FC<AssistantDrawerProps> = ({
  isOpen,
  project,
  tasks,
  analysisMap,
  onClose,
  onSelectTask,
}) => {
  const { applyProjectTasksBatch, createTask, addDependency, pushToast } = useWorkspace();
  const { sessionToken } = useAuth();
  const [tab, setTab] = useState<'audit' | 'whatif' | 'recovery' | 'command'>('audit');

  // What-If state
  const [simType, setSimType] = useState<'shift_task' | 'change_duration' | 'parallelize'>(
    'shift_task'
  );
  const [simTaskId, setSimTaskId] = useState<string>('');
  const [simDeltaDays, setSimDeltaDays] = useState<number>(5);
  const [simNewDur, setSimNewDur] = useState<number>(5);
  const [simResult, setSimResult] = useState<WhatIfSimulationResult | null>(null);

  // NL Command state
  const [cmdInput, setCmdInput] = useState('');
  const [cmdLoading, setCmdLoading] = useState(false);
  const [cmdError, setCmdError] = useState<string | null>(null);
  const [proposedCmd, setProposedCmd] = useState<AssistantProposedCommand | null>(null);
  const [cmdPreviewTasks, setCmdPreviewTasks] = useState<Task[] | null>(null);

  const activeTasks = useMemo(() => tasks.filter((t) => t.status !== 'archived'), [tasks]);
  const taskById = useMemo(() => new Map(activeTasks.map((t) => [t.id, t])), [activeTasks]);

  const diagnostics = useMemo(
    () => (project ? runScheduleDiagnostics(project, activeTasks, analysisMap) : []),
    [project, activeTasks, analysisMap]
  );

  const recoverySuggestions = useMemo(
    () => (project ? generateRecoverySuggestions(project, activeTasks, analysisMap) : []),
    [project, activeTasks, analysisMap]
  );

  if (!isOpen || !project) return null;

  const calendar = getProjectCalendar(project);

  const handleRunSimulation = (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = simTaskId || activeTasks[0]?.id;
    if (!targetId) return;
    const t = taskById.get(targetId);
    if (!t) return;

    let action: WhatIfAction;
    if (simType === 'shift_task') {
      action = { type: 'shift_task', taskId: targetId, deltaDays: simDeltaDays };
    } else if (simType === 'change_duration') {
      action = {
        type: 'change_duration',
        taskId: targetId,
        newDurationDays: Math.max(1, simNewDur),
      };
    } else {
      const firstPred = t.dependencies[0]?.predecessorId;
      if (!firstPred) {
        pushToast(
          'No predecessor found',
          `"${t.name}" has no predecessor to parallelize with.`,
          'warning'
        );
        return;
      }
      action = { type: 'parallelize', predecessorId: firstPred, successorId: targetId };
    }
    setSimResult(simulateWhatIf(project, activeTasks, action));
  };

  const handleApplySimulation = async (sim: WhatIfSimulationResult) => {
    await applyProjectTasksBatch(project.id, sim.simulatedTasks, `What-If: ${sim.summary}`);
    setSimResult(null);
  };

  const handleSendCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    setCmdLoading(true);
    setCmdError(null);
    setProposedCmd(null);
    setCmdPreviewTasks(null);

    try {
      const resp = await fetch('/api/assistant/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ command: cmdInput.trim(), project, tasks: activeTasks }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setCmdError(data.error || `Request failed with status ${resp.status}`);
        return;
      }
      const proposed = data as AssistantProposedCommand;
      setProposedCmd(proposed);

      // Simulate schedule preview for shift/update mutations so user sees exact date impact
      if (proposed.mutations.length > 0) {
        let working = activeTasks.map((t) => ({ ...t, dependencies: [...t.dependencies] }));
        for (const m of proposed.mutations) {
          if (m.type === 'shift_task' && m.taskId && typeof m.deltaDays === 'number') {
            const sim = simulateWhatIf(project, working, {
              type: 'shift_task',
              taskId: m.taskId,
              deltaDays: m.deltaDays,
            });
            working = sim.simulatedTasks;
          } else if (m.type === 'update_task' && m.taskId) {
            working = working.map((t) => {
              if (t.id !== m.taskId) return t;
              const nextDur = m.durationDays ?? t.durationDays;
              const nextEnd =
                m.durationDays && !t.isMilestone
                  ? addWorkingDays(t.startDate, Math.max(0, nextDur - 1), calendar)
                  : t.endDate;
              return {
                ...t,
                durationDays: nextDur,
                endDate: nextEnd,
                progress: m.progress ?? t.progress,
                status: m.status ?? t.status,
                assigneeName: m.assigneeName ?? t.assigneeName,
              };
            });
            const casc = propagateScheduleChanges(working, m.taskId, calendar);
            working = casc.updatedTasks;
          }
        }
        setCmdPreviewTasks(working);
      }
    } catch (err) {
      setCmdError(err instanceof Error ? err.message : 'Unable to reach Assistant API.');
    } finally {
      setCmdLoading(false);
    }
  };

  const handleApproveCommand = async () => {
    if (!proposedCmd) return;
    if (
      cmdPreviewTasks &&
      proposedCmd.mutations.some((m) => m.type === 'shift_task' || m.type === 'update_task')
    ) {
      await applyProjectTasksBatch(project.id, cmdPreviewTasks, `Assistant: ${proposedCmd.intent}`);
    }
    for (const m of proposedCmd.mutations) {
      if (m.type === 'add_task' && m.taskName) {
        const pred = m.predecessorId ? taskById.get(m.predecessorId) : undefined;
        const start = pred ? addWorkingDays(pred.endDate, 1, calendar) : project.startDate;
        const dur = m.isMilestone ? 0 : Math.max(1, m.durationDays || 5);
        const end = m.isMilestone ? start : addWorkingDays(start, dur - 1, calendar);
        await createTask(project.id, {
          parentId: m.parentId || '',
          wbsCode: String(activeTasks.length + 1),
          orderIndex: activeTasks.length,
          level: m.parentId ? 'activity' : 'phase',
          name: m.taskName,
          description: 'Added via Intelligent Project Assistant',
          schedulingMode: 'auto',
          startDate: start,
          endDate: end,
          baselineStartDate: start,
          baselineEndDate: end,
          durationDays: dur,
          assigneeName: m.assigneeName || project.ownerName,
          status: 'not_started',
          priority: 'medium',
          progress: 0,
          isMilestone: Boolean(m.isMilestone),
          dependencies: pred ? [{ predecessorId: pred.id, type: 'FS', lagDays: 0 }] : [],
          estimatedHours: dur * calendar.hoursPerDay,
          actualHours: 0,
          checklist: [],
          comments: [],
          attachments: [],
        });
      } else if (m.type === 'add_dependency' && m.taskId && m.predecessorId) {
        await addDependency(
          project.id,
          m.taskId,
          { predecessorId: m.predecessorId, type: m.depType || 'FS', lagDays: m.lagDays || 0 },
          true
        );
      }
    }
    setProposedCmd(null);
    setCmdPreviewTasks(null);
    setCmdInput('');
    pushToast('Assistant action applied', 'Schedule updated with full Undo support.', 'accent');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[1px]">
      <div className="w-full max-w-xl bg-[var(--bg-surface)] h-full border-l border-[var(--border-subtle)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Intelligent Project Assistant
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {project.name} · Grounded in live CPM engine · Every change requires your approval
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-4 text-xs font-medium overflow-x-auto">
          {(
            [
              { id: 'audit', label: `Audit (${diagnostics.length})` },
              { id: 'whatif', label: 'What-If Simulator' },
              { id: 'recovery', label: `Recovery (${recoverySuggestions.length})` },
              { id: 'command', label: 'NL Command' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`py-3 border-b-2 whitespace-nowrap ${
                tab === t.id
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {tab === 'audit' && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                Deterministic schedule audit across delays, blocked dependencies, constraints,
                deadlines, open-ended tasks, and resource over-allocations.
              </p>
              {diagnostics.length === 0 ? (
                <div className="p-6 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-center space-y-1">
                  <CheckCircle2 className="w-5 h-5 text-[var(--accent-primary)] mx-auto" />
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    No scheduling risks detected
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    All active tasks are assigned, linked, and within baseline tolerances.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)]">
                  {diagnostics.map((d) => {
                    const linkedTask = d.taskId ? taskById.get(d.taskId) : undefined;
                    return (
                      <div
                        key={d.id}
                        className="p-3.5 hover:bg-[var(--bg-surface-hover)] flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-mono text-[10px] uppercase ${
                                d.severity === 'high'
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : d.severity === 'medium'
                                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                                    : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              [{d.severity}]
                            </span>
                            <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {d.title}
                            </p>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {d.explanation}
                          </p>
                        </div>
                        {linkedTask && (
                          <button
                            type="button"
                            onClick={() => onSelectTask(linkedTask)}
                            className="text-xs font-medium text-[var(--accent-primary)] hover:underline shrink-0"
                          >
                            Inspect
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'whatif' && (
            <div className="space-y-5">
              <form
                onSubmit={handleRunSimulation}
                className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3 text-xs"
              >
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <FlaskConical className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span>Simulate Schedule Change (Non-Destructive)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">Scenario Type</label>
                    <select
                      value={simType}
                      onChange={(e) => setSimType(e.target.value as typeof simType)}
                      className="w-full px-2.5 py-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    >
                      <option value="shift_task">Delay / Advance Task</option>
                      <option value="change_duration">Change Task Duration</option>
                      <option value="parallelize">Parallelize with Predecessor (FS → SS)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">
                      Target Activity
                    </label>
                    <select
                      value={simTaskId || activeTasks[0]?.id || ''}
                      onChange={(e) => setSimTaskId(e.target.value)}
                      className="w-full px-2.5 py-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    >
                      {activeTasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.wbsCode} · {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {simType === 'shift_task' && (
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">
                      Shift by Working Days (+delay / -earlier)
                    </label>
                    <input
                      type="number"
                      value={simDeltaDays}
                      onChange={(e) => setSimDeltaDays(Number(e.target.value))}
                      className="w-32 px-2.5 py-1.5 font-mono border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    />
                  </div>
                )}

                {simType === 'change_duration' && (
                  <div>
                    <label className="block text-[var(--text-secondary)] mb-1">
                      Simulated Working Duration (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={simNewDur}
                      onChange={(e) => setSimNewDur(Number(e.target.value))}
                      className="w-32 px-2.5 py-1.5 font-mono border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    />
                  </div>
                )}

                <button type="submit" className="tactile-btn-primary px-4 py-2 text-xs">
                  Run What-If Simulation
                </button>
              </form>

              {simResult && (
                <div className="border border-[var(--accent-primary)] bg-[var(--bg-surface)] p-4 space-y-4 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        {simResult.summary}
                      </p>
                      <p className="font-mono text-[var(--text-secondary)] mt-1">
                        Project Finish: {simResult.originalEndDate} →{' '}
                        <span
                          className={
                            simResult.finishDeltaDays > 0
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : simResult.finishDeltaDays < 0
                                ? 'text-[var(--accent-primary)] font-semibold'
                                : 'text-[var(--text-primary)]'
                          }
                        >
                          {simResult.simulatedEndDate} (
                          {simResult.finishDeltaDays > 0
                            ? `+${simResult.finishDeltaDays}d slip`
                            : simResult.finishDeltaDays < 0
                              ? `${simResult.finishDeltaDays}d saved`
                              : 'No finish impact'}
                          )
                        </span>
                      </p>
                    </div>
                  </div>

                  {simResult.affectedTasks.length > 0 && (
                    <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1.5 max-h-48 overflow-y-auto">
                      <p className="font-medium text-[var(--text-secondary)]">
                        Impacted Activities ({simResult.affectedTasks.length})
                      </p>
                      {simResult.affectedTasks.map((at) => (
                        <div
                          key={at.taskId}
                          className="flex items-center justify-between font-mono text-[11px]"
                        >
                          <span className="truncate font-sans text-[var(--text-primary)] pr-2">
                            {at.wbsCode} {at.taskName}
                          </span>
                          <span className="shrink-0 text-[var(--text-secondary)]">
                            {at.oldEnd} →{' '}
                            <strong className="text-[var(--text-primary)]">{at.newEnd}</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => setSimResult(null)}
                      className="px-3 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplySimulation(simResult)}
                      className="tactile-btn-primary px-4 py-1.5"
                    >
                      Approve &amp; Apply to Schedule
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'recovery' && (
            <div className="space-y-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Data-driven schedule recovery options computed directly by the CPM engine
                (fast-tracking sequential critical links and compressing bottleneck durations).
              </p>
              {recoverySuggestions.length === 0 ? (
                <div className="p-6 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-secondary)] text-center">
                  No automatic compression options available right now. Try simulating a custom
                  change in the What-If tab.
                </div>
              ) : (
                <div className="space-y-3">
                  {recoverySuggestions.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                          <Wrench className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                          <span>{rec.title}</span>
                        </div>
                        <span className="font-mono text-[var(--accent-primary)] font-semibold shrink-0">
                          Saves {rec.daysSaved}d
                        </span>
                      </div>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {rec.rationale}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {rec.simulation.originalEndDate} → {rec.simulation.simulatedEndDate}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleApplySimulation(rec.simulation)}
                          className="tactile-btn-primary px-3.5 py-1.5"
                        >
                          Approve &amp; Apply
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'command' && (
            <div className="space-y-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Ask a scheduling question or request an adjustment in plain English. Every proposed
                mutation shows a preview before anything is changed.
              </p>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Which tasks are blocking the final milestone?',
                  'Delay the first active task by 3 days',
                  'Add a 2-day Executive Sign-Off milestone at the end',
                ].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setCmdInput(ex)}
                    className="px-2.5 py-1 text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {ex}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendCommand} className="flex gap-2">
                <input
                  type="text"
                  value={cmdInput}
                  onChange={(e) => setCmdInput(e.target.value)}
                  placeholder='e.g. "Move BPOM Registration back 5 days"'
                  className="tactile-well flex-1 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={cmdLoading || !cmdInput.trim()}
                  className="tactile-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{cmdLoading ? 'Analyzing…' : 'Analyze'}</span>
                </button>
              </form>

              {cmdError && (
                <div className="p-3.5 bg-red-500/10 border border-[#FECACA] text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cmdError}</span>
                </div>
              )}

              {proposedCmd && (
                <div className="border border-[var(--accent-primary)] bg-[var(--bg-surface-subtle)] p-4 space-y-3 text-xs">
                  <p className="font-semibold text-[var(--text-primary)]">
                    {proposedCmd.plainLanguageExplanation}
                  </p>

                  {proposedCmd.filterResponseTaskIds &&
                    proposedCmd.filterResponseTaskIds.length > 0 && (
                      <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {proposedCmd.filterResponseTaskIds.map((id) => {
                          const t = taskById.get(id);
                          if (!t) return null;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onSelectTask(t)}
                              className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between"
                            >
                              <span className="font-medium text-[var(--text-primary)]">
                                <span className="font-mono text-[var(--text-secondary)] mr-2">
                                  {t.wbsCode}
                                </span>
                                {t.name}
                              </span>
                              <span className="font-mono text-[var(--text-secondary)]">
                                {t.endDate}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {proposedCmd.mutations.length > 0 && (
                    <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Proposed Changes ({proposedCmd.mutations.length})
                      </p>
                      {proposedCmd.mutations.map((m, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-2 font-mono text-[11px]"
                        >
                          <ArrowRight className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                          <span>
                            {m.type}:{' '}
                            {m.taskName ||
                              taskById.get(m.taskId || '')?.name ||
                              m.taskId ||
                              'Project'}
                            {typeof m.deltaDays === 'number'
                              ? ` (${m.deltaDays > 0 ? `+${m.deltaDays}` : m.deltaDays}d)`
                              : ''}
                            {typeof m.durationDays === 'number' ? ` (${m.durationDays}d)` : ''}
                          </span>
                        </div>
                      ))}

                      <div className="flex justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setProposedCmd(null);
                            setCmdPreviewTasks(null);
                          }}
                          className="px-3 py-1.5 text-[var(--text-secondary)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleApproveCommand}
                          className="tactile-btn-primary px-4 py-1.5"
                        >
                          Approve &amp; Apply
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
