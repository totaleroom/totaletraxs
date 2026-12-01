import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  DisplayDensity,
  DisplayGroupBy,
  DisplayOptions,
  DisplayOrderBy,
  DisplayPropertyKey,
  PriorityLevel,
  Task,
  TaskStatus,
} from '../../types/project';
import { MobileGenieSheet } from './MobileGenieSheet';
import { TactileSegmented } from './TactileUI';

export const DEFAULT_DISPLAY_OPTIONS: DisplayOptions = {
  groupBy: 'none',
  orderBy: 'manual',
  density: 'compact',
  showProperties: ['wbs', 'priority', 'assignee', 'dates', 'progress', 'dependencies', 'hours'],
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

const PROPERTY_OPTIONS: { id: DisplayPropertyKey; label: string; labelId: string }[] = [
  { id: 'wbs', label: 'WBS ID', labelId: 'Kode WBS' },
  { id: 'priority', label: 'Priority', labelId: 'Prioritas' },
  { id: 'assignee', label: 'Assignee', labelId: 'PIC' },
  { id: 'dates', label: 'Dates', labelId: 'Tanggal' },
  { id: 'progress', label: 'Progress', labelId: 'Progres' },
  { id: 'dependencies', label: 'Predecessors', labelId: 'Predecessor' },
  { id: 'hours', label: 'Est. Hours', labelId: 'Jam Kerja' },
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

export function normalizeDisplayOptions(raw?: Partial<DisplayOptions>): DisplayOptions {
  return {
    groupBy: raw?.groupBy || DEFAULT_DISPLAY_OPTIONS.groupBy,
    orderBy: raw?.orderBy || DEFAULT_DISPLAY_OPTIONS.orderBy,
    density: raw?.density || DEFAULT_DISPLAY_OPTIONS.density,
    showProperties:
      Array.isArray(raw?.showProperties) && raw.showProperties.length > 0
        ? raw.showProperties
        : [...DEFAULT_DISPLAY_OPTIONS.showProperties],
  };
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
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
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

  const isCustomized =
    options.groupBy !== DEFAULT_DISPLAY_OPTIONS.groupBy ||
    options.orderBy !== DEFAULT_DISPLAY_OPTIONS.orderBy ||
    options.density !== DEFAULT_DISPLAY_OPTIONS.density ||
    options.showProperties.length !== DEFAULT_DISPLAY_OPTIONS.showProperties.length;

  const toggleProperty = (prop: DisplayPropertyKey) => {
    const exists = options.showProperties.includes(prop);
    const next = exists
      ? options.showProperties.filter((p) => p !== prop)
      : [...options.showProperties, prop];
    onChange({
      ...options,
      showProperties: next.length > 0 ? next : ['wbs'],
    });
  };

  const panelContent = (
    <div className="space-y-4 text-xs">
      {/* Group By */}
      <div className="flex items-center justify-between gap-3">
        <label className="font-medium text-[var(--text-secondary)]">
          {lang === 'id' ? 'Kelompokkan' : 'Group by'}
        </label>
        <select
          value={options.groupBy}
          onChange={(e) => onChange({ ...options, groupBy: e.target.value as DisplayGroupBy })}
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
          {lang === 'id' ? 'Urutkan' : 'Order by'}
        </label>
        <select
          value={options.orderBy}
          onChange={(e) => onChange({ ...options, orderBy: e.target.value as DisplayOrderBy })}
          className="tactile-well h-[30px] px-2.5 text-xs"
        >
          {ORDER_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {lang === 'id' ? o.labelId : o.label}
            </option>
          ))}
        </select>
      </div>

      {/* Density (DieCut.Room Spring-Animated TactileSegmented) */}
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-[var(--text-secondary)]">
          {lang === 'id' ? 'Kepadatan' : 'Density'}
        </span>
        <TactileSegmented<DisplayDensity>
          layoutId="display-density-segmented"
          size="xs"
          value={options.density}
          onChange={(d) => onChange({ ...options, density: d })}
          options={[
            { value: 'compact', label: lang === 'id' ? 'Ringkas' : 'Compact' },
            { value: 'comfortable', label: lang === 'id' ? 'Lega' : 'Comfortable' },
          ]}
        />
      </div>

      {/* Display Properties */}
      <div className="pt-3 border-t border-[var(--border-subtle)]">
        <p className="font-medium text-[var(--text-secondary)] mb-2">
          {lang === 'id' ? 'Properti yang Ditampilkan' : 'Display properties'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {PROPERTY_OPTIONS.map((prop) => {
            const active = options.showProperties.includes(prop.id);
            return (
              <button
                key={prop.id}
                type="button"
                onClick={() => toggleProperty(prop.id)}
                className={`inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[6px] text-[11px] font-medium tactile-press ${
                  active
                    ? 'bg-[var(--accent-tint)] text-[var(--accent-11)] border border-[var(--accent-6)]'
                    : 'bg-[var(--ink-3)] text-[var(--text-secondary)] border border-transparent hover:bg-[var(--ink-4)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && <Check className="w-3 h-3" />}
                <span>{lang === 'id' ? prop.labelId : prop.label}</span>
              </button>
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
        <span>{lang === 'id' ? 'Tampilan' : 'Display'}</span>
      </button>

      {open && !isMobile && (
        <div className="absolute right-0 mt-1.5 w-80 p-4 tactile-menu z-40 animate-plane-modal">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--border-subtle)]">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {lang === 'id' ? 'Opsi Tampilan' : 'Display options'}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-tertiary)]">
              {options.showProperties.length}/{PROPERTY_OPTIONS.length}
            </span>
          </div>
          {panelContent}
        </div>
      )}

      {isMobile && (
        <MobileGenieSheet
          open={open}
          onClose={() => setOpen(false)}
          title={lang === 'id' ? 'Opsi Tampilan' : 'Display options'}
          subtitle={
            lang === 'id'
              ? 'Atur grup, urutan, kepadatan, dan properti'
              : 'Configure grouping, sorting, density, and properties'
          }
        >
          {panelContent}
        </MobileGenieSheet>
      )}
    </div>
  );
};
