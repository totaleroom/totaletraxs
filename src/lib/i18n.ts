import { AppLanguage, ProjectViewMode } from '../types/project';

/**
 * Streamlined Plane-inspired default project tab order:
 * Primary core views first (Work Items, Board, Gantt, Overview), followed by specialized MS Project views.
 */
export const DEFAULT_PRIMARY_PROJECT_TABS: ProjectViewMode[] = [
  'task_sheet',
  'board',
  'gantt',
  'overview',
];

export const DEFAULT_PROJECT_TAB_ORDER: ProjectViewMode[] = [
  'task_sheet',
  'board',
  'gantt',
  'overview',
  'resource_sheet',
  'resource_usage',
  'network',
  'calendar',
  'timeline',
];

export function normalizeProjectTabOrder(saved?: ProjectViewMode[]): ProjectViewMode[] {
  if (!Array.isArray(saved) || saved.length === 0) {
    return [...DEFAULT_PROJECT_TAB_ORDER];
  }
  const allowed = new Set<ProjectViewMode>(DEFAULT_PROJECT_TAB_ORDER);
  const filtered: ProjectViewMode[] = [];
  for (const id of saved) {
    // Migrate legacy tracking_gantt or list seamlessly
    const mapped = id === 'tracking_gantt' ? 'gantt' : id === 'list' ? 'task_sheet' : id;
    if (allowed.has(mapped) && !filtered.includes(mapped)) {
      filtered.push(mapped);
    }
  }
  for (const def of DEFAULT_PROJECT_TAB_ORDER) {
    if (!filtered.includes(def)) filtered.push(def);
  }
  return filtered;
}

