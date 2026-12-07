import type {
  DependencyLink,
  DependencyType,
  DurationUnit,
  ProjectCalendar,
  Task,
} from '../types/project.ts';
import {
  computeDurationDays,
  DEFAULT_PROJECT_CALENDAR,
  depthToTaskLevel,
  formatIsoDate,
  parseIsoDate,
  validateNewDependency,
} from './scheduler.ts';

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  min: 0,
  minggu: 0,
  mon: 1,
  monday: 1,
  sen: 1,
  senin: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  sel: 2,
  selasa: 2,
  wed: 3,
  wednesday: 3,
  rab: 3,
  rabu: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  kam: 4,
  kamis: 4,
  fri: 5,
  friday: 5,
  jum: 5,
  jumat: 5,
  sat: 6,
  saturday: 6,
  sab: 6,
  sabtu: 6,
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  mei: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  agu: 8,
  agustus: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  des: 12,
  desember: 12,
};

function makeValidIso(year: number, month: number, day: number): string | null {
  if (year < 1970 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return formatIsoDate(dt);
}

function expandTwoDigitYear(yy: number): number {
  if (yy >= 100) return yy;
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

/**
 * Parses dates across ISO, MS Project weekday + dd/mm/yy ("Wed 25/11/26", "Thu 3/06/27"),
 * dd/mm/yyyy, dd-MMM-yy, Excel serial numbers, and standard Date strings.
 * When a weekday prefix is present, verifies dd/mm vs mm/dd against the calendar weekday.
 */
export function parseScheduleDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatIsoDate(raw);
  }

  let str = String(raw).trim();
  if (!str) return null;

  // ISO YYYY-MM-DD (optionally followed by T... or space)
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    return makeValidIso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // Excel serial number (e.g., 46351)
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const serial = Number(str);
    if (serial > 20000 && serial < 90000) {
      const utcDays = Math.floor(serial - 25569);
      const dt = new Date(utcDays * 86_400_000);
      if (!Number.isNaN(dt.getTime())) return formatIsoDate(dt);
    }
  }

  // Extract optional leading weekday ("Wed 25/11/26", "Thu, 3/06/27")
  let expectedDow: number | null = null;
  const weekdayPrefix = str.match(/^([A-Za-z]{3,9})[.,]?\s+(.+)$/);
  if (weekdayPrefix) {
    const dow = WEEKDAY_MAP[weekdayPrefix[1].toLowerCase()];
    if (dow !== undefined) {
      expectedDow = dow;
      str = weekdayPrefix[2].trim();
    }
  }

  // Numeric slash/dash/dot dates: d/m/yy or d/m/yyyy or m/d/yy
  const slashMatch = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s+\d{1,2}:\d{2}.*)?$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const y = expandTwoDigitYear(Number(slashMatch[3]));

    const dmyIso = makeValidIso(y, b, a);
    const mdyIso = makeValidIso(y, a, b);

    if (expectedDow !== null) {
      const dmyMatchesDow = dmyIso ? parseIsoDate(dmyIso).getUTCDay() === expectedDow : false;
      const mdyMatchesDow = mdyIso ? parseIsoDate(mdyIso).getUTCDay() === expectedDow : false;
      if (dmyMatchesDow && !mdyMatchesDow) return dmyIso;
      if (mdyMatchesDow && !dmyMatchesDow) return mdyIso;
    }

    // Default preference: dd/mm/yy (international / MS Project standard) when valid
    if (dmyIso) return dmyIso;
    if (mdyIso) return mdyIso;
  }

  // Named month: "25 Nov 26", "25-Nov-2026", "Nov 25, 2026", "23 Nov '26"
  const dMonY = str.match(/^(\d{1,2})[\s.-]+([A-Za-z]{3,9})[\s.,'-]+(\d{2,4})$/);
  if (dMonY) {
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    if (month) {
      return makeValidIso(expandTwoDigitYear(Number(dMonY[3])), month, Number(dMonY[1]));
    }
  }

  const monDY = str.match(/^([A-Za-z]{3,9})[\s.-]+(\d{1,2})[\s.,'-]+(\d{2,4})$/);
  if (monDY) {
    const month = MONTH_MAP[monDY[1].toLowerCase()];
    if (month) {
      return makeValidIso(expandTwoDigitYear(Number(monDY[3])), month, Number(monDY[2]));
    }
  }

  // Native fallback for full English date strings
  const native = new Date(str);
  if (!Number.isNaN(native.getTime())) {
    const y = native.getUTCFullYear();
    if (y >= 1970 && y <= 2099) {
      return formatIsoDate(native);
    }
  }

  return null;
}

export interface ParsedDurationValue {
  days: number;
  unit: DurationUnit;
  isMilestone: boolean;
}

/**
 * Parses MS Project & tabular duration strings ("3 days", "1 day", "1 wk", "4 wks",
 * "12 wks", "137 days", "2 mons", "16 hrs", "5 edays", "0 days", "3d?").
 */
export function parseScheduleDuration(
  raw: unknown,
  workingDaysPerWeek = 5,
  hoursPerDay = 8
): ParsedDurationValue | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw === 0) return { days: 0, unit: 'days', isMilestone: true };
    if (raw > 0) return { days: Math.max(1, Math.round(raw)), unit: 'days', isMilestone: false };
    return null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  const m = str.match(
    /^(\d+(?:[.,]\d+)?)\s*(edays?|ed|days?|d|weeks?|wks?|wk|w|months?|mons?|mon|mo|hours?|hrs?|hr|h|mins?|m)?\??$/i
  );
  if (!m) return null;

  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return null;

  const unitRaw = (m[2] || 'd').toLowerCase();
  if (num === 0) {
    return { days: 0, unit: 'days', isMilestone: true };
  }

  if (unitRaw === 'ed' || unitRaw.startsWith('eday')) {
    return { days: Math.max(1, Math.round(num)), unit: 'elapsed_days', isMilestone: false };
  }
  if (unitRaw === 'w' || unitRaw.startsWith('wk') || unitRaw.startsWith('week')) {
    return {
      days: Math.max(1, Math.round(num * Math.max(1, workingDaysPerWeek))),
      unit: 'weeks',
      isMilestone: false,
    };
  }
  if (unitRaw === 'mo' || unitRaw.startsWith('mon')) {
    return {
      days: Math.max(1, Math.round(num * Math.max(1, workingDaysPerWeek) * 4)),
      unit: 'days',
      isMilestone: false,
    };
  }
  if (unitRaw === 'h' || unitRaw.startsWith('hr') || unitRaw.startsWith('hour')) {
    return {
      days: Math.max(1, Math.round(num / Math.max(1, hoursPerDay))),
      unit: 'hours',
      isMilestone: false,
    };
  }
  if (unitRaw === 'm' || unitRaw.startsWith('min')) {
    return {
      days: Math.max(1, Math.round(num / (Math.max(1, hoursPerDay) * 60))),
      unit: 'hours',
      isMilestone: false,
    };
  }

  return { days: Math.max(1, Math.round(num)), unit: 'days', isMilestone: false };
}

/**
 * Parses numeric and coded MS Project predecessor expressions ("3", "9,11", "17,12",
 * "22,24,25,26", "35,29", "38,22", "12SS+2d", "18FF-1wk", "4FS+2ed") into DependencyLinks.
 * Bare integers default to Finish-to-Start (FS) with 0 lag.
 */
export function parsePredecessorExpressions(
  raw: string,
  lookupByKey: Map<string, string>,
  selfTaskId: string,
  workingDaysPerWeek = 5
): { links: DependencyLink[]; unresolvedTokens: string[] } {
  if (!raw || !raw.trim()) return { links: [], unresolvedTokens: [] };

  const links: DependencyLink[] = [];
  const unresolvedTokens: string[] = [];
  const seen = new Set<string>();

  const parts = raw
    .split(/[;,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Re-join tokens split around + or - lag signs (e.g., "12FS + 2d")
  const mergedParts: string[] = [];
  for (const p of parts) {
    if (/^[+-]\d/.test(p) && mergedParts.length > 0) {
      mergedParts[mergedParts.length - 1] += p;
    } else {
      mergedParts.push(p);
    }
  }

  for (const part of mergedParts) {
    const m = part.match(
      /^([a-zA-Z0-9._-]+?)\s*(FS|SS|FF|SF)?\s*(?:([+-]\s*\d+(?:\.\d+)?)\s*(edays?|ed|days?|d|weeks?|wks?|wk|w)?)?$/i
    );
    if (!m) {
      unresolvedTokens.push(part);
      continue;
    }

    const refKey = m[1].trim();
    const targetId = lookupByKey.get(refKey) || lookupByKey.get(refKey.replace(/^0+/, ''));
    if (!targetId) {
      unresolvedTokens.push(part);
      continue;
    }
    if (targetId === selfTaskId) continue;

    const type = (m[2] || 'FS').toUpperCase() as DependencyType;
    let lagDays = 0;
    let lagUnit: 'working_days' | 'elapsed_days' = 'working_days';

    if (m[3]) {
      const rawLag = Number(m[3].replace(/\s+/g, ''));
      const unitStr = (m[4] || 'd').toLowerCase();
      if (Number.isFinite(rawLag)) {
        if (unitStr === 'w' || unitStr.startsWith('wk') || unitStr.startsWith('week')) {
          lagDays = Math.round(rawLag * Math.max(1, workingDaysPerWeek));
        } else {
          lagDays = Math.round(rawLag);
        }
        if (unitStr === 'ed' || unitStr.startsWith('eday')) {
          lagUnit = 'elapsed_days';
        }
      }
    }

    const dedupeKey = `${targetId}:${type}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      links.push({
        predecessorId: targetId,
        type,
        lagDays,
        lagUnit,
      });
    }
  }

  return { links, unresolvedTokens };
}

/**
 * Reconciles hierarchy (OutlineLevel -> parentId, or date-envelope summary inference when flat),
 * assigns clean hierarchical WBS codes, strips cyclic links, and preserves original Start/Finish dates verbatim.
 */
export function reconcileImportedSchedule(
  inputTasks: Task[],
  options: {
    preserveDates?: boolean;
    inferHierarchyFromDates?: boolean;
    calendar?: ProjectCalendar;
  } = {}
): {
  tasks: Task[];
  summaryCount: number;
  resolvedLinkCount: number;
  inferredHierarchyCount: number;
} {
  const calendar = options.calendar || DEFAULT_PROJECT_CALENDAR;
  const tasks: Task[] = inputTasks.map((t, idx) => ({
    ...t,
    orderIndex: idx,
    dependencies: [...(t.dependencies || [])],
  }));

  if (tasks.length === 0) {
    return { tasks: [], summaryCount: 0, resolvedLinkCount: 0, inferredHierarchyCount: 0 };
  }

  // 1. Ensure Start/Finish sanity while preserving original dates verbatim
  for (const t of tasks) {
    if (t.endDate < t.startDate) {
      t.endDate = t.startDate;
    }
    if (!t.baselineStartDate) t.baselineStartDate = t.startDate;
    if (!t.baselineEndDate) t.baselineEndDate = t.endDate;
    if (!t.isMilestone && (!t.durationDays || t.durationDays < 1)) {
      t.durationDays = computeDurationDays(
        t.startDate,
        t.endDate,
        false,
        calendar,
        t.durationUnit === 'elapsed_days'
      );
    }
    if (t.estimatedHours <= 0 && !t.isMilestone) {
      t.estimatedHours = Math.max(1, t.durationDays) * (calendar.hoursPerDay || 8);
    }
  }

  // 2. Build hierarchy from explicit outlineLevel if present (e.g. from PDF X-indent or MPP OutlineLevel)
  const hasExplicitOutline = tasks.some((t) => (t.outlineLevel || 1) > 1);
  const hasExplicitParents = tasks.some((t) => Boolean(t.parentId));
  let inferredHierarchyCount = 0;

  if (hasExplicitOutline && !hasExplicitParents) {
    const stack: { outline: number; taskId: string }[] = [];
    for (const t of tasks) {
      const outline = Math.max(1, t.outlineLevel || 1);
      while (stack.length > 0 && stack[stack.length - 1].outline >= outline) {
        stack.pop();
      }
      t.parentId = stack.length > 0 ? stack[stack.length - 1].taskId : '';
      t.outlineLevel = outline;
      stack.push({ outline, taskId: t.id });
    }
  } else if (!hasExplicitParents && options.inferHierarchyFromDates && tasks.length >= 3) {
    // Non-destructive date-envelope fallback when an export stripped outline levels:
    // A task with no predecessors whose [startDate, endDate] strictly envelopes >= 2 following tasks
    // and spans longer than the immediate next task is inferred as a summary parent.
    const parentStack: { task: Task; outline: number }[] = [];

    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      // Pop parents whose date envelope no longer contains this task
      while (
        parentStack.length > 0 &&
        (t.startDate < parentStack[parentStack.length - 1].task.startDate ||
          t.endDate > parentStack[parentStack.length - 1].task.endDate)
      ) {
        parentStack.pop();
      }

      // Check how many contiguous following tasks fit inside t's date envelope
      let enclosedCount = 0;
      let hasStrictlyShorterChild = false;
      for (let j = i + 1; j < tasks.length; j++) {
        const next = tasks[j];
        if (next.startDate >= t.startDate && next.endDate <= t.endDate) {
          enclosedCount++;
          if (next.startDate > t.startDate || next.endDate < t.endDate) {
            hasStrictlyShorterChild = true;
          }
        } else {
          break;
        }
      }

      const top = parentStack[parentStack.length - 1];
      t.parentId = top ? top.task.id : '';
      t.outlineLevel = top ? top.outline + 1 : 1;

      const isLikelySummary =
        enclosedCount >= 2 &&
        hasStrictlyShorterChild &&
        t.dependencies.length === 0 &&
        !t.isMilestone;

      if (isLikelySummary) {
        parentStack.push({ task: t, outline: t.outlineLevel });
        inferredHierarchyCount++;
      }
    }
  }

  // 3. Compute accurate WBS codes and levels from parentId tree
  const parentIds = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  const childrenCountByParent = new Map<string, number>();
  const wbsById = new Map<string, string>();
  const depthById = new Map<string, number>();

  for (const t of tasks) {
    const pKey = t.parentId || '__root__';
    const seq = (childrenCountByParent.get(pKey) || 0) + 1;
    childrenCountByParent.set(pKey, seq);

    const parentWbs = t.parentId ? wbsById.get(t.parentId) : undefined;
    const parentDepth = t.parentId ? (depthById.get(t.parentId) ?? 0) : -1;
    const depth = parentDepth + 1;
    const wbs = parentWbs ? `${parentWbs}.${seq}` : String(seq);

    wbsById.set(t.id, wbs);
    depthById.set(t.id, depth);

    t.wbsCode = wbs;
    t.outlineLevel = depth + 1;
    t.level = depthToTaskLevel(depth);
  }

  // 4. DAG validation: prune self-links, unknown IDs, and cycles
  const validTaskIds = new Set(tasks.map((t) => t.id));
  let resolvedLinkCount = 0;

  for (const t of tasks) {
    if (t.dependencies.length === 0) continue;
    const safeDeps: DependencyLink[] = [];
    for (const dep of t.dependencies) {
      if (!validTaskIds.has(dep.predecessorId) || dep.predecessorId === t.id) continue;
      const candidateList = tasks.map((x) =>
        x.id === t.id ? { ...x, dependencies: safeDeps } : x
      );
      const check = validateNewDependency(candidateList, t.id, dep.predecessorId);
      if (check.valid) {
        safeDeps.push(dep);
        resolvedLinkCount++;
      }
    }
    t.dependencies = safeDeps;
  }

  return {
    tasks,
    summaryCount: parentIds.size,
    resolvedLinkCount,
    inferredHierarchyCount,
  };
}
