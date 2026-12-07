export type ProjectStatus =
  | 'planning'
  | 'active'
  | 'at_risk'
  | 'on_hold'
  | 'completed'
  | 'archived';
export type PriorityLevel = 'low' | 'medium' | 'high' | 'critical';
export type ProgressRollupMode = 'weighted' | 'average' | 'manual';

export type TaskLevel = 'phase' | 'activity' | 'subactivity' | 'subtask';
export type TaskStatus =
  | 'not_started'
  | 'in_progress'
  | 'blocked'
  | 'in_review'
  | 'completed'
  | 'archived';
export type TaskHighlightColor = 'none' | 'amber' | 'sage' | 'sky' | 'rose' | 'lavender' | 'sand';
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';
export type SchedulingMode = 'auto' | 'manual';
export type DurationUnit = 'days' | 'hours' | 'weeks' | 'elapsed_days';

export type ConstraintType =
  | 'ASAP' // As Soon As Possible
  | 'ALAP' // As Late As Possible
  | 'MSO' // Must Start On
  | 'MFO' // Must Finish On
  | 'SNET' // Start No Earlier Than
  | 'SNLT' // Start No Later Than
  | 'FNET' // Finish No Earlier Than
  | 'FNLT'; // Finish No Later Than

export interface DependencyLink {
  predecessorId: string;
  type: DependencyType;
  lagDays: number; // Positive = lag, Negative = lead
  lagUnit?: 'working_days' | 'elapsed_days';
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TaskComment {
  id: string;
  authorName: string;
  text: string;
  createdAtIso: string;
}

export interface ReferenceAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  addedAtIso: string;
  note?: string;
}

// === V2 Calendar, Resource, Baseline & Versioning Types ===

export interface CalendarHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  isWorkingOverride?: boolean; // true = working exception on weekend; false/undefined = holiday
}

export interface ProjectCalendar {
  id: string;
  name: string;
  workingDays: number[]; // 0=Sun..6=Sat, default [1,2,3,4,5]
  hoursPerDay: number; // default 8
  holidays: CalendarHoliday[];
}

export type ResourceType = string; // Built-in: 'work' | 'material' | 'cost' + user-defined custom types

export interface CustomResourceColumn {
  id: string;
  label: string;
  type: 'text' | 'number' | 'currency';
}

export interface ProjectResource {
  id: string;
  name: string;
  role: string;
  type: ResourceType;
  maxUnits: number; // 100 = 100% (1 FTE), 200 = 2 FTE
  standardRate: number; // $/hr
  overtimeRate: number; // $/hr
  calendarName: string;
  customFields?: Record<string, string | number>;
}

export interface ResourceAssignment {
  id: string;
  taskId: string;
  resourceId: string;
  units: number; // % allocation e.g. 100
  workHours: number;
  actualWorkHours: number;
  remainingWorkHours: number;
  cost: number;
}

export interface BaselineTaskRecord {
  taskId: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  estimatedHours: number;
  cost: number;
}

export interface BaselineSnapshot {
  id: string;
  name: string; // e.g., "Baseline 0 (Initial)", "Baseline 1 (Rev 2)"
  createdAtIso: string;
  projectStartDate: string;
  projectEndDate: string;
  tasks: BaselineTaskRecord[];
}

