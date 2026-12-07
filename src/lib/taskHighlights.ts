import type { TaskHighlightColor } from '../types/project';

export interface TaskHighlightPreset {
  id: TaskHighlightColor;
  labelEn: string;
  labelId: string;
  swatchClass: string;
  /** Subtle high-contrast row tint for Work Items & Gantt rows (Light + Dark) */
  rowBgClass: string;
  /** Subtle tint for Kanban Board cards (Light + Dark) */
  cardBgClass: string;
  /** Subtle tint for Calendar task pills (Light + Dark) */
  pillBgClass: string;
}

export const TASK_HIGHLIGHT_PRESETS: TaskHighlightPreset[] = [
  {
    id: 'amber',
    labelEn: 'Warm Amber',
    labelId: 'Kuning Hangat',
    swatchClass: 'bg-amber-300 dark:bg-amber-500/80 border-amber-500/60',
    rowBgClass:
      'bg-amber-200/45 hover:bg-amber-200/65 dark:bg-amber-500/18 dark:hover:bg-amber-500/26',
    cardBgClass:
      'bg-amber-100/70 border-amber-300/80 dark:bg-amber-500/15 dark:border-amber-500/35',
    pillBgClass:
      'bg-amber-200/60 border-amber-400/60 dark:bg-amber-500/20 dark:border-amber-500/40',
  },
  {
    id: 'sage',
    labelEn: 'Mint Sage',
    labelId: 'Hijau Sage',
    swatchClass: 'bg-emerald-300 dark:bg-emerald-500/80 border-emerald-500/60',
    rowBgClass:
      'bg-emerald-200/42 hover:bg-emerald-200/62 dark:bg-emerald-500/16 dark:hover:bg-emerald-500/24',
    cardBgClass:
      'bg-emerald-100/65 border-emerald-300/80 dark:bg-emerald-500/14 dark:border-emerald-500/35',
    pillBgClass:
      'bg-emerald-200/55 border-emerald-400/60 dark:bg-emerald-500/18 dark:border-emerald-500/40',
  },
  {
    id: 'sky',
    labelEn: 'Ice Blue',
    labelId: 'Biru Muda',
    swatchClass: 'bg-sky-300 dark:bg-sky-500/80 border-sky-500/60',
    rowBgClass: 'bg-sky-200/45 hover:bg-sky-200/65 dark:bg-sky-500/18 dark:hover:bg-sky-500/26',
    cardBgClass: 'bg-sky-100/70 border-sky-300/80 dark:bg-sky-500/15 dark:border-sky-500/35',
    pillBgClass: 'bg-sky-200/55 border-sky-400/60 dark:bg-sky-500/18 dark:border-sky-500/40',
  },
  {
    id: 'rose',
    labelEn: 'Soft Rose',
    labelId: 'Merah Muda',
    swatchClass: 'bg-rose-300 dark:bg-rose-500/80 border-rose-500/60',
    rowBgClass: 'bg-rose-200/42 hover:bg-rose-200/62 dark:bg-rose-500/17 dark:hover:bg-rose-500/25',
    cardBgClass: 'bg-rose-100/65 border-rose-300/80 dark:bg-rose-500/15 dark:border-rose-500/35',
    pillBgClass: 'bg-rose-200/55 border-rose-400/60 dark:bg-rose-500/18 dark:border-rose-500/40',
  },
  {
    id: 'lavender',
    labelEn: 'Lavender',
    labelId: 'Ungu Muda',
    swatchClass: 'bg-violet-300 dark:bg-violet-500/80 border-violet-500/60',
    rowBgClass:
      'bg-violet-200/42 hover:bg-violet-200/62 dark:bg-violet-500/17 dark:hover:bg-violet-500/25',
    cardBgClass:
      'bg-violet-100/65 border-violet-300/80 dark:bg-violet-500/15 dark:border-violet-500/35',
    pillBgClass:
      'bg-violet-200/55 border-violet-400/60 dark:bg-violet-500/18 dark:border-violet-500/40',
  },
  {
    id: 'sand',
    labelEn: 'Warm Sand',
    labelId: 'Krem Hangat',
    swatchClass: 'bg-stone-300 dark:bg-stone-500/80 border-stone-500/60',
    rowBgClass:
      'bg-stone-300/45 hover:bg-stone-300/62 dark:bg-stone-500/20 dark:hover:bg-stone-500/28',
    cardBgClass:
      'bg-stone-200/65 border-stone-300/90 dark:bg-stone-500/16 dark:border-stone-500/35',
    pillBgClass:
      'bg-stone-300/55 border-stone-400/60 dark:bg-stone-500/20 dark:border-stone-500/40',
  },
];

const PRESET_MAP = new Map<TaskHighlightColor, TaskHighlightPreset>(
  TASK_HIGHLIGHT_PRESETS.map((p) => [p.id, p])
);

export function getTaskHighlightPreset(color?: TaskHighlightColor): TaskHighlightPreset | null {
  if (!color || color === 'none') return null;
  return PRESET_MAP.get(color) || null;
}

export function getTaskRowHighlightClass(color?: TaskHighlightColor): string {
  return getTaskHighlightPreset(color)?.rowBgClass || '';
}

export function getTaskCardHighlightClass(color?: TaskHighlightColor): string {
  return getTaskHighlightPreset(color)?.cardBgClass || '';
}

export function getTaskPillHighlightClass(color?: TaskHighlightColor): string {
  return getTaskHighlightPreset(color)?.pillBgClass || '';
}