const EN_DICT = {
  // Navigation & Shell
  'nav.overview': 'Overview',
  'nav.projects': 'Projects',
  'nav.calendar': 'Calendar',
  'nav.activity': 'Activity',
  'nav.settings': 'Settings',
  'nav.admin': 'Administrator',
  'nav.activeProjects': 'Active Projects',
  'nav.import': 'Import',
  'nav.searchPlaceholder': 'Search…',
  'nav.signInCloud': 'Sign in to Cloud Sync',
  'nav.cloudSynced': 'Cloud synced',
  'nav.collapseSidebar': 'Collapse sidebar (Ctrl+B)',
  'nav.expandSidebar': 'Expand sidebar (Ctrl+B)',
  'nav.inboxActivity': 'Inbox & Activity',

  // Project View Tabs
  'tab.overview': 'Overview',
  'tab.gantt': 'Gantt',
  'tab.task_sheet': 'Work Items',
  'tab.resource_sheet': 'Resources',
  'tab.resource_usage': 'Usage',
  'tab.network': 'Network',
  'tab.calendar': 'Calendar',
  'tab.timeline': 'Timeline',
  'tab.board': 'Board',
  'tab.moreViews': 'More Views',
  'tab.dragHint': 'Drag tabs to reorder',

  // Theme & Peek
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'theme.system': 'System',
  'theme.toggleTooltip': 'Switch Light / Dark / System theme',
  'peek.side': 'Side peek',
  'peek.modal': 'Modal view',
  'peek.full': 'Full screen',
  'sidebar.collapse': 'Collapse sidebar (Ctrl+B)',
  'sidebar.expand': 'Expand sidebar (Ctrl+B)',

  // Gantt Controls
  'gantt.addTask': 'Add Task',
  'gantt.addTaskPlaceholder': 'New task directly in Gantt (0d = milestone)…',
  'gantt.trackingOverlay': 'Tracking Mode',
  'gantt.trackingTooltip': 'Compare Baseline vs Actual bars and variance days directly in Gantt',
  'gantt.criticalPath': 'Critical Path',
  'gantt.criticalTooltip': 'Highlight zero-slack critical path activities and links',
  'gantt.dependencies': 'Dependencies',
  'gantt.dependenciesTooltip': 'Show or hide predecessor dependency arrows',
  'gantt.baseline': 'Baseline',
  'gantt.captureBaseline': '+ Capture Baseline',
  'gantt.colors': 'Gantt Colors',
  'gantt.colorsTooltip': 'Choose from 12 creative Gantt color templates or custom hex color picker',
  'gantt.templates': '12 Templates',
  'gantt.customPicker': 'Color Picker',
  'gantt.fit': 'Fit',
  'gantt.fitTooltip': 'Fit full project timeline to viewport',
  'gantt.today': 'Today',
  'gantt.todayTooltip': 'Scroll timeline to today',
  'gantt.svgTooltip': 'Download styled vector Gantt chart (.svg)',
  'gantt.dragHint': 'Drag bar · Resize edge · Drag dot to link',
  'gantt.standard': 'Standard',
  'gantt.critical': 'Critical',
  'gantt.delayed': 'Delayed',
  'gantt.milestone': 'Milestone',

  // Task Sheet
  'sheet.expandAll': 'Expand All',
  'sheet.collapseAll': 'Collapse All',
  'sheet.dragLinkHint': 'Drag the link icon from one row to another to set a predecessor visually',
  'sheet.linkHandleTooltip':
    'Drag onto another task row to link predecessor without typing formulas',
  'sheet.dropToLink': 'Drop onto target row to link predecessor',
  'sheet.connectPredecessor': 'Connect Predecessor',
  'sheet.relationType': 'Relationship',
  'sheet.lagDays': 'Lag (days)',
  'sheet.applyLink': 'Connect',
  'sheet.cancel': 'Cancel',
  'sheet.addRow': 'Add Row',

  // Resources
  'res.title': 'Resource Sheet',
  'res.subtitle': 'Customize columns, add custom resource types, and manage capacity & costs',
  'res.customizeColumns': 'Customize Columns',
  'res.manageTypes': 'Resource Types',
  'res.addCustomColumn': 'Add Custom Parameter Column',
  'res.addCustomType': 'Add Custom Type',
  'res.addResource': 'Add Resource',
  'res.builtInColumns': 'Built-in Parameters (toggle to show/hide)',
  'res.customColumns': 'Custom Parameter Columns',
  'res.builtInTypes': 'Built-in Types',
  'res.customTypes': 'Custom Types',

  // Calendar
  'cal.today': 'Today',
  'cal.milestonesOnly': 'Milestones only',
  'cal.newEvent': 'New Event',
  'cal.dragHintWeek': 'Drag down any time slot to schedule an event, reminder, or task',
  'cal.dragHintMonth': 'Drag across days to create a multi-day event or task',
  'cal.quickCreateTitle': 'Create Calendar Item',
  'cal.eventTypeEvent': 'Event',
  'cal.eventTypeReminder': 'Reminder',
  'cal.eventTypeTask': 'Project Task',
  'cal.save': 'Save',

  // Settings Categories
  'settings.title': 'Workspace Settings',
  'settings.subtitle':
    'Language, Gantt color studio, custom tabs, scheduling, resources, touch UX, and cloud sync',
  'settings.cat.general': 'General & Language',
  'settings.cat.appearance': 'Appearance & Gantt Studio',
  'settings.cat.workspace': 'Workspace & Tab Order',
  'settings.cat.scheduling': 'Scheduling & Calendar',
  'settings.cat.resources': 'Resources Defaults',
  'settings.cat.interaction': 'Interaction & Touch',
  'settings.cat.notifications': 'Notifications & PWA',
  'settings.cat.sync': 'Vault & Device Sync',
  'settings.languageLabel': 'Interface Language',
  'settings.languageDesc':
    'Switch navigation, controls, tooltips, and settings between English and Bahasa Indonesia.',
  'settings.resetOrder': 'Reset Default Order',
  'settings.sidebarDefault': 'Compact Icon Sidebar',
  'settings.sidebarDefaultDesc':
    'Minimize the left sidebar to a 64px icon rail for distraction-free Gantt and sheet work.',
  'settings.showTooltips': 'Contextual Tooltips',
  'settings.showTooltipsDesc':
    'Display helpful hover and focus explanations on toolbar buttons, handles, and icons.',
  'settings.touchMode': 'Touchscreen Ergonomics',
  'settings.touchModeDesc':
    'Use generous ≥44px touch hitboxes and larger drag handles for tablet and touch displays.',
} as const;