export interface Project {
  id: string;
  ownerId: string;
  workspaceName: string;
  category: string;
  name: string;
  description: string;
  coverUrl: string;
  ownerName: string;
  teamMembers: string[];
  status: ProjectStatus;
  priority: PriorityLevel;
  startDate: string; // YYYY-MM-DD
  targetEndDate: string; // YYYY-MM-DD
  baselineEndDate: string; // YYYY-MM-DD
  statusDate?: string; // YYYY-MM-DD
  defaultDurationUnit?: DurationUnit;
  progressRollupMode: ProgressRollupMode;
  manualProgress: number;
  notes: string;
  attachments: ReferenceAttachment[];
  calendar?: ProjectCalendar;
  resources?: ProjectResource[];
  assignments?: ResourceAssignment[];
  baselines?: BaselineSnapshot[];
  activeBaselineId?: string;
  hiddenResourceColumns?: string[];
  customResourceColumns?: CustomResourceColumn[];
  customResourceTypes?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Task {
  id: string;
  uid?: number; // Stable MS Project integer UID
  projectId: string;
  ownerId: string;
  parentId: string; // Empty string if root
  wbsCode: string;
  outlineLevel?: number; // Supports arbitrary nesting depth (1..N)
  orderIndex: number;
  level: TaskLevel;
  name: string;
  description: string;
  note?: string;
  schedulingMode?: SchedulingMode; // default 'auto'
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  actualStartDate?: string; // YYYY-MM-DD or ''
  actualFinishDate?: string; // YYYY-MM-DD or ''
  baselineStartDate: string; // YYYY-MM-DD
  baselineEndDate: string; // YYYY-MM-DD
  durationDays: number;
  durationUnit?: DurationUnit;
  constraintType?: ConstraintType; // default 'ASAP'
  constraintDate?: string; // YYYY-MM-DD or ''
  deadline?: string; // YYYY-MM-DD or ''
  assigneeName: string;
  resourceIds?: string[];
  status: TaskStatus;
  priority: PriorityLevel;
  progress: number; // 0 - 100
  isMilestone: boolean;
  dependencies: DependencyLink[];
  estimatedHours: number;
  actualHours: number;
  remainingHours?: number;
  checklist: ChecklistItem[];
  comments: TaskComment[];
  attachments: ReferenceAttachment[];
  highlightColor?: TaskHighlightColor;
  createdAt?: string;
  updatedAt?: string;
}

export interface TimeEntry {
  id: string;
  ownerId: string;
  projectId: string;
  taskId: string;
  projectName: string;
  taskName: string;
  startTimeIso: string;
  endTimeIso: string;
  durationSeconds: number;
  isRunning: boolean;
  note: string;
  entryType: 'timer' | 'manual';
  createdAt?: string;
  updatedAt?: string;
}

export type ActivityActionType =
  | 'project'
  | 'task'
  | 'dependency'
  | 'schedule'
  | 'timer'
  | 'import'
  | 'milestone'
  | 'baseline'
  | 'assistant';

export interface ActivityLog {
  id: string;
  ownerId: string;
  projectId: string;
  taskId: string;
  actorName: string;
  actionType: ActivityActionType;
  summary: string;
  isRead: boolean;
  createdAtIso: string;
}

export interface NotificationPreferences {
  deadlineReminders: boolean;
  overdueAlerts: boolean;
  milestoneAlerts: boolean;
  dependencyBlockedAlerts: boolean;
  timerCompletionAlerts: boolean;
}

export type AppLanguage = 'en' | 'id';
export type ThemeMode = 'light' | 'dark' | 'system';
export type PeekMode = 'side' | 'modal' | 'full';
export type DisplayGroupBy = 'none' | 'status' | 'priority' | 'assignee' | 'phase';
export type DisplayOrderBy = 'manual' | 'due_date' | 'priority' | 'progress' | 'name';
export type DisplayDensity = 'compact' | 'comfortable';
export type DisplayPropertyKey =
  | 'wbs'
  | 'priority'
  | 'assignee'
  | 'dates'
  | 'progress'
  | 'dependencies'
  | 'hours';

export type WorkItemColumnKey =
  | 'wbs'
  | 'mode'
  | 'priority'
  | 'duration'
  | 'start'
  | 'finish'
  | 'predecessors'
  | 'constraint'
  | 'slack'
  | 'progress'
  | 'hours'
  | 'assignee'
  | 'notes';

export interface DisplayOptions {
  groupBy: DisplayGroupBy;
  orderBy: DisplayOrderBy;
  density: DisplayDensity;
  showProperties: DisplayPropertyKey[];
  workItemColumnOrder?: WorkItemColumnKey[];
  hiddenWorkItemColumns?: WorkItemColumnKey[];
}

export interface GanttCustomColors {
  standardBg: string;
  standardBorder: string;
  progressFill: string;
  criticalBg: string;
  criticalBorder: string;
  criticalFill: string;
  delayedBg: string;
  delayedBorder: string;
  delayedFill: string;
  milestone: string;
  baseline: string;
  summary: string;
}

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD (startDate)
  endDate?: string; // YYYY-MM-DD (for multi-day spans)
  time: string; // HH:mm (startTime)
  endTime?: string; // HH:mm (endTime)
  allDay?: boolean;
  kind?: 'event' | 'reminder';
  title: string;
  projectId?: string;
  notes?: string;
}

export interface UserPreferences {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  allowConcurrentTimers: boolean;
  progressRollupMode: ProgressRollupMode;
  workingDays: number[]; // 1..5 for Mon-Fri
  notificationPrefs: NotificationPreferences;
  language?: AppLanguage;
  themeMode?: ThemeMode;
  peekMode?: PeekMode;
  displayOptions?: DisplayOptions;
  pinnedProjectTabs?: ProjectViewMode[];
  sidebarCollapsed?: boolean;
  projectTabOrder?: ProjectViewMode[];
  ganttThemeId?: string;
  ganttCustomColors?: GanttCustomColors;
  showTooltips?: boolean;
  touchMode?: 'auto' | 'comfortable';
  calendarDefaultView?: 'month' | 'week' | 'day' | 'agenda';
  calendarSnapMinutes?: 15 | 30 | 60;
  defaultHiddenResourceColumns?: string[];
  defaultCustomResourceTypes?: string[];
  defaultCustomResourceColumns?: CustomResourceColumn[];
}

