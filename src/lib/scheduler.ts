import type {
  BaselineSnapshot,
  ConstraintType,
  DependencyLink,
  DependencyType,
  LevelingSuggestion,
  ProgressRollupMode,
  Project,
  ProjectCalendar,
  ProjectHealthMetrics,
  ProjectResource,
  RecoverySuggestion,
  ResourceAssignment,
  ResourceDayAllocation,
  ResourceWorkloadSummary,
  ScheduleDiagnostic,
  ScheduledTaskAnalysis,
  Task,
  TaskLevel,
  WhatIfAction,
  WhatIfSimulationResult,
} from '../types/project.ts';

const MS_PER_DAY = 86_400_000;

export const DEFAULT_PROJECT_CALENDAR: ProjectCalendar = {
  id: 'cal_standard',
  name: 'Standard (Mon–Fri, 8h/day)',
  workingDays: [1, 2, 3, 4, 5],
  hoursPerDay: 8,
  holidays: [],
};

export function getProjectCalendar(project?: Project | null): ProjectCalendar {
  if (!project?.calendar) return DEFAULT_PROJECT_CALENDAR;
  return {
    id: project.calendar.id || 'cal_standard',
    name: project.calendar.name || 'Standard',
    workingDays:
      Array.isArray(project.calendar.workingDays) && project.calendar.workingDays.length > 0
        ? project.calendar.workingDays
        : [1, 2, 3, 4, 5],
    hoursPerDay: project.calendar.hoursPerDay > 0 ? project.calendar.hoursPerDay : 8,
    holidays: Array.isArray(project.calendar.holidays) ? project.calendar.holidays : [],
  };
}

export function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = (dateStr || '2026-01-01').split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function diffDays(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso).getTime();
  const e = parseIsoDate(endIso).getTime();
  return Math.round((e - s) / MS_PER_DAY);
}

export function addDays(dateIso: string, days: number): string {
  const dt = parseIsoDate(dateIso);
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return formatIsoDate(dt);
}

// === V2 Calendar-Aware Working Day Arithmetic ===

export function isWorkingDay(
  dateIso: string,
  calendar: ProjectCalendar = DEFAULT_PROJECT_CALENDAR
): boolean {
  const exc = calendar.holidays.find((h) => h.date === dateIso);
  if (exc) {
    return Boolean(exc.isWorkingOverride);
  }
  const dow = parseIsoDate(dateIso).getUTCDay();
  return calendar.workingDays.includes(dow);
}

export function snapToWorkingDay(
  dateIso: string,
  direction: 'forward' | 'backward' = 'forward',
  calendar: ProjectCalendar = DEFAULT_PROJECT_CALENDAR
): string {
  let cursor = dateIso;
  const step = direction === 'forward' ? 1 : -1;
  for (let i = 0; i < 30; i++) {
    if (isWorkingDay(cursor, calendar)) return cursor;
    cursor = addDays(cursor, step);
  }
  return dateIso;
}

/**
 * Adds working days (positive or negative).
 * Note: For task duration of N working days starting on startIso, end = addWorkingDays(startIso, N - 1).
 */
export function addWorkingDays(
  dateIso: string,
  workingDaysDelta: number,
  calendar: ProjectCalendar = DEFAULT_PROJECT_CALENDAR
): string {
  const delta = Math.round(workingDaysDelta);
  if (delta === 0) return snapToWorkingDay(dateIso, 'forward', calendar);
  const step = delta > 0 ? 1 : -1;
  let remaining = Math.abs(delta);
  let cursor = dateIso;
  let guard = 0;
  while (remaining > 0 && guard < 4000) {
    guard++;
    cursor = addDays(cursor, step);
    if (isWorkingDay(cursor, calendar)) {
      remaining--;
    }
  }
  return cursor;
}

/**
 * Counts working days inclusively between startIso and endIso (like MS Project working duration).
 */
export function countWorkingDaysInclusive(
  startIso: string,
  endIso: string,
  calendar: ProjectCalendar = DEFAULT_PROJECT_CALENDAR
): number {
  if (endIso < startIso) return 0;
  const totalCalendar = diffDays(startIso, endIso);
  if (totalCalendar > 3650) return Math.round((totalCalendar * calendar.workingDays.length) / 7);
  let count = 0;
  for (let i = 0; i <= totalCalendar; i++) {
    if (isWorkingDay(addDays(startIso, i), calendar)) {
      count++;
    }
  }
  return Math.max(1, count);
}

export function computeDurationDays(
  startIso: string,
  endIso: string,
  isMilestone: boolean,
  calendar?: ProjectCalendar,
  isElapsed = false
): number {
  if (isMilestone) return 0;
  if (isElapsed || !calendar) {
    return Math.max(1, diffDays(startIso, endIso) + 1);
  }
  return countWorkingDaysInclusive(startIso, endIso, calendar);
}

export const LEVEL_DEPTH: Record<TaskLevel, number> = {
  phase: 0,
  activity: 1,
  subactivity: 2,
  subtask: 3,
};

export function depthToTaskLevel(depth: number): TaskLevel {
  if (depth <= 0) return 'phase';
  if (depth === 1) return 'activity';
  if (depth === 2) return 'subactivity';
  return 'subtask';
}

export function nextChildLevel(level: TaskLevel): TaskLevel {
  if (level === 'phase') return 'activity';
  if (level === 'activity') return 'subactivity';
  return 'subtask';
}

/**
 * Circular Dependency Detection using DFS.
 */
export function validateNewDependency(
  tasks: Task[],
  successorId: string,
  predecessorId: string
): { valid: boolean; reason?: string } {
  if (successorId === predecessorId) {
    return { valid: false, reason: 'An activity cannot depend on itself.' };
  }

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const succTask = byId.get(successorId);
  const predTask = byId.get(predecessorId);

  if (!succTask || !predTask) {
    return { valid: false, reason: 'Selected activity could not be found in this project.' };
  }

  const visited = new Set<string>();
  const path: string[] = [];

  function dfs(currentId: string): boolean {
    if (currentId === successorId) return true;
    if (visited.has(currentId)) return false;
    visited.add(currentId);
    const task = byId.get(currentId);
    if (!task) return false;
    path.push(task.name);
    for (const dep of task.dependencies) {
      if (dfs(dep.predecessorId)) return true;
    }
    path.pop();
    return false;
  }

  if (dfs(predecessorId)) {
    const chain = [succTask.name, ...path, succTask.name].join(' → ');
    return {
      valid: false,
      reason: `This dependency would create a circular schedule loop (${chain}). Remove one link in the chain first.`,
    };
  }

  return { valid: true };
}

/**
 * Computes earliest constrained window for a successor given a dependency link + project calendar.
 */
export function computeConstrainedWindow(
  predStartIso: string,
  predEndIso: string,
  succDurationDays: number,
  succIsMilestone: boolean,
  link: DependencyLink,
  calendar: ProjectCalendar = DEFAULT_PROJECT_CALENDAR,
  succIsElapsed = false
): { startDate: string; endDate: string } {
  const dur = succIsMilestone ? 0 : Math.max(1, succDurationDays);
  const lag = link.lagDays || 0;
  const useElapsedLag = link.lagUnit === 'elapsed_days';

  const shiftLag = (base: string, delta: number) =>
    useElapsedLag ? addDays(base, delta) : addWorkingDays(base, delta, calendar);

  const shiftDur = (base: string, delta: number) =>
    succIsElapsed ? addDays(base, delta) : addWorkingDays(base, delta, calendar);

  switch (link.type) {
    case 'FS': {
      // Standard FS: successor starts next working day after predecessor finishes + lag
      const baseStart = succIsMilestone
        ? shiftLag(predEndIso, lag)
        : shiftLag(addWorkingDays(predEndIso, 1, calendar), lag);
      const start = succIsElapsed ? baseStart : snapToWorkingDay(baseStart, 'forward', calendar);
      const end = succIsMilestone ? start : shiftDur(start, dur - 1);
      return { startDate: start, endDate: end };
    }
    case 'SS': {
      const baseStart = shiftLag(predStartIso, lag);
      const start = succIsElapsed ? baseStart : snapToWorkingDay(baseStart, 'forward', calendar);
      const end = succIsMilestone ? start : shiftDur(start, dur - 1);
      return { startDate: start, endDate: end };
    }
    case 'FF': {
      const baseEnd = shiftLag(predEndIso, lag);
      const end = succIsElapsed ? baseEnd : snapToWorkingDay(baseEnd, 'backward', calendar);
      const start = succIsMilestone ? end : shiftDur(end, -(dur - 1));
      return { startDate: start, endDate: end };
    }
    case 'SF': {
      const baseEnd = shiftLag(predStartIso, lag);
      const end = succIsElapsed ? baseEnd : snapToWorkingDay(baseEnd, 'backward', calendar);
      const start = succIsMilestone ? end : shiftDur(end, -(dur - 1));
      return { startDate: start, endDate: end };
    }
  }
}

