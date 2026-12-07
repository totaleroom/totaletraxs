import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  CornerDownRight,
  Diamond,
  ExternalLink,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Link2,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  ConstraintType,
  DependencyType,
  DisplayOptions,
  PriorityLevel,
  Project,
  ScheduledTaskAnalysis,
  SchedulingMode,
  Task,
  TaskHighlightColor,
  TaskStatus,
  WorkItemColumnKey,
} from '../../types/project';
import {
  addWorkingDays,
  buildOrderedTaskTree,
  buildTaskRowNumberMap,
  formatPredecessorFormula,
  formatShortDate,
  getProjectCalendar,
  parsePredecessorFormula,
  TaskDropPlacement,
  todayIsoDate,
} from '../../lib/scheduler';
import { computeFixedVirtualRange } from '../../lib/virtualWindow';
import { getTaskRowHighlightClass, TASK_HIGHLIGHT_PRESETS } from '../../lib/taskHighlights';
import {
  computeProjectRealDateSummary,
  getTaskMessageIndicatorInfo,
  RealDateAlertKind,
} from '../../lib/realDateRadar';
import { translate } from '../../lib/i18n';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Tooltip } from '../ui/Tooltip';
import { ColumnHelpPopover } from '../ui/ColumnHelpPopover';
import { PriorityText, StateIcon } from '../ui/EditorialPrimitives';
import { StippleEmptyState } from '../ui/KineticPrimitives';
import { MobileGenieSheet } from '../ui/MobileGenieSheet';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from '../ui/ProductivityContextMenu';
import {
  getEffectiveWorkItemColumns,
  groupTasksByOption,
  normalizeDisplayOptions,
  sortTasksByOption,
} from '../ui/DisplayOptionsPopover';

interface TaskSheetViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  searchQuery: string;
  priorityFilter?: PriorityLevel | 'all';
  assigneeFilter?: string;
  onlyCritical: boolean;
  onlyDelayed: boolean;
  displayOptions?: DisplayOptions;
  onSelectTask: (task: Task) => void;
}

type DateAnchor = 'start' | 'finish';

interface PendingLinkModal {
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  lagDays: number;
  sourceAnchor?: DateAnchor;
  targetAnchor?: DateAnchor;
}

interface ActiveDateLinkDrag {
  sourceTaskId: string;
  sourceAnchor: DateAnchor;
}

interface ActiveDateLinkHover {
  targetTaskId: string;
  targetAnchor: DateAnchor;
  type: DependencyType;
}

interface ActiveRowReorderHover {
  targetTaskId: string;
  placement: TaskDropPlacement;
}

interface RowContextMenuState {
  taskId: string;
  x: number;
  y: number;
}

function resolveDependencyType(source: DateAnchor, target: DateAnchor): DependencyType {
  if (source === 'finish' && target === 'start') return 'FS';
  if (source === 'start' && target === 'start') return 'SS';
  if (source === 'finish' && target === 'finish') return 'FF';
  return 'SF';
}

interface TaskSheetRowProps {
  task: Task;
  rowNumber: number;
  depth: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  analysis?: ScheduledTaskAnalysis;
  realDateAlert: RealDateAlertKind;
  predFormula: string;
  isSelected: boolean;
  canReorder: boolean;
  isReorderSource: boolean;
  reorderDropPlacement: TaskDropPlacement | null;
  dateLinkSourceAnchor: DateAnchor | null;
  dateLinkHoverAnchor: DateAnchor | null;
  isDateLinkRowHover: boolean;
  isEditingPred: boolean;
  predDraft: string;
  isEditingNote: boolean;
  noteDraft: string;
  isComfortable: boolean;
  isComfortableTouch: boolean;
  visibleColumns: WorkItemColumnKey[];
  lang: AppLanguage;
  onToggleSelect: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  onStartRowReorder: (e: React.PointerEvent, id: string) => void;
  onStartDateLinkDrag: (e: React.PointerEvent, id: string, anchor: DateAnchor) => void;
  onRowContextMenu: (e: React.MouseEvent, task: Task) => void;
  onSelectTask: (task: Task) => void;
  onToggleMode: (task: Task) => void;
  onChangeDuration: (task: Task, dur: number) => void;
  onChangeStart: (task: Task, date: string) => void;
  onChangeEnd: (task: Task, date: string) => void;
  onBeginEditPred: (taskId: string, formula: string) => void;
  onChangePredDraft: (val: string) => void;
  onCommitPred: (task: Task) => void;
  onCancelPred: () => void;
  onBeginEditNote: (taskId: string, initialNote: string) => void;
  onChangeNoteDraft: (val: string) => void;
  onCommitNote: (task: Task) => void;
  onCancelNote: () => void;
  onChangeConstraint: (task: Task, c: ConstraintType) => void;
  onChangeProgress: (task: Task, val: number) => void;
  onDeleteTask: (taskId: string) => void;
}