export interface ScheduledTaskAnalysis {
  taskId: string;
  effectiveProgress: number;
  effectiveStartDate: string;
  effectiveEndDate: string;
  isSummary: boolean;
  childCount: number;
  earlyStartDay: number;
  earlyFinishDay: number;
  lateStartDay: number;
  lateFinishDay: number;
  floatDays: number; // Total Slack (working days)
  freeSlackDays: number; // Free Slack (working days)
  isCritical: boolean;
  isNearCritical: boolean; // Total slack > 0 && <= 2
  isBlocked: boolean;
  blockedByIds: string[];
  blockingIds: string[];
  canStart: boolean;
  isDelayed: boolean;
  baselineVarianceDays: number;
  impactsProjectEnd: boolean;
  constraintWarning?: string;
  deadlineViolated?: boolean;
  deadlineVarianceDays?: number;
}

export interface ProjectHealthMetrics {
  projectId: string;
  completionPercent: number;
  rollupExplanation: string;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  blockedTasks: number;
  delayedTasks: number;
  criticalTasks: number;
  nearCriticalTasks: number;
  constraintWarnings: number;
  deadlineViolations: number;
  overallocatedResources: number;
  upcomingMilestones: Task[];
  computedEndDate: string;
  scheduleVarianceDays: number;
  healthState: 'on_track' | 'at_risk' | 'overdue' | 'completed';
  estimatedHoursTotal: number;
  actualHoursTotal: number;
  totalPlannedCost: number;
}

export interface SavedProjectView {
  id: string;
  name: string;
  viewMode: ProjectViewMode;
  statusFilter: TaskStatus | 'all';
  priorityFilter: PriorityLevel | 'all';
  assigneeFilter: string;
  onlyCritical: boolean;
  onlyDelayed: boolean;
}

export type MainSection = 'overview' | 'projects' | 'calendar' | 'activity' | 'settings' | 'admin';

export type ProjectViewMode =
  | 'overview'
  | 'gantt'
  | 'tracking_gantt'
  | 'task_sheet'
  | 'list'
  | 'resource_sheet'
  | 'resource_usage'
  | 'network'
  | 'calendar'
  | 'timeline'
  | 'board';

// === File Management, Versioning & Engine Diagnostics Types ===

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'offline' | 'sync_pending' | 'failed';

export interface VersionCheckpoint {
  id: string;
  projectId: string;
  label: string;
  createdAtIso: string;
  authorName: string;
  taskCount: number;
  projectSnapshot: Project;
  tasksSnapshot: Task[];
}

export interface ResourceDayAllocation {
  date: string;
  totalUnits: number; // % e.g. 150 means over-allocated if maxUnits = 100
  hours: number;
  taskIds: string[];
  isOverallocated: boolean;
}

export interface ResourceWorkloadSummary {
  resource: ProjectResource;
  assignedTaskIds: string[];
  totalHours: number;
  peakUnits: number;
  overallocatedDates: string[];
  daily: ResourceDayAllocation[];
}

export interface LevelingSuggestion {
  id: string;
  resourceName: string;
  conflictDate: string;
  taskId: string;
  taskName: string;
  currentStart: string;
  proposedStart: string;
  proposedEnd: string;
  delayDays: number;
  projectEndImpactDays: number;
  explanation: string;
}

export interface ScheduleDiagnostic {
  id: string;
  category:
    | 'delayed'
    | 'missing_predecessor'
    | 'blocked'
    | 'circular'
    | 'unrealistic_duration'
    | 'missing_owner'
    | 'overloaded_resource'
    | 'approaching_deadline'
    | 'critical_bottleneck'
    | 'constraint_conflict';
  severity: 'high' | 'medium' | 'info';
  title: string;
  explanation: string;
  taskId?: string;
  resourceName?: string;
}

export type WhatIfAction =
  | { type: 'shift_task'; taskId: string; deltaDays: number }
  | { type: 'change_duration'; taskId: string; newDurationDays: number }
  | { type: 'parallelize'; predecessorId: string; successorId: string }
  | { type: 'remove_dependency'; predecessorId: string; successorId: string };

export interface WhatIfSimulationResult {
  summary: string;
  originalEndDate: string;
  simulatedEndDate: string;
  finishDeltaDays: number;
  affectedTasks: {
    taskId: string;
    taskName: string;
    wbsCode: string;
    oldStart: string;
    oldEnd: string;
    newStart: string;
    newEnd: string;
  }[];
  criticalPathChanged: boolean;
  newCriticalCount: number;
  simulatedTasks: Task[];
}