/**
 * Applies task-level scheduling constraints (MSO, MFO, SNET, SNLT, FNET, FNLT) cleanly.
 */
function applyConstraint(
  startDate: string,
  endDate: string,
  durationDays: number,
  isMilestone: boolean,
  constraintType: ConstraintType | undefined,
  constraintDate: string | undefined,
  calendar: ProjectCalendar
): { startDate: string; endDate: string; warning?: string } {
  if (
    !constraintType ||
    constraintType === 'ASAP' ||
    constraintType === 'ALAP' ||
    !constraintDate
  ) {
    return { startDate, endDate };
  }
  const dur = isMilestone ? 0 : Math.max(1, durationDays);

  switch (constraintType) {
    case 'MSO': {
      const s = constraintDate;
      const e = isMilestone ? s : addWorkingDays(s, dur - 1, calendar);
      const warning =
        startDate > s
          ? `Must Start On (${s}) conflicts with upstream predecessor finish (${startDate}).`
          : undefined;
      return { startDate: s, endDate: e, warning };
    }
    case 'MFO': {
      const e = constraintDate;
      const s = isMilestone ? e : addWorkingDays(e, -(dur - 1), calendar);
      const warning =
        startDate > s
          ? `Must Finish On (${e}) conflicts with upstream predecessor dates.`
          : undefined;
      return { startDate: s, endDate: e, warning };
    }
    case 'SNET': {
      if (startDate < constraintDate) {
        const s = snapToWorkingDay(constraintDate, 'forward', calendar);
        const e = isMilestone ? s : addWorkingDays(s, dur - 1, calendar);
        return { startDate: s, endDate: e };
      }
      return { startDate, endDate };
    }
    case 'SNLT': {
      const warning =
        startDate > constraintDate
          ? `Start (${startDate}) violates Start No Later Than (${constraintDate}).`
          : undefined;
      return { startDate, endDate, warning };
    }
    case 'FNET': {
      if (endDate < constraintDate) {
        const e = snapToWorkingDay(constraintDate, 'forward', calendar);
        const s = isMilestone ? e : addWorkingDays(e, -(dur - 1), calendar);
        return { startDate: s, endDate: e };
      }
      return { startDate, endDate };
    }
    case 'FNLT': {
      const warning =
        endDate > constraintDate
          ? `Finish (${endDate}) violates Finish No Later Than (${constraintDate}).`
          : undefined;
      return { startDate, endDate, warning };
    }
  }
}

export interface CascadeImpact {
  updatedTasks: Task[];
  affectedTaskIds: string[];
  previousProjectEnd: string;
  newProjectEnd: string;
  projectEndSlippedDays: number;
}

/**
 * Propagates schedule changes forward through FS / SS / FF / SF dependencies.
 * Respects `schedulingMode === 'manual'` (never silently overwrites manual dates) and project calendars.
 */
export function propagateScheduleChanges(
  allTasks: Task[],
  changedTaskId: string,
  calendar: ProjectCalendar = DEFAULT_PROJECT_CALENDAR
): CascadeImpact {
  const activeTasks = allTasks.filter((t) => t.status !== 'archived');
  const prevEnd = activeTasks.reduce(
    (max, t) => (t.endDate > max ? t.endDate : max),
    activeTasks[0]?.endDate || todayIsoDate()
  );

  const taskMap = new Map<string, Task>(
    allTasks.map((t) => [t.id, { ...t, dependencies: [...t.dependencies] }])
  );

  const successors = new Map<string, string[]>();
  for (const t of taskMap.values()) {
    for (const dep of t.dependencies) {
      const list = successors.get(dep.predecessorId) || [];
      if (!list.includes(t.id)) list.push(t.id);
      successors.set(dep.predecessorId, list);
    }
  }

  const queue: string[] = [changedTaskId];
  const affected = new Set<string>();
  let safetyCounter = 0;

  while (queue.length > 0 && safetyCounter < 800) {
    safetyCounter++;
    const currentId = queue.shift()!;
    const succIds = successors.get(currentId) || [];

    for (const succId of succIds) {
      const succ = taskMap.get(succId);
      if (!succ || succ.status === 'archived') continue;
      // Respect Manual Scheduling Mode — never overwrite manually pinned tasks
      if (succ.schedulingMode === 'manual') continue;

      let requiredStart = succ.startDate;
      let requiredEnd = succ.endDate;
      let constrained = false;
      const succIsElapsed = succ.durationUnit === 'elapsed_days';

      for (const link of succ.dependencies) {
        const pred = taskMap.get(link.predecessorId);
        if (!pred) continue;
        const win = computeConstrainedWindow(
          pred.startDate,
          pred.endDate,
          succ.durationDays,
          succ.isMilestone,
          link,
          calendar,
          succIsElapsed
        );
        if (!constrained || win.startDate > requiredStart) {
          if (win.startDate > succ.startDate || link.predecessorId === currentId) {
            requiredStart = win.startDate;
            requiredEnd = win.endDate;
            constrained = true;
          }
        }
      }

      if (constrained) {
        const afterConstraint = applyConstraint(
          requiredStart,
          requiredEnd,
          succ.durationDays,
          succ.isMilestone,
          succ.constraintType,
          succ.constraintDate,
          calendar
        );
        requiredStart = afterConstraint.startDate;
        requiredEnd = afterConstraint.endDate;
      }

      if (constrained && (requiredStart !== succ.startDate || requiredEnd !== succ.endDate)) {
        succ.startDate = requiredStart;
        succ.endDate = requiredEnd;
        succ.durationDays = computeDurationDays(
          requiredStart,
          requiredEnd,
          succ.isMilestone,
          calendar,
          succIsElapsed
        );
        affected.add(succ.id);
        queue.push(succ.id);
      }
    }
  }

  const updatedTasks = Array.from(taskMap.values());
  const newEnd = updatedTasks
    .filter((t) => t.status !== 'archived')
    .reduce((max, t) => (t.endDate > max ? t.endDate : max), prevEnd);

  return {
    updatedTasks,
    affectedTaskIds: Array.from(affected),
    previousProjectEnd: prevEnd,
    newProjectEnd: newEnd,
    projectEndSlippedDays: diffDays(prevEnd, newEnd),
  };
}

/**
 * Full Calendar-Aware Critical Path Method (CPM), Total/Free Slack, Constraints,
 * Deadlines, Baseline comparison, Parent Rollup, and Health Metrics.
 */
