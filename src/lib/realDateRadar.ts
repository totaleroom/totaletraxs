import { ScheduledTaskAnalysis, Task } from '../types/project';
import { todayIsoDate } from './scheduler';

export type RealDateAlertKind = 'overdue' | 'today_active' | 'none';

export interface RealDateTaskAlert {
  task: Task;
  kind: Exclude<RealDateAlertKind, 'none'>;
  startDate: string;
  endDate: string;
}

export interface ProjectRealDateSummary {
  todayIso: string;
  overdueTasks: RealDateTaskAlert[];
  todayTasks: RealDateTaskAlert[];
  allAlerts: RealDateTaskAlert[];
  alertKindByTaskId: Map<string, RealDateAlertKind>;
}

/**
 * Evaluates whether a non-completed, non-summary task intersects today's real date
 * (currently running today OR already past its finish date / overdue).
 */
export function getTaskRealDateAlertKind(
  task: Task,
  analysis?: ScheduledTaskAnalysis,
  todayIso: string = todayIsoDate()
): RealDateAlertKind {
  if (task.status === 'completed' || task.status === 'archived') return 'none';
  if (analysis?.isSummary) return 'none';

  const start = (analysis?.effectiveStartDate || task.startDate || '').slice(0, 10);
  const end = (analysis?.effectiveEndDate || task.endDate || '').slice(0, 10);

  if (end && end < todayIso) {
    return 'overdue';
  }
  if (start && end && start <= todayIso && end >= todayIso) {
    return 'today_active';
  }
  if ((!start && end === todayIso) || (start === todayIso && !end)) {
    return 'today_active';
  }
  return 'none';
}

export function computeProjectRealDateSummary(
  tasks: Task[],
  analysisMap: Map<string, ScheduledTaskAnalysis>,
  todayIso: string = todayIsoDate()
): ProjectRealDateSummary {
  const overdueTasks: RealDateTaskAlert[] = [];
  const todayTasks: RealDateTaskAlert[] = [];
  const alertKindByTaskId = new Map<string, RealDateAlertKind>();

  for (const task of tasks) {
    const analysis = analysisMap.get(task.id);
    const kind = getTaskRealDateAlertKind(task, analysis, todayIso);
    alertKindByTaskId.set(task.id, kind);
    if (kind === 'none') continue;

    const entry: RealDateTaskAlert = {
      task,
      kind,
      startDate: analysis?.effectiveStartDate || task.startDate,
      endDate: analysis?.effectiveEndDate || task.endDate,
    };
    if (kind === 'overdue') {
      overdueTasks.push(entry);
    } else {
      todayTasks.push(entry);
    }
  }

  return {
    todayIso,
    overdueTasks,
    todayTasks,
    allAlerts: [...overdueTasks, ...todayTasks],
    alertKindByTaskId,
  };
}

export interface TaskMessageIndicatorInfo {
  hasNote: boolean;
  hasDescription: boolean;
  hasChecklist: boolean;
  hasComments: boolean;
  hasAny: boolean;
  previewNote: string;
  checklistDone: number;
  checklistTotal: number;
  commentCount: number;
}

export function getTaskMessageIndicatorInfo(task: Task): TaskMessageIndicatorInfo {
  const inlineNote = (task.note || '').trim();
  const desc = (task.description || '').trim();
  const checklist = task.checklist || [];
  const comments = task.comments || [];
  const checklistDone = checklist.filter((c) => c.done).length;
  const checklistTotal = checklist.length;
  const hasNote = inlineNote.length > 0;
  const hasDescription = desc.length > 0;
  const hasChecklist = checklistTotal > 0;
  const hasComments = comments.length > 0;
  return {
    hasNote,
    hasDescription,
    hasChecklist,
    hasComments,
    hasAny: hasNote || hasDescription || hasChecklist || hasComments,
    previewNote: inlineNote || desc,
    checklistDone,
    checklistTotal,
    commentCount: comments.length,
  };
}