export type TranslationKey = keyof typeof EN_DICT;

const ID_DICT: Record<TranslationKey, string> = {
  // Navigation & Shell
  'nav.overview': 'Ringkasan',
  'nav.projects': 'Proyek',
  'nav.calendar': 'Kalender',
  'nav.activity': 'Aktivitas',
  'nav.settings': 'Pengaturan',
  'nav.admin': 'Administrator',
  'nav.activeProjects': 'Proyek Aktif',
  'nav.import': 'Impor',
  'nav.searchPlaceholder': 'Cari…',
  'nav.signInCloud': 'Masuk untuk Sinkronisasi Cloud',
  'nav.cloudSynced': 'Tersinkron ke Cloud',
  'nav.collapseSidebar': 'Perkecil sidebar (Ctrl+B)',
  'nav.expandSidebar': 'Perluas sidebar (Ctrl+B)',
  'nav.inboxActivity': 'Kotak Masuk & Aktivitas',

  // Project View Tabs
  'tab.overview': 'Ringkasan',
  'tab.gantt': 'Gantt',
  'tab.task_sheet': 'Work Items',
  'tab.resource_sheet': 'Resources',
  'tab.resource_usage': 'Pemakaian',
  'tab.network': 'Jaringan',
  'tab.calendar': 'Kalender',
  'tab.timeline': 'Linimasa',
  'tab.board': 'Board',
  'tab.moreViews': 'Tampilan Lain',
  'tab.dragHint': 'Seret tab untuk ubah urutan',

  // Theme & Peek
  'theme.light': 'Terang',
  'theme.dark': 'Gelap',
  'theme.system': 'Sistem',
  'theme.toggleTooltip': 'Ganti tema Terang / Gelap / Sistem',
  'peek.side': 'Side peek',
  'peek.modal': 'Tampilan modal',
  'peek.full': 'Layar penuh',
  'sidebar.collapse': 'Perkecil sidebar (Ctrl+B)',
  'sidebar.expand': 'Perluas sidebar (Ctrl+B)',

  // Gantt Controls
  'gantt.addTask': 'Tambah Task',
  'gantt.addTaskPlaceholder': 'Buat task langsung di Gantt (0h = milestone)…',
  'gantt.trackingOverlay': 'Mode Tracking',
  'gantt.trackingTooltip':
    'Bandingkan bar Baseline vs Aktual dan selisih hari langsung di tab Gantt',
  'gantt.criticalPath': 'Jalur Kritis',
  'gantt.criticalTooltip': 'Sorot aktivitas jalur kritis (slack nol) beserta konektornya',
  'gantt.dependencies': 'Dependensi',
  'gantt.dependenciesTooltip': 'Tampilkan atau sembunyikan panah hubungan predecessor',
  'gantt.baseline': 'Baseline',
  'gantt.captureBaseline': '+ Simpan Baseline',
  'gantt.colors': 'Warna Gantt',
  'gantt.colorsTooltip': 'Pilih dari 12 template warna kreatif Gantt atau color picker kustom',
  'gantt.templates': '12 Template',
  'gantt.customPicker': 'Color Picker',
  'gantt.fit': 'Pas Layar',
  'gantt.fitTooltip': 'Sesuaikan seluruh jadwal proyek agar pas di layar',
  'gantt.today': 'Hari Ini',
  'gantt.todayTooltip': 'Gulir linimasa ke tanggal hari ini',
  'gantt.svgTooltip': 'Unduh grafik Gantt vektor (.svg) sesuai tema warna',
  'gantt.dragHint': 'Seret bar · Ubah tepi · Seret titik untuk tautkan',
  'gantt.standard': 'Standar',
  'gantt.critical': 'Kritis',
  'gantt.delayed': 'Terlambat',
  'gantt.milestone': 'Milestone',

  // Task Sheet
  'sheet.expandAll': 'Buka Semua',
  'sheet.collapseAll': 'Tutup Semua',
  'sheet.dragLinkHint':
    'Seret ikon tautan dari satu baris ke baris lain untuk atur predecessor secara visual',
  'sheet.linkHandleTooltip': 'Seret ke baris task lain untuk menghubungkan predecessor tanpa rumus',
  'sheet.dropToLink': 'Lepas di baris tujuan untuk membuat predecessor',
  'sheet.connectPredecessor': 'Hubungkan Predecessor',
  'sheet.relationType': 'Jenis Relasi',
  'sheet.lagDays': 'Jeda (hari)',
  'sheet.applyLink': 'Hubungkan',
  'sheet.cancel': 'Batal',
  'sheet.addRow': 'Tambah Baris',

  // Resources
  'res.title': 'Lembar Resources',
  'res.subtitle':
    'Kustomisasi kolom parameter, tambah tipe resource manual, dan kelola kapasitas & biaya',
  'res.customizeColumns': 'Atur Kolom',
  'res.manageTypes': 'Tipe Resource',
  'res.addCustomColumn': 'Tambah Kolom Parameter Baru',
  'res.addCustomType': 'Tambah Tipe Manual',
  'res.addResource': 'Tambah Resource',
  'res.builtInColumns': 'Parameter Bawaan (aktifkan/nonaktifkan)',
  'res.customColumns': 'Kolom Parameter Kustom',
  'res.builtInTypes': 'Tipe Bawaan',
  'res.customTypes': 'Tipe Kustom',

  // Calendar
  'cal.today': 'Hari Ini',
  'cal.milestonesOnly': 'Hanya Milestone',
  'cal.newEvent': 'Agenda Baru',
  'cal.dragHintWeek': 'Seret ke bawah pada slot jam untuk membuat agenda, pengingat, atau task',
  'cal.dragHintMonth': 'Seret melintasi beberapa tanggal untuk membuat agenda atau task multi-hari',
  'cal.quickCreateTitle': 'Buat Item Kalender',
  'cal.eventTypeEvent': 'Agenda',
  'cal.eventTypeReminder': 'Pengingat',
  'cal.eventTypeTask': 'Task Proyek',
  'cal.save': 'Simpan',

  // Settings Categories
  'settings.title': 'Pengaturan Workspace',
  'settings.subtitle':
    'Bahasa, studio warna Gantt, urutan tab kustom, penjadwalan, resources, sentuhan, dan cloud sync',
  'settings.cat.general': 'Umum & Bahasa',
  'settings.cat.appearance': 'Tampilan & Warna Gantt',
  'settings.cat.workspace': 'Workspace & Urutan Tab',
  'settings.cat.scheduling': 'Penjadwalan & Kalender',
  'settings.cat.resources': 'Default Resources',
  'settings.cat.interaction': 'Interaksi & Layar Sentuh',
  'settings.cat.notifications': 'Notifikasi & PWA',
  'settings.cat.sync': 'Vault & Sync Perangkat',
  'settings.languageLabel': 'Bahasa Antarmuka',
  'settings.languageDesc':
    'Ubah bahasa navigasi, tombol, tooltip, dan pengaturan antara Bahasa Inggris dan Bahasa Indonesia.',
  'settings.resetOrder': 'Kembalikan Urutan Default',
  'settings.sidebarDefault': 'Sidebar Ikon Ringkas',
  'settings.sidebarDefaultDesc':
    'Perkecil sidebar kiri menjadi bilah ikon 64px agar lebih fokus saat mengedit Gantt & jadwal.',
  'settings.showTooltips': 'Tooltip Kontekstual',
  'settings.showTooltipsDesc':
    'Tampilkan penjelasan singkat saat mengarahkan kursor pada tombol, ikon, dan handle.',
  'settings.touchMode': 'Ergonomi Layar Sentuh',
  'settings.touchModeDesc':
    'Gunakan area sentuh ≥44px dan pegangan seret lebih besar untuk tablet & layar sentuh.',
};

export function translate(lang: AppLanguage | undefined, key: string, fallback?: string): string {
  const dictKey = key as TranslationKey;
  if (lang === 'id') {
    return ID_DICT[dictKey] || EN_DICT[dictKey] || fallback || key;
  }
  return EN_DICT[dictKey] || fallback || key;
}