export function analyzeProjectSchedule(
  project: Project,
  tasks: Task[],
  rollupModeOverride?: ProgressRollupMode
): {
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  health: ProjectHealthMetrics;
} {
  const calendar = getProjectCalendar(project);
  const activeTasks = tasks.filter((t) => t.status !== 'archived');
  const today = project.statusDate || todayIsoDate();
  const byId = new Map(activeTasks.map((t) => [t.id, t]));
  const childrenMap = new Map<string, Task[]>();

  for (const t of activeTasks) {
    if (t.parentId && byId.has(t.parentId)) {
      const list = childrenMap.get(t.parentId) || [];
      list.push(t);
      childrenMap.set(t.parentId, list);
    }
  }

  // Active baseline lookup (if a named baseline snapshot is selected, use its task records)
  const activeBaseline: BaselineSnapshot | undefined =
    project.baselines?.find((b) => b.id === project.activeBaselineId) || project.baselines?.[0];
  const baselineByTaskId = new Map((activeBaseline?.tasks || []).map((bt) => [bt.taskId, bt]));

  const rollupMode = rollupModeOverride || project.progressRollupMode || 'weighted';
  const progressCache = new Map<string, number>();
  const spanCache = new Map<string, { start: string; end: string }>();

  function getEffectiveSpan(
    taskId: string,
    visited = new Set<string>()
  ): { start: string; end: string } {
    if (spanCache.has(taskId)) return spanCache.get(taskId)!;
    const t = byId.get(taskId)!;
    const kids = childrenMap.get(taskId) || [];
    if (kids.length === 0 || visited.has(taskId)) {
      const span = { start: t.startDate, end: t.endDate };
      spanCache.set(taskId, span);
      return span;
    }
    visited.add(taskId);
    let minStart = kids[0].startDate;
    let maxEnd = kids[0].endDate;
    for (const k of kids) {
      const kSpan = getEffectiveSpan(k.id, visited);
      if (kSpan.start < minStart) minStart = kSpan.start;
      if (kSpan.end > maxEnd) maxEnd = kSpan.end;
    }
    const span = { start: minStart, end: maxEnd };
    spanCache.set(taskId, span);
    return span;
  }

  function getEffectiveProgress(taskId: string, visited = new Set<string>()): number {
    if (progressCache.has(taskId)) return progressCache.get(taskId)!;
    const t = byId.get(taskId)!;
    const kids = childrenMap.get(taskId) || [];
    if (kids.length === 0 || rollupMode === 'manual' || visited.has(taskId)) {
      progressCache.set(taskId, t.progress);
      return t.progress;
    }
    visited.add(taskId);
    if (rollupMode === 'average') {
      const avg =
        kids.reduce((sum, k) => sum + getEffectiveProgress(k.id, visited), 0) / kids.length;
      const rounded = Math.round(avg);
      progressCache.set(taskId, rounded);
      return rounded;
    }
    let totalWeight = 0;
    let weightedSum = 0;
    for (const k of kids) {
      const weight = Math.max(1, k.durationDays || k.estimatedHours || 1);
      totalWeight += weight;
      weightedSum += getEffectiveProgress(k.id, visited) * weight;
    }
    const val = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : t.progress;
    progressCache.set(taskId, val);
    return val;
  }

  const anchorStart = activeTasks.reduce(
    (min, t) => (t.startDate < min ? t.startDate : min),
    project.startDate || today
  );

  // Convert date to working-day index from anchorStart for calendar-aware CPM
  const workingDayIndex = (dateIso: string): number => {
    if (dateIso <= anchorStart) return 0;
    return Math.max(0, countWorkingDaysInclusive(anchorStart, dateIso, calendar) - 1);
  };

  const successors = new Map<string, { id: string; link: DependencyLink }[]>();
  const inDegree = new Map<string, number>();

  for (const t of activeTasks) {
    inDegree.set(t.id, 0);
    successors.set(t.id, []);
  }

  for (const t of activeTasks) {
    for (const link of t.dependencies) {
      if (byId.has(link.predecessorId)) {
        successors.get(link.predecessorId)!.push({ id: t.id, link });
        inDegree.set(t.id, (inDegree.get(t.id) || 0) + 1);
      }
    }
  }

  const topo: string[] = [];
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  while (queue.length > 0) {
    const id = queue.shift()!;
    topo.push(id);
    for (const s of successors.get(id) || []) {
      const nextDeg = (inDegree.get(s.id) || 1) - 1;
      inDegree.set(s.id, nextDeg);
      if (nextDeg === 0) queue.push(s.id);
    }
  }
  for (const t of activeTasks) {
    if (!topo.includes(t.id)) topo.push(t.id);
  }

  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  const durMap = new Map<string, number>();

  for (const id of topo) {
    const t = byId.get(id)!;
    const span = getEffectiveSpan(id);
    const d = t.isMilestone
      ? 0
      : Math.max(1, countWorkingDaysInclusive(span.start, span.end, calendar));
    durMap.set(id, d);

    let earlyStart = workingDayIndex(span.start);
    for (const link of t.dependencies) {
      if (!byId.has(link.predecessorId)) continue;
      const pEs = es.get(link.predecessorId) ?? 0;
      const pEf = ef.get(link.predecessorId) ?? 0;
      const lag = link.lagDays || 0;
      let candidateEs = earlyStart;
      if (link.type === 'FS') candidateEs = pEf + lag;
      else if (link.type === 'SS') candidateEs = pEs + lag;
      else if (link.type === 'FF') candidateEs = pEf + lag - d;
      else if (link.type === 'SF') candidateEs = pEs + lag - d;
      if (candidateEs > earlyStart) earlyStart = candidateEs;
    }
    // Respect SNET/MSO constraint in forward pass
    if (t.constraintDate && (t.constraintType === 'SNET' || t.constraintType === 'MSO')) {
      const cIdx = workingDayIndex(t.constraintDate);
      if (cIdx > earlyStart) earlyStart = cIdx;
    }
    es.set(id, earlyStart);
    ef.set(id, earlyStart + d);
  }

  const maxTaskEf = activeTasks.length > 0 ? Math.max(...Array.from(ef.values())) : 0;
  const projectFinishDay = Math.max(1, maxTaskEf);

  const ls = new Map<string, number>();
  const lf = new Map<string, number>();

  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i];
    const t = byId.get(id)!;
    const d = durMap.get(id) ?? 1;
    let lateFinish = projectFinishDay;

    // Respect FNLT / MFO / deadline constraints in backward pass
    if (t.constraintDate && (t.constraintType === 'FNLT' || t.constraintType === 'MFO')) {
      const cIdx = workingDayIndex(t.constraintDate) + (t.isMilestone ? 0 : 1);
      if (cIdx < lateFinish) lateFinish = cIdx;
    }
    if (t.deadline) {
      const dIdx = workingDayIndex(t.deadline) + (t.isMilestone ? 0 : 1);
      if (dIdx < lateFinish) lateFinish = dIdx;
    }

    const succs = successors.get(id) || [];
    for (const { id: sId, link } of succs) {
      const sLs = ls.get(sId) ?? projectFinishDay;
      const sLf = lf.get(sId) ?? projectFinishDay;
      const lag = link.lagDays || 0;
      let candidateLf = lateFinish;
      if (link.type === 'FS') candidateLf = sLs - lag;
      else if (link.type === 'SS') candidateLf = sLs - lag + d;
      else if (link.type === 'FF') candidateLf = sLf - lag;
      else if (link.type === 'SF') candidateLf = sLf - lag + d;
      if (candidateLf < lateFinish) lateFinish = candidateLf;
    }
    lf.set(id, lateFinish);
    ls.set(id, lateFinish - d);
  }

  const analysisMap = new Map<string, ScheduledTaskAnalysis>();
  let completedCount = 0;
  let inProgressCount = 0;
  let blockedCount = 0;
  let delayedCount = 0;
  let criticalCount = 0;
  let nearCriticalCount = 0;
  let constraintWarnings = 0;
  let deadlineViolations = 0;
  let estimatedHoursTotal = 0;
  let actualHoursTotal = 0;

  for (const t of activeTasks) {
    const kids = childrenMap.get(t.id) || [];
    const isSummary = kids.length > 0;
    const span = getEffectiveSpan(t.id);
    const effProg = getEffectiveProgress(t.id);

    const blockedByIds: string[] = [];
    for (const link of t.dependencies) {
      const pred = byId.get(link.predecessorId);
      if (!pred) continue;
      if (link.type === 'FS' && pred.status !== 'completed' && pred.progress < 100) {
        blockedByIds.push(pred.id);
      } else if (link.type === 'SS' && pred.status === 'not_started') {
        blockedByIds.push(pred.id);
      }
    }

    const blockingIds = (successors.get(t.id) || []).map((s) => s.id);
    const isBlocked =
      t.status === 'blocked' || (blockedByIds.length > 0 && t.status !== 'completed');
    const canStart = !isBlocked && t.status === 'not_started';

    const baseRecord = baselineByTaskId.get(t.id);
    const baseEnd = baseRecord?.endDate || t.baselineEndDate || span.end;
    const baselineVarianceDays = diffDays(baseEnd, span.end);
    const isOverdue = span.end < today && t.status !== 'completed' && effProg < 100;
    const isDelayed = isOverdue || (baselineVarianceDays > 0 && t.status !== 'completed');

    const taskEs = es.get(t.id) ?? 0;
    const taskEf = ef.get(t.id) ?? 0;
    const taskLs = ls.get(t.id) ?? 0;
    const taskLf = lf.get(t.id) ?? 0;
    const totalSlack = taskLs - taskEs;

    // Free slack = min over successors of (succ_ES - task_EF - lag)
    const succs = successors.get(t.id) || [];
    let freeSlack = Math.max(0, totalSlack);
    if (succs.length > 0) {
      let minGap = Infinity;
      for (const { id: sId, link } of succs) {
        const sEs = es.get(sId) ?? taskEf;
        const sEf = ef.get(sId) ?? taskEf;
        const lag = link.lagDays || 0;
        let gap = sEs - taskEf - lag;
        if (link.type === 'SS') gap = sEs - taskEs - lag;
        else if (link.type === 'FF') gap = sEf - taskEf - lag;
        else if (link.type === 'SF') gap = sEf - taskEs - lag;
        if (gap < minGap) minGap = gap;
      }
      if (Number.isFinite(minGap)) {
        freeSlack = Math.max(0, Math.min(freeSlack, minGap));
      }
    }

    const isCritical =
      !isSummary && activeTasks.length > 0 && totalSlack <= 0 && t.status !== 'completed';
    const isNearCritical =
      !isSummary && !isCritical && totalSlack > 0 && totalSlack <= 2 && t.status !== 'completed';
    const impactsProjectEnd = isCritical || taskEf >= maxTaskEf;

    // Constraint & Deadline validation
    let constraintWarning: string | undefined;
    if (t.constraintType && t.constraintDate) {
      const check = applyConstraint(
        span.start,
        span.end,
        t.durationDays,
        t.isMilestone,
        t.constraintType,
        t.constraintDate,
        calendar
      );
      constraintWarning = check.warning;
    }
    const deadlineVarianceDays = t.deadline ? diffDays(t.deadline, span.end) : undefined;
    const deadlineViolated = Boolean(
      t.deadline && span.end > t.deadline && t.status !== 'completed'
    );

    if (!isSummary) {
      if (t.status === 'completed' || effProg === 100) completedCount++;
      else if (t.status === 'in_progress' || t.status === 'in_review') inProgressCount++;
      if (isBlocked) blockedCount++;
      if (isDelayed) delayedCount++;
      if (isCritical) criticalCount++;
      if (isNearCritical) nearCriticalCount++;
      if (constraintWarning) constraintWarnings++;
      if (deadlineViolated) deadlineViolations++;
      estimatedHoursTotal += t.estimatedHours || 0;
      actualHoursTotal += t.actualHours || 0;
    }

    analysisMap.set(t.id, {
      taskId: t.id,
      effectiveProgress: effProg,
      effectiveStartDate: span.start,
      effectiveEndDate: span.end,
      isSummary,
      childCount: kids.length,
      earlyStartDay: taskEs,
      earlyFinishDay: taskEf,
      lateStartDay: taskLs,
      lateFinishDay: taskLf,
      floatDays: totalSlack,
      freeSlackDays: freeSlack,
      isCritical,
      isNearCritical,
      isBlocked,
      blockedByIds,
      blockingIds,
      canStart,
      isDelayed,
      baselineVarianceDays,
      impactsProjectEnd,
      constraintWarning,
      deadlineViolated,
      deadlineVarianceDays,
    });
  }

  const leafTasks = activeTasks.filter((t) => !childrenMap.get(t.id)?.length);
  let completionPercent = project.manualProgress || 0;
  let rollupExplanation = 'Manual project progress override';

  if (rollupMode === 'average' && leafTasks.length > 0) {
    completionPercent = Math.round(
      leafTasks.reduce((s, t) => s + t.progress, 0) / leafTasks.length
    );
    rollupExplanation = `Simple average across ${leafTasks.length} actionable activities`;
  } else if (rollupMode === 'weighted' && leafTasks.length > 0) {
    let wSum = 0;
    let wTotal = 0;
    for (const t of leafTasks) {
      const w = Math.max(1, t.durationDays || t.estimatedHours || 1);
      wTotal += w;
      wSum += t.progress * w;
    }
    completionPercent = wTotal > 0 ? Math.round(wSum / wTotal) : 0;
    rollupExplanation = `Duration-weighted rollup across ${leafTasks.length} actionable activities`;
  }

  const computedEndDate = activeTasks.reduce(
    (max, t) => (t.endDate > max ? t.endDate : max),
    project.targetEndDate
  );
  const scheduleVarianceDays = diffDays(
    activeBaseline?.projectEndDate || project.baselineEndDate || project.targetEndDate,
    computedEndDate
  );

  // Resource over-allocation & planned cost rollup
  const resourceWorkloads = analyzeResourceWorkloads(project, activeTasks);
  const overallocatedResources = resourceWorkloads.filter(
    (rw) => rw.overallocatedDates.length > 0
  ).length;

  const totalPlannedCost = (project.assignments || []).reduce((sum, a) => sum + (a.cost || 0), 0);

  let healthState: ProjectHealthMetrics['healthState'] = 'on_track';
  if (project.status === 'completed' || (leafTasks.length > 0 && completionPercent === 100)) {
    healthState = 'completed';
  } else if (computedEndDate < today || project.targetEndDate < today) {
    healthState = 'overdue';
  } else if (
    project.status === 'at_risk' ||
    delayedCount > 0 ||
    blockedCount > 1 ||
    deadlineViolations > 0 ||
    scheduleVarianceDays > 2
  ) {
    healthState = 'at_risk';
  }

  const upcomingMilestones = activeTasks
    .filter((t) => t.isMilestone && t.status !== 'completed')
    .toSorted((a, b) => a.endDate.localeCompare(b.endDate));

  return {
    analysisMap,
    health: {
      projectId: project.id,
      completionPercent,
      rollupExplanation,
      totalTasks: leafTasks.length,
      completedTasks: completedCount,
      inProgressTasks: inProgressCount,
      blockedTasks: blockedCount,
      delayedTasks: delayedCount,
      criticalTasks: criticalCount,
      nearCriticalTasks: nearCriticalCount,
      constraintWarnings,
      deadlineViolations,
      overallocatedResources,
      upcomingMilestones,
      computedEndDate,
      scheduleVarianceDays,
      healthState,
      estimatedHoursTotal: Math.round(estimatedHoursTotal * 10) / 10,
      actualHoursTotal: Math.round(actualHoursTotal * 10) / 10,
      totalPlannedCost: Math.round(totalPlannedCost),
    },
  };
}

