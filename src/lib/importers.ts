import {
  ActivityLog,
  DependencyLink,
  DependencyType,
  ExportValidationReport,
  GanttCustomColors,
  MppDiagnosticReport,
  MppInspectionResult,
  PriorityLevel,
  Project,
  RoundTripComparisonReport,
  Task,
  TaskLevel,
  TaskStatus,
  TimeEntry,
  UserPreferences,
} from '../types/project';
import { sanitizeId } from './sanitize';
import { resolveGanttColors } from './ganttThemes';
import {
  addDays,
  addWorkingDays,
  buildOrderedTaskTree,
  computeDurationDays,
  DEFAULT_PROJECT_CALENDAR,
  diffDays,
  formatShortDate,
  todayIsoDate,
} from './scheduler';
import {
  parsePredecessorExpressions,
  parseScheduleDate,
  parseScheduleDuration,
  reconcileImportedSchedule,
} from './scheduleParser';
import { loadPersistedAuthSession } from './deviceIdentity';

function getAuthJsonHeaders(): Record<string, string> {
  const token = loadPersistedAuthSession()?.token;
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

export type SupportedImportKind =
  | 'msproject_xml'
  | 'msproject_pdf'
  | 'excel'
  | 'csv'
  | 'totale_backup'
  | 'traxs_project'
  | 'mpp_unsupported'
  | 'mpp_native_extracted'
  | 'mpp_sidecar_parsed'
  | 'reference_attachment';

export interface ColumnMapping {
  name: string;
  wbsCode: string;
  level: string;
  startDate: string;
  endDate: string;
  durationDays: string;
  assigneeName: string;
  progress: string;
  priority: string;
  predecessors: string;
  isMilestone: string;
}

export interface ImportIssue {
  severity: 'warning' | 'error' | 'info';
  message: string;
  rowRef?: string;
}

export interface ParsedImportBundle {
  kind: SupportedImportKind;
  fileName: string;
  fileSizeBytes: number;
  projectName: string;
  projectDescription: string;
  startDate: string;
  targetEndDate: string;
  workingDaysNote: string;
  rawHeaders: string[];
  rawRows: Record<string, string>[];
  suggestedMapping: ColumnMapping;
  tasks: Task[];
  issues: ImportIssue[];
  unsupportedFeatures: string[];
  projectMeta?: Partial<Project>;
  mppInspection?: MppInspectionResult;
  backupPayload?: PortableWorkspaceBackup;
  nativeProjectPayload?: NativeTraxsProjectFile;
}

export interface PortableWorkspaceBackup {
  schemaVersion: '1.0' | '2.0';
  exportedAtIso: string;
  app: 'Totale Traxs';
  preferences?: Partial<UserPreferences>;
  projects: Project[];
  tasks: Task[];
  timeEntries: TimeEntry[];
  activityLogs: ActivityLog[];
}

export interface NativeTraxsProjectFile {
  schemaVersion: '2.0';
  format: 'totale-traxs-project';
  exportedAtIso: string;
  project: Project;
  tasks: Task[];
}

function parseDateFlexible(raw: unknown, fallback: string): string {
  return parseScheduleDate(raw) || fallback;
}

function mapOutlineLevelToTaskLevel(outlineLevel: number): TaskLevel {
  if (outlineLevel <= 1) return 'phase';
  if (outlineLevel === 2) return 'activity';
  if (outlineLevel === 3) return 'subactivity';
  return 'subtask';
}

function autoDetectMapping(headers: string[]): ColumnMapping {
  const find = (patterns: RegExp[]): string => {
    for (const p of patterns) {
      const hit = headers.find((h) => p.test(h.trim()));
      if (hit) return hit;
    }
    return '';
  };

  return {
    name: find([/^(task\s*name|task|activity|name|title|summary)/i, /name/i]),
    wbsCode: find([/^(wbs|outline\s*number|outline|code|id|#)/i]),
    level: find([/^(outline\s*level|level|type|tier)/i]),
    startDate: find([/^(start|begin|from)/i]),
    endDate: find([/^(finish|end|due|target)/i]),
    durationDays: find([/^(duration|days|length)/i]),
    assigneeName: find([/^(resource\s*names?|resource|assignee|owner|assigned|person)/i]),
    progress: find([/^(progress|complete|%)/i]),
    priority: find([/^(priority|importance)/i]),
    predecessors: find([/^(predecessor|depend|depends)/i]),
    isMilestone: find([/^(milestone)/i]),
  };
}

export function buildTasksFromTabularRows(
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  projectId: string,
  ownerId: string
): { tasks: Task[]; issues: ImportIssue[] } {
  const today = todayIsoDate();
  const issues: ImportIssue[] = [];
  const tempTasks: {
    task: Task;
    rawPred: string;
    rowNum: string;
    wbs: string;
    hasExplicitLevel: boolean;
  }[] = [];

  const keyToId = new Map<string, string>();
  const wbsToId = new Map<string, string>();

  rows.forEach((row, idx) => {
    const name = (mapping.name ? row[mapping.name] : '')?.trim();
    if (!name) {
      issues.push({
        severity: 'warning',
        message: `Row ${idx + 2} skipped because task name is empty.`,
        rowRef: `Row ${idx + 2}`,
      });
      return;
    }

    const id = sanitizeId(`${projectId}_imp_${idx + 1}`);
    const wbs = (mapping.wbsCode ? row[mapping.wbsCode] : '')?.trim() || `${idx + 1}`;
    const rawLevel = (mapping.level ? row[mapping.level] : '')?.trim().toLowerCase();

    const dotCount = (wbs.match(/\./g) || []).length;
    let outlineLevel = dotCount + 1;
    let hasExplicitLevel = dotCount > 0;
    let level: TaskLevel = 'activity';

    if (rawLevel === 'phase' || rawLevel === '1') {
      level = 'phase';
      outlineLevel = 1;
      hasExplicitLevel = true;
    } else if (rawLevel === 'activity' || rawLevel === '2') {
      level = 'activity';
      outlineLevel = 2;
      hasExplicitLevel = true;
    } else if (rawLevel === 'subactivity' || rawLevel === '3') {
      level = 'subactivity';
      outlineLevel = 3;
      hasExplicitLevel = true;
    } else if (rawLevel === 'subtask' || rawLevel === '4') {
      level = 'subtask';
      outlineLevel = 4;
      hasExplicitLevel = true;
    } else if (/^\d+$/.test(rawLevel)) {
      outlineLevel = Math.max(1, Number(rawLevel));
      level = mapOutlineLevelToTaskLevel(outlineLevel);
      hasExplicitLevel = true;
    } else {
      level = mapOutlineLevelToTaskLevel(outlineLevel);
    }

    const rawMilestone = (mapping.isMilestone ? row[mapping.isMilestone] : '')
      ?.trim()
      .toLowerCase();
    const rawDur = (mapping.durationDays ? row[mapping.durationDays] : '')?.trim();
    const parsedDur = parseScheduleDuration(rawDur, 5, 8);
    const isMilestone =
      rawMilestone === 'true' ||
      rawMilestone === 'yes' ||
      rawMilestone === '1' ||
      Boolean(parsedDur?.isMilestone);

    const parsedStart = parseScheduleDate(mapping.startDate ? row[mapping.startDate] : '');
    const parsedFinish = parseScheduleDate(mapping.endDate ? row[mapping.endDate] : '');
    const startDate = parsedStart || parsedFinish || addDays(today, idx * 2);

    let endDate =
      parsedFinish ||
      (isMilestone
        ? startDate
        : parsedDur
          ? addWorkingDays(startDate, Math.max(0, parsedDur.days - 1), DEFAULT_PROJECT_CALENDAR)
          : addWorkingDays(startDate, 4, DEFAULT_PROJECT_CALENDAR));

    if (endDate < startDate) {
      issues.push({
        severity: 'warning',
        message: `"${name}" had an end date earlier than start date; adjusted to match start date.`,
        rowRef: `Row ${idx + 2}`,
      });
      endDate = startDate;
    }

    const durationUnit = parsedDur?.unit || 'days';
    const durationDays =
      parsedDur !== null
        ? parsedDur.days
        : computeDurationDays(
            startDate,
            endDate,
            isMilestone,
            DEFAULT_PROJECT_CALENDAR,
            durationUnit === 'elapsed_days'
          );

    const rawProg = (mapping.progress ? row[mapping.progress] : '')?.replace('%', '').trim();
    const progress = Number.isFinite(Number(rawProg))
      ? Math.min(100, Math.max(0, Math.round(Number(rawProg))))
      : 0;

    const rawPrio = (mapping.priority ? row[mapping.priority] : '')?.trim().toLowerCase();
    const priority: PriorityLevel =
      rawPrio === 'critical' || rawPrio === 'high' || rawPrio === 'medium' || rawPrio === 'low'
        ? rawPrio
        : 'medium';

    const status: TaskStatus =
      progress >= 100 ? 'completed' : progress > 0 ? 'in_progress' : 'not_started';

    const assigneeName =
      (mapping.assigneeName ? row[mapping.assigneeName] : '')?.trim() || 'Unassigned';
    const rawPred = (mapping.predecessors ? row[mapping.predecessors] : '')?.trim() || '';
    const numericUid = /^\d+$/.test(wbs) ? Number(wbs) : idx + 1;

    const task: Task = {
      id,
      uid: numericUid,
      projectId,
      ownerId,
      parentId: '',
      wbsCode: wbs.slice(0, 32),
      outlineLevel,
      orderIndex: idx,
      level,
      name: name.slice(0, 200),
      description: '',
      schedulingMode: 'auto',
      startDate,
      endDate,
      baselineStartDate: startDate,
      baselineEndDate: endDate,
      durationDays,
      durationUnit,
      constraintType: 'ASAP',
      assigneeName: assigneeName.slice(0, 120),
      status,
      priority,
      progress,
      isMilestone,
      dependencies: [],
      estimatedHours: isMilestone ? 0 : durationDays * 8,
      actualHours: Math.round(((isMilestone ? 0 : durationDays * 8) * progress) / 100),
      checklist: [],
      comments: [],
      attachments: [],
    };

    keyToId.set(String(idx + 1), id);
    keyToId.set(String(numericUid), id);
    keyToId.set(wbs, id);
    wbsToId.set(wbs, id);
    tempTasks.push({ task, rawPred, rowNum: String(idx + 1), wbs, hasExplicitLevel });
  });

  for (const item of tempTasks) {
    if (item.wbs.includes('.')) {
      const parentWbs = item.wbs.slice(0, item.wbs.lastIndexOf('.'));
      const parentId = wbsToId.get(parentWbs);
      if (parentId && parentId !== item.task.id) {
        item.task.parentId = parentId;
      }
    }
    if (item.rawPred) {
      const { links, unresolvedTokens } = parsePredecessorExpressions(
        item.rawPred,
        keyToId,
        item.task.id,
        5
      );
      if (links.length === 0 && unresolvedTokens.length > 0) {
        issues.push({
          severity: 'info',
          message: `Predecessor "${item.rawPred}" on "${item.task.name}" did not match an imported row/WBS code.`,
          rowRef: item.wbs,
        });
      }
      item.task.dependencies = links;
    }
  }

  const hasAnyExplicitHierarchy = tempTasks.some(
    (item) => item.hasExplicitLevel || Boolean(item.task.parentId)
  );
  const reconciled = reconcileImportedSchedule(
    tempTasks.map((t) => t.task),
    {
      preserveDates: true,
      inferHierarchyFromDates: !hasAnyExplicitHierarchy,
      calendar: DEFAULT_PROJECT_CALENDAR,
    }
  );

  return { tasks: reconciled.tasks, issues };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Analyzes uploaded files (.mpp via Layer 3 backend inspector/sidecar, .xml via Layer 3 MSPDI parser,
 * .traxs.json, .json backup, .xlsx, .csv, PDF/images).
 */
export async function analyzeUploadedFile(
  file: File,
  projectId: string,
  ownerId: string
): Promise<ParsedImportBundle> {
  const lower = file.name.toLowerCase();
  const baseTitle =
    file.name
      .replace(/(\.traxs\.json|\.[^.]+)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Imported Project';
  const today = todayIsoDate();

  // 1. Native Binary .mpp — send to Layer 3 Document Engine for real OLE2 inspection / sidecar parse
  if (lower.endsWith('.mpp')) {
    const buf = await file.arrayBuffer();
    const base64Content = arrayBufferToBase64(buf);
    let mppInspection: MppInspectionResult | undefined;

    try {
      const resp = await fetch('/api/documents/inspect', {
        method: 'POST',
        headers: getAuthJsonHeaders(),
        body: JSON.stringify({ fileName: file.name, base64Content, projectId, ownerId }),
      });
      const data = await resp.json();
      if (
        (data.kind === 'mpp_sidecar_parsed' ||
          data.kind === 'mpp_native_extracted' ||
          data.kind === 'msproject_xml') &&
        Array.isArray(data.tasks) &&
        data.tasks.length > 0
      ) {
        const importKind: SupportedImportKind =
          data.kind === 'mpp_sidecar_parsed'
            ? 'mpp_sidecar_parsed'
            : data.kind === 'msproject_xml'
              ? 'msproject_xml'
              : 'mpp_native_extracted';
        return {
          kind: importKind,
          fileName: file.name,
          fileSizeBytes: file.size,
          projectName: data.project?.name || baseTitle,
          projectDescription:
            importKind === 'mpp_native_extracted'
              ? `Automatically extracted from binary Microsoft Project file (${file.name})`
              : `Imported natively from ${file.name}`,
          startDate: data.project?.startDate || today,
          targetEndDate: data.project?.targetEndDate || addDays(today, 30),
          workingDaysNote:
            data.project?.calendar?.name ||
            data.inspection?.mppVersionHint ||
            'Imported project calendar',
          rawHeaders: [],
          rawRows: [],
          suggestedMapping: autoDetectMapping([]),
          tasks: data.tasks,
          projectMeta: data.project,
          mppInspection: data.inspection,
          issues: (data.issues || []).map(
            (i: { severity: 'error' | 'warning' | 'info'; message: string }) => ({
              severity: i.severity,
              message: i.message,
            })
          ),
          unsupportedFeatures: data.unsupportedFeatures || [],
        };
      }
      mppInspection = data.inspection;
    } catch {
      // Fallback offline inspection note
    }

    return {
      kind: 'mpp_unsupported',
      fileName: file.name,
      fileSizeBytes: file.size,
      projectName: baseTitle,
      projectDescription: '',
      startDate: today,
      targetEndDate: addDays(today, 30),
      workingDaysNote: mppInspection?.mppVersionHint || 'Microsoft Project Binary Container (.mpp)',
      rawHeaders: [],
      rawRows: [],
      suggestedMapping: autoDetectMapping([]),
      tasks: [],
      mppInspection,
      issues: [
        {
          severity: mppInspection?.isValidOle2 ? 'warning' : 'error',
          message:
            mppInspection?.message ||
            'Binary .mpp decoding requires an external Aspose.Tasks (.NET) or MPXJ sidecar via MPP_SIDECAR_URL.',
        },
        {
          severity: 'info',
          message:
            mppInspection?.recommendedAction ||
            'Export from Microsoft Project via File → Save As → XML Format (*.xml) for full lossless import, or attach this .mpp as a reference file.',
        },
      ],
      unsupportedFeatures: [
        'Direct binary .mpp decoding without MPP_SIDECAR_URL configured (Aspose.Tasks .NET / MPXJ sidecar).',
        'Totale Traxs never fabricates tasks or fakes .mpp compatibility.',
      ],
    };
  }

  // 2. Microsoft Project PDF printout extraction (falls back cleanly to reference_attachment if non-schedule PDF)
  if (lower.endsWith('.pdf')) {
    try {
      const buf = await file.arrayBuffer();
      const base64Content = arrayBufferToBase64(buf);
      const resp = await fetch('/api/documents/inspect', {
        method: 'POST',
        headers: getAuthJsonHeaders(),
        body: JSON.stringify({ fileName: file.name, base64Content, projectId, ownerId }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.kind === 'msproject_pdf' && Array.isArray(data.tasks) && data.tasks.length > 0) {
          return {
            kind: 'msproject_pdf',
            fileName: file.name,
            fileSizeBytes: file.size,
            projectName: data.project?.name || baseTitle,
            projectDescription: `Extracted directly from Microsoft Project PDF schedule (${file.name})`,
            startDate: data.project?.startDate || today,
            targetEndDate: data.project?.targetEndDate || addDays(today, 30),
            workingDaysNote: `MS Project PDF Schedule · ${data.tablePages || 1} table page(s) · Original dates preserved`,
            rawHeaders: [],
            rawRows: [],
            suggestedMapping: autoDetectMapping([]),
            tasks: data.tasks,
            projectMeta: data.project,
            issues: (data.issues || []).map(
              (i: { severity: 'error' | 'warning' | 'info'; message: string }) => ({
                severity: i.severity,
                message: i.message,
              })
            ),
            unsupportedFeatures: data.unsupportedFeatures || [],
          };
        }
      }
    } catch {
      // Fall back cleanly to reference_attachment below
    }

    return {
      kind: 'reference_attachment',
      fileName: file.name,
      fileSizeBytes: file.size,
      projectName: baseTitle,
      projectDescription: 'Reference PDF attachment',
      startDate: today,
      targetEndDate: addDays(today, 14),
      workingDaysNote:
        'Reference attachment only — no structured MS Project schedule table detected.',
      rawHeaders: [],
      rawRows: [],
      suggestedMapping: autoDetectMapping([]),
      tasks: [],
      issues: [
        {
          severity: 'info',
          message:
            'No structured Microsoft Project task table was found in this PDF. You can attach it as a project reference file.',
        },
      ],
      unsupportedFeatures: [
        'Automatic Gantt bar extraction from scanned or non-schedule PDF files.',
      ],
    };
  }

  // 2b. Reference image attachments (PNG, JPG, WEBP, GIF)
  if (/\.(png|jpg|jpeg|webp|gif)$/.test(lower)) {
    return {
      kind: 'reference_attachment',
      fileName: file.name,
      fileSizeBytes: file.size,
      projectName: baseTitle,
      projectDescription: 'Reference file attachment',
      startDate: today,
      targetEndDate: addDays(today, 14),
      workingDaysNote:
        'Reference attachment only — does not contain structured editable schedule rows.',
      rawHeaders: [],
      rawRows: [],
      suggestedMapping: autoDetectMapping([]),
      tasks: [],
      issues: [
        {
          severity: 'info',
          message:
            'Image files are stored as project reference attachments rather than fabricated schedule tasks.',
        },
      ],
      unsupportedFeatures: ['Automatic Gantt bar extraction from flat image files.'],
    };
  }

  // 3. Native .traxs.json project file OR Portable Workspace Backup .json
  if (lower.endsWith('.json')) {
    const text = await file.text();
    try {
      const parsed = JSON.parse(text);
      if (
        parsed &&
        parsed.format === 'totale-traxs-project' &&
        parsed.project &&
        Array.isArray(parsed.tasks)
      ) {
        const nativePayload = parsed as NativeTraxsProjectFile;
        return {
          kind: 'traxs_project',
          fileName: file.name,
          fileSizeBytes: file.size,
          projectName: nativePayload.project.name || baseTitle,
          projectDescription:
            nativePayload.project.description || 'Opened from native .traxs.json file',
          startDate: nativePayload.project.startDate || today,
          targetEndDate: nativePayload.project.targetEndDate || addDays(today, 30),
          workingDaysNote:
            nativePayload.project.calendar?.name || 'Full native Totale Traxs V2 schedule',
          rawHeaders: [],
          rawRows: [],
          suggestedMapping: autoDetectMapping([]),
          tasks: nativePayload.tasks,
          projectMeta: nativePayload.project,
          nativeProjectPayload: nativePayload,
          issues: [
            {
              severity: 'info',
              message: `Verified native Totale Traxs V2 project file (${nativePayload.tasks.length} tasks, ${(nativePayload.project.baselines || []).length} baseline(s), ${(nativePayload.project.resources || []).length} resource(s)).`,
            },
          ],
          unsupportedFeatures: [],
        };
      }
      if (parsed && parsed.app === 'Totale Traxs' && Array.isArray(parsed.projects)) {
        const backup = parsed as PortableWorkspaceBackup;
        return {
          kind: 'totale_backup',
          fileName: file.name,
          fileSizeBytes: file.size,
          projectName: `Workspace Backup (${backup.projects.length} projects)`,
          projectDescription: `Exported ${backup.exportedAtIso || 'previously'}`,
          startDate: today,
          targetEndDate: addDays(today, 30),
          workingDaysNote: 'Full workspace backup bundle',
          rawHeaders: [],
          rawRows: [],
          suggestedMapping: autoDetectMapping([]),
          tasks: backup.tasks || [],
          issues: [
            {
              severity: 'info',
              message: `Verified portable backup containing ${backup.projects.length} projects, ${(backup.tasks || []).length} tasks, and ${(backup.timeEntries || []).length} time entries.`,
            },
          ],
          unsupportedFeatures: [],
          backupPayload: backup,
        };
      }
    } catch {
      // fall through
    }
    return {
      kind: 'totale_backup',
      fileName: file.name,
      fileSizeBytes: file.size,
      projectName: baseTitle,
      projectDescription: '',
      startDate: today,
      targetEndDate: addDays(today, 30),
      workingDaysNote: '',
      rawHeaders: [],
      rawRows: [],
      suggestedMapping: autoDetectMapping([]),
      tasks: [],
      issues: [
        {
          severity: 'error',
          message:
            'This JSON file is not a valid Totale Traxs project (.traxs.json) or workspace backup.',
        },
      ],
      unsupportedFeatures: [],
    };
  }

  // 4. Microsoft Project XML (.xml) — prefer Layer 3 backend full MSPDI parser, fallback to client XMLParser
  if (lower.endsWith('.xml')) {
    const xmlText = await file.text();
    try {
      const resp = await fetch('/api/documents/inspect', {
        method: 'POST',
        headers: getAuthJsonHeaders(),
        body: JSON.stringify({ fileName: file.name, xmlContent: xmlText, projectId, ownerId }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const cal = data.project?.calendar || DEFAULT_PROJECT_CALENDAR;
        return {
          kind: 'msproject_xml',
          fileName: file.name,
          fileSizeBytes: file.size,
          projectName: data.project?.name || baseTitle,
          projectDescription: `Imported from Microsoft Project XML (${file.name})`,
          startDate: data.project?.startDate || today,
          targetEndDate: data.project?.targetEndDate || addDays(today, 30),
          workingDaysNote: `${cal.name} (${cal.workingDays?.length || 5}d/wk, ${cal.hoursPerDay || 8}h/d, ${cal.holidays?.length || 0} holidays)`,
          rawHeaders: [],
          rawRows: [],
          suggestedMapping: autoDetectMapping([]),
          tasks: data.tasks || [],
          projectMeta: data.project,
          issues: (data.issues || []).map(
            (i: { severity: 'error' | 'warning' | 'info'; message: string }) => ({
              severity: i.severity,
              message: i.message,
            })
          ),
          unsupportedFeatures: data.unsupportedFeatures || [],
        };
      }
    } catch {
      // Fallback to client-side parser when offline
    }

    const { XMLParser } = await import('fast-xml-parser');
    const parser = new XMLParser({
      ignoreAttributes: false,
      parseTagValue: true,
      trimValues: true,
    });
    const parsed = parser.parse(xmlText);
    const projNode = parsed?.Project || parsed?.project;
    if (!projNode) {
      return {
        kind: 'msproject_xml',
        fileName: file.name,
        fileSizeBytes: file.size,
        projectName: baseTitle,
        projectDescription: '',
        startDate: today,
        targetEndDate: addDays(today, 30),
        workingDaysNote: '',
        rawHeaders: [],
        rawRows: [],
        suggestedMapping: autoDetectMapping([]),
        tasks: [],
        issues: [
          {
            severity: 'error',
            message:
              'Missing <Project> root element. Ensure the XML uses Microsoft Project MSPDI schema.',
          },
        ],
        unsupportedFeatures: [],
      };
    }

    const rawTasksNode = projNode.Tasks?.Task;
    const xmlTasks: Record<string, unknown>[] = Array.isArray(rawTasksNode)
      ? rawTasksNode
      : rawTasksNode
        ? [rawTasksNode]
        : [];
    const validXmlTasks = xmlTasks.filter(
      (t) => Number(t.UID ?? 0) !== 0 && String(t.Name || '').trim().length > 0
    );
    const uidToTaskId = new Map<string, string>();
    validXmlTasks.forEach((t, idx) => {
      const uidVal =
        typeof t.UID === 'string' || typeof t.UID === 'number' ? String(t.UID) : String(idx + 1);
      uidToTaskId.set(uidVal, sanitizeId(`${projectId}_xml_${uidVal}`));
    });
    const levelStack: { outline: number; taskId: string }[] = [];
    const builtTasks: Task[] = validXmlTasks.map((t, idx) => {
      const uidStr = String(t.UID ?? idx + 1);
      const taskId = uidToTaskId.get(uidStr)!;
      const outline = Math.max(1, Number(t.OutlineLevel ?? 1));
      while (levelStack.length > 0 && levelStack[levelStack.length - 1].outline >= outline) {
        levelStack.pop();
      }
      const parentId = levelStack.length > 0 ? levelStack[levelStack.length - 1].taskId : '';
      levelStack.push({ outline, taskId });
      const isMilestone = Number(t.Milestone ?? 0) === 1;
      const startDate = parseDateFlexible(t.Start, today);
      const endDate = parseDateFlexible(t.Finish, startDate);
      const dur = computeDurationDays(startDate, endDate, isMilestone);
      const progress = Math.min(100, Math.max(0, Math.round(Number(t.PercentComplete ?? 0))));
      return {
        id: taskId,
        uid: Number(t.UID ?? idx + 1),
        projectId,
        ownerId,
        parentId,
        wbsCode: String(t.WBS || t.OutlineNumber || idx + 1).slice(0, 32),
        outlineLevel: outline,
        orderIndex: idx,
        level: mapOutlineLevelToTaskLevel(outline),
        name: String(t.Name).slice(0, 200),
        description: String(t.Notes || '').slice(0, 3000),
        schedulingMode: Number(t.Manual ?? 0) === 1 ? 'manual' : 'auto',
        startDate,
        endDate: endDate < startDate ? startDate : endDate,
        baselineStartDate: startDate,
        baselineEndDate: endDate < startDate ? startDate : endDate,
        durationDays: dur,
        assigneeName: 'Unassigned',
        status: progress >= 100 ? 'completed' : progress > 0 ? 'in_progress' : 'not_started',
        priority: 'medium',
        progress,
        isMilestone,
        dependencies: [],
        estimatedHours: dur * 8,
        actualHours: Math.round((dur * 8 * progress) / 100),
        checklist: [],
        comments: [],
        attachments: [],
      };
    });

    return {
      kind: 'msproject_xml',
      fileName: file.name,
      fileSizeBytes: file.size,
      projectName: String(projNode.Title || projNode.Name || baseTitle).slice(0, 160),
      projectDescription: `Imported from Microsoft Project XML (${file.name})`,
      startDate: parseDateFlexible(projNode.StartDate, builtTasks[0]?.startDate || today),
      targetEndDate: parseDateFlexible(projNode.FinishDate, addDays(today, 21)),
      workingDaysNote: 'Offline fallback XML parser',
      rawHeaders: [],
      rawRows: [],
      suggestedMapping: autoDetectMapping([]),
      tasks: builtTasks,
      issues: [],
      unsupportedFeatures: [],
    };
  }

  // 5. Excel (.xlsx, .xls) or CSV (.csv)
  const buffer = await file.arrayBuffer();
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const headers = rawObjects.length > 0 ? Object.keys(rawObjects[0]) : [];
  const rawRows: Record<string, string>[] = rawObjects.map((r) => {
    const out: Record<string, string> = {};
    for (const h of headers) {
      const val = r[h];
      out[h] = val instanceof Date ? val.toISOString().slice(0, 10) : String(val ?? '');
    }
    return out;
  });

  const mapping = autoDetectMapping(headers);
  const { tasks, issues } = buildTasksFromTabularRows(rawRows, mapping, projectId, ownerId);

  if (workbook.SheetNames.length > 1) {
    issues.push({
      severity: 'info',
      message: `Workbook has ${workbook.SheetNames.length} sheets; reading primary sheet "${firstSheetName}".`,
    });
  }

  const startDate = tasks.reduce((min, t) => (t.startDate < min ? t.startDate : min), today);
  const targetEndDate = tasks.reduce(
    (max, t) => (t.endDate > max ? t.endDate : max),
    addDays(today, 21)
  );

  return {
    kind: lower.endsWith('.csv') ? 'csv' : 'excel',
    fileName: file.name,
    fileSizeBytes: file.size,
    projectName: baseTitle,
    projectDescription: `Imported from ${lower.endsWith('.csv') ? 'CSV' : 'Excel'} (${file.name})`,
    startDate,
    targetEndDate,
    workingDaysNote: 'Standard Mon–Fri working week applied',
    rawHeaders: headers,
    rawRows,
    suggestedMapping: mapping,
    tasks,
    issues,
    unsupportedFeatures: lower.endsWith('.xlsx')
      ? ['Spreadsheet cell formulas are imported as their evaluated values.']
      : [],
  };
}

/**
 * Calls the backend forensic diagnostic inspector with an optional binary .mpp file
 * and/or an external .html analysis file (never executes uploaded HTML).
 */
export async function runMppDiagnostics(
  mppFile: File | null,
  htmlFile: File | null,
  projectId: string,
  ownerId: string
): Promise<MppDiagnosticReport> {
  if (!mppFile && !htmlFile) {
    throw new Error('Select at least one .mpp or .html file to inspect.');
  }

  let base64Content: string | undefined;
  if (mppFile) {
    const ab = await mppFile.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    base64Content = btoa(binary);
  }

  let htmlContent: string | undefined;
  if (htmlFile) {
    htmlContent = await htmlFile.text();
  }

  const resp = await fetch('/api/documents/mpp-diagnostics', {
    method: 'POST',
    headers: getAuthJsonHeaders(),
    body: JSON.stringify({
      fileName: mppFile?.name || '',
      base64Content,
      htmlContent,
      htmlFileName: htmlFile?.name || '',
      projectId,
      ownerId,
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.error || 'Diagnostic inspection failed.');
  }

  return (await resp.json()) as MppDiagnosticReport;
}

/**
 * Converts a successful MPP diagnostic extraction directly into a ParsedImportBundle
 * so the user can proceed straight into the standard Import Preview & Gantt commit flow.
 */
export function buildBundleFromDiagnosticReport(report: MppDiagnosticReport): ParsedImportBundle {
  const today = todayIsoDate();
  const tasks = report.extractedTasks || [];
  const startDate = report.extractionSummary.startDate || tasks[0]?.startDate || today;
  const targetEndDate =
    report.extractionSummary.endDate || tasks[tasks.length - 1]?.endDate || addDays(today, 21);
  const baseTitle =
    report.extractedProject?.name ||
    report.fileName.replace(/\.mpp$/i, '') ||
    'Imported MS Project';

  return {
    kind: 'mpp_native_extracted',
    fileName: report.fileName,
    fileSizeBytes: report.fileSizeBytes,
    projectName: baseTitle,
    projectDescription: `Extracted directly from native binary MS Project (${report.fileName}) via MPP Diagnostics`,
    projectMeta: report.extractedProject,
    startDate,
    targetEndDate,
    workingDaysNote: `Native MPP14/OLE2 extraction (${report.taskStreamProbe.parserStrategy})`,
    rawHeaders: [],
    rawRows: [],
    suggestedMapping: autoDetectMapping([]),
    tasks,
    issues: report.extractionSummary.issues.map((i) => ({
      severity: i.severity,
      message: i.message,
    })),
    unsupportedFeatures: report.extractedUnsupportedFeatures || [],
    mppInspection: {
      isValidOle2: report.container.isValidOle2,
      detectedFormat: 'Microsoft Project Binary Container (OLE2 / CFBF)',
      mppVersionHint: report.container.mppVersionHint,
      sidecarConfigured: false,
      sidecarParsed: false,
      nativeExtracted: tasks.length > 0,
      extractedTaskCount: tasks.length,
      extractedResourceCount: report.extractionSummary.resourceCount,
      streamsDetected: report.container.streams.slice(0, 14).map((s) => s.path),
      message: `Verified ${report.container.mppVersionHint}. Extracted ${tasks.length} tasks and ${report.extractionSummary.resolvedLinkCount} predecessor links.`,
      recommendedAction: 'Review the extracted schedule and create your editable Gantt project.',
    },
  };
}

// === V2 Exporters (MSPDI XML via Layer 3, Native .traxs.json, Excel, CSV, SVG Gantt, Print/PDF, MPP Sidecar) ===

export async function validateAndExportMsProjectXml(
  project: Project,
  tasks: Task[]
): Promise<{ validation?: ExportValidationReport }> {
  const safeSlug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'project';
  try {
    const resp = await fetch('/api/documents/export-xml', {
      method: 'POST',
      headers: getAuthJsonHeaders(),
      body: JSON.stringify({ project, tasks }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { xml: string; validation: ExportValidationReport };
      triggerDownload(
        new Blob([data.xml], { type: 'application/xml;charset=utf-8' }),
        `${safeSlug}.xml`
      );
      return { validation: data.validation };
    }
  } catch {
    // Offline fallback below
  }
  exportProjectToMsProjectXml(project, tasks);
  return {};
}

export async function requestNativeMppExport(
  project: Project,
  tasks: Task[]
): Promise<{ ok: boolean; message: string; recommendedFallback?: string }> {
  try {
    const resp = await fetch('/api/documents/export-mpp', {
      method: 'POST',
      headers: getAuthJsonHeaders(),
      body: JSON.stringify({ project, tasks }),
    });
    if (resp.ok) {
      const blob = await resp.blob();
      const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'project';
      triggerDownload(blob, `${slug}.mpp`);
      return { ok: true, message: `Native binary ${slug}.mpp downloaded via MPP sidecar.` };
    }
    const err = await resp.json().catch(() => ({}));
    return {
      ok: false,
      message:
        err.message ||
        'Native binary .mpp writer is not configured (requires MPP_SIDECAR_URL with Aspose.Tasks).',
      recommendedFallback: err.recommendedFallback,
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach the Document Processing backend.',
    };
  }
}

export async function runBackendRoundTripCheck(
  project: Project,
  tasks: Task[]
): Promise<{ report: RoundTripComparisonReport; xmlBytes: number }> {
  const resp = await fetch('/api/documents/roundtrip-compare', {
    method: 'POST',
    headers: getAuthJsonHeaders(),
    body: JSON.stringify({ testXmlRoundTrip: true, project, sourceTasks: tasks }),
  });
  if (!resp.ok) {
    throw new Error('Round-trip verification endpoint returned an error.');
  }
  return resp.json();
}

export function exportProjectToTraxsJson(project: Project, tasks: Task[]): void {
  const payload: NativeTraxsProjectFile = {
    schemaVersion: '2.0',
    format: 'totale-traxs-project',
    exportedAtIso: new Date().toISOString(),
    project,
    tasks,
  };
  const safeSlug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'project';
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
    `${safeSlug}.traxs.json`
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportProjectToMsProjectXml(project: Project, tasks: Task[]): void {
  const active = tasks
    .filter((t) => t.status !== 'archived')
    .toSorted((a, b) => a.orderIndex - b.orderIndex);
  const idToUid = new Map<string, number>();
  active.forEach((t, i) => idToUid.set(t.id, t.uid || i + 1));

  const levelToOutline: Record<TaskLevel, number> = {
    phase: 1,
    activity: 2,
    subactivity: 3,
    subtask: 4,
  };
  const typeToCode: Record<DependencyType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };

  const taskXml = active
    .map((t, i) => {
      const uid = idToUid.get(t.id) || i + 1;
      const preds = t.dependencies
        .map((d) => {
          const pUid = idToUid.get(d.predecessorId);
          if (!pUid) return '';
          return `      <PredecessorLink>
        <PredecessorUID>${pUid}</PredecessorUID>
        <Type>${typeToCode[d.type]}</Type>
        <LinkLag>${(d.lagDays || 0) * 4800}</LinkLag>
      </PredecessorLink>`;
        })
        .filter(Boolean)
        .join('\n');

      return `    <Task>
      <UID>${uid}</UID>
      <ID>${i + 1}</ID>
      <Name>${escapeXml(t.name)}</Name>
      <WBS>${escapeXml(t.wbsCode)}</WBS>
      <OutlineLevel>${t.outlineLevel || levelToOutline[t.level]}</OutlineLevel>
      <Manual>${t.schedulingMode === 'manual' ? 1 : 0}</Manual>
      <Start>${t.startDate}T08:00:00</Start>
      <Finish>${t.endDate}T17:00:00</Finish>
      <Duration>PT${(t.isMilestone ? 0 : Math.max(1, t.durationDays)) * 8}H0M0S</Duration>
      <Milestone>${t.isMilestone ? 1 : 0}</Milestone>
      <PercentComplete>${Math.round(t.progress)}</PercentComplete>
      <Notes>${escapeXml(t.description)}</Notes>
${preds}
    </Task>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>${escapeXml(project.name)}</Name>
  <Title>${escapeXml(project.name)}</Title>
  <StartDate>${project.startDate}T08:00:00</StartDate>
  <FinishDate>${project.targetEndDate}T17:00:00</FinishDate>
  <Tasks>
    <Task>
      <UID>0</UID>
      <ID>0</ID>
      <Name>${escapeXml(project.name)}</Name>
      <OutlineLevel>0</OutlineLevel>
      <Start>${project.startDate}T08:00:00</Start>
      <Finish>${project.targetEndDate}T17:00:00</Finish>
    </Task>
${taskXml}
  </Tasks>
</Project>`;

  triggerDownload(
    new Blob([xml], { type: 'application/xml;charset=utf-8' }),
    `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xml`
  );
}

export async function exportProjectToSpreadsheet(
  project: Project,
  tasks: Task[],
  format: 'xlsx' | 'csv'
): Promise<void> {
  const XLSX = await import('xlsx');
  const active = tasks
    .filter((t) => t.status !== 'archived')
    .toSorted((a, b) => a.orderIndex - b.orderIndex);
  const idToWbs = new Map(active.map((t) => [t.id, t.wbsCode]));

  const rows = active.map((t) => ({
    WBS: t.wbsCode,
    Level: t.level,
    Mode: t.schedulingMode || 'auto',
    Name: t.name,
    Start: t.startDate,
    Finish: t.endDate,
    BaselineStart: t.baselineStartDate,
    BaselineFinish: t.baselineEndDate,
    DurationDays: t.durationDays,
    Constraint: t.constraintType || 'ASAP',
    Deadline: t.deadline || '',
    Milestone: t.isMilestone ? 'Yes' : 'No',
    Progress: `${t.progress}%`,
    Status: t.status,
    Priority: t.priority,
    Assignee: t.assigneeName,
    Predecessors: t.dependencies
      .map(
        (d) =>
          `${idToWbs.get(d.predecessorId) || d.predecessorId}${d.type}${
            d.lagDays ? (d.lagDays > 0 ? `+${d.lagDays}d` : `${d.lagDays}d`) : ''
          }`
      )
      .join(', '),
    EstimatedHours: t.estimatedHours,
    ActualHours: t.actualHours,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Schedule');

  const safeSlug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeSlug}.csv`);
  } else {
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    triggerDownload(
      new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${safeSlug}.xlsx`
    );
  }
}

/**
 * Exports an editorial Vector SVG Gantt Chart using the active Gantt color theme.
 */
export function exportProjectToGanttSvg(
  project: Project,
  tasks: Task[],
  colors?: GanttCustomColors
): void {
  const palette = colors || resolveGanttColors();
  const tree = buildOrderedTaskTree(tasks, new Set(), false);
  const labelW = 280;
  const rowH = 30;
  const headerH = 56;
  const pxPerDay = 14;

  let minD = project.startDate || todayIsoDate();
  let maxD = project.targetEndDate || addDays(minD, 30);
  for (const { task } of tree) {
    if (task.startDate < minD) minD = task.startDate;
    if (task.endDate > maxD) maxD = task.endDate;
  }
  const startIso = addDays(minD, -3);
  const totalDays = Math.max(20, diffDays(startIso, maxD) + 10);
  const width = labelW + totalDays * pxPerDay + 40;
  const height = headerH + Math.max(1, tree.length) * rowH + 36;

  const rowsSvg = tree
    .map(({ task, depth, hasChildren }, idx) => {
      const y = headerH + idx * rowH;
      const x1 = labelW + diffDays(startIso, task.startDate) * pxPerDay;
      const span = task.isMilestone ? 0 : Math.max(1, diffDays(task.startDate, task.endDate) + 1);
      const w = Math.max(8, span * pxPerDay);
      const progW = Math.round((w * task.progress) / 100);

      const bar = hasChildren
        ? `<rect x="${x1}" y="${y + 11}" width="${w}" height="6" fill="${palette.summary}" />`
        : task.isMilestone
          ? `<polygon points="${x1},${y + 8} ${x1 + 7},${y + 15} ${x1},${y + 22} ${x1 - 7},${y + 15}" fill="${palette.milestone}" />`
          : `<rect x="${x1}" y="${y + 7}" width="${w}" height="15" fill="${palette.standardBg}" stroke="${palette.standardBorder}" stroke-width="0.9" />
           <rect x="${x1}" y="${y + 7}" width="${progW}" height="15" fill="${palette.progressFill}" opacity="0.9" />`;

      return `<line x1="0" y1="${y + rowH}" x2="${width}" y2="${y + rowH}" stroke="#EFECE6" stroke-width="1" />
        <text x="${14 + depth * 12}" y="${y + 19}" font-family="system-ui, sans-serif" font-size="11" fill="#141413" font-weight="${hasChildren ? '600' : '400'}">${escapeXml(`${task.wbsCode} ${task.name}`.slice(0, 38))}</text>
        ${bar}`;
    })
    .join('\n');

  const ticks: string[] = [];
  for (let i = 0; i < totalDays; i += 7) {
    const x = labelW + i * pxPerDay;
    ticks.push(
      `<line x1="${x}" y1="${headerH - 18}" x2="${x}" y2="${height - 20}" stroke="#F0EFEA" stroke-width="1" />
       <text x="${x + 3}" y="${headerH - 6}" font-family="monospace" font-size="10" fill="#666560">${escapeXml(formatShortDate(addDays(startIso, i)))}</text>`
    );
  }

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#FAFAF8" />
  <rect x="0" y="0" width="${width}" height="${headerH}" fill="#FFFFFF" />
  <line x1="0" y1="${headerH}" x2="${width}" y2="${headerH}" stroke="#E6E5E0" stroke-width="1" />
  <line x1="${labelW}" y1="0" x2="${labelW}" y2="${height}" stroke="#E6E5E0" stroke-width="1" />
  <text x="14" y="24" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#141413">${escapeXml(project.name)}</text>
  <text x="14" y="42" font-family="monospace" font-size="10" fill="#666560">${escapeXml(`${project.startDate} → ${project.targetEndDate} · Totale Traxs Gantt Export`)}</text>
  ${ticks.join('\n')}
  ${rowsSvg}
</svg>`;

  const safeSlug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'gantt';
  triggerDownload(
    new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    `${safeSlug}-gantt.svg`
  );
}

export function exportPortableWorkspaceBackup(backup: PortableWorkspaceBackup): void {
  const json = JSON.stringify(backup, null, 2);
  triggerDownload(
    new Blob([json], { type: 'application/json;charset=utf-8' }),
    `totale-traxs-backup-${todayIsoDate()}.json`
  );
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
