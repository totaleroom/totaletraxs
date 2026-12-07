import { describe, expect, it } from 'vitest';
import { createSampleWorkspaceData } from '../src/data/sampleData';
import {
  addWorkingDays,
  analyzeProjectSchedule,
  buildTaskRowNumberMap,
  computeConstrainedWindow,
  countWorkingDaysInclusive,
  DEFAULT_PROJECT_CALENDAR,
  formatPredecessorFormula,
  isWorkingDay,
  parsePredecessorFormula,
  propagateScheduleChanges,
  validateNewDependency,
} from '../src/lib/scheduler';
import type { Project, ProjectCalendar, Task } from '../src/types/project';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj_test',
    ownerId: 'owner_1',
    workspaceName: 'Test Workspace',
    category: 'Engineering',
    name: 'Deterministic CPM Schedule',
    description: 'Unit test schedule',
    coverUrl: '',
    ownerName: 'Test Owner',
    teamMembers: ['Alice', 'Bob'],
    status: 'active',
    priority: 'high',
    startDate: '2026-01-05',
    targetEndDate: '2026-01-12',
    baselineEndDate: '2026-01-12',
    statusDate: '2026-01-05',
    progressRollupMode: 'weighted',
    manualProgress: 0,
    notes: '',
    attachments: [],
    calendar: DEFAULT_PROJECT_CALENDAR,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> & { id: string; wbsCode: string; name: string }): Task {
  return {
    projectId: 'proj_test',
    ownerId: 'owner_1',
    parentId: '',
    orderIndex: 0,
    level: 'activity',
    description: '',
    schedulingMode: 'auto',
    startDate: '2026-01-05',
    endDate: '2026-01-05',
    baselineStartDate: '2026-01-05',
    baselineEndDate: '2026-01-05',
    durationDays: 1,
    constraintType: 'ASAP',
    assigneeName: 'Alice',
    status: 'not_started',
    priority: 'medium',
    progress: 0,
    isMilestone: false,
    dependencies: [],
    estimatedHours: 8,
    actualHours: 0,
    checklist: [],
    comments: [],
    attachments: [],
    ...overrides,
  };
}

describe('working-day calendar math', () => {
  const customCalendar: ProjectCalendar = {
    id: 'cal_custom',
    name: 'Mon-Fri with Wed holiday and Sat overtime',
    workingDays: [1, 2, 3, 4, 5],
    hoursPerDay: 8,
    holidays: [
      { id: 'hol_1', date: '2026-01-07', name: 'Midweek Holiday', isWorkingOverride: false },
      { id: 'ovr_1', date: '2026-01-10', name: 'Saturday Overtime', isWorkingOverride: true },
    ],
  };

  it('handles weekends, holidays, and working overrides in isWorkingDay', () => {
    expect(isWorkingDay('2026-01-05', customCalendar)).toBe(true);
    expect(isWorkingDay('2026-01-07', customCalendar)).toBe(false);
    expect(isWorkingDay('2026-01-10', customCalendar)).toBe(true);
    expect(isWorkingDay('2026-01-11', customCalendar)).toBe(false);
  });

  it('skips non-working days in addWorkingDays and counts inclusively', () => {
    expect(addWorkingDays('2026-01-09', 1)).toBe('2026-01-12');
    expect(addWorkingDays('2026-01-06', 2, customCalendar)).toBe('2026-01-09');
    expect(countWorkingDaysInclusive('2026-01-05', '2026-01-09')).toBe(5);
    expect(countWorkingDaysInclusive('2026-01-05', '2026-01-10', customCalendar)).toBe(5);
  });
});