const TaskSheetRow = memo<TaskSheetRowProps>(
  ({
    task,
    rowNumber,
    depth,
    hasChildren,
    isCollapsed,
    analysis,
    realDateAlert,
    predFormula,
    isSelected,
    canReorder,
    isReorderSource,
    reorderDropPlacement,
    dateLinkSourceAnchor,
    dateLinkHoverAnchor,
    isDateLinkRowHover,
    isEditingPred,
    predDraft,
    isEditingNote,
    noteDraft,
    isComfortable,
    isComfortableTouch,
    visibleColumns,
    lang,
    onToggleSelect,
    onToggleCollapse,
    onStartRowReorder,
    onStartDateLinkDrag,
    onRowContextMenu,
    onSelectTask,
    onToggleMode,
    onChangeDuration,
    onChangeStart,
    onChangeEnd,
    onBeginEditPred,
    onChangePredDraft,
    onCommitPred,
    onCancelPred,
    onBeginEditNote,
    onChangeNoteDraft,
    onCommitNote,
    onCancelNote,
    onChangeConstraint,
    onChangeProgress,
    onDeleteTask,
  }) => {
    const isSummary = analysis?.isSummary || hasChildren;
    const cellPy = isComfortable ? 'py-2.5' : 'py-1.5';
    const highlightBg = getTaskRowHighlightClass(task.highlightColor);
    const msgInfo = getTaskMessageIndicatorInfo(task);
    const hasRealDateGlow = realDateAlert !== 'none';

    const reorderIndicatorClass =
      reorderDropPlacement === 'before'
        ? 'shadow-[inset_0_2px_0_0_var(--accent-primary)]'
        : reorderDropPlacement === 'after'
          ? 'shadow-[inset_0_-2px_0_0_var(--accent-primary)]'
          : reorderDropPlacement === 'inside'
            ? 'bg-[var(--accent-tint)] ring-2 ring-inset ring-[var(--accent-primary)]'
            : '';

    const baseBgClass =
      reorderDropPlacement === 'inside'
        ? ''
        : isDateLinkRowHover
          ? 'bg-[var(--accent-tint)]/75 ring-1 ring-inset ring-[var(--accent-primary)]'
          : isReorderSource
            ? 'bg-[var(--bg-surface-hover)] opacity-60'
            : isSelected
              ? 'bg-[var(--accent-tint)]/60'
              : highlightBg
                ? highlightBg
                : isSummary
                  ? 'bg-[var(--bg-surface-subtle)]/70'
                  : 'hover:bg-[var(--bg-surface-hover)]';

    const msgTooltipParts: string[] = [];
    if (msgInfo.previewNote) {
      const clipped =
        msgInfo.previewNote.length > 90
          ? `${msgInfo.previewNote.slice(0, 90)}…`
          : msgInfo.previewNote;
      msgTooltipParts.push(clipped);
    }
    if (msgInfo.hasChecklist) {
      msgTooltipParts.push(`Checklist: ${msgInfo.checklistDone}/${msgInfo.checklistTotal}`);
    }
    if (msgInfo.hasComments) {
      msgTooltipParts.push(
        `${msgInfo.commentCount} ${lang === 'id' ? 'komentar' : 'comment'}${
          msgInfo.commentCount > 1 && lang !== 'id' ? 's' : ''
        }`
      );
    }

    const renderDynamicCell = (col: WorkItemColumnKey) => {
      switch (col) {
        case 'wbs':
          return (
            <td
              key={col}
              className={`${cellPy} px-2 font-mono text-[var(--text-tertiary)] tabular-nums`}
            >
              {task.wbsCode}
            </td>
          );
        case 'mode':
          return (
            <td key={col} className={`${cellPy} px-2`}>
              <button
                type="button"
                onClick={() => onToggleMode(task)}
                title="Toggle Automatic vs Manual scheduling"
                className={`font-mono text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
                  task.schedulingMode === 'manual'
                    ? 'border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] bg-[var(--bg-surface)]'
                }`}
              >
                {task.schedulingMode === 'manual' ? 'MAN' : 'AUTO'}
              </button>
            </td>
          );
        case 'priority':
          return (
            <td key={col} className={`${cellPy} px-2`}>
              <PriorityText priority={task.priority} />
            </td>
          );
        case 'duration':
          return (
            <td
              key={col}
              className={`${cellPy} px-2 font-mono tabular-nums text-[var(--text-primary)]`}
            >
              {isSummary ? (
                <span className="text-[var(--text-secondary)]">{task.durationDays}d</span>
              ) : (
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={task.durationDays}
                  onChange={(e) => onChangeDuration(task, Math.max(0, Number(e.target.value) || 0))}
                  className="w-12 px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[var(--text-primary)] focus:outline-none"
                />
              )}
            </td>
          );
        case 'start':
          return (
            <td
              key={col}
              data-date-anchor="start"
              className={`${cellPy} px-1.5 font-mono transition-colors ${
                dateLinkHoverAnchor === 'start'
                  ? 'bg-[var(--accent-tint)] ring-2 ring-inset ring-[var(--accent-primary)]'
                  : dateLinkSourceAnchor === 'start'
                    ? 'bg-[var(--accent-tint)]/70'
                    : ''
              }`}
            >
              <div className="flex items-center gap-1">
                <Tooltip
                  content={`Drag Start (#${rowNumber}) to another task's Start/Finish to connect`}
                  side="top"
                >
                  <button
                    type="button"
                    onPointerDown={(e) => onStartDateLinkDrag(e, task.id, 'start')}
                    aria-label={`Drag Start date of #${rowNumber} ${task.name} to link dependency`}
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 cursor-crosshair touch-none transition-all ${
                      dateLinkSourceAnchor === 'start' || dateLinkHoverAnchor === 'start'
                        ? 'bg-[var(--accent-primary)] text-white opacity-100 scale-110'
                        : 'text-[var(--text-tertiary)] opacity-40 group-hover/row:opacity-100 hover:bg-[var(--accent-primary)] hover:text-white'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  </button>
                </Tooltip>
                {isSummary ? (
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {analysis?.effectiveStartDate || task.startDate}
                  </span>
                ) : (
                  <input
                    type="date"
                    value={task.startDate}
                    onChange={(e) => onChangeStart(task, e.target.value)}
                    className="px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[11px] text-[var(--text-primary)] focus:outline-none"
                  />
                )}
              </div>
            </td>
          );
        case 'finish':
          return (
            <td
              key={col}
              data-date-anchor="finish"
              className={`${cellPy} px-1.5 font-mono transition-colors ${
                dateLinkHoverAnchor === 'finish'
                  ? 'bg-[var(--accent-tint)] ring-2 ring-inset ring-[var(--accent-primary)]'
                  : dateLinkSourceAnchor === 'finish'
                    ? 'bg-[var(--accent-tint)]/70'
                    : ''
              }`}
            >
              <div className="flex items-center gap-1">
                {isSummary ? (
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {analysis?.effectiveEndDate || task.endDate}
                  </span>
                ) : (
                  <input
                    type="date"
                    value={task.endDate}
                    disabled={task.isMilestone}
                    onChange={(e) => onChangeEnd(task, e.target.value)}
                    className="px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[11px] text-[var(--text-primary)] disabled:opacity-50 focus:outline-none"
                  />
                )}
                <Tooltip
                  content={`Drag Finish (#${rowNumber}) to another task's Start/Finish to connect`}
                  side="top"
                >
                  <button
                    type="button"
                    onPointerDown={(e) => onStartDateLinkDrag(e, task.id, 'finish')}
                    aria-label={`Drag Finish date of #${rowNumber} ${task.name} to link dependency`}
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 cursor-crosshair touch-none transition-all ${
                      dateLinkSourceAnchor === 'finish' || dateLinkHoverAnchor === 'finish'
                        ? 'bg-[var(--accent-primary)] text-white opacity-100 scale-110'
                        : 'text-[var(--text-tertiary)] opacity-40 group-hover/row:opacity-100 hover:bg-[var(--accent-primary)] hover:text-white'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  </button>
                </Tooltip>
              </div>
            </td>
          );
        case 'predecessors':
          return (
            <td key={col} className={`${cellPy} px-2 font-mono`}>
              {isEditingPred ? (
                <input
                  autoFocus
                  type="text"
                  value={predDraft}
                  onChange={(e) => onChangePredDraft(e.target.value)}
                  onBlur={() => onCommitPred(task)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onCommitPred(task);
                    if (e.key === 'Escape') onCancelPred();
                  }}
                  placeholder="e.g. 1, 2 or 1FS+2d"
                  className="w-full px-1.5 py-0.5 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[11px] focus:outline-none"
                />
              ) : (
                <Tooltip
                  content="Click to enter task numbers (e.g. 1, 2 or 1FS+2d) or drag from Start/Finish anchor"
                  side="top"
                >
                  <button
                    type="button"
                    onClick={() => onBeginEditPred(task.id, predFormula)}
                    className="w-full text-left text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] truncate"
                  >
                    {predFormula || '—'}
                  </button>
                </Tooltip>
              )}
            </td>
          );
        case 'constraint':
          return (
            <td key={col} className={`${cellPy} px-2`}>
              <select
                value={task.constraintType || 'ASAP'}
                onChange={(e) => onChangeConstraint(task, e.target.value as ConstraintType)}
                className="text-[11px] font-mono bg-transparent text-[var(--text-secondary)] border border-transparent hover:border-[var(--border-subtle)] rounded focus:outline-none"
              >
                {(
                  ['ASAP', 'ALAP', 'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT'] as ConstraintType[]
                ).map((c) => (
                  <option
                    key={c}
                    value={c}
                    className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  >
                    {c}
                  </option>
                ))}
              </select>
            </td>
          );
        case 'slack':
          return (
            <td key={col} className={`${cellPy} px-2 font-mono text-right tabular-nums`}>
              <span
                className={
                  analysis?.isCritical
                    ? 'text-[var(--accent-primary)] font-semibold'
                    : analysis?.isNearCritical
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-[var(--text-secondary)]'
                }
                title={`Total Slack: ${analysis?.floatDays ?? 0}d · Free Slack: ${analysis?.freeSlackDays ?? 0}d`}
              >
                {analysis ? `${analysis.floatDays}d` : '—'}
              </span>
            </td>
          );
        case 'progress':
          return (
            <td key={col} className={`${cellPy} px-2 font-mono text-right tabular-nums`}>
              {isSummary ? (
                <span className="text-[var(--text-secondary)]">
                  {analysis?.effectiveProgress ?? task.progress}%
                </span>
              ) : (
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={task.progress}
                  onChange={(e) =>
                    onChangeProgress(task, Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className="w-12 text-right px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] bg-transparent font-mono text-[var(--text-primary)] focus:outline-none"
                />
              )}
            </td>
          );
        case 'hours':
          return (
            <td
              key={col}
              className={`${cellPy} px-2 font-mono text-right tabular-nums text-[var(--text-secondary)]`}
            >
              {task.actualHours}/{task.estimatedHours}h
            </td>
          );
        case 'assignee':
          return (
            <td
              key={col}
              className={`${cellPy} px-2 truncate text-[var(--text-secondary)] max-w-[120px]`}
            >
              {task.assigneeName}
            </td>
          );
        case 'notes':
          return (
            <td key={col} className={`${cellPy} px-2 max-w-[190px]`}>
              {isEditingNote ? (
                <input
                  autoFocus
                  type="text"
                  value={noteDraft}
                  onChange={(e) => onChangeNoteDraft(e.target.value)}
                  onBlur={() => onCommitNote(task)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onCommitNote(task);
                    if (e.key === 'Escape') onCancelNote();
                  }}
                  placeholder={lang === 'id' ? 'Tulis catatan singkat…' : 'Type a quick note…'}
                  className="w-full px-1.5 py-0.5 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[11px] focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => onBeginEditNote(task.id, task.note || '')}
                  title={
                    task.note || (lang === 'id' ? 'Klik untuk tambah catatan' : 'Click to add note')
                  }
                  className={`w-full text-left text-[11px] truncate px-1 py-0.5 rounded border border-transparent hover:border-[var(--border-subtle)] transition-colors ${
                    task.note
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-tertiary)] opacity-60 group-hover/row:opacity-100'
                  }`}
                >
                  {task.note || (lang === 'id' ? 'Tambah catatan…' : 'Add note…')}
                </button>
              )}
            </td>
          );
        default:
          return null;
      }
    };

    return (
      <tr
        data-task-row-id={task.id}
        onContextMenu={(e) => onRowContextMenu(e, task)}
        className={`group/row transition-colors ${baseBgClass} ${
          hasRealDateGlow ? 'aurora-red-row' : ''
        } ${reorderIndicatorClass}`}
      >
        <td className={`${cellPy} pl-3 pr-1`}>
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(task.id)}
            className="accent-[var(--accent-primary)] rounded"
          />
        </td>

        {/* Row Drag-to-Reorder & Sub-task Nesting Grip */}
        <td className={`${cellPy} px-0.5 text-center`}>
          <Tooltip
            content={
              canReorder
                ? 'Drag to reorder · Drop on middle of row to nest as sub-task'
                : 'Switch to Manual order (ungrouped) to drag rows'
            }
            side="right"
          >
            <button
              type="button"
              disabled={!canReorder}
              onPointerDown={(e) => canReorder && onStartRowReorder(e, task.id)}
              aria-label={`Drag row #${rowNumber} ${task.name} to reorder or nest`}
              className={`inline-flex items-center justify-center rounded-md text-[var(--text-tertiary)] transition-colors touch-none ${
                isComfortableTouch ? 'w-8 h-8' : 'w-6 h-6'
              } ${
                canReorder
                  ? 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-grab active:cursor-grabbing'
                  : 'opacity-30 cursor-not-allowed'
              } ${isReorderSource ? 'text-[var(--accent-primary)] bg-[var(--accent-tint)]' : ''}`}
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </td>

        {/* Explicit Sequential Row Number (#1, #2, ...) for fast predecessor entry */}
        <td
          className={`${cellPy} px-1.5 font-mono text-[11px] text-right tabular-nums text-[var(--text-tertiary)] select-none`}
          title={`Task #${rowNumber} · Type "${rowNumber}" in another task's Predecessors`}
        >
          {rowNumber}
        </td>

        {/* Work Item Title + Message Indicator (Notes/Checklist) + Real-Date Label */}
        <td className={`${cellPy} px-2`}>
          <div
            className="flex items-center gap-1.5 min-w-0"
            style={{ paddingLeft: `${depth * 14}px` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => onToggleCollapse(task.id)}
                className="p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] shrink-0"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <StateIcon status={task.status} className="w-3.5 h-3.5 shrink-0" />
            )}
            {task.isMilestone && (
              <Diamond className="w-3 h-3 text-[var(--accent-primary)] fill-[var(--accent-primary)] shrink-0" />
            )}
            <button
              type="button"
              onClick={() => onSelectTask(task)}
              className={`text-left truncate hover:text-[var(--accent-primary)] transition-colors ${
                isSummary
                  ? 'font-semibold text-[var(--text-primary)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {task.name}
            </button>
            {msgInfo.hasAny && (
              <Tooltip content={msgTooltipParts.join(' · ') || 'Notes / Checklist'} side="top">
                <button
                  type="button"
                  onClick={() => onSelectTask(task)}
                  aria-label={
                    lang === 'id'
                      ? 'Task memiliki catatan atau checklist'
                      : 'Task has notes or checklist'
                  }
                  className="inline-flex items-center gap-0.5 text-[var(--accent-primary)] hover:opacity-80 shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  {msgInfo.hasChecklist && (
                    <span className="font-mono text-[10px] tabular-nums">
                      {msgInfo.checklistDone}/{msgInfo.checklistTotal}
                    </span>
                  )}
                </button>
              </Tooltip>
            )}
            {hasRealDateGlow && (
              <span className="font-mono text-[10px] font-semibold text-red-600 dark:text-red-400 shrink-0">
                {realDateAlert === 'overdue'
                  ? lang === 'id'
                    ? '· TERLAMBAT'
                    : '· OVERDUE'
                  : lang === 'id'
                    ? '· HARI INI'
                    : '· TODAY'}
              </span>
            )}
          </div>
        </td>

        {visibleColumns.map((col) => renderDynamicCell(col))}

        <td className={`${cellPy} pl-2 pr-3 text-right`}>
          <button
            type="button"
            onClick={() => onDeleteTask(task.id)}
            className="p-1 rounded text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
            title="Delete work item"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </td>
      </tr>
    );
  }
);

TaskSheetRow.displayName = 'TaskSheetRow';

export const TaskSheetView: React.FC<TaskSheetViewProps> = ({
  project,
  tasks,
  analysisMap,
  searchQuery,
  priorityFilter = 'all',
  assigneeFilter = 'all',
  onlyCritical,
  onlyDelayed,
  displayOptions: rawDisplayOptions,
  onSelectTask,
}) => {
  const {
    preferences,
    activeTimers,
    createTask,
    updateTask,
    deleteTask,
    bulkDeleteTasks,
    duplicateTask,
    addDependency,
    indentTask,
    outdentTask,
    moveTaskOrder,
    reorderTask,
    bulkUpdateTasks,
    startTimer,
    pauseTimer,
    undo,
    pushToast,
  } = useWorkspace();

  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);
  const isComfortableTouch = preferences.touchMode === 'comfortable';
  const displayOptions = useMemo(
    () => normalizeDisplayOptions(rawDisplayOptions),
    [rawDisplayOptions]
  );

  const canReorder = displayOptions.groupBy === 'none' && displayOptions.orderBy === 'manual';

  const visibleColumns = useMemo(
    () => getEffectiveWorkItemColumns(displayOptions),
    [displayOptions]
  );
  const showWbsColumn = visibleColumns.includes('wbs');

  const realDateSummary = useMemo(
    () => computeProjectRealDateSummary(tasks, analysisMap),
    [tasks, analysisMap]
  );

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  const [editingPredId, setEditingPredId] = useState<string | null>(null);
  const [predDraft, setPredDraft] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskDur, setNewTaskDur] = useState(5);
  const [mobileDisplayMode, setMobileDisplayMode] = useState<'cards' | 'sheet'>('cards');
  const [showMobileQuickAdd, setShowMobileQuickAdd] = useState(false);

  // Row Drag-to-Reorder + Sub-task Nesting state
  const [reorderSourceId, setReorderSourceId] = useState<string | null>(null);
  const [reorderHover, setReorderHover] = useState<ActiveRowReorderHover | null>(null);
  const reorderHoverRef = useRef<ActiveRowReorderHover | null>(null);

  // Start/Finish Drag-to-Link state
  const [dateLinkDrag, setDateLinkDrag] = useState<ActiveDateLinkDrag | null>(null);
  const [dateLinkHover, setDateLinkHover] = useState<ActiveDateLinkHover | null>(null);
  const dateLinkHoverRef = useRef<ActiveDateLinkHover | null>(null);
  const [pendingLink, setPendingLink] = useState<PendingLinkModal | null>(null);

  // Contextual right-click menu
  const [contextMenu, setContextMenu] = useState<RowContextMenuState | null>(null);

  const quickAddInputRef = useRef<HTMLInputElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const [sheetViewport, setSheetViewport] = useState({ scrollTop: 0, viewportHeight: 0 });
  const tableRowHeight = displayOptions.density === 'comfortable' ? 48 : 38;
  const mobileCardHeight = 72;

  const syncSheetViewport = useCallback(
    (nextScrollTop: number, nextHeight: number) => {
      const step = mobileDisplayMode === 'cards' ? mobileCardHeight : tableRowHeight;
      setSheetViewport((prev) => {
        const prevBucket = Math.floor(Math.max(0, prev.scrollTop) / step);
        const nextBucket = Math.floor(Math.max(0, nextScrollTop) / step);
        if (prevBucket === nextBucket && Math.abs(nextHeight - prev.viewportHeight) < 4) {
          return prev;
        }
        return {
          scrollTop: Math.max(0, nextScrollTop),
          viewportHeight: Math.max(0, nextHeight),
        };
      });
    },
    [mobileDisplayMode, tableRowHeight]
  );

  const handleSheetScroll = useCallback(() => {
    const el = sheetScrollRef.current;
    if (!el) return;
    syncSheetViewport(el.scrollTop, el.clientHeight);
  }, [syncSheetViewport]);

  const calendar = useMemo(() => getProjectCalendar(project), [project]);
  const ordered = useMemo(
    () => buildOrderedTaskTree(tasks, collapsedIds, false),
    [tasks, collapsedIds]
  );

  const rowNumberById = useMemo(() => buildTaskRowNumberMap(tasks), [tasks]);
  const wbsById = useMemo(() => new Map(tasks.map((tk) => [tk.id, tk.wbsCode])), [tasks]);
  const taskById = useMemo(() => new Map(tasks.map((tk) => [tk.id, tk])), [tasks]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = ordered.filter(({ task }) => {
      const a = analysisMap.get(task.id);
      if (onlyCritical && !a?.isCritical) return false;
      if (onlyDelayed && !a?.isDelayed) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'all' && task.assigneeName !== assigneeFilter) return false;
      if (q) {
        const rowNum = String(rowNumberById.get(task.id) ?? '');
        if (
          !task.name.toLowerCase().includes(q) &&
          !task.wbsCode.toLowerCase().includes(q) &&
          !task.assigneeName.toLowerCase().includes(q) &&
          rowNum !== q &&
          `#${rowNum}` !== q
        ) {
          return false;
        }
      }
      return true;
    });

    if (displayOptions.groupBy === 'none' && displayOptions.orderBy !== 'manual') {
      const sortedTasks = sortTasksByOption(
        filtered.map((r) => r.task),
        displayOptions.orderBy
      );
      const rowMeta = new Map(filtered.map((r) => [r.task.id, r]));
      return sortedTasks.map((tk) => rowMeta.get(tk.id)!);
    }

    return filtered;
  }, [
    ordered,
    analysisMap,
    searchQuery,
    priorityFilter,
    assigneeFilter,
    onlyCritical,
    onlyDelayed,
    displayOptions.groupBy,
    displayOptions.orderBy,
    rowNumberById,
  ]);

  const groupedBuckets = useMemo(() => {
    if (displayOptions.groupBy === 'none') return null;
    return groupTasksByOption(
      visibleRows.map((r) => r.task),
      tasks,
      displayOptions
    );
  }, [visibleRows, tasks, displayOptions]);

  const rowMetaById = useMemo(() => new Map(visibleRows.map((r) => [r.task.id, r])), [visibleRows]);

  useEffect(() => {
    const el = sheetScrollRef.current;
    if (!el) return undefined;
    const update = () => syncSheetViewport(el.scrollTop, el.clientHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) {
      ro.observe(el.firstElementChild);
    }
    return () => ro.disconnect();
  }, [syncSheetViewport]);

  type SheetRenderItem =
    | { kind: 'group'; key: string; label: string; count: number; isCollapsed: boolean }
    | { kind: 'task'; task: Task; depth: number; hasChildren: boolean };

  const sheetItems = useMemo<SheetRenderItem[]>(() => {
    if (!groupedBuckets) {
      return visibleRows.map(({ task, depth, hasChildren }) => ({
        kind: 'task' as const,
        task,
        depth,
        hasChildren,
      }));
    }
    const items: SheetRenderItem[] = [];
    for (const bucket of groupedBuckets) {
      const isGroupCollapsed = collapsedGroups.has(bucket.key);
      items.push({
        kind: 'group',
        key: bucket.key,
        label: bucket.label,
        count: bucket.tasks.length,
        isCollapsed: isGroupCollapsed,
      });
      if (!isGroupCollapsed) {
        for (const task of bucket.tasks) {
          const meta = rowMetaById.get(task.id);
          items.push({
            kind: 'task',
            task,
            depth: meta?.depth ?? 0,
            hasChildren: meta?.hasChildren ?? false,
          });
        }
      }
    }
    return items;
  }, [groupedBuckets, visibleRows, collapsedGroups, rowMetaById]);

  const isDesktopVirtualized = sheetItems.length > 60;
  const tableRange = useMemo(
    () =>
      computeFixedVirtualRange(
        sheetItems.length,
        tableRowHeight,
        sheetViewport.scrollTop,
        sheetViewport.viewportHeight,
        12
      ),
    [sheetItems.length, tableRowHeight, sheetViewport.scrollTop, sheetViewport.viewportHeight]
  );
  const renderedSheetItems = useMemo(
    () =>
      isDesktopVirtualized
        ? sheetItems.slice(tableRange.startIndex, tableRange.endIndex)
        : sheetItems,
    [isDesktopVirtualized, sheetItems, tableRange.startIndex, tableRange.endIndex]
  );

  const isMobileVirtualized = visibleRows.length > 60;
  const mobileRange = useMemo(
    () =>
      computeFixedVirtualRange(
        visibleRows.length,
        mobileCardHeight,
        sheetViewport.scrollTop,
        sheetViewport.viewportHeight,
        8
      ),
    [visibleRows.length, sheetViewport.scrollTop, sheetViewport.viewportHeight]
  );
  const renderedMobileRows = useMemo(
    () =>
      isMobileVirtualized
        ? visibleRows.slice(mobileRange.startIndex, mobileRange.endIndex)
        : visibleRows,
    [isMobileVirtualized, visibleRows, mobileRange.startIndex, mobileRange.endIndex]
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = () => {
    if (selectedIds.size === visibleRows.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleRows.map((r) => r.task.id)));
    }
  };

  const collapseAll = () => {
    const parents = ordered.filter((r) => r.hasChildren).map((r) => r.task.id);
    setCollapsedIds(new Set(parents));
  };

  const expandAll = () => setCollapsedIds(new Set());

  // 3-zone Row Drag-to-Reorder + Sub-task Nesting
  const handleStartRowReorder = useCallback(
    (e: React.PointerEvent, sourceTaskId: string) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (!canReorder) return;
      e.stopPropagation();
      e.preventDefault();
      setContextMenu(null);
      setReorderSourceId(sourceTaskId);
      setReorderHover(null);
      reorderHoverRef.current = null;

      const handleMove = (ev: PointerEvent) => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
        const row = el?.closest('tr[data-task-row-id]') as HTMLElement | null;
        const targetId = row?.getAttribute('data-task-row-id') || null;
        if (!row || !targetId || targetId === sourceTaskId) {
          reorderHoverRef.current = null;
          setReorderHover(null);
          return;
        }
        const rect = row.getBoundingClientRect();
        const ratio = rect.height > 0 ? (ev.clientY - rect.top) / rect.height : 0.5;
        let placement: TaskDropPlacement = 'inside';
        if (ratio < 0.25) placement = 'before';
        else if (ratio > 0.75) placement = 'after';
        const nextHover: ActiveRowReorderHover = { targetTaskId: targetId, placement };
        reorderHoverRef.current = nextHover;
        setReorderHover(nextHover);
      };

      const handleUp = async () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
        const drop = reorderHoverRef.current;
        setReorderSourceId(null);
        setReorderHover(null);
        reorderHoverRef.current = null;

        if (drop && drop.targetTaskId !== sourceTaskId) {
          const moved = await reorderTask(
            project.id,
            sourceTaskId,
            drop.targetTaskId,
            drop.placement
          );
          if (moved) {
            if (drop.placement === 'inside') {
              setCollapsedIds((prev) => {
                const next = new Set(prev);
                next.delete(drop.targetTaskId);
                return next;
              });
            }
            const srcNum = rowNumberById.get(sourceTaskId);
            const tgtNum = rowNumberById.get(drop.targetTaskId);
            const actionText =
              drop.placement === 'inside'
                ? lang === 'id'
                  ? `#${srcNum ?? '?'} dijadikan sub-task dari #${tgtNum ?? '?'}`
                  : `Nested #${srcNum ?? '?'} under #${tgtNum ?? '?'}`
                : drop.placement === 'before'
                  ? lang === 'id'
                    ? `Dipindah di atas #${tgtNum ?? '?'}`
                    : `Moved before #${tgtNum ?? '?'}`
                  : lang === 'id'
                    ? `Dipindah di bawah #${tgtNum ?? '?'}`
                    : `Moved after #${tgtNum ?? '?'}`;
            pushToast(
              lang === 'id' ? 'Urutan work item diperbarui' : 'Work item reordered',
              actionText,
              'accent',
              { label: 'Undo', onAction: () => void undo() }
            );
          }
        }
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
    },
    [canReorder, reorderTask, project.id, rowNumberById, lang, pushToast, undo]
  );

  // Start / Finish Date Anchor Drag-to-Link (FS / SS / FF / SF)
  const handleStartDateLinkDrag = useCallback(
    (e: React.PointerEvent, sourceTaskId: string, sourceAnchor: DateAnchor) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      e.preventDefault();
      setContextMenu(null);
      setDateLinkDrag({ sourceTaskId, sourceAnchor });
      setDateLinkHover(null);
      dateLinkHoverRef.current = null;

      const handleMove = (ev: PointerEvent) => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
        const row = el?.closest('tr[data-task-row-id]') as HTMLElement | null;
        const targetId = row?.getAttribute('data-task-row-id') || null;
        if (!row || !targetId || targetId === sourceTaskId) {
          dateLinkHoverRef.current = null;
          setDateLinkHover(null);
          return;
        }
        const dateCell = el?.closest('[data-date-anchor]') as HTMLElement | null;
        const rawTargetAnchor = dateCell?.getAttribute('data-date-anchor');
        const targetAnchor: DateAnchor =
          rawTargetAnchor === 'start' || rawTargetAnchor === 'finish'
            ? rawTargetAnchor
            : sourceAnchor === 'start'
              ? 'start'
              : 'start';
        const type = resolveDependencyType(sourceAnchor, targetAnchor);
        const next: ActiveDateLinkHover = {
          targetTaskId: targetId,
          targetAnchor,
          type,
        };
        dateLinkHoverRef.current = next;
        setDateLinkHover(next);
      };

      const handleUp = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
        const hover = dateLinkHoverRef.current;
        setDateLinkDrag(null);
        setDateLinkHover(null);
        dateLinkHoverRef.current = null;

        if (hover && hover.targetTaskId !== sourceTaskId) {
          setPendingLink({
            predecessorId: sourceTaskId,
            successorId: hover.targetTaskId,
            type: hover.type,
            lagDays: 0,
            sourceAnchor,
            targetAnchor: hover.targetAnchor,
          });
        }
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
    },
    []
  );

  const handleConfirmVisualLink = async () => {
    if (!pendingLink) return;
    const predTask = taskById.get(pendingLink.predecessorId);
    const succTask = taskById.get(pendingLink.successorId);
    const predNum = rowNumberById.get(pendingLink.predecessorId);
    const succNum = rowNumberById.get(pendingLink.successorId);
    const res = await addDependency(
      project.id,
      pendingLink.successorId,
      {
        predecessorId: pendingLink.predecessorId,
        type: pendingLink.type,
        lagDays: pendingLink.lagDays,
      },
      true
    );
    if (!res.ok) {
      pushToast(
        'Cannot connect dependency',
        res.error || 'Circular dependency detected.',
        'warning'
      );
    } else if (predTask && succTask) {
      pushToast(
        'Predecessor linked',
        `#${predNum ?? predTask.wbsCode} → #${succNum ?? succTask.wbsCode} (${pendingLink.type}${
          pendingLink.lagDays
            ? pendingLink.lagDays > 0
              ? `+${pendingLink.lagDays}d`
              : `${pendingLink.lagDays}d`
            : ''
        })`,
        'accent'
      );
    }
    setPendingLink(null);
  };

  const handleCommitPredecessors = useCallback(
    async (task: Task) => {
      setEditingPredId(null);
      const parsed = parsePredecessorFormula(predDraft, task.id, tasks);
      if (parsed.error) {
        pushToast('Invalid predecessor formula', parsed.error, 'warning');
        return;
      }
      await updateTask(
        project.id,
        task.id,
        { dependencies: parsed.links },
        { cascadeDependencies: true }
      );
    },
    [predDraft, tasks, pushToast, updateTask, project.id]
  );

  const handleToggleMode = useCallback(
    (task: Task) => {
      updateTask(
        project.id,
        task.id,
        { schedulingMode: task.schedulingMode === 'manual' ? 'auto' : 'manual' },
        { cascadeDependencies: false }
      );
    },
    [updateTask, project.id]
  );

  const handleChangeDuration = useCallback(
    (task: Task, dur: number) => {
      const isMs = dur === 0;
      const nextEnd = isMs
        ? task.startDate
        : addWorkingDays(task.startDate, Math.max(0, dur - 1), calendar);
      updateTask(
        project.id,
        task.id,
        { durationDays: dur, isMilestone: isMs, endDate: nextEnd },
        { cascadeDependencies: true }
      );
    },
    [calendar, updateTask, project.id]
  );

  const handleChangeStart = useCallback(
    (task: Task, date: string) => {
      updateTask(project.id, task.id, { startDate: date }, { cascadeDependencies: true });
    },
    [updateTask, project.id]
  );

  const handleChangeEnd = useCallback(
    (task: Task, date: string) => {
      updateTask(project.id, task.id, { endDate: date }, { cascadeDependencies: true });
    },
    [updateTask, project.id]
  );

  const handleBeginEditPred = useCallback((taskId: string, formula: string) => {
    setEditingPredId(taskId);
    setPredDraft(formula);
  }, []);

  const handleCancelPred = useCallback(() => setEditingPredId(null), []);

  const handleChangeConstraint = useCallback(
    (task: Task, c: ConstraintType) => {
      updateTask(
        project.id,
        task.id,
        {
          constraintType: c,
          constraintDate: c === 'ASAP' || c === 'ALAP' ? '' : task.constraintDate || task.startDate,
        },
        { cascadeDependencies: false }
      );
    },
    [updateTask, project.id]
  );

  const handleChangeProgress = useCallback(
    (task: Task, val: number) => {
      updateTask(project.id, task.id, { progress: val }, { cascadeDependencies: false });
    },
    [updateTask, project.id]
  );

  const handleDeleteTask = useCallback(
    (taskId: string) => {
      deleteTask(project.id, taskId);
    },
    [deleteTask, project.id]
  );

  const handleBeginEditNote = useCallback((taskId: string, initialNote: string) => {
    setEditingNoteId(taskId);
    setNoteDraft(initialNote);
  }, []);

  const handleCancelNote = useCallback(() => {
    setEditingNoteId(null);
    setNoteDraft('');
  }, []);

  const handleCommitNote = useCallback(
    (task: Task) => {
      const trimmed = noteDraft.trim();
      setEditingNoteId(null);
      if (trimmed !== (task.note || '').trim()) {
        void updateTask(project.id, task.id, { note: trimmed }, { cascadeDependencies: false });
      }
    },
    [noteDraft, project.id, updateTask]
  );

  const handleConfirmBulkDelete = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await bulkDeleteTasks(project.id, ids);
    setSelectedIds(new Set());
    setConfirmingBulkDelete(false);
  }, [bulkDeleteTasks, project.id, selectedIds]);

  const handleRowContextMenu = useCallback((e: React.MouseEvent, task: Task) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ taskId: task.id, x: e.clientX, y: e.clientY });
  }, []);

  const handleAddSubtask = useCallback(
    async (parentTask: Task) => {
      const start = parentTask.startDate || project.startDate || todayIsoDate();
      const dur = 3;
      const end = addWorkingDays(start, Math.max(0, dur - 1), calendar);
      const siblingCount = tasks.filter(
        (tk) => tk.parentId === parentTask.id && tk.status !== 'archived'
      ).length;
      const created = await createTask(project.id, {
        parentId: parentTask.id,
        wbsCode: `${parentTask.wbsCode}.${siblingCount + 1}`,
        outlineLevel: (parentTask.outlineLevel || 1) + 1,
        orderIndex: tasks.length,
        level: 'subtask',
        name: lang === 'id' ? `Sub-task ${parentTask.name}` : `Sub-task of ${parentTask.name}`,
        description: '',
        schedulingMode: 'auto',
        startDate: start,
        endDate: end,
        baselineStartDate: start,
        baselineEndDate: end,
        durationDays: dur,
        durationUnit: 'days',
        constraintType: 'ASAP',
        assigneeName: parentTask.assigneeName || project.ownerName || 'Unassigned',
        status: 'not_started',
        priority: parentTask.priority || 'medium',
        progress: 0,
        isMilestone: false,
        dependencies: [],
        estimatedHours: dur * calendar.hoursPerDay,
        actualHours: 0,
        checklist: [],
        comments: [],
        attachments: [],
      });
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        next.delete(parentTask.id);
        return next;
      });
      onSelectTask(created);
    },
    [
      calendar,
      createTask,
      lang,
      onSelectTask,
      project.id,
      project.ownerName,
      project.startDate,
      tasks,
    ]
  );

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTaskName.trim();
    if (!name) return;
    const active = tasks.filter((tk) => tk.status !== 'archived');
    const start = active[active.length - 1]?.endDate
      ? addWorkingDays(active[active.length - 1].endDate, 1, calendar)
      : project.startDate || todayIsoDate();
    const dur = Math.max(0, Number(newTaskDur) || 0);
    const isMilestone = dur === 0;
    const end = isMilestone ? start : addWorkingDays(start, Math.max(0, dur - 1), calendar);

    await createTask(project.id, {
      parentId: '',
      wbsCode: String(active.length + 1),
      outlineLevel: 1,
      orderIndex: active.length,
      level: 'activity',
      name,
      description: '',
      schedulingMode: 'auto',
      startDate: start,
      endDate: end,
      baselineStartDate: start,
      baselineEndDate: end,
      durationDays: dur,
      durationUnit: 'days',
      constraintType: 'ASAP',
      assigneeName: project.ownerName || 'Unassigned',
      status: 'not_started',
      priority: 'medium',
      progress: 0,
      isMilestone,
      dependencies: [],
      estimatedHours: dur * calendar.hoursPerDay,
      actualHours: 0,
      checklist: [],
      comments: [],
      attachments: [],
    });
    setNewTaskName('');
    setShowMobileQuickAdd(false);
  };

  const selectedArray = Array.from(selectedIds);
  const reorderSourceTask = reorderSourceId ? taskById.get(reorderSourceId) : null;
  const reorderTargetTask = reorderHover ? taskById.get(reorderHover.targetTaskId) : null;
  const dateLinkSourceTask = dateLinkDrag ? taskById.get(dateLinkDrag.sourceTaskId) : null;
  const dateLinkTargetTask = dateLinkHover ? taskById.get(dateLinkHover.targetTaskId) : null;
  const pendingPredTask = pendingLink ? taskById.get(pendingLink.predecessorId) : null;
  const pendingSuccTask = pendingLink ? taskById.get(pendingLink.successorId) : null;

  const contextTask = contextMenu ? (taskById.get(contextMenu.taskId) ?? null) : null;
  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextTask) return [];
    const runningTimer = activeTimers.find((entry) => entry.taskId === contextTask.id);
    const predFormula = formatPredecessorFormula(contextTask, tasks);
    const isDone = contextTask.status === 'completed';

    return [
      {
        id: 'open',
        label: lang === 'id' ? 'Buka Detail Item' : 'Open Details',
        icon: <ExternalLink className="w-3.5 h-3.5" />,
        onSelect: () => onSelectTask(contextTask),
      },
      {
        id: 'timer',
        label: runningTimer
          ? lang === 'id'
            ? 'Jeda Timer'
            : 'Pause Timer'
          : lang === 'id'
            ? 'Mulai Timer'
            : 'Start Timer',
        icon: runningTimer ? (
          <Pause className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
        ) : (
          <Play className="w-3.5 h-3.5" />
        ),
        active: Boolean(runningTimer),
        onSelect: () => {
          if (runningTimer) void pauseTimer(runningTimer.id);
          else void startTimer(project.id, contextTask.id);
        },
      },
      {
        id: 'toggle-done',
        label: isDone
          ? lang === 'id'
            ? 'Tandai Sedang Berjalan'
            : 'Mark In Progress'
          : lang === 'id'
            ? 'Tandai Selesai'
            : 'Mark Completed',
        icon: isDone ? (
          <Circle className="w-3.5 h-3.5" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5" />
        ),
        onSelect: () =>
          void updateTask(
            project.id,
            contextTask.id,
            isDone
              ? { status: 'in_progress', progress: Math.min(contextTask.progress, 50) }
              : { status: 'completed', progress: 100 },
            { cascadeDependencies: false }
          ),
      },
      {
        id: 'add-subtask',
        label: lang === 'id' ? 'Tambah Sub-task' : 'Add Sub-task',
        icon: <CornerDownRight className="w-3.5 h-3.5" />,
        dividerBefore: true,
        onSelect: () => void handleAddSubtask(contextTask),
      },
      {
        id: 'duplicate',
        label: lang === 'id' ? 'Duplikat Item' : 'Duplicate',
        icon: <Copy className="w-3.5 h-3.5" />,
        onSelect: () => void duplicateTask(project.id, contextTask.id),
      },
      {
        id: 'indent',
        label: lang === 'id' ? 'Indent (Jadikan Sub-task)' : 'Indent',
        icon: <IndentIncrease className="w-3.5 h-3.5" />,
        dividerBefore: true,
        onSelect: () => void indentTask(project.id, contextTask.id),
      },
      {
        id: 'outdent',
        label: lang === 'id' ? 'Outdent (Naik Level)' : 'Outdent',
        icon: <IndentDecrease className="w-3.5 h-3.5" />,
        disabled: !contextTask.parentId,
        onSelect: () => void outdentTask(project.id, contextTask.id),
      },
      {
        id: 'move-up',
        label: lang === 'id' ? 'Geser ke Atas' : 'Move Up',
        icon: <ArrowUp className="w-3.5 h-3.5" />,
        onSelect: () => void moveTaskOrder(project.id, contextTask.id, 'up'),
      },
      {
        id: 'move-down',
        label: lang === 'id' ? 'Geser ke Bawah' : 'Move Down',
        icon: <ArrowDown className="w-3.5 h-3.5" />,
        onSelect: () => void moveTaskOrder(project.id, contextTask.id, 'down'),
      },
      {
        id: 'milestone',
        label: contextTask.isMilestone
          ? lang === 'id'
            ? 'Ubah Jadi Task Biasa'
            : 'Convert to Standard Task'
          : lang === 'id'
            ? 'Tandai sebagai Milestone'
            : 'Mark as Milestone',
        icon: <Diamond className="w-3.5 h-3.5" />,
        dividerBefore: true,
        active: contextTask.isMilestone,
        onSelect: () => {
          const nextIsMs = !contextTask.isMilestone;
          const nextDur = nextIsMs ? 0 : Math.max(1, contextTask.durationDays || 3);
          const nextEnd = nextIsMs
            ? contextTask.startDate
            : addWorkingDays(contextTask.startDate, Math.max(0, nextDur - 1), calendar);
          void updateTask(
            project.id,
            contextTask.id,
            { isMilestone: nextIsMs, durationDays: nextDur, endDate: nextEnd },
            { cascadeDependencies: true }
          );
        },
      },
      {
        id: 'edit-pred',
        label: lang === 'id' ? 'Edit Predecessor (#)' : 'Edit Predecessors (#)',
        icon: <Link2 className="w-3.5 h-3.5" />,
        hint: predFormula || undefined,
        onSelect: () => handleBeginEditPred(contextTask.id, predFormula),
      },
      {
        id: 'edit-note',
        label: lang === 'id' ? 'Tulis / Edit Catatan' : 'Edit Inline Note',
        icon: <MessageSquare className="w-3.5 h-3.5" />,
        onSelect: () => handleBeginEditNote(contextTask.id, contextTask.note || ''),
      },
      {
        id: 'delete',
        label: lang === 'id' ? 'Hapus Item' : 'Delete Work Item',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        dividerBefore: true,
        onSelect: () => handleDeleteTask(contextTask.id),
      },
    ];
  }, [
    contextTask,
    activeTimers,
    tasks,
    lang,
    onSelectTask,
    pauseTimer,
    startTimer,
    project.id,
    updateTask,
    handleAddSubtask,
    duplicateTask,
    indentTask,
    outdentTask,
    moveTaskOrder,
    calendar,
    handleBeginEditPred,
    handleBeginEditNote,
    handleDeleteTask,
  ]);

  const colCount = 5 + visibleColumns.length;

  const renderRow = (task: Task, depth: number, hasChildren: boolean) => (
    <TaskSheetRow
      key={task.id}
      task={task}
      rowNumber={rowNumberById.get(task.id) ?? 0}
      depth={displayOptions.groupBy === 'none' ? depth : 0}
      hasChildren={displayOptions.groupBy === 'none' ? hasChildren : false}
      isCollapsed={collapsedIds.has(task.id)}
      analysis={analysisMap.get(task.id)}
      realDateAlert={realDateSummary.alertKindByTaskId.get(task.id) || 'none'}
      predFormula={formatPredecessorFormula(task, tasks, rowNumberById, wbsById)}
      isSelected={selectedIds.has(task.id)}
      canReorder={canReorder}
      isReorderSource={reorderSourceId === task.id}
      reorderDropPlacement={
        reorderHover && reorderHover.targetTaskId === task.id && reorderSourceId !== task.id
          ? reorderHover.placement
          : null
      }
      dateLinkSourceAnchor={
        dateLinkDrag && dateLinkDrag.sourceTaskId === task.id ? dateLinkDrag.sourceAnchor : null
      }
      dateLinkHoverAnchor={
        dateLinkHover &&
        dateLinkHover.targetTaskId === task.id &&
        dateLinkDrag?.sourceTaskId !== task.id
          ? dateLinkHover.targetAnchor
          : null
      }
      isDateLinkRowHover={
        Boolean(dateLinkHover) &&
        dateLinkHover?.targetTaskId === task.id &&
        dateLinkDrag?.sourceTaskId !== task.id
      }
      isEditingPred={editingPredId === task.id}
      predDraft={editingPredId === task.id ? predDraft : ''}
      isEditingNote={editingNoteId === task.id}
      noteDraft={editingNoteId === task.id ? noteDraft : ''}
      isComfortable={displayOptions.density === 'comfortable'}
      isComfortableTouch={isComfortableTouch}
      visibleColumns={visibleColumns}
      lang={lang}
      onToggleSelect={toggleSelect}
      onToggleCollapse={toggleCollapse}
      onStartRowReorder={handleStartRowReorder}
      onStartDateLinkDrag={handleStartDateLinkDrag}
      onRowContextMenu={handleRowContextMenu}
      onSelectTask={onSelectTask}
      onToggleMode={handleToggleMode}
      onChangeDuration={handleChangeDuration}
      onChangeStart={handleChangeStart}
      onChangeEnd={handleChangeEnd}
      onBeginEditPred={handleBeginEditPred}
      onChangePredDraft={setPredDraft}
      onCommitPred={handleCommitPredecessors}
      onCancelPred={handleCancelPred}
      onBeginEditNote={handleBeginEditNote}
      onChangeNoteDraft={setNoteDraft}
      onCommitNote={handleCommitNote}
      onCancelNote={handleCancelNote}
      onChangeConstraint={handleChangeConstraint}
      onChangeProgress={handleChangeProgress}
      onDeleteTask={handleDeleteTask}
    />
  );

  return (
    <div className="tactile-card overflow-hidden relative flex-1 min-h-0 flex flex-col">
      {/* Live Row Drag-to-Reorder / Nest Banner */}
      {reorderSourceTask && (
        <div className="shrink-0 px-4 py-2 bg-[var(--ink-9)] text-[var(--ink-1)] text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono truncate">
            <GripVertical className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              #{rowNumberById.get(reorderSourceTask.id)} <strong>{reorderSourceTask.name}</strong>
              {reorderTargetTask && reorderHover ? (
                <>
                  {' '}
                  →{' '}
                  <strong>
                    {reorderHover.placement === 'inside'
                      ? lang === 'id'
                        ? 'Jadikan sub-task dari'
                        : 'Nest under'
                      : reorderHover.placement === 'before'
                        ? lang === 'id'
                          ? 'Di atas'
                          : 'Before'
                        : lang === 'id'
                          ? 'Di bawah'
                          : 'After'}
                  </strong>{' '}
                  #{rowNumberById.get(reorderTargetTask.id)} {reorderTargetTask.name}
                </>
              ) : (
                <span className="opacity-80">
                  {lang === 'id'
                    ? ' → Tarik ke atas/bawah baris, atau ke tengah baris untuk jadikan sub-task'
                    : ' → Drop at edge to reorder, or on center of row to nest as sub-task'}
                </span>
              )}
            </span>
          </div>
          <span className="text-[11px] opacity-80 shrink-0">
            {lang === 'id' ? 'Lepas untuk pindah' : 'Release to drop'}
          </span>
        </div>
      )}

      {/* Live Start/Finish Drag-to-Link Predecessor Banner */}
      {dateLinkDrag && dateLinkSourceTask && (
        <div className="shrink-0 px-4 py-2 bg-[var(--accent-primary)] text-white text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono truncate">
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              <strong>
                #{rowNumberById.get(dateLinkSourceTask.id)} {dateLinkSourceTask.name}
              </strong>{' '}
              ({dateLinkDrag.sourceAnchor === 'start' ? 'Start' : 'Finish'})
              {dateLinkTargetTask && dateLinkHover ? (
                <>
                  {' '}
                  →{' '}
                  <strong>
                    #{rowNumberById.get(dateLinkTargetTask.id)} {dateLinkTargetTask.name}
                  </strong>{' '}
                  ({dateLinkHover.targetAnchor === 'start' ? 'Start' : 'Finish'}) ·{' '}
                  <strong>{dateLinkHover.type}</strong>
                </>
              ) : (
                ' → Drag onto another task’s Start or Finish date'
              )}
            </span>
          </div>
          <span className="text-[11px] opacity-90 shrink-0">
            {lang === 'id' ? 'Lepas untuk atur lag' : 'Release to set lag'}
          </span>
        </div>
      )}

      {/* Utility Bar (1-Row Compact on Mobile; Full Bar on Desktop) */}
      <div className="shrink-0 px-2.5 md:px-4 py-1.5 md:py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 flex-nowrap md:flex-wrap overflow-x-auto no-scrollbar min-w-0 flex-1">
          {/* Mobile Cards | Sheet switcher */}
          <div className="flex md:hidden items-center rounded-[7px] bg-[var(--ink-3)] border border-[var(--ink-4)] p-[2px] shrink-0">
            <button
              type="button"
              onClick={() => setMobileDisplayMode('cards')}
              className={`px-2 py-1 rounded-[5px] text-[11px] font-medium whitespace-nowrap ${
                mobileDisplayMode === 'cards'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)] font-semibold'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {lang === 'id' ? 'Kartu' : 'Cards'}
            </button>
            <button
              type="button"
              onClick={() => setMobileDisplayMode('sheet')}
              className={`px-2 py-1 rounded-[5px] text-[11px] font-medium whitespace-nowrap ${
                mobileDisplayMode === 'sheet'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)] font-semibold'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Sheet
            </button>
          </div>

          {displayOptions.groupBy === 'none' && (
            <>
              <button
                type="button"
                onClick={expandAll}
                className="px-2 md:px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors whitespace-nowrap shrink-0 text-[11px] md:text-xs"
              >
                <span className="md:hidden">Expand</span>
                <span className="hidden md:inline">Expand All</span>
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="px-2 md:px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors whitespace-nowrap shrink-0 text-[11px] md:text-xs"
              >
                <span className="md:hidden">Collapse</span>
                <span className="hidden md:inline">Collapse All</span>
              </button>
            </>
          )}

          <span className="hidden lg:inline-flex items-center gap-1.5 ml-2 text-[11px] text-[var(--text-secondary)]">
            <GripVertical className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
            <span>
              {lang === 'id'
                ? 'Tarik grip untuk pindah/sub-task · Tarik titik Start/Finish untuk hubungkan · Klik kanan untuk aksi cepat'
                : 'Drag grip to reorder/nest · Pull Start/Finish dots to link · Right-click row for highlight & actions'}
            </span>
          </span>

          {selectedArray.length === 1 && (
            <>
              <button
                type="button"
                onClick={() => outdentTask(project.id, selectedArray[0])}
                title="Outdent selected task"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <IndentDecrease className="w-3.5 h-3.5" /> Outdent
              </button>
              <button
                type="button"
                onClick={() => indentTask(project.id, selectedArray[0])}
                title="Indent selected task"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <IndentIncrease className="w-3.5 h-3.5" /> Indent
              </button>
              <button
                type="button"
                onClick={() => moveTaskOrder(project.id, selectedArray[0], 'up')}
                className="p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                title="Move up"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => moveTaskOrder(project.id, selectedArray[0], 'down')}
                className="p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                title="Move down"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Multi-Select Bulk Edit Bar */}
        {selectedArray.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--accent-tint)] border border-[var(--accent-primary)]/30 px-2.5 py-1">
            <span className="font-mono text-[var(--accent-primary)] font-semibold">
              {selectedArray.length} selected
            </span>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, {
                  status: e.target.value as TaskStatus,
                });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Set state…</option>
              <option value="not_started">Not started</option>
              <option value="in_progress">In progress</option>
              <option value="in_review">In review</option>
              <option value="blocked">Blocked</option>
              <option value="completed">Completed</option>
            </select>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, {
                  schedulingMode: e.target.value as SchedulingMode,
                });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Set mode…</option>
              <option value="auto">Auto scheduled</option>
              <option value="manual">Manual scheduled</option>
            </select>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, {
                  priority: e.target.value as PriorityLevel,
                });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Set priority…</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                bulkUpdateTasks(project.id, selectedArray, {
                  highlightColor: e.target.value as TaskHighlightColor,
                });
                e.target.value = '';
              }}
              className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <option value="">Highlight…</option>
              <option value="none">Clear highlight</option>
              {TASK_HIGHLIGHT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.labelEn}
                </option>
              ))}
            </select>
            {confirmingBulkDelete ? (
              <div className="inline-flex items-center gap-1.5 pl-1 border-l border-red-500/30">
                <span className="text-[11px] font-semibold text-red-600 dark:text-red-400 whitespace-nowrap">
                  {lang === 'id'
                    ? `Hapus ${selectedArray.length} task?`
                    : `Delete ${selectedArray.length} item${selectedArray.length > 1 ? 's' : ''}?`}
                </span>
                <button
                  type="button"
                  onClick={() => void handleConfirmBulkDelete()}
                  className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  {lang === 'id' ? 'Ya, Hapus' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingBulkDelete(false)}
                  className="px-1.5 py-0.5 rounded text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {lang === 'id' ? 'Batal' : 'Cancel'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingBulkDelete(true)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold text-red-600 dark:text-red-400 border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                <span>
                  {lang === 'id'
                    ? `Hapus (${selectedArray.length})`
                    : `Delete (${selectedArray.length})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setConfirmingBulkDelete(false);
              }}
              className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          </div>
        )}

        {/* Mobile Quick-Add "+" trigger (replaces bulky bottom form on mobile) */}
        <button
          type="button"
          onClick={() => setShowMobileQuickAdd(true)}
          aria-label="Add work item"
          className="md:hidden tactile-btn-primary inline-flex items-center gap-1 h-[30px] px-2.5 text-[11px] whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{lang === 'id' ? 'Item' : 'Add'}</span>
        </button>
      </div>

      {/* High-Density Full-Height Work Items Body */}
      <div
        ref={sheetScrollRef}
        onScroll={handleSheetScroll}
        className="flex-1 min-h-0 overflow-auto flex flex-col bg-[var(--bg-surface)]"
      >
        {/* MOBILE COMPACT 2-LINE WORK ITEM CARDS (< md when in 'cards' mode) */}
        {mobileDisplayMode === 'cards' && visibleRows.length > 0 && (
          <div className="md:hidden divide-y divide-[var(--border-subtle)]">
            {isMobileVirtualized && mobileRange.paddingTop > 0 && (
              <div aria-hidden="true" style={{ height: mobileRange.paddingTop }} />
            )}
            {renderedMobileRows.map(({ task, depth, hasChildren }) => {
              const analysis = analysisMap.get(task.id);
              const isSummary = analysis?.isSummary || hasChildren;
              const isCollapsed = collapsedIds.has(task.id);
              const rowNum = rowNumberById.get(task.id) ?? 0;
              const highlightBg = getTaskRowHighlightClass(task.highlightColor);
              const realDateKind = realDateSummary.alertKindByTaskId.get(task.id) || 'none';
              const msgInfo = getTaskMessageIndicatorInfo(task);
              return (
                <div
                  key={`mcard_${task.id}`}
                  onContextMenu={(e) => handleRowContextMenu(e, task)}
                  style={{ paddingLeft: `${10 + Math.min(depth, 3) * 12}px` }}
                  className={`pr-3 py-2 flex items-start gap-2 transition-colors ${
                    highlightBg
                      ? highlightBg
                      : isSummary
                        ? 'bg-[var(--bg-surface-subtle)]/75'
                        : 'bg-[var(--bg-surface)] active:bg-[var(--bg-surface-hover)]'
                  } ${realDateKind !== 'none' ? 'aurora-red-card' : ''}`}
                >
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={() => toggleCollapse(task.id)}
                      aria-label={isCollapsed ? 'Expand phase' : 'Collapse phase'}
                      className="mt-0.5 p-1 -ml-1 text-[var(--text-secondary)] shrink-0"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ) : (
                    <span className="mt-1 shrink-0">
                      <StateIcon status={task.status} className="w-3.5 h-3.5" />
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[10px] text-[var(--text-tertiary)] tabular-nums shrink-0">
                          #{rowNum}
                        </span>
                        {showWbsColumn && (
                          <span className="font-mono text-[10px] text-[var(--text-tertiary)] tabular-nums shrink-0">
                            {task.wbsCode}
                          </span>
                        )}
                        {task.isMilestone && (
                          <Diamond className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                        )}
                        <span
                          className={`text-xs truncate ${
                            isSummary
                              ? 'font-semibold text-[var(--text-primary)]'
                              : task.status === 'completed'
                                ? 'line-through text-[var(--text-tertiary)]'
                                : 'font-medium text-[var(--text-primary)]'
                          }`}
                        >
                          {task.name}
                        </span>
                        {msgInfo.hasAny && (
                          <MessageSquare className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                        )}
                      </div>
                      <span className="font-mono text-[11px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                        {task.progress}%
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
                      <span className="font-mono tabular-nums truncate">
                        {formatShortDate(analysis?.effectiveStartDate || task.startDate)} →{' '}
                        {formatShortDate(analysis?.effectiveEndDate || task.endDate)} ·{' '}
                        {task.durationDays}d
                        {task.assigneeName && task.assigneeName !== 'Unassigned'
                          ? ` · ${task.assigneeName}`
                          : ''}
                      </span>
                      <span className="shrink-0 flex items-center gap-1.5 font-mono">
                        {realDateKind === 'overdue' && (
                          <span className="text-red-600 dark:text-red-400 font-semibold">
                            {lang === 'id' ? 'Terlambat' : 'Overdue'}
                          </span>
                        )}
                        {realDateKind === 'today_active' && (
                          <span className="text-red-600 dark:text-red-400 font-semibold">
                            {lang === 'id' ? 'Hari Ini' : 'Today'}
                          </span>
                        )}
                        {realDateKind === 'none' && analysis?.isCritical && !isSummary && (
                          <span className="text-[var(--accent-primary)] font-semibold">
                            Critical
                          </span>
                        )}
                      </span>
                    </div>
                  </button>
                </div>
              );
            })}
            {isMobileVirtualized && mobileRange.paddingBottom > 0 && (
              <div aria-hidden="true" style={{ height: mobileRange.paddingBottom }} />
            )}
          </div>
        )}

        <table
          className={`${
            mobileDisplayMode === 'cards' ? 'hidden md:table' : 'table'
          } w-full text-left border-collapse min-w-[1000px] text-xs`}
        >
          <thead className="sticky top-0 z-10 shadow-[0_1px_0_var(--border-subtle)]">
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
              <th className="py-2.5 pl-3 pr-1 w-8">
                <input
                  type="checkbox"
                  checked={visibleRows.length > 0 && selectedIds.size === visibleRows.length}
                  onChange={toggleAll}
                  aria-label="Select all work items"
                  className="accent-[var(--accent-primary)]"
                />
              </th>
              <th className="py-2.5 px-0.5 w-7 text-center">
                <Tooltip
                  content={
                    lang === 'id'
                      ? 'Tarik grip untuk ubah urutan atau jatuhkan di tengah untuk sub-task'
                      : 'Drag handle to reorder or drop on middle to nest as sub-task'
                  }
                  side="bottom"
                >
                  <span className="inline-flex items-center justify-center text-[var(--text-tertiary)]">
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                </Tooltip>
              </th>
              <th className="py-2.5 px-1.5 w-11 font-mono text-right whitespace-nowrap">
                <span className="inline-flex items-center justify-end gap-1">
                  <span>#</span>
                  <ColumnHelpPopover helpKey="row_num" lang={lang} />
                </span>
              </th>
              <th className="py-2.5 px-2 min-w-[235px] whitespace-nowrap">
                <span className="inline-flex items-center gap-1">
                  <span>{lang === 'id' ? 'Item Kerja' : 'Work Item'}</span>
                  <ColumnHelpPopover helpKey="work_item" lang={lang} />
                </span>
              </th>
              {visibleColumns.map((col) => {
                switch (col) {
                  case 'wbs':
                    return (
                      <th key={col} className="py-2.5 px-2 font-mono w-16 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>WBS</span>
                          <ColumnHelpPopover helpKey="wbs" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'mode':
                    return (
                      <th key={col} className="py-2.5 px-2 w-18 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Mode</span>
                          <ColumnHelpPopover helpKey="mode" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'priority':
                    return (
                      <th key={col} className="py-2.5 px-2 w-24 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>{lang === 'id' ? 'Prioritas' : 'Priority'}</span>
                          <ColumnHelpPopover helpKey="priority" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'duration':
                    return (
                      <th key={col} className="py-2.5 px-2 font-mono w-18 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Dur</span>
                          <ColumnHelpPopover helpKey="duration" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'start':
                    return (
                      <th key={col} className="py-2.5 px-2 font-mono w-32 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Start</span>
                          <ColumnHelpPopover helpKey="start" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'finish':
                    return (
                      <th key={col} className="py-2.5 px-2 font-mono w-32 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Finish</span>
                          <ColumnHelpPopover helpKey="finish" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'predecessors':
                    return (
                      <th key={col} className="py-2.5 px-2 font-mono w-34 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Predecessors</span>
                          <ColumnHelpPopover helpKey="predecessors" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'constraint':
                    return (
                      <th key={col} className="py-2.5 px-2 w-24 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Constraint</span>
                          <ColumnHelpPopover helpKey="constraint" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'slack':
                    return (
                      <th
                        key={col}
                        className="py-2.5 px-2 font-mono w-18 text-right whitespace-nowrap"
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          <span>Slack</span>
                          <ColumnHelpPopover helpKey="slack" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'progress':
                    return (
                      <th
                        key={col}
                        className="py-2.5 px-2 font-mono w-20 text-right whitespace-nowrap"
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          <span>% Done</span>
                          <ColumnHelpPopover helpKey="progress" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'hours':
                    return (
                      <th
                        key={col}
                        className="py-2.5 px-2 font-mono w-22 text-right whitespace-nowrap"
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          <span>Hours</span>
                          <ColumnHelpPopover helpKey="hours" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'assignee':
                    return (
                      <th key={col} className="py-2.5 px-2 w-28 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Assignee</span>
                          <ColumnHelpPopover helpKey="assignee" lang={lang} />
                        </span>
                      </th>
                    );
                  case 'notes':
                    return (
                      <th key={col} className="py-2.5 px-2 min-w-[160px] whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <span>Notes</span>
                          <ColumnHelpPopover helpKey="notes" lang={lang} />
                        </span>
                      </th>
                    );
                  default:
                    return null;
                }
              })}
              <th className="py-2.5 pl-2 pr-3 w-10 text-right">Act</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--border-subtle)]">
            {isDesktopVirtualized && tableRange.paddingTop > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={colCount}
                  style={{ height: tableRange.paddingTop, padding: 0, border: 0 }}
                />
              </tr>
            )}
            {renderedSheetItems.map((item) => {
              if (item.kind === 'group') {
                return (
                  <tr
                    key={`grp_${item.key}`}
                    className="bg-[var(--bg-surface-subtle)] border-y border-[var(--border-subtle)]"
                  >
                    <td colSpan={colCount} className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedGroups((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.key)) next.delete(item.key);
                            else next.add(item.key);
                            return next;
                          })
                        }
                        className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {item.isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                        )}
                        {displayOptions.groupBy === 'status' && (
                          <StateIcon status={item.key as TaskStatus} className="w-3.5 h-3.5" />
                        )}
                        <span>{item.label}</span>
                        <span className="font-mono text-[11px] font-normal text-[var(--text-tertiary)] tabular-nums">
                          {item.count}
                        </span>
                      </button>
                    </td>
                  </tr>
                );
              }
              return renderRow(item.task, item.depth, item.hasChildren);
            })}
            {isDesktopVirtualized && tableRange.paddingBottom > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={colCount}
                  style={{ height: tableRange.paddingBottom, padding: 0, border: 0 }}
                />
              </tr>
            )}
          </tbody>
        </table>

        {visibleRows.length === 0 && (
          <StippleEmptyState
            eyebrow={
              tasks.filter((tk) => tk.status !== 'archived').length === 0
                ? lang === 'id'
                  ? 'LEMBAR KERJA · BARU'
                  : 'WORK SHEET · FRESH PAGE'
                : lang === 'id'
                  ? 'FILTER AKTIF'
                  : 'FILTERED VIEW'
            }
            title={
              tasks.filter((tk) => tk.status !== 'archived').length === 0
                ? lang === 'id'
                  ? 'Halaman kerja masih bersih dan lega.'
                  : 'A fresh work sheet, ready for the first line.'
                : lang === 'id'
                  ? 'Tidak ada item yang cocok dengan filter.'
                  : 'No work items match the current filter.'
            }
            description={
              tasks.filter((tk) => tk.status !== 'archived').length === 0
                ? lang === 'id'
                  ? 'Ketik item kerja pertama di bawah untuk mulai menyusun WBS, durasi, dan ketergantungan proyek.'
                  : 'Type your first work item below to start structuring WBS levels, working durations, and predecessor links.'
                : lang === 'id'
                  ? 'Coba longgarkan pencarian atau filter prioritas di atas, atau langsung tambahkan item baru di bawah.'
                  : 'Try clearing a filter above or add a fresh work item directly in the footer strip.'
            }
            primaryActionLabel={lang === 'id' ? '+ Tambah Item Kerja' : '+ Add First Work Item'}
            onPrimaryAction={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                setShowMobileQuickAdd(true);
              } else {
                quickAddInputRef.current?.focus();
              }
            }}
            className="flex-1 bg-[var(--bg-surface)]"
          />
        )}
      </div>

      {/* Inline Quick-Add Footer pinned cleanly to bottom on Desktop (md+); Mobile uses "+" sheet */}
      <form
        onSubmit={handleQuickAdd}
        className="hidden md:flex shrink-0 mt-auto px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex-wrap items-center gap-2 text-xs"
      >
        <input
          ref={quickAddInputRef}
          type="text"
          value={newTaskName}
          onChange={(e) => setNewTaskName(e.target.value)}
          placeholder="Add new work item (enter 0 duration for milestone)…"
          className="tactile-well flex-1 min-w-[200px] px-3 py-1.5"
        />
        <input
          type="number"
          min={0}
          max={365}
          value={newTaskDur}
          onChange={(e) => setNewTaskDur(Number(e.target.value))}
          className="tactile-well w-20 px-2.5 py-1.5 font-mono"
          title="Working duration in days (0 = Milestone)"
        />
        <button
          type="submit"
          className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Add Item
        </button>
      </form>

      {/* Mobile Quick-Add Bottom Sheet */}
      <MobileGenieSheet
        open={showMobileQuickAdd}
        onClose={() => setShowMobileQuickAdd(false)}
        title={lang === 'id' ? 'Tambah Item Kerja' : 'Add Work Item'}
        subtitle={
          lang === 'id'
            ? 'Masukkan durasi 0 hari untuk membuat milestone'
            : 'Enter 0 duration days to create a milestone'
        }
      >
        <form onSubmit={handleQuickAdd} className="space-y-3 text-xs pb-2">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">
              {lang === 'id' ? 'Nama Item Kerja' : 'Work Item Title'}
            </label>
            <input
              type="text"
              required
              value={newTaskName}
              onChange={(e) => setNewTaskName(e.target.value)}
              placeholder={
                lang === 'id'
                  ? 'Contoh: Review struktur baja lantai 2…'
                  : 'e.g. Structural steel review…'
              }
              className="tactile-well w-full min-h-[40px] px-3 text-xs"
            />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">
              {lang === 'id' ? 'Durasi (hari kerja)' : 'Working Duration (days)'}
            </label>
            <input
              type="number"
              min={0}
              max={365}
              value={newTaskDur}
              onChange={(e) => setNewTaskDur(Number(e.target.value))}
              className="tactile-well w-32 min-h-[40px] px-3 font-mono text-xs"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowMobileQuickAdd(false)}
              className="tactile-btn-secondary min-h-[40px] px-4 text-xs"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="tactile-btn-primary min-h-[40px] px-4 inline-flex items-center gap-1.5 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Tambah Item' : 'Add Item'}</span>
            </button>
          </div>
        </form>
      </MobileGenieSheet>

      {/* Right-Click Productivity Context Menu */}
      {contextMenu && contextTask && (
        <ProductivityContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          title={contextTask.name}
          subtitle={`#${rowNumberById.get(contextTask.id) ?? '?'} · WBS ${contextTask.wbsCode}`}
          highlightColor={contextTask.highlightColor}
          highlightLabel={lang === 'id' ? 'Warna Highlight Baris' : 'Row Highlight'}
          onSelectHighlight={(color) =>
            void updateTask(
              project.id,
              contextTask.id,
              { highlightColor: color },
              { cascadeDependencies: false }
            )
          }
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Quick Dependency Relationship Modal (opened on Start/Finish drag-and-drop) */}
      {pendingLink && pendingPredTask && pendingSuccTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
          onClick={() => setPendingLink(null)}
        >
          <div
            className="tactile-modal w-full max-w-md overflow-hidden animate-plane-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[var(--accent-primary)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Connect Predecessor
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingLink(null)}
                className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] block">
                    PREDECESSOR
                    {pendingLink.sourceAnchor ? ` · ${pendingLink.sourceAnchor.toUpperCase()}` : ''}
                  </span>
                  <p className="font-semibold text-[var(--text-primary)] truncate">
                    #{rowNumberById.get(pendingPredTask.id)} · {pendingPredTask.name}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] block">
                    SUCCESSOR
                    {pendingLink.targetAnchor ? ` · ${pendingLink.targetAnchor.toUpperCase()}` : ''}
                  </span>
                  <p className="font-semibold text-[var(--text-primary)] truncate">
                    #{rowNumberById.get(pendingSuccTask.id)} · {pendingSuccTask.name}
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Relationship Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['FS', 'Finish-to-Start (Default)'],
                      ['SS', 'Start-to-Start'],
                      ['FF', 'Finish-to-Finish'],
                      ['SF', 'Start-to-Finish'],
                    ] as [DependencyType, string][]
                  ).map(([code, desc]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setPendingLink({ ...pendingLink, type: code })}
                      className={`p-2.5 rounded-lg text-left border transition-colors ${
                        pendingLink.type === code
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      <span className="font-mono font-semibold block">{code}</span>
                      <span className="text-[11px] text-[var(--text-secondary)]">{desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Lag / Lead (Working Days)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingLink({ ...pendingLink, lagDays: pendingLink.lagDays - 1 })
                    }
                    className="w-9 h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono hover:bg-[var(--bg-surface-hover)]"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    value={pendingLink.lagDays}
                    onChange={(e) =>
                      setPendingLink({
                        ...pendingLink,
                        lagDays: Number(e.target.value) || 0,
                      })
                    }
                    className="w-20 h-9 px-2 rounded-md text-center font-mono bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingLink({ ...pendingLink, lagDays: pendingLink.lagDays + 1 })
                    }
                    className="w-9 h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono hover:bg-[var(--bg-surface-hover)]"
                  >
                    +
                  </button>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {pendingLink.lagDays === 0
                      ? 'No lag'
                      : pendingLink.lagDays > 0
                        ? `+${pendingLink.lagDays}d delay`
                        : `${pendingLink.lagDays}d overlap (lead)`}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingLink(null)}
                className="tactile-btn-secondary px-3.5 py-2 text-xs"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmVisualLink}
                className="tactile-btn-primary px-4 py-2 text-xs"
              >
                Connect Dependency
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
