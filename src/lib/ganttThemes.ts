import { GanttCustomColors } from '../types/project';

export interface GanttColorTheme extends GanttCustomColors {
  id: string;
  name: string;
  tagline: string;
  taglineId: string;
}

/**
 * 12 curated, creatively named Gantt Chart color pair templates.
 * Scoped strictly to Gantt timeline bars, progress fills, milestones, baselines, and summary brackets
 * so the main application chrome stays clean monochrome editorial.
 */
export const GANTT_COLOR_THEMES: GanttColorTheme[] = [
  {
    id: 'astryx_ink',
    name: 'Astryx Ink',
    tagline: 'Charcoal Slate & Deep Navy',
    taglineId: 'Arang Slate & Biru Laut Dalam',
    standardBg: '#E3E1DA',
    standardBorder: '#8D8B82',
    progressFill: '#141413',
    criticalBg: '#D8E2EE',
    criticalBorder: '#1E3A5F',
    criticalFill: '#1E3A5F',
    delayedBg: '#FCE8E8',
    delayedBorder: '#991B1B',
    delayedFill: '#991B1B',
    milestone: '#1E3A5F',
    baseline: '#B8B6AE',
    summary: '#141413',
  },
  {
    id: 'kyoto_matcha',
    name: 'Kyoto Matcha',
    tagline: 'Warm Sage & Ceremonial Moss',
    taglineId: 'Hijau Sage & Lumut Kyoto',
    standardBg: '#DFEAD8',
    standardBorder: '#769766',
    progressFill: '#3B5E36',
    criticalBg: '#F4DFCC',
    criticalBorder: '#B45309',
    criticalFill: '#9A4212',
    delayedBg: '#FADCD9',
    delayedBorder: '#B91C1C',
    delayedFill: '#A32020',
    milestone: '#3B5E36',
    baseline: '#B9C4B3',
    summary: '#263D24',
  },
  {
    id: 'nordic_fjord',
    name: 'Nordic Fjord',
    tagline: 'Glacier Steel & Deep Fjord Blue',
    taglineId: 'Baja Glasier & Biru Fjord',
    standardBg: '#D9E8F2',
    standardBorder: '#588BAE',
    progressFill: '#1D4E73',
    criticalBg: '#D4DDF2',
    criticalBorder: '#2C3E8C',
    criticalFill: '#24357A',
    delayedBg: '#F9DCDD',
    delayedBorder: '#B83232',
    delayedFill: '#9E2626',
    milestone: '#1D4E73',
    baseline: '#B2C2CE',
    summary: '#14334B',
  },
  {
    id: 'terracotta_studio',
    name: 'Terracotta Studio',
    tagline: 'Sunbaked Clay & Burnt Sienna',
    taglineId: 'Tanah Liat Hangat & Sienna',
    standardBg: '#F3DFD3',
    standardBorder: '#C77A57',
    progressFill: '#9E472A',
    criticalBg: '#E6D6CE',
    criticalBorder: '#6B2D1F',
    criticalFill: '#5E2417',
    delayedBg: '#FAD4D8',
    delayedBorder: '#9F1239',
    delayedFill: '#881337',
    milestone: '#9E472A',
    baseline: '#D1BEB3',
    summary: '#4B2318',
  },
  {
    id: 'sahara_ochre',
    name: 'Sahara Ochre',
    tagline: 'Warm Sand & Golden Amber',
    taglineId: 'Pasir Gurun & Amber Emas',
    standardBg: '#F4E8C8',
    standardBorder: '#C79A3B',
    progressFill: '#9A6B12',
    criticalBg: '#F3D8C2',
    criticalBorder: '#B44D18',
    criticalFill: '#9A3D10',
    delayedBg: '#FAD8D8',
    delayedBorder: '#991B1B',
    delayedFill: '#8C1A1A',
    milestone: '#9A6B12',
    baseline: '#D6CBB0',
    summary: '#5C3F0A',
  },
  {
    id: 'midnight_cobalt',
    name: 'Midnight Cobalt',
    tagline: 'Steel Indigo & Royal Cobalt',
    taglineId: 'Indigo Baja & Kobalt Pekat',
    standardBg: '#DDE3F7',
    standardBorder: '#5B6FD1',
    progressFill: '#293CA6',
    criticalBg: '#E7D8F5',
    criticalBorder: '#6D28D9',
    criticalFill: '#5B21B6',
    delayedBg: '#FCDCE3',
    delayedBorder: '#BE123C',
    delayedFill: '#9F1239',
    milestone: '#293CA6',
    baseline: '#B8BFD9',
    summary: '#1A2464',
  },
  {
    id: 'botanical_sage',
    name: 'Botanical Sage',
    tagline: 'Eucalyptus Mist & Forest Pine',
    taglineId: 'Kabut Eukaliptus & Pinus Hutan',
    standardBg: '#D8EBE5',
    standardBorder: '#4D907E',
    progressFill: '#1B5E4E',
    criticalBg: '#DAE3EC',
    criticalBorder: '#2C5282',
    criticalFill: '#1E3A5F',
    delayedBg: '#FBE0DA',
    delayedBorder: '#B43225',
    delayedFill: '#9B261A',
    milestone: '#1B5E4E',
    baseline: '#B3C9C2',
    summary: '#113A30',
  },
  {
    id: 'obsidian_amber',
    name: 'Obsidian Amber',
    tagline: 'Graphite Stone & Molten Gold',
    taglineId: 'Batu Grafit & Emas Hangat',
    standardBg: '#E3E2DF',
    standardBorder: '#595854',
    progressFill: '#292826',
    criticalBg: '#F8E7B9',
    criticalBorder: '#C58511',
    criticalFill: '#A86D06',
    delayedBg: '#F9D6D5',
    delayedBorder: '#B91C1C',
    delayedFill: '#991B1B',
    milestone: '#A86D06',
    baseline: '#BAB8B2',
    summary: '#171716',
  },
  {
    id: 'glacier_slate',
    name: 'Glacier Slate',
    tagline: 'Cool Mist & Arctic Teal',
    taglineId: 'Kabut Dingin & Teal Arktik',
    standardBg: '#D6ECEF',
    standardBorder: '#3C8C99',
    progressFill: '#115E6B',
    criticalBg: '#D6E2F5',
    criticalBorder: '#1D4ED8',
    criticalFill: '#1E40AF',
    delayedBg: '#FADADB',
    delayedBorder: '#B91C1C',
    delayedFill: '#991B1B',
    milestone: '#115E6B',
    baseline: '#B4C6C9',
    summary: '#0D3D46',
  },
  {
    id: 'espresso_brass',
    name: 'Espresso Brass',
    tagline: 'Roasted Umber & Burnished Brass',
    taglineId: 'Kopi Panggang & Kuningan',
    standardBg: '#EAE0D5',
    standardBorder: '#8C6B4F',
    progressFill: '#543A26',
    criticalBg: '#EFE0BE',
    criticalBorder: '#A37B24',
    criticalFill: '#876315',
    delayedBg: '#F7D7D5',
    delayedBorder: '#A12722',
    delayedFill: '#881D19',
    milestone: '#876315',
    baseline: '#C7BBB0',
    summary: '#362316',
  },
  {
    id: 'coral_blueprint',
    name: 'Coral Blueprint',
    tagline: 'Drafting Blue & Warm Coral',
    taglineId: 'Biru Arsitek & Koral Hangat',
    standardBg: '#DAE6F2',
    standardBorder: '#4776A8',
    progressFill: '#1D4B7A',
    criticalBg: '#FBDED7',
    criticalBorder: '#D1543B',
    criticalFill: '#B83F28',
    delayedBg: '#F8D4DC',
    delayedBorder: '#A81C3E',
    delayedFill: '#8C1431',
    milestone: '#B83F28',
    baseline: '#BAC5D1',
    summary: '#153454',
  },
  {
    id: 'monolith_violet',
    name: 'Monolith Violet',
    tagline: 'Muted Plum & Deep Amethyst',
    taglineId: 'Plum Lembut & Ametis Dalam',
    standardBg: '#E6DDF0',
    standardBorder: '#8263A8',
    progressFill: '#52347A',
    criticalBg: '#F2DAE9',
    criticalBorder: '#9D2C74',
    criticalFill: '#831D5E',
    delayedBg: '#FAD8DA',
    delayedBorder: '#B4232C',
    delayedFill: '#961A22',
    milestone: '#52347A',
    baseline: '#C3BACF',
    summary: '#341E52',
  },
];