describe('dependency cycle validation', () => {
  const t1 = makeTask({ id: 't1', wbsCode: '1.1', name: 'Task One', orderIndex: 0 });
  const t2 = makeTask({
    id: 't2',
    wbsCode: '1.2',
    name: 'Task Two',
    orderIndex: 1,
    dependencies: [{ predecessorId: 't1', type: 'FS', lagDays: 0 }],
  });
  const t3 = makeTask({
    id: 't3',
    wbsCode: '1.3',
    name: 'Task Three',
    orderIndex: 2,
    dependencies: [{ predecessorId: 't2', type: 'FS', lagDays: 0 }],
  });
  const t4 = makeTask({ id: 't4', wbsCode: '1.4', name: 'Task Four', orderIndex: 3 });
  const tasks = [t1, t2, t3, t4];

  it('rejects self, direct, and transitive circular links while allowing valid DAG links', () => {
    expect(validateNewDependency(tasks, 't1', 't1').valid).toBe(false);
    expect(validateNewDependency(tasks, 't1', 't2').valid).toBe(false);
    expect(validateNewDependency(tasks, 't1', 't3').valid).toBe(false);
    expect(validateNewDependency(tasks, 't4', 't3').valid).toBe(true);
  });
});

describe('constrained dependency windows', () => {
  it('computes FS, SS, FF, and SF windows with positive lag and negative lead', () => {
    const fsLag = computeConstrainedWindow('2026-01-05', '2026-01-07', 2, false, {
      predecessorId: 'p',
      type: 'FS',
      lagDays: 2,
    });
    expect(fsLag).toEqual({ startDate: '2026-01-12', endDate: '2026-01-13' });

    const fsLead = computeConstrainedWindow('2026-01-05', '2026-01-09', 2, false, {
      predecessorId: 'p',
      type: 'FS',
      lagDays: -1,
    });
    expect(fsLead).toEqual({ startDate: '2026-01-09', endDate: '2026-01-12' });

    const ssLag = computeConstrainedWindow('2026-01-05', '2026-01-09', 3, false, {
      predecessorId: 'p',
      type: 'SS',
      lagDays: 1,
    });
    expect(ssLag).toEqual({ startDate: '2026-01-06', endDate: '2026-01-08' });

    const ffZero = computeConstrainedWindow('2026-01-05', '2026-01-09', 2, false, {
      predecessorId: 'p',
      type: 'FF',
      lagDays: 0,
    });
    expect(ffZero).toEqual({ startDate: '2026-01-08', endDate: '2026-01-09' });

    const sfLag = computeConstrainedWindow('2026-01-07', '2026-01-09', 2, false, {
      predecessorId: 'p',
      type: 'SF',
      lagDays: 2,
    });
    expect(sfLag).toEqual({ startDate: '2026-01-08', endDate: '2026-01-09' });
  });
});