// === Resource Workload, Over-Allocation & Leveling Engine ===

export function getEffectiveProjectResources(project: Project, tasks: Task[]): ProjectResource[] {
  if (project.resources && project.resources.length > 0) {
    return project.resources;
  }
  const names = Array.from(
    new Set([
      ...(project.teamMembers || []),
      ...tasks.map((t) => t.assigneeName).filter((n) => n && n !== 'Unassigned'),
    ])
  );
  return names.map((name, idx) => ({
    id: `res_${idx + 1}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name,
    role: idx === 0 ? 'Project Lead' : 'Specialist',
    type: 'work',
    maxUnits: 100,
    standardRate: 95,
    overtimeRate: 140,
    calendarName: project.calendar?.name || 'Standard',
  }));
}

export function analyzeResourceWorkloads(
  project: Project,
  tasks: Task[]
): ResourceWorkloadSummary[] {
  const calendar = getProjectCalendar(project);
  const resources = getEffectiveProjectResources(project, tasks);
  const activeTasks = tasks.filter((t) => t.status !== 'archived' && !t.isMilestone);
  const parentIds = new Set(activeTasks.map((t) => t.parentId).filter(Boolean));
  const leafTasks = activeTasks.filter((t) => !parentIds.has(t.id));
  const explicitAssignments = project.assignments || [];

  return resources.map((res) => {
    const dayMap = new Map<string, { units: number; hours: number; taskIds: string[] }>();
    const assignedTaskIds = new Set<string>();

    for (const task of leafTasks) {
      const explicit = explicitAssignments.find(
        (a) => a.taskId === task.id && a.resourceId === res.id
      );
      const matchedByName = !explicit && task.assigneeName === res.name;
      if (!explicit && !matchedByName) continue;

      assignedTaskIds.add(task.id);
      const units = explicit ? explicit.units : 100;
      const totalSpan = Math.min(180, Math.max(0, diffDays(task.startDate, task.endDate)));
      const workDays = Math.max(
        1,
        countWorkingDaysInclusive(task.startDate, task.endDate, calendar)
      );
      const dailyHours =
        (explicit?.workHours || task.estimatedHours || workDays * calendar.hoursPerDay) / workDays;

      for (let i = 0; i <= totalSpan; i++) {
        const dtIso = addDays(task.startDate, i);
        if (!isWorkingDay(dtIso, calendar)) continue;
        const curr = dayMap.get(dtIso) || { units: 0, hours: 0, taskIds: [] };
        curr.units += units;
        curr.hours += dailyHours;
        curr.taskIds.push(task.id);
        dayMap.set(dtIso, curr);
      }
    }

    const daily: ResourceDayAllocation[] = Array.from(dayMap.entries())
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([date, info]) => ({
        date,
        totalUnits: Math.round(info.units),
        hours: Math.round(info.hours * 10) / 10,
        taskIds: info.taskIds,
        isOverallocated: info.units > res.maxUnits,
      }));

    const peakUnits = daily.reduce((m, d) => Math.max(m, d.totalUnits), 0);
    const totalHours = Math.round(daily.reduce((s, d) => s + d.hours, 0) * 10) / 10;
    const overallocatedDates = daily.filter((d) => d.isOverallocated).map((d) => d.date);

    return {
      resource: res,
      assignedTaskIds: Array.from(assignedTaskIds),
      totalHours,
      peakUnits,
      overallocatedDates,
      daily,
    };
  });
}

/**
 * Generates non-destructive Resource Leveling Suggestions (never modifies tasks until user approves).
 */
export function generateLevelingSuggestions(
  project: Project,
  tasks: Task[],
  analysisMap: Map<string, ScheduledTaskAnalysis>
): LevelingSuggestion[] {
  const calendar = getProjectCalendar(project);
  const workloads = analyzeResourceWorkloads(project, tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const suggestions: LevelingSuggestion[] = [];

  for (const rw of workloads) {
    const firstConflictDay = rw.daily.find((d) => d.isOverallocated);
    if (!firstConflictDay || firstConflictDay.taskIds.length < 2) continue;

    // Pick the overlapping task with the largest positive float (non-critical preferred)
    const candidates = firstConflictDay.taskIds
      .map((id) => byId.get(id))
      .filter((t): t is Task =>
        Boolean(t && t.schedulingMode !== 'manual' && t.status !== 'completed')
      )
      .toSorted(
        (a, b) => (analysisMap.get(b.id)?.floatDays ?? 0) - (analysisMap.get(a.id)?.floatDays ?? 0)
      );

    if (candidates.length < 2) continue;
    const taskToShift = candidates[0];
    const anchorTask = candidates[1];

    const proposedStart = addWorkingDays(anchorTask.endDate, 1, calendar);
    const delayDays = Math.max(1, diffDays(taskToShift.startDate, proposedStart));
    const proposedEnd = addWorkingDays(
      proposedStart,
      Math.max(0, taskToShift.durationDays - 1),
      calendar
    );

    const sim = simulateWhatIf(project, tasks, {
      type: 'shift_task',
      taskId: taskToShift.id,
      deltaDays: delayDays,
    });

    suggestions.push({
      id: `lvl_${rw.resource.id}_${taskToShift.id}`,
      resourceName: rw.resource.name,
      conflictDate: firstConflictDay.date,
      taskId: taskToShift.id,
      taskName: taskToShift.name,
      currentStart: taskToShift.startDate,
      proposedStart,
      proposedEnd,
      delayDays,
      projectEndImpactDays: sim.finishDeltaDays,
      explanation: `${rw.resource.name} is allocated ${firstConflictDay.totalUnits}% (max ${rw.resource.maxUnits}%) on ${firstConflictDay.date}. Shifting "${taskToShift.name}" after "${anchorTask.name}" resolves overlap with ${
        sim.finishDeltaDays <= 0
          ? 'zero impact to project finish.'
          : `+${sim.finishDeltaDays}d project finish impact.`
      }`,
    });
  }

  return suggestions;
}

// === Inline Predecessor Formula Parser & Formatter (Row # First-Class) ===

export function buildTaskRowNumberMap(allTasks: Task[]): Map<string, number> {
  const ordered = buildOrderedTaskTree(allTasks, new Set(), false);
  const map = new Map<string, number>();
  ordered.forEach(({ task }, idx) => {
    map.set(task.id, idx + 1);
  });
  return map;
}

export function formatPredecessorFormula(
  task: Task,
  allTasks: Task[],
  precomputedRowNumById?: Map<string, number>,
  precomputedWbsById?: Map<string, string>
): string {
  if (!task.dependencies || task.dependencies.length === 0) return '';
  const rowNumById = precomputedRowNumById ?? buildTaskRowNumberMap(allTasks);
  const wbsById = precomputedWbsById ?? new Map(allTasks.map((t) => [t.id, t.wbsCode]));
  return task.dependencies
    .map((d) => {
      const rowNum = rowNumById.get(d.predecessorId);
      const ref = rowNum ? String(rowNum) : wbsById.get(d.predecessorId) || d.predecessorId;
      const lag =
        d.lagDays > 0
          ? `+${d.lagDays}${d.lagUnit === 'elapsed_days' ? 'ed' : 'd'}`
          : d.lagDays < 0
            ? `${d.lagDays}${d.lagUnit === 'elapsed_days' ? 'ed' : 'd'}`
            : '';
      return `${ref}${d.type === 'FS' && !lag ? '' : d.type}${lag}`;
    })
    .join(', ');
}

export function parsePredecessorFormula(
  formula: string,
  targetTaskId: string,
  allTasks: Task[]
): { links: DependencyLink[]; error?: string } {
  const trimmed = formula.trim();
  if (!trimmed) return { links: [] };

  const ordered = buildOrderedTaskTree(allTasks, new Set(), false);
  const byRowNumber = new Map<string, string>();
  const byWbs = new Map<string, string>();
  const byUid = new Map<string, string>();

  ordered.forEach(({ task }, idx) => {
    byRowNumber.set(String(idx + 1), task.id);
    byWbs.set(task.wbsCode, task.id);
    if (task.uid) byUid.set(String(task.uid), task.id);
  });

  const resolveRef = (ref: string): string | undefined =>
    ref.includes('.')
      ? byWbs.get(ref) || byRowNumber.get(ref)
      : byRowNumber.get(ref) || byWbs.get(ref) || byUid.get(ref);

  const parts = trimmed
    .split(/[;,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const links: DependencyLink[] = [];
  const seenPredIds = new Set<string>();

  for (const part of parts) {
    const rawWithoutHash = part.replace(/^#/, '');
    const exactPredId = resolveRef(rawWithoutHash);
    let predId: string | undefined;
    let type: DependencyType = 'FS';
    let lagDays = 0;
    let lagUnit: 'working_days' | 'elapsed_days' = 'working_days';

    if (exactPredId) {
      predId = exactPredId;
    } else {
      const m = part.match(
        /^#?([a-zA-Z0-9._-]+?)\s*(FS|SS|FF|SF)?\s*(?:([+-]\s*\d+)\s*(ed|d)?)?$/i
      );
      if (!m) {
        return {
          links: [],
          error: `Could not parse "${part}". Use row numbers like "1", "1, 2", or "1FS+2d".`,
        };
      }
      const combined = m[2] ? `${m[1]}${m[2]}` : '';
      const combinedPredId =
        combined && rawWithoutHash.startsWith(combined) ? resolveRef(combined) : undefined;
      if (combinedPredId) {
        predId = combinedPredId;
      } else {
        const token = m[1];
        predId = resolveRef(token);
        if (!predId) {
          return {
            links: [],
            error: `Task #${token} was not found. Use row numbers shown in the # column (e.g. 1, 2).`,
          };
        }
        type = (m[2] || 'FS').toUpperCase() as DependencyType;
      }
      lagDays = m[3] ? parseInt(m[3].replace(/\s+/g, ''), 10) : 0;
      lagUnit = m[4]?.toLowerCase() === 'ed' ? 'elapsed_days' : 'working_days';
    }

    if (seenPredIds.has(predId)) continue;
    const check = validateNewDependency(allTasks, targetTaskId, predId);
    if (!check.valid) {
      return { links: [], error: check.reason };
    }
    seenPredIds.add(predId);
    links.push({
      predecessorId: predId,
      type,
      lagDays: Number.isFinite(lagDays) ? lagDays : 0,
      lagUnit,
    });
  }

  return { links };
}