export interface RecoverySuggestion {
  id: string;
  title: string;
  rationale: string;
  daysSaved: number;
  action: WhatIfAction;
  simulation: WhatIfSimulationResult;
}

export interface ExportValidationIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  taskId?: string;
}

export interface ExportValidationReport {
  valid: boolean;
  checkedAtIso: string;
  format: string;
  taskCount: number;
  dependencyCount: number;
  resourceCount: number;
  baselineCount: number;
  issues: ExportValidationIssue[];
}

export interface RoundTripFieldDiff {
  taskName: string;
  wbsCode: string;
  field: string;
  before: string;
  after: string;
}

export interface RoundTripComparisonReport {
  comparedAtIso: string;
  sourceLabel: string;
  targetLabel: string;
  sourceTaskCount: number;
  targetTaskCount: number;
  matchedTasks: number;
  missingInTarget: string[];
  extraInTarget: string[];
  dependencyMatchCount: number;
  dependencyMismatchCount: number;
  milestoneMatchCount: number;
  fieldDiffs: RoundTripFieldDiff[];
  overallStatus: 'exact_match' | 'compatible_with_notes' | 'mismatch_detected';
}

export interface MppInspectionResult {
  isValidOle2: boolean;
  detectedFormat: string;
  mppVersionHint: string;
  sidecarConfigured: boolean;
  sidecarParsed: boolean;
  nativeExtracted?: boolean;
  extractedTaskCount?: number;
  extractedResourceCount?: number;
  streamsDetected: string[];
  message: string;
  recommendedAction: string;
}

export interface MppStreamInfo {
  path: string;
  sizeBytes: number;
}

export interface MppDiagnosticClaimCheck {
  id: string;
  topic: string;
  claim: string;
  verdict: 'verified' | 'partial' | 'inaccurate' | 'context';
  evidence: string;
}

export interface MppDiagnosticReport {
  analyzedAtIso: string;
  fileName: string;
  fileSizeBytes: number;
  hasMppBinary: boolean;
  container: {
    isValidOle2: boolean;
    mppVersionHint: string;
    xorMaskHex: string | null;
    totalStreamCount: number;
    streams: MppStreamInfo[];
  };
  taskStreamProbe: {
    varMetaLayout: string;
    varMetaRecordCount: number;
    varNameHits: number;
    fixedMetaItemCount: number;
    fixedMetaItemSize: number;
    fixedRecordLength: number;
    parserStrategy: string;
    headerHexSamples: { stream: string; hex: string }[];
  };
  linkStreamProbe: {
    hasConsStream: boolean;
    consMetaCount: number;
    consMetaItemSize: number;
    deletedLinksSkipped: number;
    activeBinaryLinks: number;
    textPredecessorHits: number;
  };
  extractionSummary: {
    taskCount: number;
    summaryCount: number;
    milestoneCount: number;
    datedTaskCount: number;
    resolvedLinkCount: number;
    resourceCount: number;
    startDate: string;
    endDate: string;
    issues: ExportValidationIssue[];
    sampleTasks: {
      uid: number;
      wbsCode: string;
      outlineLevel: number;
      name: string;
      startDate: string;
      endDate: string;
      durationDays: number;
      isSummary: boolean;
      isMilestone: boolean;
      predecessors: string;
    }[];
  };
  htmlAnalysis?: {
    fileName: string;
    fileSizeBytes: number;
    title: string;
    detectedScriptParser: boolean;
    plainTextExcerpt: string;
    claims: MppDiagnosticClaimCheck[];
  };
  copyableReportText: string;
  extractedProject?: Partial<Project>;
  extractedTasks?: Task[];
  extractedUnsupportedFeatures?: string[];
}

export interface DocumentEngineStatus {
  service: string;
  xmlNative: boolean;
  xlsxNative: boolean;
  csvNative: boolean;
  traxsJsonNative: boolean;
  svgNative: boolean;
  mppInspectorNative: boolean;
  mppSidecarConfigured: boolean;
  mppSidecarTechnologyNote: string;
}

export interface AssistantProposedCommand {
  intent: string;
  plainLanguageExplanation: string;
  requiresApproval: boolean;
  mutations: {
    type: 'shift_task' | 'update_task' | 'add_task' | 'add_dependency' | 'filter_view';
    taskId?: string;
    taskName?: string;
    deltaDays?: number;
    durationDays?: number;
    progress?: number;
    status?: TaskStatus;
    assigneeName?: string;
    predecessorId?: string;
    depType?: DependencyType;
    lagDays?: number;
    parentId?: string;
    isMilestone?: boolean;
    filter?: 'blocking' | 'delayed' | 'critical' | 'all';
  }[];
  filterResponseTaskIds?: string[];
}
