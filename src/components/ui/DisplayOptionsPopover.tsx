import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DisplayDensity,
  DisplayGroupBy,
  DisplayOptions,
  DisplayOrderBy,
  DisplayPropertyKey,
  PriorityLevel,
  Task,
  TaskStatus,
  WorkItemColumnKey,
} from '../../types/project';
import { MobileGenieSheet } from './MobileGenieSheet';
import { TactileSegmented } from './TactileUI';

export const DEFAULT_WORK_ITEM_COLUMN_ORDER: WorkItemColumnKey[] = [
  'wbs',
  'mode',
  'priority',
  'duration',
  'start',
  'finish',
  'predecessors',
  'constraint',
  'slack',
  'progress',
  'hours',
  'assignee',
  'notes',
];

export const WORK_ITEM_COLUMNS_META: Record<
  WorkItemColumnKey,
  { label: string; labelId: string }
> = {
  wbs: { label: 'WBS', labelId: 'Kode WBS' },
  mode: { label: 'Mode', labelId: 'Mode Jadwal' },
  priority: { label: 'Priority', labelId: 'Prioritas' },
  duration: { label: 'Duration', labelId: 'Durasi' },
  start: { label: 'Start Date', labelId: 'Tanggal Mulai' },
  finish: { label: 'Finish Date', labelId: 'Tanggal Selesai' },
  predecessors: { label: 'Predecessors', labelId: 'Predecessor' },
  constraint: { label: 'Constraint', labelId: 'Batasan (Constraint)' },
  slack: { label: 'Slack', labelId: 'Slack / Float' },
  progress: { label: '% Done', labelId: '% Selesai' },
  hours: { label: 'Hours', labelId: 'Jam Kerja' },
  assignee: { label: 'Assignee', labelId: 'PIC' },
  notes: { label: 'Notes', labelId: 'Catatan (Notes)' },
};

export const DEFAULT_DISPLAY_OPTIONS: DisplayOptions = {
  groupBy: 'none',
  orderBy: 'manual',
  density: 'compact',
  showProperties: ['wbs', 'priority', 'assignee', 'dates', 'progress', 'dependencies', 'hours'],
  workItemColumnOrder: [...DEFAULT_WORK_ITEM_COLUMN_ORDER],
  hiddenWorkItemColumns: [],
};

const GROUP_OPTIONS: { id: DisplayGroupBy; label: string; labelId: string }[] = [
  { id: 'none', label: 'No grouping (WBS)', labelId: 'Tanpa grup (WBS)' },
  { id: 'status', label: 'State', labelId: 'Status' },
  { id: 'priority', label: 'Priority', labelId: 'Prioritas' },
  { id: 'assignee', label: 'Assignee', labelId: 'Penanggung Jawab' },
  { id: 'phase', label: 'Phase', labelId: 'Fase' },
];

const ORDER_OPTIONS: { id: DisplayOrderBy; label: string; labelId: string }[] = [
  { id: 'manual', label: 'Manual / WBS', labelId: 'Manual / WBS' },
  { id: 'due_date', label: 'Due Date', labelId: 'Tenggat Waktu' },
  { id: 'priority', label: 'Priority', labelId: 'Prioritas' },
  { id: 'progress', label: 'Progress %', labelId: 'Progres %' },
  { id: 'name', label: 'Title (A–Z)', labelId: 'Nama (A–Z)' },
];

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: 'Backlog / Not Started',
  in_progress: 'In Progress',
  in_review: 'In Review',
  blocked: 'Blocked',
  completed: 'Completed',
  archived: 'Archived',
};

export interface GroupedTaskBucket {
  key: string;
  label: string;
  tasks: Task[];
}