// === Hierarchy & WBS Operations (Unlimited Nesting) ===

export function buildOrderedTaskTree(
  tasks: Task[],
  collapsedIds: Set<string>,
  includeArchived = false
): { task: Task; depth: number; hasChildren: boolean }[] {
  const filtered = includeArchived ? tasks : tasks.filter((t) => t.status !== 'archived');
  const byId = new Map(filtered.map((t) => [t.id, t]));
  const childrenMap = new Map<string, Task[]>();
  const roots: Task[] = [];

  const sorted = filtered.toSorted(
    (a, b) => a.orderIndex - b.orderIndex || a.startDate.localeCompare(b.startDate)
  );

  for (const t of sorted) {
    if (t.parentId && byId.has(t.parentId)) {
      const list = childrenMap.get(t.parentId) || [];
      list.push(t);
      childrenMap.set(t.parentId, list);
    } else {
      roots.push(t);
    }
  }

  const result: { task: Task; depth: number; hasChildren: boolean }[] = [];

  function walk(node: Task, depth: number) {
    const kids = childrenMap.get(node.id) || [];
    result.push({ task: node, depth, hasChildren: kids.length > 0 });
    if (!collapsedIds.has(node.id)) {
      for (const k of kids) {
        walk(k, depth + 1);
      }
    }
  }

  for (const r of roots) {
    walk(r, 0);
  }

  return result;
}