describe('analyzeProjectSchedule CPM and rollup', () => {
  const project = makeProject();
  const phase = makeTask({
    id: 'p1',
    wbsCode: '1',
    name: 'Phase 1',
    level: 'phase',
    orderIndex: 0,
    startDate: '2026-01-05',
    endDate: '2026-01-05',
    durationDays: 1,
  });
  const taskA = makeTask({
    id: 'a',
    parentId: 'p1',
    wbsCode: '1.1',
    name: 'Foundation',
    orderIndex: 1,
    startDate: '2026-01-05',
    endDate: '2026-01-07',
    baselineStartDate: '2026-01-05',
    baselineEndDate: '2026-01-07',
    durationDays: 3,
    status: 'in_progress',
    progress: 50,
    estimatedHours: 24,
    actualHours: 12,
  });
  const taskB = makeTask({
    id: 'b',
    parentId: 'p1',
    wbsCode: '1.2',
    name: 'Assembly',
    orderIndex: 2,
    startDate: '2026-01-08',
    endDate: '2026-01-12',
    baselineStartDate: '2026-01-08',
    baselineEndDate: '2026-01-12',
    durationDays: 3,
    dependencies: [{ predecessorId: 'a', type: 'FS', lagDays: 0 }],
    estimatedHours: 24,
  });
  const taskC = makeTask({
    id: 'c',
    parentId: 'p1',
    wbsCode: '1.3',
    name: 'Parallel Docs',
    orderIndex: 3,
    startDate: '2026-01-05',
    endDate: '2026-01-06',
    baselineStartDate: '2026-01-05',
    baselineEndDate: '2026-01-06',
    durationDays: 2,
    dependencies: [{ predecessorId: 'a', type: 'SS', lagDays: 0 }],
    estimatedHours: 16,
  });
  const milestoneM = makeTask({
    id: 'm',
    parentId: 'p1',
    wbsCode: '1.4',
    name: 'Handover Gate',
    orderIndex: 4,
    startDate: '2026-01-12',
    endDate: '2026-01-12',
    baselineStartDate: '2026-01-12',
    baselineEndDate: '2026-01-12',
    durationDays: 0,
    isMilestone: true,
    dependencies: [{ predecessorId: 'b', type: 'FS', lagDays: 0 }],
    estimatedHours: 0,
  });
  const tasks = [phase, taskA, taskB, taskC, milestoneM];

  it('identifies critical path, slack, summary span, weighted progress, and health metrics', () => {
    const { analysisMap, health } = analyzeProjectSchedule(project, tasks);

    const a = analysisMap.get('a')!;
    const b = analysisMap.get('b')!;
    const c = analysisMap.get('c')!;
    const m = analysisMap.get('m')!;
    const p = analysisMap.get('p1')!;

    expect(a.isCritical).toBe(true);
    expect(a.floatDays).toBe(0);
    expect(b.isCritical).toBe(true);
    expect(b.floatDays).toBe(0);
    expect(m.isCritical).toBe(true);
    expect(m.floatDays).toBe(0);

    expect(c.isCritical).toBe(false);
    expect(c.floatDays).toBeGreaterThan(0);

    expect(p.isSummary).toBe(true);
    expect(p.childCount).toBe(4);
    expect(p.effectiveStartDate).toBe('2026-01-05');
    expect(p.effectiveEndDate).toBe('2026-01-12');
    expect(p.effectiveProgress).toBe(17);

    expect(health.totalTasks).toBe(4);
    expect(health.criticalTasks).toBe(3);
    expect(health.computedEndDate).toBe('2026-01-12');
  });

  it('runs cleanly against createSampleWorkspaceData', () => {
    const sample = createSampleWorkspaceData('owner_demo', 'Demo Operator');
    expect(sample.projects.length).toBeGreaterThan(0);
    expect(sample.tasks.length).toBeGreaterThan(0);

    const { analysisMap, health } = analyzeProjectSchedule(sample.projects[0], sample.tasks);
    expect(analysisMap.size).toBe(sample.tasks.filter((t) => t.status !== 'archived').length);
    expect(health.totalTasks).toBeGreaterThan(0);
  });
});