export function normalizeColumnOrder(raw?: WorkItemColumnKey[]): WorkItemColumnKey[] {
  const validSet = new Set<WorkItemColumnKey>(DEFAULT_WORK_ITEM_COLUMN_ORDER);
  const seen = new Set<WorkItemColumnKey>();
  const result: WorkItemColumnKey[] = [];
  if (Array.isArray(raw)) {
    for (const key of raw) {
      if (validSet.has(key) && !seen.has(key)) {
        seen.add(key);
        result.push(key);
      }
    }
  }
  for (const key of DEFAULT_WORK_ITEM_COLUMN_ORDER) {
    if (!seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

export function normalizeDisplayOptions(raw?: Partial<DisplayOptions>): DisplayOptions {
  const showProperties: DisplayPropertyKey[] =
    Array.isArray(raw?.showProperties) && raw.showProperties.length > 0
      ? raw.showProperties
      : [...DEFAULT_DISPLAY_OPTIONS.showProperties];

  const columnOrder = normalizeColumnOrder(raw?.workItemColumnOrder);
  const validColSet = new Set<WorkItemColumnKey>(DEFAULT_WORK_ITEM_COLUMN_ORDER);
  let hiddenColumns: WorkItemColumnKey[];
  if (Array.isArray(raw?.hiddenWorkItemColumns)) {
    hiddenColumns = raw.hiddenWorkItemColumns.filter((c) => validColSet.has(c));
  } else {
    // Derive initial hidden columns from legacy showProperties for backward compatibility
    hiddenColumns = [];
    const propSet = new Set(showProperties);
    if (!propSet.has('wbs')) hiddenColumns.push('wbs');
    if (!propSet.has('priority')) hiddenColumns.push('priority');
    if (!propSet.has('assignee')) hiddenColumns.push('assignee');
    if (!propSet.has('dates')) hiddenColumns.push('duration', 'start', 'finish');
    if (!propSet.has('progress')) hiddenColumns.push('progress');
    if (!propSet.has('dependencies')) hiddenColumns.push('predecessors');
    if (!propSet.has('hours')) hiddenColumns.push('hours');
  }

  return {
    groupBy: raw?.groupBy || DEFAULT_DISPLAY_OPTIONS.groupBy,
    orderBy: raw?.orderBy || DEFAULT_DISPLAY_OPTIONS.orderBy,
    density: raw?.density || DEFAULT_DISPLAY_OPTIONS.density,
    showProperties,
    workItemColumnOrder: columnOrder,
    hiddenWorkItemColumns: hiddenColumns,
  };
}

export function getEffectiveWorkItemColumns(options: DisplayOptions): WorkItemColumnKey[] {
  const order = normalizeColumnOrder(options.workItemColumnOrder);
  const hiddenSet = new Set<WorkItemColumnKey>(options.hiddenWorkItemColumns || []);
  return order.filter((col) => !hiddenSet.has(col));
}

function deriveShowPropertiesFromHidden(hidden: WorkItemColumnKey[]): DisplayPropertyKey[] {
  const h = new Set(hidden);
  const props: DisplayPropertyKey[] = [];
  if (!h.has('wbs')) props.push('wbs');
  if (!h.has('priority')) props.push('priority');
  if (!h.has('assignee')) props.push('assignee');
  if (!h.has('duration') || !h.has('start') || !h.has('finish')) props.push('dates');
  if (!h.has('progress')) props.push('progress');
  if (!h.has('predecessors')) props.push('dependencies');
  if (!h.has('hours')) props.push('hours');
  return props.length > 0 ? props : ['wbs'];
}

export function sortTasksByOption(tasks: Task[], orderBy: DisplayOrderBy): Task[] {
  if (orderBy === 'manual') {
    return [...tasks].sort((a, b) => a.orderIndex - b.orderIndex);
  }
  const copy = [...tasks];
  switch (orderBy) {
    case 'due_date':
      return copy.sort((a, b) => (a.endDate || '9999').localeCompare(b.endDate || '9999'));
    case 'priority':
      return copy.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
    case 'progress':
      return copy.sort((a, b) => b.progress - a.progress);
    case 'name':
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    default:
      return copy;
  }
}

export function groupTasksByOption(
  tasks: Task[],
  allProjectTasks: Task[],
  options: DisplayOptions
): GroupedTaskBucket[] {
  const sorted = sortTasksByOption(tasks, options.orderBy);
  if (options.groupBy === 'none') {
    return [{ key: 'all', label: 'All Work Items', tasks: sorted }];
  }

  const buckets = new Map<string, GroupedTaskBucket>();
  const phaseById = new Map<string, string>();
  for (const t of allProjectTasks) {
    if (t.level === 'phase' || !t.parentId) {
      phaseById.set(t.id, `${t.wbsCode} ${t.name}`);
    }
  }

  for (const task of sorted) {
    let key = 'other';
    let label = 'Other';
    if (options.groupBy === 'status') {
      key = task.status;
      label = STATUS_LABEL[task.status] || task.status;
    } else if (options.groupBy === 'priority') {
      key = task.priority;
      label = task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
    } else if (options.groupBy === 'assignee') {
      key = task.assigneeName || 'Unassigned';
      label = key;
    } else if (options.groupBy === 'phase') {
      const rootWbs = (task.wbsCode || '1').split('.')[0];
      const matchedPhase = allProjectTasks.find((p) => p.wbsCode === rootWbs);
      key = matchedPhase ? matchedPhase.id : `phase_${rootWbs}`;
      label = matchedPhase ? `${matchedPhase.wbsCode} · ${matchedPhase.name}` : `Phase ${rootWbs}`;
    }

    const existing = buckets.get(key);
    if (existing) {
      existing.tasks.push(task);
    } else {
      buckets.set(key, { key, label, tasks: [task] });
    }
  }

  return Array.from(buckets.values());
}

interface DisplayOptionsPopoverProps {
  options: DisplayOptions;
  onChange: (next: DisplayOptions) => void;
  lang?: 'en' | 'id';
}

export const DisplayOptionsPopover: React.FC<DisplayOptionsPopoverProps> = ({
  options,
  onChange,
  lang = 'en',
}) => {
  const normalized = normalizeDisplayOptions(options);
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [dragCol, setDragCol] = useState<WorkItemColumnKey | null>(null);
  const [dragOverCol, setDragOverCol] = useState<WorkItemColumnKey | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (!open || isMobile) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, isMobile]);

  const columnOrder = normalized.workItemColumnOrder || DEFAULT_WORK_ITEM_COLUMN_ORDER;
  const hiddenColumns = normalized.hiddenWorkItemColumns || [];
  const hiddenSet = new Set(hiddenColumns);
  const visibleCount = columnOrder.length - hiddenSet.size;

  const isOrderCustom = columnOrder.some(
    (col, idx) => col !== DEFAULT_WORK_ITEM_COLUMN_ORDER[idx]
  );

  const isCustomized =
    normalized.groupBy !== DEFAULT_DISPLAY_OPTIONS.groupBy ||
    normalized.orderBy !== DEFAULT_DISPLAY_OPTIONS.orderBy ||
    normalized.density !== DEFAULT_DISPLAY_OPTIONS.density ||
    hiddenColumns.length > 0 ||
    isOrderCustom;

  const toggleColumn = (col: WorkItemColumnKey) => {
    const isHidden = hiddenSet.has(col);
    const nextHidden = isHidden
      ? hiddenColumns.filter((c) => c !== col)
      : [...hiddenColumns, col];
    onChange({
      ...normalized,
      hiddenWorkItemColumns: nextHidden,
      showProperties: deriveShowPropertiesFromHidden(nextHidden),
    });
  };

  const moveColumn = (col: WorkItemColumnKey, direction: 'up' | 'down') => {
    const idx = columnOrder.indexOf(col);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= columnOrder.length) return;
    const nextOrder = [...columnOrder];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved);
    onChange({
      ...normalized,
      workItemColumnOrder: nextOrder,
    });
  };

  const reorderColumnsByDrop = (sourceCol: WorkItemColumnKey, targetCol: WorkItemColumnKey) => {
    if (sourceCol === targetCol) return;
    const srcIdx = columnOrder.indexOf(sourceCol);
    const tgtIdx = columnOrder.indexOf(targetCol);
    if (srcIdx < 0 || tgtIdx < 0) return;
    const nextOrder = [...columnOrder];
    const [moved] = nextOrder.splice(srcIdx, 1);
    nextOrder.splice(tgtIdx, 0, moved);
    onChange({
      ...normalized,
      workItemColumnOrder: nextOrder,
    });
  };

  const panelContent = (
    <div className="space-y-3.5 text-xs">
      {/* Group By */}
      <div className="flex items-center justify-between gap-3">
        <label className="font-medium text-[var(--text-secondary)]">
          {lang === 'id' ? 'Kelompokkan' : 'Group by'}
        </label>
        <select
          value={normalized.groupBy}
          onChange={(e) =>
            onChange({ ...normalized, groupBy: e.target.value as DisplayGroupBy })
          }
          className="tactile-well h-[30px] px-2.5 text-xs"
        >
          {GROUP_OPTIONS.map((g) => (
            <option key={g.id} value={g.id}>
              {lang === 'id' ? g.labelId : g.label}
            </option>
          ))}
        </select>
      </div>

      {/* Order By */}
      <div className="flex items-center justify-between gap-3">
        <label className="font-medium text-[var(--text-secondary)]">
          {lang === 'id' ? 'Urutkan Baris' : 'Order rows'}
        </label>
        <select
          value={normalized.orderBy}
          onChange={(e) =>
            onChange({ ...normalized, orderBy: e.target.value as DisplayOrderBy })
          }
          className="tactile-well h-[30px] px-2.5 text-xs"
        >
          {ORDER_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {lang === 'id' ? o.labelId : o.label}
            </option>
          ))}
        </select>
      </div>

      {/* Density */}
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-[var(--text-secondary)]">
          {lang === 'id' ? 'Kepadatan' : 'Density'}
        </span>
        <TactileSegmented<DisplayDensity>
          layoutId="display-density-segmented"
          size="xs"
          value={normalized.density}
          onChange={(d) => onChange({ ...normalized, density: d })}
          options={[
            { value: 'compact', label: lang === 'id' ? 'Ringkas' : 'Compact' },
            { value: 'comfortable', label: lang === 'id' ? 'Lega' : 'Comfortable' },
          ]}
        />
      </div>

      {/* Columns: Visibility + Drag / Button Ordering */}
      <div className="pt-3 border-t border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="font-medium text-[var(--text-secondary)]">
            {lang === 'id' ? 'Urutan & Tampilan Kolom' : 'Columns & Display Order'}
          </p>
          <span className="font-mono text-[10px] text-[var(--text-tertiary)] tabular-nums">
            {visibleCount}/{columnOrder.length}
          </span>
        </div>
        <p className="text-[10px] text-[var(--text-tertiary)] mb-2">
          {lang === 'id'
            ? 'Centang untuk tampil/sembunyi · Seret grip atau klik panah untuk ubah urutan'
            : 'Toggle visibility · Drag grip or use arrows to reorder columns'}
        </p>

        <div className="max-h-56 overflow-y-auto pr-1 space-y-1">
          {columnOrder.map((col, idx) => {
            const meta = WORK_ITEM_COLUMNS_META[col];
            const isVisible = !hiddenSet.has(col);
            const isDragging = dragCol === col;
            const isOver = dragOverCol === col && dragCol && dragCol !== col;

            return (
              <div
                key={col}
                draggable
                onDragStart={(e) => {
                  setDragCol(col);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', col);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverCol !== col) setDragOverCol(col);
                }}
                onDragLeave={() => {
                  if (dragOverCol === col) setDragOverCol(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const source = (dragCol || e.dataTransfer.getData('text/plain')) as WorkItemColumnKey;
                  if (source && WORK_ITEM_COLUMNS_META[source]) {
                    reorderColumnsByDrop(source, col);
                  }
                  setDragCol(null);
                  setDragOverCol(null);
                }}
                onDragEnd={() => {
                  setDragCol(null);
                  setDragOverCol(null);
                }}
                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[6px] border transition-colors ${
                  isOver
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                    : isDragging
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] opacity-55'
                    : isVisible
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                    : 'border-transparent bg-[var(--bg-surface-subtle)] opacity-70'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span
                    className="cursor-grab active:cursor-grabbing text-[var(--text-tertiary)] hover:text-[var(--text-primary)] shrink-0"
                    title={lang === 'id' ? 'Seret untuk pindah urutan' : 'Drag to reorder'}
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleColumn(col)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    <span
                      className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                        isVisible
                          ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {isVisible && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span
                      className={`text-[11px] truncate ${
                        isVisible
                          ? 'font-medium text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] line-through'
                      }`}
                    >
                      {lang === 'id' ? meta.labelId : meta.label}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveColumn(col, 'up')}
                    aria-label={lang === 'id' ? 'Geser ke atas' : 'Move column up'}
                    className="p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-25"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === columnOrder.length - 1}
                    onClick={() => moveColumn(col, 'down')}
                    aria-label={lang === 'id' ? 'Geser ke bawah' : 'Move column down'}
                    className="p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-25"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {isCustomized && (
        <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-end">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_DISPLAY_OPTIONS)}
            className="inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[6px] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)] tactile-press"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{lang === 'id' ? 'Reset Default' : 'Reset defaults'}</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[6px] text-xs font-medium tactile-press whitespace-nowrap shrink-0 ${
          open || isCustomized
            ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-11)]'
            : 'tactile-btn-secondary text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        <span>{lang === 'id' ? 'Tampilan & Kolom' : 'Display & Columns'}</span>
      </button>

      {open && !isMobile && (
        <div className="absolute right-0 mt-1.5 w-84 p-4 tactile-menu z-40 animate-plane-modal">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--border-subtle)]">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {lang === 'id' ? 'Tampilan & Pengaturan Kolom' : 'Display & Column Order'}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-tertiary)]">
              {visibleCount}/{columnOrder.length}
            </span>
          </div>
          {panelContent}
        </div>
      )}

      {isMobile && (
        <MobileGenieSheet
          open={open}
          onClose={() => setOpen(false)}
          title={lang === 'id' ? 'Tampilan & Kolom' : 'Display & Columns'}
          subtitle={
            lang === 'id'
              ? 'Atur grup, urutan, kepadatan, serta tampilan & urutan kolom'
              : 'Configure grouping, sorting, density, and column order'
          }
        >
          {panelContent}
        </MobileGenieSheet>
      )}
    </div>
  );
};