/**
 * Recalculates WBS codes (1, 1.1, 1.1.1, 1.1.1.1...), outlineLevel, level, and sequential orderIndex.
 */
export function recalculateWbsAndOrder(projectTasks: Task[]): Task[] {
  const active = projectTasks.filter((t) => t.status !== 'archived');
  const archived = projectTasks.filter((t) => t.status === 'archived');
  const tree = buildOrderedTaskTree(active, new Set(), false);
  const counters: number[] = [];

  const updatedActive = tree.map(({ task, depth }, idx) => {
    counters.length = depth + 1;
    counters[depth] = (counters[depth] || 0) + 1;
    const wbsCode = counters.join('.');
    return {
      ...task,
      wbsCode,
      outlineLevel: depth + 1,
      level: depthToTaskLevel(depth),
      orderIndex: idx,
    };
  });

  return [...updatedActive, ...archived];
}

export function indentTaskInList(projectTasks: Task[], taskId: string): Task[] | null {
  const tree = buildOrderedTaskTree(projectTasks, new Set(), false);
  const idx = tree.findIndex((r) => r.task.id === taskId);
  if (idx <= 0) return null;

  const current = tree[idx];
  // Find nearest preceding sibling at same depth
  let newParentId: string | null = null;
  for (let i = idx - 1; i >= 0; i--) {
    if (tree[i].depth === current.depth) {
      newParentId = tree[i].task.id;
      break;
    }
    if (tree[i].depth < current.depth) break;
  }
  if (!newParentId) return null;

  const next = projectTasks.map((t) => (t.id === taskId ? { ...t, parentId: newParentId! } : t));
  return recalculateWbsAndOrder(next);
}

export function outdentTaskInList(projectTasks: Task[], taskId: string): Task[] | null {
  const byId = new Map(projectTasks.map((t) => [t.id, t]));
  const target = byId.get(taskId);
  if (!target || !target.parentId) return null;
  const parent = byId.get(target.parentId);
  const nextParentId = parent?.parentId || '';

  const next = projectTasks.map((t) => (t.id === taskId ? { ...t, parentId: nextParentId } : t));
  return recalculateWbsAndOrder(next);
}

export function moveTaskInOrder(
  projectTasks: Task[],
  taskId: string,
  direction: 'up' | 'down'
): Task[] | null {
  const sorted = projectTasks.toSorted((a, b) => a.orderIndex - b.orderIndex);
  const target = sorted.find((t) => t.id === taskId);
  if (!target) return null;

  const siblings = sorted.filter((t) => t.status !== 'archived' && t.parentId === target.parentId);
  const sibIdx = siblings.findIndex((s) => s.id === taskId);
  const swapIdx = direction === 'up' ? sibIdx - 1 : sibIdx + 1;
  if (swapIdx < 0 || swapIdx >= siblings.length) return null;

  const other = siblings[swapIdx];
  const next = sorted.map((t) => {
    if (t.id === target.id) return { ...t, orderIndex: other.orderIndex };
    if (t.id === other.id) return { ...t, orderIndex: target.orderIndex };
    return t;
  });
  return recalculateWbsAndOrder(next);
}

export type TaskDropPlacement = 'before' | 'inside' | 'after';

/**
 * Atomically moves a task (and its entire descendant subtree) before, inside (as sub-task),
 * or after a target row, preventing circular nesting and recalculating WBS + orderIndex.
 */