describe('predecessor formula round-trip and schedule cascade', () => {
  it('formats and parses predecessor formulas cleanly', () => {
    const t1 = makeTask({
      id: 't1',
      wbsCode: '1.1',
      name: 'Spec',
      orderIndex: 0,
      startDate: '2026-01-05',
      endDate: '2026-01-06',
      durationDays: 2,
    });
    const t2 = makeTask({
      id: 't2',
      wbsCode: '1.2',
      name: 'Build',
      orderIndex: 1,
      startDate: '2026-01-07',
      endDate: '2026-01-09',
      durationDays: 3,
      dependencies: [{ predecessorId: 't1', type: 'SS', lagDays: 2, lagUnit: 'working_days' }],
    });
    const t3 = makeTask({
      id: 't3',
      wbsCode: '1.3',
      name: 'QA',
      orderIndex: 2,
      startDate: '2026-01-12',
      endDate: '2026-01-13',
      durationDays: 2,
      dependencies: [
        { predecessorId: 't1', type: 'FS', lagDays: 0, lagUnit: 'working_days' },
        { predecessorId: 't2', type: 'FF', lagDays: -1, lagUnit: 'elapsed_days' },
      ],
    });
    const allTasks = [t1, t2, t3];

    const formula = formatPredecessorFormula(t3, allTasks);
    expect(formula).toBe('1, 2FF-1ed');

    const parsed = parsePredecessorFormula(formula, 't3', allTasks);
    expect(parsed.error).toBeUndefined();
    expect(parsed.links).toEqual(t3.dependencies);

    const parsedExplicit = parsePredecessorFormula('1FS+2d, 2SS', 't3', allTasks);
    expect(parsedExplicit.error).toBeUndefined();
    expect(parsedExplicit.links).toEqual([
      { predecessorId: 't1', type: 'FS', lagDays: 2, lagUnit: 'working_days' },
      { predecessorId: 't2', type: 'SS', lagDays: 0, lagUnit: 'working_days' },
    ]);

    const precomputedRows = buildTaskRowNumberMap(allTasks);
    const precomputedWbs = new Map(allTasks.map((t) => [t.id, t.wbsCode]));
    expect(formatPredecessorFormula(t3, allTasks, precomputedRows, precomputedWbs)).toBe(formula);
  });

  it('preserves WBS codes ending in dependency type suffixes when parsing formulas', () => {
    const a1 = makeTask({
      id: 'w_a1',
      wbsCode: 'A.1',
      name: 'Base WBS',
      orderIndex: 0,
    });
    const a1fs = makeTask({
      id: 'w_a1fs',
      wbsCode: 'A.1FS',
      name: 'Suffix WBS',
      orderIndex: 1,
    });
    const target = makeTask({
      id: 'w_target',
      wbsCode: 'A.2',
      name: 'Target Task',
      orderIndex: 2,
    });
    const wbsTasks = [a1, a1fs, target];

    const exact = parsePredecessorFormula('A.1FS', 'w_target', wbsTasks);
    expect(exact.error).toBeUndefined();
    expect(exact.links).toEqual([
      { predecessorId: 'w_a1fs', type: 'FS', lagDays: 0, lagUnit: 'working_days' },
    ]);

    const withLag = parsePredecessorFormula('A.1FS+2d', 'w_target', wbsTasks);
    expect(withLag.error).toBeUndefined();
    expect(withLag.links).toEqual([
      { predecessorId: 'w_a1fs', type: 'FS', lagDays: 2, lagUnit: 'working_days' },
    ]);

    const spaced = parsePredecessorFormula('A.1 FS', 'w_target', wbsTasks);
    expect(spaced.error).toBeUndefined();
    expect(spaced.links).toEqual([
      { predecessorId: 'w_a1', type: 'FS', lagDays: 0, lagUnit: 'working_days' },
    ]);
  });

  it('cascades auto-scheduled successors while leaving manual tasks pinned', () => {
    const pred = makeTask({
      id: 'pred',
      wbsCode: '1.1',
      name: 'Predecessor',
      orderIndex: 0,
      startDate: '2026-01-05',
      endDate: '2026-01-09',
      durationDays: 5,
    });
    const autoSucc = makeTask({
      id: 'auto',
      wbsCode: '1.2',
      name: 'Auto Successor',
      orderIndex: 1,
      schedulingMode: 'auto',
      startDate: '2026-01-07',
      endDate: '2026-01-08',
      durationDays: 2,
      dependencies: [{ predecessorId: 'pred', type: 'FS', lagDays: 0 }],
    });
    const manualSucc = makeTask({
      id: 'manual',
      wbsCode: '1.3',
      name: 'Manual Successor',
      orderIndex: 2,
      schedulingMode: 'manual',
      startDate: '2026-01-07',
      endDate: '2026-01-08',
      durationDays: 2,
      dependencies: [{ predecessorId: 'pred', type: 'FS', lagDays: 0 }],
    });

    const cascade = propagateScheduleChanges([pred, autoSucc, manualSucc], 'pred');
    expect(cascade.affectedTaskIds).toEqual(['auto']);

    const updatedAuto = cascade.updatedTasks.find((t) => t.id === 'auto')!;
    const updatedManual = cascade.updatedTasks.find((t) => t.id === 'manual')!;
    expect(updatedAuto.startDate).toBe('2026-01-12');
    expect(updatedAuto.endDate).toBe('2026-01-13');
    expect(updatedManual.startDate).toBe('2026-01-07');
    expect(updatedManual.endDate).toBe('2026-01-08');
  });
});