export const DEFAULT_GANTT_THEME_ID = 'astryx_ink';

export function getThemeById(themeId?: string): GanttColorTheme {
  return GANTT_COLOR_THEMES.find((t) => t.id === themeId) || GANTT_COLOR_THEMES[0];
}

export function resolveGanttColors(
  themeId?: string,
  custom?: Partial<GanttCustomColors>
): GanttCustomColors {
  const base = getThemeById(themeId === 'custom' ? DEFAULT_GANTT_THEME_ID : themeId);
  if (themeId === 'custom' && custom) {
    return {
      standardBg: custom.standardBg || base.standardBg,
      standardBorder: custom.standardBorder || base.standardBorder,
      progressFill: custom.progressFill || base.progressFill,
      criticalBg: custom.criticalBg || base.criticalBg,
      criticalBorder: custom.criticalBorder || base.criticalBorder,
      criticalFill: custom.criticalFill || base.criticalFill,
      delayedBg: custom.delayedBg || base.delayedBg,
      delayedBorder: custom.delayedBorder || base.delayedBorder,
      delayedFill: custom.delayedFill || base.delayedFill,
      milestone: custom.milestone || base.milestone,
      baseline: custom.baseline || base.baseline,
      summary: custom.summary || base.summary,
    };
  }
  return {
    standardBg: base.standardBg,
    standardBorder: base.standardBorder,
    progressFill: base.progressFill,
    criticalBg: base.criticalBg,
    criticalBorder: base.criticalBorder,
    criticalFill: base.criticalFill,
    delayedBg: base.delayedBg,
    delayedBorder: base.delayedBorder,
    delayedFill: base.delayedFill,
    milestone: base.milestone,
    baseline: base.baseline,
    summary: base.summary,
  };
}

/**
 * Computes WCAG-friendly contrast text color (#FFFFFF or #141413) for any hex fill.
 */
export function getContrastTextColor(hex: string): '#FFFFFF' | '#141413' {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length !== 6) return '#141413';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#141413';
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.54 ? '#FFFFFF' : '#141413';
}