export function reorderOrNestTaskInList(
  projectTasks: Task[],
  sourceTaskId: string,
  targetTaskId: string,
  placement: TaskDropPlacement
): Task[] | null {
  if (!sourceTaskId || !targetTaskId || sourceTaskId === targetTaskId) return null;
  const active = projectTasks.filter((t) => t.status !== 'archived');
  const archived = projectTasks.filter((t) => t.status === 'archived');
  const tree = buildOrderedTaskTree(active, new Set(), false);
  const byId = new Map(active.map((t) => [t.id, t]));
  const source = byId.get(sourceTaskId);
  const target = byId.get(targetTaskId);
  if (!source || !target) return null;

  // Guard: prevent moving a task into itself or any of its descendants
  let cursor: Task | undefined = target;
  const seen = new Set<string>();
  while (cursor && cursor.parentId && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (cursor.parentId === sourceTaskId) return null;
    cursor = byId.get(cursor.parentId);
  }

  // Gather source + all descendants preserving current visual order
  const subtreeIds = new Set<string>([sourceTaskId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const t of active) {
      if (!subtreeIds.has(t.id) && t.parentId && subtreeIds.has(t.parentId)) {
        subtreeIds.add(t.id);
        expanded = true;
      }
    }
  }

  const orderedActive = tree.map((r) => r.task);
  const subtreeNodes = orderedActive.filter((t) => subtreeIds.has(t.id));
  const remaining = orderedActive.filter((t) => !subtreeIds.has(t.id));

  const newParentId = placement === 'inside' ? target.id : target.parentId || '';
  const updatedSubtree = subtreeNodes.map((t) =>
    t.id === sourceTaskId ? { ...t, parentId: newParentId } : t
  );

  const targetIdx = remaining.findIndex((t) => t.id === targetTaskId);
  if (targetIdx === -1) return null;

  let insertIdx = targetIdx;
  if (placement === 'inside' || placement === 'after') {
    let lastDescIdx = targetIdx;
    const targetSubIds = new Set<string>([targetTaskId]);
    for (let i = targetIdx + 1; i < remaining.length; i++) {
      if (remaining[i].parentId && targetSubIds.has(remaining[i].parentId)) {
        targetSubIds.add(remaining[i].id);
        lastDescIdx = i;
      } else {
        break;
      }
    }
    insertIdx = lastDescIdx + 1;
  }

  const reassembled = [
    ...remaining.slice(0, insertIdx),
    ...updatedSubtree,
    ...remaining.slice(insertIdx),
  ].map((t, idx) => ({ ...t, orderIndex: idx }));

  return recalculateWbsAndOrder([...reassembled, ...archived]);
}

// === Deterministic Schedule Diagnostics, What-If Simulator & Smart Recovery ===

export function runScheduleDiagnostics(
  project: Project,
  tasks: Task[],
  analysisMap: Map<string, ScheduledTaskAnalysis>
): ScheduleDiagnostic[] {
  const diagnostics: ScheduleDiagnostic[] = [];
  const active = tasks.filter((t) => t.status !== 'archived');
  const today = project.statusDate || todayIsoDate();

  for (const t of active) {
    const a = analysisMap.get(t.id);
    if (!a || a.isSummary) continue;

    if (a.isDelayed) {
      diagnostics.push({
        id: `diag_delay_${t.id}`,
        category: 'delayed',
        severity: a.isCritical ? 'high' : 'medium',
        title: `Delayed: ${t.wbsCode} ${t.name}`,
        explanation:
          a.baselineVarianceDays > 0
            ? `Running +${a.baselineVarianceDays}d behind baseline${a.isCritical ? ' on the Critical Path' : ''}.`
            : `Scheduled finish (${t.endDate}) is past today with ${t.progress}% progress.`,
        taskId: t.id,
      });
    }

    if (a.isBlocked) {
      diagnostics.push({
        id: `diag_blk_${t.id}`,
        category: 'blocked',
        severity: a.isCritical ? 'high' : 'medium',
        title: `Blocked: ${t.wbsCode} ${t.name}`,
        explanation: `Waiting on ${a.blockedByIds.length} incomplete predecessor(s).`,
        taskId: t.id,
      });
    }

    if (a.constraintWarning) {
      diagnostics.push({
        id: `diag_con_${t.id}`,
        category: 'constraint_conflict',
        severity: 'high',
        title: `Constraint Conflict: ${t.wbsCode} ${t.name}`,
        explanation: a.constraintWarning,
        taskId: t.id,
      });
    }

    if (a.deadlineViolated) {
      diagnostics.push({
        id: `diag_dl_${t.id}`,
        category: 'approaching_deadline',
        severity: 'high',
        title: `Deadline Missed: ${t.wbsCode} ${t.name}`,
        explanation: `Current finish (${t.endDate}) exceeds deadline (${t.deadline}) by +${a.deadlineVarianceDays}d.`,
        taskId: t.id,
      });
    } else if (t.deadline && t.status !== 'completed') {
      const daysToDl = diffDays(today, t.deadline);
      if (daysToDl >= 0 && daysToDl <= 5) {
        diagnostics.push({
          id: `diag_dl_near_${t.id}`,
          category: 'approaching_deadline',
          severity: 'medium',
          title: `Approaching Deadline: ${t.wbsCode} ${t.name}`,
          explanation: `Deadline ${t.deadline} is ${daysToDl}d away (${t.progress}% complete).`,
          taskId: t.id,
        });
      }
    }

    if (!t.assigneeName || t.assigneeName === 'Unassigned') {
      diagnostics.push({
        id: `diag_own_${t.id}`,
        category: 'missing_owner',
        severity: 'info',
        title: `Unassigned: ${t.wbsCode} ${t.name}`,
        explanation: 'Assign an owner or resource to track accountability and workload.',
        taskId: t.id,
      });
    }

    if (
      t.dependencies.length === 0 &&
      a.blockingIds.length === 0 &&
      active.length > 3 &&
      !t.isMilestone
    ) {
      diagnostics.push({
        id: `diag_pred_${t.id}`,
        category: 'missing_predecessor',
        severity: 'info',
        title: `Open-Ended Task: ${t.wbsCode} ${t.name}`,
        explanation: 'Has no predecessors or successors; schedule changes will not propagate.',
        taskId: t.id,
      });
    }

    if (!t.isMilestone && t.durationDays > 90) {
      diagnostics.push({
        id: `diag_dur_${t.id}`,
        category: 'unrealistic_duration',
        severity: 'medium',
        title: `Long Duration (${t.durationDays}d): ${t.wbsCode} ${t.name}`,
        explanation:
          'Tasks exceeding 90 working days should be decomposed into sub-deliverables for tracking.',
        taskId: t.id,
      });
    }

    if (a.isCritical && a.blockingIds.length >= 2) {
      diagnostics.push({
        id: `diag_bot_${t.id}`,
        category: 'critical_bottleneck',
        severity: 'high',
        title: `Critical Bottleneck: ${t.wbsCode} ${t.name}`,
        explanation: `On Critical Path with 0d slack and directly blocks ${a.blockingIds.length} downstream activities.`,
        taskId: t.id,
      });
    }
  }

  // Overloaded resources
  const workloads = analyzeResourceWorkloads(project, active);
  for (const rw of workloads) {
    if (rw.overallocatedDates.length > 0) {
      diagnostics.push({
        id: `diag_res_${rw.resource.id}`,
        category: 'overloaded_resource',
        severity: 'high',
        title: `Over-Allocated Resource: ${rw.resource.name}`,
        explanation: `Peaks at ${rw.peakUnits}% (max ${rw.resource.maxUnits}%) across ${rw.overallocatedDates.length} working day(s), starting ${rw.overallocatedDates[0]}.`,
        resourceName: rw.resource.name,
      });
    }
  }

  return diagnostics.toSorted((a, b) => {
    const rank = { high: 0, medium: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

export function simulateWhatIf(
  project: Project,
  tasks: Task[],
  action: WhatIfAction
): WhatIfSimulationResult {
  const calendar = getProjectCalendar(project);
  const originalAnalysis = analyzeProjectSchedule(project, tasks);
  const originalEndDate = originalAnalysis.health.computedEndDate;
  const origById = new Map(tasks.map((t) => [t.id, t]));

  let workingTasks = tasks.map((t) => ({
    ...t,
    dependencies: t.dependencies.map((d) => ({ ...d })),
  }));
  let pivotTaskId = '';
  let summary = '';

  if (action.type === 'shift_task') {
    pivotTaskId = action.taskId;
    const t = workingTasks.find((x) => x.id === action.taskId);
    if (t) {
      const newStart = addWorkingDays(t.startDate, action.deltaDays, calendar);
      const newEnd = t.isMilestone
        ? newStart
        : addWorkingDays(newStart, Math.max(0, t.durationDays - 1), calendar);
      t.startDate = newStart;
      t.endDate = newEnd;
      summary = `Shift "${t.name}" by ${action.deltaDays > 0 ? `+${action.deltaDays}` : action.deltaDays} working day(s)`;
    }
  } else if (action.type === 'change_duration') {
    pivotTaskId = action.taskId;
    const t = workingTasks.find((x) => x.id === action.taskId);
    if (t && !t.isMilestone) {
      const dur = Math.max(1, action.newDurationDays);
      t.durationDays = dur;
      t.endDate = addWorkingDays(t.startDate, dur - 1, calendar);
      summary = `Change "${t.name}" duration to ${dur} working day(s)`;
    }
  } else if (action.type === 'parallelize') {
    pivotTaskId = action.predecessorId;
    const succ = workingTasks.find((x) => x.id === action.successorId);
    const pred = workingTasks.find((x) => x.id === action.predecessorId);
    if (succ && pred) {
      succ.dependencies = succ.dependencies.map((d) =>
        d.predecessorId === action.predecessorId ? { ...d, type: 'SS', lagDays: 0 } : d
      );
      // Re-pull successor start to predecessor start if auto-scheduled
      if (succ.schedulingMode !== 'manual') {
        succ.startDate = pred.startDate;
        succ.endDate = succ.isMilestone
          ? succ.startDate
          : addWorkingDays(succ.startDate, Math.max(0, succ.durationDays - 1), calendar);
      }
      summary = `Parallelize "${succ.name}" with "${pred.name}" (FS → SS)`;
    }
  } else if (action.type === 'remove_dependency') {
    pivotTaskId = action.successorId;
    const succ = workingTasks.find((x) => x.id === action.successorId);
    if (succ) {
      succ.dependencies = succ.dependencies.filter((d) => d.predecessorId !== action.predecessorId);
      summary = `Remove predecessor link on "${succ.name}"`;
    }
  }

  if (pivotTaskId) {
    const cascade = propagateScheduleChanges(workingTasks, pivotTaskId, calendar);
    workingTasks = cascade.updatedTasks;
  }

  const simAnalysis = analyzeProjectSchedule(project, workingTasks);
  const simulatedEndDate = simAnalysis.health.computedEndDate;
  const finishDeltaDays = diffDays(originalEndDate, simulatedEndDate);

  const affectedTasks = workingTasks
    .filter((t) => {
      const orig = origById.get(t.id);
      return orig && (orig.startDate !== t.startDate || orig.endDate !== t.endDate);
    })
    .map((t) => {
      const orig = origById.get(t.id)!;
      return {
        taskId: t.id,
        taskName: t.name,
        wbsCode: t.wbsCode,
        oldStart: orig.startDate,
        oldEnd: orig.endDate,
        newStart: t.startDate,
        newEnd: t.endDate,
      };
    });

  const origCrit = new Set(
    Array.from(originalAnalysis.analysisMap.values())
      .filter((a) => a.isCritical)
      .map((a) => a.taskId)
  );
  const newCrit = new Set(
    Array.from(simAnalysis.analysisMap.values())
      .filter((a) => a.isCritical)
      .map((a) => a.taskId)
  );
  const criticalPathChanged =
    origCrit.size !== newCrit.size || Array.from(origCrit).some((id) => !newCrit.has(id));

  return {
    summary,
    originalEndDate,
    simulatedEndDate,
    finishDeltaDays,
    affectedTasks,
    criticalPathChanged,
    newCriticalCount: newCrit.size,
    simulatedTasks: workingTasks,
  };
}

/**
 * Generates grounded CPM recovery recommendations (fast-tracking critical FS links, compressing critical durations).
 */
export function generateRecoverySuggestions(
  project: Project,
  tasks: Task[],
  analysisMap: Map<string, ScheduledTaskAnalysis>
): RecoverySuggestion[] {
  const suggestions: RecoverySuggestion[] = [];
  const active = tasks.filter((t) => t.status !== 'archived' && t.status !== 'completed');
  const byId = new Map(active.map((t) => [t.id, t]));

  // Option 1: Fast-track critical Finish-to-Start pairs (convert FS -> SS)
  for (const t of active) {
    const a = analysisMap.get(t.id);
    if (!a?.isCritical || a.isSummary) continue;
    for (const dep of t.dependencies) {
      if (dep.type !== 'FS') continue;
      const pred = byId.get(dep.predecessorId);
      if (!pred || pred.isMilestone || pred.status === 'completed') continue;
      const action: WhatIfAction = {
        type: 'parallelize',
        predecessorId: pred.id,
        successorId: t.id,
      };
      const sim = simulateWhatIf(project, tasks, action);
      const saved = -sim.finishDeltaDays;
      if (saved > 0) {
        suggestions.push({
          id: `rec_par_${pred.id}_${t.id}`,
          title: `Fast-track "${t.name}" in parallel with "${pred.name}"`,
          rationale: `Both activities lie on the Critical Path with a sequential FS link. Converting to Start-to-Start recovers ${saved} calendar day(s).`,
          daysSaved: saved,
          action,
          simulation: sim,
        });
      }
      if (suggestions.length >= 3) break;
    }
    if (suggestions.length >= 3) break;
  }

  // Option 2: Compress longest active critical task by 25%
  const longestCrit = active
    .filter((t) => {
      const a = analysisMap.get(t.id);
      return a?.isCritical && !a.isSummary && !t.isMilestone && t.durationDays >= 4;
    })
    .toSorted((a, b) => b.durationDays - a.durationDays)[0];

  if (longestCrit) {
    const targetDur = Math.max(2, Math.round(longestCrit.durationDays * 0.75));
    const action: WhatIfAction = {
      type: 'change_duration',
      taskId: longestCrit.id,
      newDurationDays: targetDur,
    };
    const sim = simulateWhatIf(project, tasks, action);
    const saved = -sim.finishDeltaDays;
    if (saved > 0) {
      suggestions.push({
        id: `rec_crash_${longestCrit.id}`,
        title: `Compress "${longestCrit.name}" (${longestCrit.durationDays}d → ${targetDur}d)`,
        rationale: `Adding capacity to the longest remaining Critical Path activity pulls the project completion date forward by ${saved} day(s).`,
        daysSaved: saved,
        action,
        simulation: sim,
      });
    }
  }

  return suggestions.toSorted((a, b) => b.daysSaved - a.daysSaved);
}

export function formatDurationSeconds(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatCountdownToDate(targetDateIso: string): {
  label: string;
  isOverdue: boolean;
} {
  const today = todayIsoDate();
  const delta = diffDays(today, targetDateIso);
  if (delta < 0) return { label: `${Math.abs(delta)}d overdue`, isOverdue: true };
  if (delta === 0) return { label: 'Due today', isOverdue: false };
  if (delta === 1) return { label: '1d left', isOverdue: false };
  return { label: `${delta}d left`, isOverdue: false };
}

export function formatShortDate(iso: string): string {
  if (!iso || iso.length < 10) return '—';
  const dt = parseIsoDate(iso);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatFullDate(iso: string): string {
  if (!iso || iso.length < 10) return '—';
  const dt = parseIsoDate(iso);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function dependencyTypeLabel(type: DependencyType): string {
  switch (type) {
    case 'FS':
      return 'Finish to Start (FS)';
    case 'SS':
      return 'Start to Start (SS)';
    case 'FF':
      return 'Finish to Finish (FF)';
    case 'SF':
      return 'Start to Finish (SF)';
  }
}

export function constraintTypeLabel(type?: ConstraintType): string {
  switch (type) {
    case 'ALAP':
      return 'As Late As Possible';
    case 'MSO':
      return 'Must Start On';
    case 'MFO':
      return 'Must Finish On';
    case 'SNET':
      return 'Start No Earlier Than';
    case 'SNLT':
      return 'Start No Later Than';
    case 'FNET':
      return 'Finish No Earlier Than';
    case 'FNLT':
      return 'Finish No Later Than';
    default:
      return 'As Soon As Possible';
  }
}
