import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Diamond,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { CalendarEvent, Project, Task } from '../types/project';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  addDays,
  computeDurationDays,
  formatIsoDate,
  formatShortDate,
  parseIsoDate,
  todayIsoDate,
} from '../lib/scheduler';
import { getTaskPillHighlightClass } from '../lib/taskHighlights';
import { translate } from '../lib/i18n';
import { StatusText } from './ui/EditorialPrimitives';
import { TACTILE_WELL_COMPACT, TACTILE_WELL_INPUT, TactileSegmented } from './ui/TactileUI';
import { Tooltip } from './ui/Tooltip';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from './ui/ProductivityContextMenu';

type CalendarViewMode = 'month' | 'week' | 'day' | 'agenda';

const EVENTS_KEY = 'totale_traxs_calendar_events_v2';
const LEGACY_REMINDERS_KEY = 'totale_traxs_reminders_v1';

const START_HOUR = 6;
const END_HOUR = 22;
const HOUR_HEIGHT = 56;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOURS_LIST = Array.from({ length: TOTAL_HOURS }, (_, i) => START_HOUR + i);

function minutesToTimeStr(totalMinutes: number): string {
  const clamped = Math.max(START_HOUR * 60, Math.min(END_HOUR * 60, totalMinutes));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function timeStrToMinutes(timeStr: string | undefined, fallbackMin: number): number {
  if (!timeStr || !timeStr.includes(':')) return fallbackMin;
  const [h, m] = timeStr.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackMin;
  return h * 60 + m;
}

function loadCalendarEvents(): CalendarEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    const legacy = localStorage.getItem(LEGACY_REMINDERS_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed)) {
        return parsed.map(
          (r: { id: string; date: string; time: string; title: string; projectId?: string }) => ({
            id: r.id,
            date: r.date,
            endDate: r.date,
            time: r.time || '09:30',
            endTime: minutesToTimeStr(timeStrToMinutes(r.time || '09:30', 570) + 60),
            allDay: false,
            kind: 'reminder',
            title: r.title,
            projectId: r.projectId,
          })
        );
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  const today = todayIsoDate();
  return [
    {
      id: 'evt_1',
      date: today,
      endDate: today,
      time: '14:00',
      endTime: '15:30',
      allDay: false,
      kind: 'event',
      title: 'Site walk with structural glazing contractor',
      projectId: 'proj_pavilion_north',
    },
    {
      id: 'evt_2',
      date: addDays(today, 2),
      endDate: addDays(today, 2),
      time: '10:30',
      endTime: '11:30',
      allDay: false,
      kind: 'reminder',
      title: 'Review DVT aluminum anodizing samples',
      projectId: 'proj_astryx_dial',
    },
  ];
}

function persistCalendarEvents(events: CalendarEvent[]): void {
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
  } catch {
    // ignore storage quota errors
  }
}

const PROJECT_TONE_BARS = [
  'bg-[var(--accent-primary)]',
  'bg-[var(--accent-primary)]',
  'bg-[#666560]',
  'bg-[#475569]',
  'bg-[#78716C]',
];

interface TimeDragState {
  date: string;
  anchorMin: number;
  currentMin: number;
}

interface MonthDragState {
  anchorDate: string;
  currentDate: string;
}

interface QuickCreateDraft {
  editingEventId?: string;
  itemKind: 'event' | 'reminder' | 'task';
  title: string;
  date: string;
  endDate: string;
  time: string;
  endTime: string;
  allDay: boolean;
  projectId: string;
  notes: string;
  openedViaTouch?: boolean;
}

type CalendarContextTarget =
  | { kind: 'task'; taskId: string; x: number; y: number }
  | { kind: 'event'; eventId: string; x: number; y: number }
  | { kind: 'slot'; date: string; time?: string; endTime?: string; x: number; y: number };

type SelectedTouchSlot =
  | { kind: 'time'; date: string; startMin: number; endMin: number }
  | { kind: 'date'; date: string };

const isTouchOrCompactViewport = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);

interface CalendarPageProps {
  scopedProject?: Project;
  onSelectTask: (task: Task) => void;
}

export const CalendarPage: React.FC<CalendarPageProps> = ({ scopedProject, onSelectTask }) => {
  const {
    projects,
    tasks,
    activeTimers,
    preferences,
    createTask,
    updateTask,
    deleteTask,
    startTimer,
    pauseTimer,
    pushToast,
  } = useWorkspace();
  const today = todayIsoDate();
  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);
  const snapMinutes = preferences.calendarSnapMinutes || 30;

  const [viewMode, setViewMode] = useState<CalendarViewMode>(
    preferences.calendarDefaultView || 'week'
  );
  const [cursorDate, setCursorDate] = useState<string>(today);
  const [hiddenProjectIds, setHiddenProjectIds] = useState<Set<string>>(new Set());
  const [onlyMilestones, setOnlyMilestones] = useState(false);
  const [dragTask, setDragTask] = useState<Task | null>(null);
  const [dropHoverDate, setDropHoverDate] = useState<string | null>(null);

  const [events, setEvents] = useState<CalendarEvent[]>(() => loadCalendarEvents());

  // Time-drag state (Week & Day views)
  const [timeDrag, setTimeDrag] = useState<TimeDragState | null>(null);
  const timeDragRef = useRef<TimeDragState | null>(null);

  // Multi-day drag state (Month view)
  const [monthDrag, setMonthDrag] = useState<MonthDragState | null>(null);
  const monthDragRef = useRef<MonthDragState | null>(null);

  // Touch-safe 2-tap slot selection (1st tap highlights slot; 2nd tap or + button opens form)
  const [selectedTouchSlot, setSelectedTouchSlot] = useState<SelectedTouchSlot | null>(null);

  // Quick-Create / Edit Event / Reminder / Task Modal
  const [quickCreate, setQuickCreate] = useState<QuickCreateDraft | null>(null);

  // Right-click contextual productivity menu
  const [calContext, setCalContext] = useState<CalendarContextTarget | null>(null);

  const visibleProjects = useMemo(
    () => (scopedProject ? [scopedProject] : projects.filter((p) => p.status !== 'archived')),
    [scopedProject, projects]
  );

  const projectIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    projects.forEach((p, idx) => map.set(p.id, idx));
    return map;
  }, [projects]);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const activeTasks = useMemo(() => {
    return tasks.filter((tk) => {
      if (tk.status === 'archived') return false;
      if (scopedProject && tk.projectId !== scopedProject.id) return false;
      if (!scopedProject && hiddenProjectIds.has(tk.projectId)) return false;
      if (onlyMilestones && !tk.isMilestone) return false;
      return true;
    });
  }, [tasks, scopedProject, hiddenProjectIds, onlyMilestones]);

  const toggleProjectOverlay = (projectId: string) => {
    setHiddenProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };

  const openQuickCreate = (partial: Partial<QuickCreateDraft>) => {
    setQuickCreate({
      editingEventId: partial.editingEventId,
      itemKind: partial.itemKind || 'event',
      title: partial.title || '',
      date: partial.date || cursorDate,
      endDate: partial.endDate || partial.date || cursorDate,
      time: partial.time || '09:00',
      endTime: partial.endTime || '10:00',
      allDay: partial.allDay ?? false,
      projectId: partial.projectId || scopedProject?.id || visibleProjects[0]?.id || '',
      notes: partial.notes || '',
      openedViaTouch: partial.openedViaTouch ?? isTouchOrCompactViewport(),
    });
  };

  const openQuickCreateFromSelectedSlot = () => {
    if (!selectedTouchSlot) return;
    if (selectedTouchSlot.kind === 'time') {
      openQuickCreate({
        itemKind: 'event',
        date: selectedTouchSlot.date,
        endDate: selectedTouchSlot.date,
        time: minutesToTimeStr(selectedTouchSlot.startMin),
        endTime: minutesToTimeStr(selectedTouchSlot.endMin),
        allDay: false,
        openedViaTouch: true,
      });
    } else {
      openQuickCreate({
        itemKind: 'event',
        date: selectedTouchSlot.date,
        endDate: selectedTouchSlot.date,
        time: '09:00',
        endTime: '10:00',
        allDay: false,
        openedViaTouch: true,
      });
    }
    setSelectedTouchSlot(null);
  };

  const handleSaveQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCreate || !quickCreate.title.trim()) return;
    const title = quickCreate.title.trim();
    const startIso = quickCreate.date;
    const endIso = quickCreate.endDate >= startIso ? quickCreate.endDate : startIso;

    if (quickCreate.itemKind === 'task') {
      const targetProjId = quickCreate.projectId || visibleProjects[0]?.id;
      const targetProj = projectById.get(targetProjId);
      if (!targetProj) {
        pushToast('No project selected', 'Select a project to create a scheduled task.', 'warning');
        return;
      }
      const projTasks = tasks.filter(
        (tk) => tk.projectId === targetProj.id && tk.status !== 'archived'
      );
      const dur = computeDurationDays(startIso, endIso, false);
      await createTask(targetProj.id, {
        parentId: '',
        wbsCode: String(projTasks.length + 1),
        outlineLevel: 1,
        orderIndex: projTasks.length,
        level: 'activity',
        name: title,
        description: quickCreate.notes,
        schedulingMode: 'auto',
        startDate: startIso,
        endDate: endIso,
        baselineStartDate: startIso,
        baselineEndDate: endIso,
        durationDays: dur,
        durationUnit: 'days',
        constraintType: 'ASAP',
        assigneeName: targetProj.ownerName || 'Unassigned',
        status: 'not_started',
        priority: 'medium',
        progress: 0,
        isMilestone: false,
        dependencies: [],
        estimatedHours: dur * 8,
        actualHours: 0,
        checklist: [],
        comments: [],
        attachments: [],
      });
      pushToast(
        'Project task scheduled',
        `"${title}" added to ${targetProj.name} (${formatShortDate(startIso)} → ${formatShortDate(endIso)}).`,
        'accent'
      );
      setQuickCreate(null);
      return;
    }

    if (quickCreate.editingEventId) {
      const updatedItem: CalendarEvent = {
        id: quickCreate.editingEventId,
        date: startIso,
        endDate: endIso,
        time: quickCreate.time || '09:00',
        endTime: quickCreate.endTime || '10:00',
        allDay: quickCreate.allDay || endIso > startIso,
        kind: quickCreate.itemKind,
        title,
        projectId: quickCreate.projectId || undefined,
        notes: quickCreate.notes || undefined,
      };
      const next = events.map((ev) => (ev.id === quickCreate.editingEventId ? updatedItem : ev));
      setEvents(next);
      persistCalendarEvents(next);
      setQuickCreate(null);
      pushToast(lang === 'id' ? 'Jadwal diperbarui' : 'Event updated', title, 'accent');
      return;
    }

    const item: CalendarEvent = {
      id: `evt_${Date.now()}`,
      date: startIso,
      endDate: endIso,
      time: quickCreate.time || '09:00',
      endTime: quickCreate.endTime || '10:00',
      allDay: quickCreate.allDay || endIso > startIso,
      kind: quickCreate.itemKind,
      title,
      projectId: quickCreate.projectId || undefined,
      notes: quickCreate.notes || undefined,
    };
    const next = [...events, item];
    setEvents(next);
    persistCalendarEvents(next);
    setQuickCreate(null);
    pushToast(
      quickCreate.itemKind === 'event' ? 'Event created' : 'Reminder saved',
      `${title} · ${formatShortDate(startIso)}${
        endIso > startIso
          ? ` → ${formatShortDate(endIso)}`
          : !item.allDay
            ? ` ${item.time}–${item.endTime}`
            : ''
      }`,
      'accent'
    );
  };

  const handleDeleteEvent = (id: string) => {
    const next = events.filter((ev) => ev.id !== id);
    setEvents(next);
    persistCalendarEvents(next);
  };

  const handleDuplicateEvent = (ev: CalendarEvent) => {
    const base = `${ev.id}_copy`;
    let suffix = 1;
    while (events.some((item) => item.id === `${base}_${suffix}`)) {
      suffix += 1;
    }
    const copy: CalendarEvent = {
      ...ev,
      id: `${base}_${suffix}`,
      title: `${ev.title} (Copy)`,
    };
    const next = [...events, copy];
    setEvents(next);
    persistCalendarEvents(next);
    pushToast(lang === 'id' ? 'Event diduplikat' : 'Event duplicated', copy.title);
  };

  const openTaskContext = (e: React.MouseEvent, task: Task) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setCalContext({ kind: 'task', taskId: task.id, x: e.clientX, y: e.clientY });
  };

  const openEventContext = (e: React.MouseEvent, ev: CalendarEvent) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setCalContext({ kind: 'event', eventId: ev.id, x: e.clientX, y: e.clientY });
  };

  const openSlotContext = (e: React.MouseEvent, date: string, time?: string, endTime?: string) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setCalContext({ kind: 'slot', date, time, endTime, x: e.clientX, y: e.clientY });
  };

  const handleDropTaskOnDate = async (targetIso: string) => {
    setDropHoverDate(null);
    if (!dragTask) return;
    const moved = dragTask;
    setDragTask(null);
    if (moved.endDate === targetIso && moved.startDate === targetIso) return;

    const span = moved.isMilestone ? 0 : Math.max(0, moved.durationDays - 1);
    const nextEnd = targetIso;
    const nextStart = addDays(targetIso, -span);

    await updateTask(
      moved.projectId,
      moved.id,
      { startDate: nextStart, endDate: nextEnd },
      { cascadeDependencies: true }
    );
    pushToast('Rescheduled on calendar', `"${moved.name}" moved to ${formatShortDate(targetIso)}.`);
  };

  // === Google Calendar-style Vertical Time Drag (Week & Day Views) ===
  const getSnappedMinutesFromY = (clientY: number, containerEl: HTMLElement): number => {
    const rect = containerEl.getBoundingClientRect();
    const relY = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const rawMin = START_HOUR * 60 + (relY / HOUR_HEIGHT) * 60;
    const snapped = Math.round(rawMin / snapMinutes) * snapMinutes;
    return Math.max(START_HOUR * 60, Math.min(END_HOUR * 60, snapped));
  };

  const handleTimeSlotPointerDown = (e: React.PointerEvent<HTMLDivElement>, dateIso: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // Ignore clicks on existing event cards or slot action buttons
    if ((e.target as HTMLElement).closest('[data-cal-event-card], [data-touch-slot-action]'))
      return;
    const container = e.currentTarget;

    // Touch-safe 2-tap interaction: swipe ALWAYS scrolls natively; 1st clean tap highlights slot, 2nd tap opens form
    if (e.pointerType === 'touch') {
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;

      const cleanup = () => {
        window.removeEventListener('pointermove', onTouchMove);
        window.removeEventListener('pointerup', onTouchUp);
        window.removeEventListener('pointercancel', cleanup);
      };

      const onTouchMove = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
          moved = true;
          cleanup();
        }
      };

      const onTouchUp = (ev: PointerEvent) => {
        cleanup();
        if (moved) return;
        const tappedMin = getSnappedMinutesFromY(ev.clientY, container);
        const slotEnd = Math.min(END_HOUR * 60, tappedMin + Math.max(60, snapMinutes));
        const isSecondTapOnSameSlot =
          selectedTouchSlot?.kind === 'time' &&
          selectedTouchSlot.date === dateIso &&
          tappedMin >= selectedTouchSlot.startMin &&
          tappedMin < selectedTouchSlot.endMin;

        if (isSecondTapOnSameSlot && selectedTouchSlot.kind === 'time') {
          const { date, startMin, endMin } = selectedTouchSlot;
          setSelectedTouchSlot(null);
          openQuickCreate({
            itemKind: 'event',
            date,
            endDate: date,
            time: minutesToTimeStr(startMin),
            endTime: minutesToTimeStr(endMin),
            allDay: false,
            openedViaTouch: true,
          });
        } else {
          setSelectedTouchSlot({
            kind: 'time',
            date: dateIso,
            startMin: tappedMin,
            endMin: slotEnd,
          });
        }
      };

      window.addEventListener('pointermove', onTouchMove, { passive: true });
      window.addEventListener('pointerup', onTouchUp);
      window.addEventListener('pointercancel', cleanup);
      return;
    }

    // Mouse / stylus vertical drag-to-create
    setSelectedTouchSlot(null);
    const startMin = getSnappedMinutesFromY(e.clientY, container);
    const initial: TimeDragState = {
      date: dateIso,
      anchorMin: startMin,
      currentMin: Math.min(END_HOUR * 60, startMin + snapMinutes),
    };
    timeDragRef.current = initial;
    setTimeDrag(initial);

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onMove = (ev: PointerEvent) => {
      const nextMin = getSnappedMinutesFromY(ev.clientY, container);
      const updated: TimeDragState = {
        date: dateIso,
        anchorMin: initial.anchorMin,
        currentMin: nextMin,
      };
      timeDragRef.current = updated;
      setTimeDrag(updated);
    };

    const onCancel = () => {
      cleanup();
      timeDragRef.current = null;
      setTimeDrag(null);
    };

    const onUp = () => {
      cleanup();
      const finalDrag = timeDragRef.current;
      timeDragRef.current = null;
      setTimeDrag(null);
      if (!finalDrag) return;
      const minA = Math.min(finalDrag.anchorMin, finalDrag.currentMin);
      let minB = Math.max(finalDrag.anchorMin, finalDrag.currentMin);
      if (minB - minA < snapMinutes) {
        minB = Math.min(END_HOUR * 60, minA + Math.max(30, snapMinutes));
      }
      openQuickCreate({
        itemKind: 'event',
        date: finalDrag.date,
        endDate: finalDrag.date,
        time: minutesToTimeStr(minA),
        endTime: minutesToTimeStr(minB),
        allDay: false,
        openedViaTouch: false,
      });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // === Month View Multi-Day Span Drag (Mouse) & Two-Tap Select (Touch) ===
  const handleMonthCellPointerDown = (e: React.PointerEvent, cellIso: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (
      (e.target as HTMLElement).closest('button, [data-cal-event-card], [data-touch-slot-action]')
    ) {
      return;
    }

    if (e.pointerType === 'touch') {
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;

      const cleanup = () => {
        window.removeEventListener('pointermove', onTouchMove);
        window.removeEventListener('pointerup', onTouchUp);
        window.removeEventListener('pointercancel', cleanup);
      };

      const onTouchMove = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
          moved = true;
          cleanup();
        }
      };

      const onTouchUp = () => {
        cleanup();
        if (moved) return;
        const isSecondTap =
          selectedTouchSlot?.kind === 'date' && selectedTouchSlot.date === cellIso;
        if (isSecondTap) {
          setSelectedTouchSlot(null);
          openQuickCreate({
            itemKind: 'event',
            date: cellIso,
            endDate: cellIso,
            allDay: false,
            time: '09:00',
            endTime: '10:00',
            openedViaTouch: true,
          });
        } else {
          setSelectedTouchSlot({ kind: 'date', date: cellIso });
        }
      };

      window.addEventListener('pointermove', onTouchMove, { passive: true });
      window.addEventListener('pointerup', onTouchUp);
      window.addEventListener('pointercancel', cleanup);
      return;
    }

    setSelectedTouchSlot(null);
    const initial: MonthDragState = { anchorDate: cellIso, currentDate: cellIso };
    monthDragRef.current = initial;
    setMonthDrag(initial);

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onMove = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const cell = el?.closest('[data-month-cell-iso]') as HTMLElement | null;
      const iso = cell?.getAttribute('data-month-cell-iso');
      if (iso) {
        const updated = { anchorDate: initial.anchorDate, currentDate: iso };
        monthDragRef.current = updated;
        setMonthDrag(updated);
      }
    };

    const onCancel = () => {
      cleanup();
      monthDragRef.current = null;
      setMonthDrag(null);
    };

    const onUp = () => {
      cleanup();
      const finalSpan = monthDragRef.current;
      monthDragRef.current = null;
      setMonthDrag(null);
      if (!finalSpan) return;
      const startIso =
        finalSpan.anchorDate <= finalSpan.currentDate
          ? finalSpan.anchorDate
          : finalSpan.currentDate;
      const endIso =
        finalSpan.anchorDate <= finalSpan.currentDate
          ? finalSpan.currentDate
          : finalSpan.anchorDate;
      openQuickCreate({
        itemKind: 'event',
        date: startIso,
        endDate: endIso,
        allDay: endIso > startIso,
        time: '09:00',
        endTime: '10:00',
        openedViaTouch: false,
      });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const navigateCursor = (dir: -1 | 1) => {
    const dt = parseIsoDate(cursorDate);
    if (viewMode === 'month') {
      dt.setUTCMonth(dt.getUTCMonth() + dir);
      setCursorDate(formatIsoDate(dt));
    } else if (viewMode === 'week') {
      setCursorDate(addDays(cursorDate, dir * 7));
    } else if (viewMode === 'day') {
      setCursorDate(addDays(cursorDate, dir));
    } else {
      setCursorDate(addDays(cursorDate, dir * 14));
    }
  };

  const monthGridDays = useMemo(() => {
    const dt = parseIsoDate(cursorDate);
    const year = dt.getUTCFullYear();
    const month = dt.getUTCMonth();
    const firstOfMonth = new Date(Date.UTC(year, month, 1));
    const startDow = firstOfMonth.getUTCDay();
    const gridStart = new Date(Date.UTC(year, month, 1 - startDow));
    const cells: { iso: string; dayNum: number; inMonth: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const cellDt = new Date(gridStart.getTime() + i * 86_400_000);
      cells.push({
        iso: formatIsoDate(cellDt),
        dayNum: cellDt.getUTCDate(),
        inMonth: cellDt.getUTCMonth() === month,
      });
    }
    return cells;
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const dt = parseIsoDate(cursorDate);
    const dow = dt.getUTCDay();
    const sunday = addDays(cursorDate, -dow);
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDays(sunday, i);
      const d = parseIsoDate(iso);
      return {
        iso,
        dowLabel: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        dayNum: d.getUTCDate(),
      };
    });
  }, [cursorDate]);

  const headerTitle = useMemo(() => {
    const dt = parseIsoDate(cursorDate);
    if (viewMode === 'day') {
      return dt.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
    if (viewMode === 'week') {
      return `${formatShortDate(weekDays[0].iso)} – ${formatShortDate(weekDays[6].iso)}, ${dt.getUTCFullYear()}`;
    }
    return dt.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [cursorDate, viewMode, weekDays]);

  const getTasksForDate = (iso: string) =>
    activeTasks.filter((tk) => {
      if (tk.isMilestone) return tk.endDate === iso;
      return tk.endDate === iso || (tk.startDate <= iso && tk.endDate >= iso && viewMode === 'day');
    });

  const getEventsForDate = (iso: string) =>
    events.filter((ev) => {
      const end = ev.endDate || ev.date;
      if (iso < ev.date || iso > end) return false;
      if (scopedProject && ev.projectId && ev.projectId !== scopedProject.id) return false;
      return true;
    });

  const agendaGroups = useMemo(() => {
    const endHorizon = addDays(cursorDate, 45);
    const map = new Map<string, { tasks: Task[]; events: CalendarEvent[] }>();

    for (const tk of activeTasks) {
      if (tk.endDate >= cursorDate && tk.endDate <= endHorizon) {
        const bucket = map.get(tk.endDate) || { tasks: [], events: [] };
        bucket.tasks.push(tk);
        map.set(tk.endDate, bucket);
      }
    }
    for (const ev of events) {
      if (ev.date >= cursorDate && ev.date <= endHorizon) {
        if (scopedProject && ev.projectId && ev.projectId !== scopedProject.id) continue;
        const bucket = map.get(ev.date) || { tasks: [], events: [] };
        bucket.events.push(ev);
        map.set(ev.date, bucket);
      }
    }

    return Array.from(map.entries()).toSorted((a, b) => a[0].localeCompare(b[0]));
  }, [activeTasks, events, cursorDate, scopedProject]);

  // Current time hairline offset (pure render + live 1-min tick)
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const nowLineTopPx =
    nowMinutes >= START_HOUR * 60 && nowMinutes <= END_HOUR * 60
      ? ((nowMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT
      : null;

  const isDateInMonthDrag = (iso: string): boolean => {
    if (!monthDrag) return false;
    const minD =
      monthDrag.anchorDate <= monthDrag.currentDate ? monthDrag.anchorDate : monthDrag.currentDate;
    const maxD =
      monthDrag.anchorDate <= monthDrag.currentDate ? monthDrag.currentDate : monthDrag.anchorDate;
    return iso >= minD && iso <= maxD;
  };

  return (
    <div className="space-y-5">
      {/* Top Calendar Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="tactile-card flex items-center p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => navigateCursor(-1)}
              aria-label="Previous period"
              className="p-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] tactile-press"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursorDate(today)}
              className="px-3 py-1 rounded-[6px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] whitespace-nowrap tactile-press"
            >
              {t('gantt.today')}
            </button>
            <button
              type="button"
              onClick={() => navigateCursor(1)}
              aria-label="Next period"
              className="p-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] tactile-press"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            {headerTitle}
          </h2>

          <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[7px] px-2.5 py-1">
            <Clock className="w-3 h-3 text-[var(--accent-primary)]" />
            <span>{t('calendar.drag_hint')}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyMilestones((v) => !v)}
            className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition-all whitespace-nowrap tactile-press ${
              onlyMilestones
                ? 'border border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                : 'tactile-btn-secondary text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Milestones only
          </button>

          <Tooltip content="Create an Event, Reminder, or Project Task" side="bottom">
            <button
              type="button"
              onClick={() =>
                openQuickCreate({
                  itemKind: 'event',
                  date: cursorDate,
                  endDate: cursorDate,
                  time: '09:00',
                  endTime: '10:00',
                })
              }
              className="tactile-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('calendar.new_event')}</span>
            </button>
          </Tooltip>

          <TactileSegmented<CalendarViewMode>
            layoutId="calendar-view-mode"
            value={viewMode}
            onChange={(m) => {
              setViewMode(m);
              setSelectedTouchSlot(null);
            }}
            options={[
              { value: 'day', label: 'Day' },
              { value: 'week', label: 'Week' },
              { value: 'month', label: 'Month' },
              { value: 'agenda', label: 'Agenda' },
            ]}
          />
        </div>
      </div>

      {/* Touch-Safe Slot Selection Confirmation Bar (appears on 1st touch tap) */}
      {selectedTouchSlot && (
        <div
          data-touch-slot-action="true"
          className="px-3 py-2 rounded-[8px] border border-[var(--accent-6)] bg-[var(--accent-tint)] flex items-center justify-between gap-2 text-xs"
        >
          <div className="min-w-0">
            <span className="font-mono font-semibold text-[var(--accent-primary)] tabular-nums block truncate">
              {selectedTouchSlot.kind === 'time'
                ? `${formatShortDate(selectedTouchSlot.date)} · ${minutesToTimeStr(
                    selectedTouchSlot.startMin
                  )}–${minutesToTimeStr(selectedTouchSlot.endMin)}`
                : formatShortDate(selectedTouchSlot.date)}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {lang === 'id'
                ? 'Ketuk lagi slot ini atau tombol + untuk menjadwalkan'
                : 'Tap slot again or press + to schedule'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openQuickCreateFromSelectedSlot}
              className="tactile-btn-primary inline-flex items-center gap-1 min-h-[36px] px-3 text-xs whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Jadwalkan' : 'Schedule'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedTouchSlot(null)}
              aria-label="Clear selected slot"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div
        className={`grid gap-5 xl:gap-6 ${scopedProject ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-12'}`}
      >
        {/* Project Overlay Filter Rail (appears below Calendar on mobile/tablet so calendar is immediately visible) */}
        {!scopedProject && (
          <aside className="order-2 xl:order-1 xl:col-span-3 space-y-5">
            <div className="tactile-card p-4">
              <h3 className="text-xs font-semibold text-[var(--text-primary)] pb-2.5 border-b border-[var(--border-subtle)]">
                Project Overlays
              </h3>
              <div className="mt-2.5 space-y-1.5">
                {visibleProjects.map((p) => {
                  const idx = projectIndexMap.get(p.id) ?? 0;
                  const toneBar = PROJECT_TONE_BARS[idx % PROJECT_TONE_BARS.length];
                  const active = !hiddenProjectIds.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProjectOverlay(p.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                          : 'text-[var(--text-tertiary)] line-through'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 shrink-0 ${
                            active ? toneBar : 'border border-[#D1CFC7]'
                          }`}
                        />
                        <span className="truncate font-medium">{p.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                        {
                          tasks.filter((tk) => tk.projectId === p.id && tk.status !== 'archived')
                            .length
                        }
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4">
              <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-subtle)]">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Events &amp; Reminders
                </h3>
                <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                  {events.length}
                </span>
              </div>
              {events.length === 0 ? (
                <p className="py-4 text-xs text-[var(--text-secondary)]">
                  Drag on the Week/Day time grid or Month cells to schedule events.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] mt-1 max-h-80 overflow-y-auto">
                  {events
                    .toSorted((a, b) => a.date.localeCompare(b.date))
                    .map((ev) => (
                      <div key={ev.id} className="py-2.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {ev.title}
                          </p>
                          <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                            {formatShortDate(ev.date)}
                            {ev.endDate && ev.endDate > ev.date
                              ? ` → ${formatShortDate(ev.endDate)}`
                              : !ev.allDay
                                ? ` · ${ev.time}${ev.endTime ? `–${ev.endTime}` : ''}`
                                : ' · All day'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev.id)}
                          aria-label="Remove event"
                          className="p-1 text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Main Calendar Canvas */}
        <div className={scopedProject ? 'col-span-1' : 'order-1 xl:order-2 xl:col-span-9'}>
          {/* MONTH VIEW (with Multi-Day Drag-to-Create on Mouse & 2-Tap on Touch) */}
          {viewMode === 'month' && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto select-none">
              <div className="min-w-[680px]">
                <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div
                      key={d}
                      className="px-3 py-2 text-[11px] font-medium text-[var(--text-secondary)] border-r border-[var(--border-subtle)] last:border-r-0"
                    >
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7">
                  {monthGridDays.map((cell) => {
                    const dayTasks = getTasksForDate(cell.iso);
                    const dayEvents = getEventsForDate(cell.iso);
                    const isToday = cell.iso === today;
                    const isHover = dropHoverDate === cell.iso;
                    const isInSpan = isDateInMonthDrag(cell.iso);
                    const isTouchSelected =
                      selectedTouchSlot?.kind === 'date' && selectedTouchSlot.date === cell.iso;

                    return (
                      <div
                        key={cell.iso}
                        data-month-cell-iso={cell.iso}
                        onPointerDown={(e) => handleMonthCellPointerDown(e, cell.iso)}
                        onContextMenu={(e) => openSlotContext(e, cell.iso, '09:00', '10:00')}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropHoverDate(cell.iso);
                        }}
                        onDragLeave={() => setDropHoverDate(null)}
                        onDrop={() => handleDropTaskOnDate(cell.iso)}
                        className={`min-h-[104px] sm:min-h-[118px] p-2 border-r border-b border-[var(--border-subtle)] transition-colors cursor-crosshair ${
                          isInSpan || isTouchSelected
                            ? 'bg-[var(--accent-tint)] ring-1 ring-inset ring-[var(--accent-primary)]'
                            : isHover
                              ? 'bg-[var(--accent-tint)]'
                              : !cell.inMonth
                                ? 'bg-[var(--bg-surface-subtle)]/70'
                                : 'bg-[var(--bg-surface)]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCursorDate(cell.iso);
                              setViewMode('day');
                            }}
                            className={`font-mono text-xs w-6 h-6 flex items-center justify-center tabular-nums ${
                              isToday
                                ? 'bg-[var(--accent-primary)] text-white font-medium'
                                : cell.inMonth
                                  ? 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                                  : 'text-[var(--text-tertiary)]'
                            }`}
                          >
                            {cell.dayNum}
                          </button>
                          {dayTasks.length + dayEvents.length > 0 && (
                            <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                              {dayTasks.length + dayEvents.length}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          {dayEvents.slice(0, 2).map((ev) => (
                            <div
                              key={ev.id}
                              data-cal-event-card="true"
                              onContextMenu={(e) => openEventContext(e, ev)}
                              className="px-1.5 py-0.5 text-[10px] bg-[var(--accent-tint)] border border-[var(--accent-primary)]/40 text-[var(--accent-primary)] flex items-center justify-between gap-1 truncate"
                            >
                              <span className="truncate font-medium">
                                {!ev.allDay && <span className="font-mono mr-1">{ev.time}</span>}
                                {ev.title}
                              </span>
                            </div>
                          ))}

                          {dayTasks.slice(0, 3).map((tk) => {
                            const pIdx = projectIndexMap.get(tk.projectId) ?? 0;
                            const toneBar = PROJECT_TONE_BARS[pIdx % PROJECT_TONE_BARS.length];
                            const pillTint = getTaskPillHighlightClass(tk.highlightColor);
                            return (
                              <button
                                key={tk.id}
                                type="button"
                                draggable
                                onDragStart={() => setDragTask(tk)}
                                onDragEnd={() => {
                                  setDragTask(null);
                                  setDropHoverDate(null);
                                }}
                                onClick={() => onSelectTask(tk)}
                                onContextMenu={(e) => openTaskContext(e, tk)}
                                className={`w-full text-left px-1.5 py-1 text-[11px] border flex items-center gap-1.5 transition-colors cursor-grab active:cursor-grabbing ${
                                  pillTint
                                    ? pillTint
                                    : 'bg-[var(--bg-surface-subtle)] hover:bg-[var(--bg-surface-hover)] border-[var(--border-subtle)]'
                                }`}
                              >
                                {tk.isMilestone ? (
                                  <Diamond className="w-2.5 h-2.5 text-[var(--accent-primary)] shrink-0 fill-[var(--accent-primary)]" />
                                ) : (
                                  <span className={`w-1.5 h-1.5 shrink-0 ${toneBar}`} />
                                )}
                                <span
                                  className={`truncate ${
                                    tk.status === 'completed'
                                      ? 'line-through text-[var(--text-tertiary)]'
                                      : 'text-[var(--text-primary)] font-medium'
                                  }`}
                                >
                                  {tk.name}
                                </span>
                              </button>
                            );
                          })}
                          {dayTasks.length > 3 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCursorDate(cell.iso);
                                setViewMode('day');
                              }}
                              className="text-[10px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] pl-1"
                            >
                              +{dayTasks.length - 3} more
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* WEEK VIEW (Google Calendar-style Hourly Time Grid + All-Day Strip) */}
          {viewMode === 'week' && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto select-none">
              <div className="min-w-[780px]">
                {/* Day Header Row */}
                <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                  <div className="border-r border-[var(--border-subtle)] p-2 text-[10px] font-mono text-[var(--text-tertiary)] flex items-end justify-center">
                    {snapMinutes}m
                  </div>
                  {weekDays.map((day) => {
                    const isToday = day.iso === today;
                    return (
                      <div
                        key={day.iso}
                        className={`px-2.5 py-2.5 border-r border-[var(--border-subtle)] last:border-r-0 flex items-center justify-between ${
                          isToday ? 'bg-[var(--accent-tint)]' : ''
                        }`}
                      >
                        <span className="text-xs font-medium text-[var(--text-secondary)]">
                          {day.dowLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCursorDate(day.iso);
                            setViewMode('day');
                          }}
                          className={`font-mono text-xs px-1.5 py-0.5 tabular-nums ${
                            isToday
                              ? 'bg-[var(--accent-primary)] text-white font-medium'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {day.dayNum}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* All-Day Project Tasks & Multi-Day Events Strip */}
                <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                  <div className="border-r border-[var(--border-subtle)] px-1.5 py-2 text-[10px] font-mono text-[var(--text-tertiary)] text-center">
                    Tasks
                  </div>
                  {weekDays.map((day) => {
                    const dayTasks = getTasksForDate(day.iso);
                    const allDayEvents = getEventsForDate(day.iso).filter((ev) => ev.allDay);
                    const isHover = dropHoverDate === day.iso;
                    return (
                      <div
                        key={`ad_${day.iso}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropHoverDate(day.iso);
                        }}
                        onDragLeave={() => setDropHoverDate(null)}
                        onDrop={() => handleDropTaskOnDate(day.iso)}
                        className={`p-1.5 border-r border-[var(--border-subtle)] last:border-r-0 space-y-1 min-h-[44px] ${
                          isHover ? 'bg-[var(--accent-tint)]' : ''
                        }`}
                      >
                        {allDayEvents.map((ev) => (
                          <div
                            key={ev.id}
                            onContextMenu={(e) => openEventContext(e, ev)}
                            className="px-1.5 py-0.5 text-[10px] bg-[var(--accent-primary)] text-white truncate"
                          >
                            {ev.title}
                          </div>
                        ))}
                        {dayTasks.map((tk) => {
                          const pillTint = getTaskPillHighlightClass(tk.highlightColor);
                          return (
                            <button
                              key={tk.id}
                              type="button"
                              draggable
                              onDragStart={() => setDragTask(tk)}
                              onDragEnd={() => setDragTask(null)}
                              onClick={() => onSelectTask(tk)}
                              onContextMenu={(e) => openTaskContext(e, tk)}
                              className={`w-full text-left px-1.5 py-1 text-[10px] border hover:border-[var(--accent-primary)] truncate block cursor-grab ${
                                pillTint
                                  ? pillTint
                                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                              }`}
                            >
                              {tk.isMilestone ? '◆ ' : ''}
                              {tk.name}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Scrollable Hourly Time Grid (06:00 – 22:00) */}
                <div className="max-h-[560px] overflow-y-auto">
                  <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] relative">
                    {/* Time Gutter */}
                    <div className="border-r border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                      {HOURS_LIST.map((hr) => (
                        <div
                          key={hr}
                          style={{ height: HOUR_HEIGHT }}
                          className="pr-2 pt-1 text-right font-mono text-[10px] text-[var(--text-tertiary)] border-b border-[var(--border-subtle)]"
                        >
                          {String(hr).padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>

                    {/* 7 Day Columns */}
                    {weekDays.map((day) => {
                      const timedEvents = getEventsForDate(day.iso).filter((ev) => !ev.allDay);
                      const isDraggingCol = timeDrag?.date === day.iso;
                      const dragMinStart = isDraggingCol
                        ? Math.min(timeDrag.anchorMin, timeDrag.currentMin)
                        : 0;
                      const dragMinEnd = isDraggingCol
                        ? Math.max(timeDrag.anchorMin, timeDrag.currentMin)
                        : 0;
                      const dragTopPx = ((dragMinStart - START_HOUR * 60) / 60) * HOUR_HEIGHT;
                      const dragHeightPx = Math.max(
                        (snapMinutes / 60) * HOUR_HEIGHT,
                        ((dragMinEnd - dragMinStart) / 60) * HOUR_HEIGHT
                      );

                      return (
                        <div
                          key={`grid_${day.iso}`}
                          onPointerDown={(e) => handleTimeSlotPointerDown(e, day.iso)}
                          onContextMenu={(e) => {
                            const startMin = getSnappedMinutesFromY(e.clientY, e.currentTarget);
                            const endMin = Math.min(
                              END_HOUR * 60,
                              startMin + Math.max(60, snapMinutes)
                            );
                            openSlotContext(
                              e,
                              day.iso,
                              minutesToTimeStr(startMin),
                              minutesToTimeStr(endMin)
                            );
                          }}
                          style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}
                          className="relative border-r border-[var(--border-subtle)] last:border-r-0 md:touch-none cursor-crosshair"
                        >
                          {/* Hour slot background hairlines */}
                          {HOURS_LIST.map((hr) => (
                            <div
                              key={hr}
                              style={{ height: HOUR_HEIGHT }}
                              className="border-b border-[var(--border-subtle)] pointer-events-none"
                            />
                          ))}

                          {/* Current Time Line */}
                          {day.iso === today && nowLineTopPx !== null && (
                            <div
                              style={{ top: nowLineTopPx }}
                              className="absolute left-0 right-0 h-px bg-[#991B1B] z-20 pointer-events-none"
                            />
                          )}

                          {/* Rendered Timed Events */}
                          {timedEvents.map((ev) => {
                            const sMin = timeStrToMinutes(ev.time, 540);
                            const eMin = timeStrToMinutes(ev.endTime, sMin + 60);
                            const topPx = Math.max(
                              0,
                              ((sMin - START_HOUR * 60) / 60) * HOUR_HEIGHT
                            );
                            const heightPx = Math.max(
                              24,
                              (Math.max(30, eMin - sMin) / 60) * HOUR_HEIGHT
                            );
                            return (
                              <div
                                key={ev.id}
                                data-cal-event-card="true"
                                onContextMenu={(e) => openEventContext(e, ev)}
                                style={{ top: topPx, height: heightPx }}
                                className="absolute left-1 right-1 z-10 p-1.5 border border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--text-primary)] overflow-hidden group"
                              >
                                <div className="flex items-start justify-between gap-1">
                                  <span className="font-mono text-[10px] text-[var(--accent-primary)]">
                                    {ev.time}–{ev.endTime || minutesToTimeStr(eMin)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteEvent(ev.id)}
                                    className="opacity-0 group-hover:opacity-100 text-[var(--text-secondary)] hover:text-red-600 dark:hover:text-red-400"
                                    aria-label="Delete event"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                                <p className="text-[11px] font-semibold leading-tight truncate">
                                  {ev.title}
                                </p>
                              </div>
                            );
                          })}

                          {/* Touch 1st-Tap Slot Highlight */}
                          {selectedTouchSlot?.kind === 'time' &&
                            selectedTouchSlot.date === day.iso && (
                              <div
                                style={{
                                  top:
                                    ((selectedTouchSlot.startMin - START_HOUR * 60) / 60) *
                                    HOUR_HEIGHT,
                                  height: Math.max(
                                    36,
                                    ((selectedTouchSlot.endMin - selectedTouchSlot.startMin) / 60) *
                                      HOUR_HEIGHT
                                  ),
                                }}
                                className="absolute left-1 right-1 z-30 bg-[var(--accent-primary)]/18 border-2 border-[var(--accent-primary)] p-1 flex flex-col justify-between pointer-events-none"
                              >
                                <span className="font-mono text-[10px] font-semibold text-[var(--accent-primary)] leading-tight">
                                  {minutesToTimeStr(selectedTouchSlot.startMin)}–
                                  {minutesToTimeStr(selectedTouchSlot.endMin)}
                                </span>
                                <span className="text-[9px] font-medium text-[var(--accent-primary)] truncate">
                                  {lang === 'id' ? 'Ketuk lagi +' : 'Tap again +'}
                                </span>
                              </div>
                            )}

                          {/* Live Time-Drag Selection Preview (Mouse) */}
                          {isDraggingCol && (
                            <div
                              style={{ top: dragTopPx, height: dragHeightPx }}
                              className="absolute left-1 right-1 z-30 bg-[var(--accent-primary)]/20 border-2 border-[var(--accent-primary)] p-1.5 pointer-events-none"
                            >
                              <span className="font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                                {minutesToTimeStr(dragMinStart)} –{' '}
                                {minutesToTimeStr(Math.max(dragMinStart + snapMinutes, dragMinEnd))}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DAY VIEW (Hourly Time Grid + Active Project Tasks Strip) */}
          {viewMode === 'day' && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden select-none">
              <div className="px-5 py-3.5 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Drag any time block below to create an Event, Reminder, or Task
                  </p>
                  <p className="font-mono text-xs text-[var(--text-primary)] mt-0.5">
                    {cursorDate}
                  </p>
                </div>
                <span className="font-mono text-xs text-[var(--text-secondary)]">
                  {getTasksForDate(cursorDate).length} tasks · {getEventsForDate(cursorDate).length}{' '}
                  events
                </span>
              </div>

              {/* Project Tasks due/active today */}
              {getTasksForDate(cursorDate).length > 0 && (
                <div className="px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-1.5">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)] block">
                    Scheduled Project Tasks
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {getTasksForDate(cursorDate).map((tk) => {
                      const proj = projectById.get(tk.projectId);
                      const pillTint = getTaskPillHighlightClass(tk.highlightColor);
                      return (
                        <button
                          key={tk.id}
                          type="button"
                          onClick={() => onSelectTask(tk)}
                          onContextMenu={(e) => openTaskContext(e, tk)}
                          className={`px-3 py-2 text-left border hover:border-[var(--accent-primary)] flex items-center justify-between gap-2 ${
                            pillTint
                              ? pillTint
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--text-primary)] truncate flex items-center gap-1.5">
                              {tk.isMilestone && (
                                <Diamond className="w-3 h-3 text-[var(--accent-primary)] fill-[var(--accent-primary)] shrink-0" />
                              )}
                              <span>{tk.name}</span>
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] truncate">
                              {proj?.name} · {tk.wbsCode}
                            </p>
                          </div>
                          <StatusText status={tk.status} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Day Hourly Time Grid */}
              <div className="max-h-[560px] overflow-y-auto">
                <div className="grid grid-cols-[68px_1fr] relative">
                  <div className="border-r border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
                    {HOURS_LIST.map((hr) => (
                      <div
                        key={hr}
                        style={{ height: HOUR_HEIGHT }}
                        className="pr-3 pt-1 text-right font-mono text-[11px] text-[var(--text-tertiary)] border-b border-[var(--border-subtle)]"
                      >
                        {String(hr).padStart(2, '0')}:00
                      </div>
                    ))}
                  </div>

                  <div
                    onPointerDown={(e) => handleTimeSlotPointerDown(e, cursorDate)}
                    onContextMenu={(e) => {
                      const startMin = getSnappedMinutesFromY(e.clientY, e.currentTarget);
                      const endMin = Math.min(END_HOUR * 60, startMin + Math.max(60, snapMinutes));
                      openSlotContext(
                        e,
                        cursorDate,
                        minutesToTimeStr(startMin),
                        minutesToTimeStr(endMin)
                      );
                    }}
                    style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}
                    className="relative md:touch-none cursor-crosshair"
                  >
                    {HOURS_LIST.map((hr) => (
                      <div
                        key={hr}
                        style={{ height: HOUR_HEIGHT }}
                        className="border-b border-[var(--border-subtle)] pointer-events-none"
                      />
                    ))}

                    {cursorDate === today && nowLineTopPx !== null && (
                      <div
                        style={{ top: nowLineTopPx }}
                        className="absolute left-0 right-0 h-px bg-[#991B1B] z-20 pointer-events-none"
                      />
                    )}

                    {getEventsForDate(cursorDate)
                      .filter((ev) => !ev.allDay)
                      .map((ev) => {
                        const sMin = timeStrToMinutes(ev.time, 540);
                        const eMin = timeStrToMinutes(ev.endTime, sMin + 60);
                        const topPx = Math.max(0, ((sMin - START_HOUR * 60) / 60) * HOUR_HEIGHT);
                        const heightPx = Math.max(
                          30,
                          (Math.max(30, eMin - sMin) / 60) * HOUR_HEIGHT
                        );
                        return (
                          <div
                            key={ev.id}
                            data-cal-event-card="true"
                            onContextMenu={(e) => openEventContext(e, ev)}
                            style={{ top: topPx, height: heightPx }}
                            className="absolute left-2 right-2 z-10 p-2 border border-[var(--accent-primary)] bg-[var(--accent-tint)] flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-mono text-[11px] text-[var(--accent-primary)]">
                                {ev.time} – {ev.endTime || minutesToTimeStr(eMin)} ·{' '}
                                <span className="capitalize">{ev.kind}</span>
                              </p>
                              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {ev.title}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteEvent(ev.id)}
                              className="p-1 text-[var(--text-secondary)] hover:text-red-600 dark:hover:text-red-400"
                              aria-label="Remove event"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}

                    {/* Touch 1st-Tap Highlight in Day View */}
                    {selectedTouchSlot?.kind === 'time' &&
                      selectedTouchSlot.date === cursorDate && (
                        <div
                          style={{
                            top:
                              ((selectedTouchSlot.startMin - START_HOUR * 60) / 60) * HOUR_HEIGHT,
                            height: Math.max(
                              44,
                              ((selectedTouchSlot.endMin - selectedTouchSlot.startMin) / 60) *
                                HOUR_HEIGHT
                            ),
                          }}
                          className="absolute left-2 right-2 z-30 bg-[var(--accent-primary)]/18 border-2 border-[var(--accent-primary)] px-2.5 py-1.5 flex items-center justify-between gap-2 pointer-events-none"
                        >
                          <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
                            {minutesToTimeStr(selectedTouchSlot.startMin)} –{' '}
                            {minutesToTimeStr(selectedTouchSlot.endMin)}
                          </span>
                          <span className="text-[11px] font-medium text-[var(--accent-primary)]">
                            {lang === 'id'
                              ? 'Ketuk lagi untuk buka form'
                              : 'Tap again to open form'}
                          </span>
                        </div>
                      )}

                    {timeDrag?.date === cursorDate && (
                      <div
                        style={{
                          top:
                            ((Math.min(timeDrag.anchorMin, timeDrag.currentMin) - START_HOUR * 60) /
                              60) *
                            HOUR_HEIGHT,
                          height: Math.max(
                            (snapMinutes / 60) * HOUR_HEIGHT,
                            (Math.abs(timeDrag.currentMin - timeDrag.anchorMin) / 60) * HOUR_HEIGHT
                          ),
                        }}
                        className="absolute left-2 right-2 z-30 bg-[var(--accent-primary)]/20 border-2 border-[var(--accent-primary)] p-2 pointer-events-none"
                      >
                        <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
                          {minutesToTimeStr(Math.min(timeDrag.anchorMin, timeDrag.currentMin))} –{' '}
                          {minutesToTimeStr(
                            Math.max(
                              Math.min(timeDrag.anchorMin, timeDrag.currentMin) + snapMinutes,
                              Math.max(timeDrag.anchorMin, timeDrag.currentMin)
                            )
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* AGENDA VIEW */}
          {viewMode === 'agenda' && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {agendaGroups.length === 0 ? (
                <div className="p-12 text-center text-sm text-[var(--text-secondary)]">
                  No upcoming deadlines or events in the next 45 days.
                </div>
              ) : (
                agendaGroups.map(([iso, group]) => {
                  const dt = parseIsoDate(iso);
                  const isToday = iso === today;
                  return (
                    <div key={iso} className="grid grid-cols-1 md:grid-cols-12">
                      <div
                        className={`md:col-span-3 p-4 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] ${
                          isToday ? 'bg-[var(--accent-tint)]' : 'bg-[var(--bg-surface-subtle)]'
                        }`}
                      >
                        <p className="font-mono text-xs text-[var(--text-secondary)]">
                          {dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}
                        </p>
                        <p className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                          {formatShortDate(iso)}
                          {isToday && (
                            <span className="ml-2 text-xs font-medium text-[var(--accent-primary)]">
                              Today
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="md:col-span-9 divide-y divide-[var(--border-subtle)]">
                        {group.events.map((ev) => (
                          <div
                            key={ev.id}
                            onContextMenu={(e) => openEventContext(e, ev)}
                            className="px-5 py-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 text-sm text-[var(--accent-primary)]">
                              {ev.kind === 'reminder' ? (
                                <Bell className="w-3.5 h-3.5" />
                              ) : (
                                <CalendarIcon className="w-3.5 h-3.5" />
                              )}
                              <span className="font-medium">{ev.title}</span>
                            </div>
                            <span className="font-mono text-xs text-[var(--text-secondary)]">
                              {ev.allDay
                                ? 'All day'
                                : `${ev.time}${ev.endTime ? `–${ev.endTime}` : ''}`}
                            </span>
                          </div>
                        ))}
                        {group.tasks.map((tk) => {
                          const proj = projectById.get(tk.projectId);
                          const pillTint = getTaskPillHighlightClass(tk.highlightColor);
                          return (
                            <button
                              key={tk.id}
                              type="button"
                              onClick={() => onSelectTask(tk)}
                              onContextMenu={(e) => openTaskContext(e, tk)}
                              className={`w-full px-5 py-3.5 text-left flex items-center justify-between gap-4 transition-colors ${
                                pillTint ? pillTint : 'hover:bg-[var(--bg-surface-hover)]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                                  {tk.isMilestone && (
                                    <Diamond className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                                  )}
                                  <span className="truncate">{tk.name}</span>
                                </p>
                                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                  {proj?.name} · {tk.assigneeName}
                                </p>
                              </div>
                              <div className="flex items-center gap-4 shrink-0">
                                <StatusText status={tk.status} />
                                <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                                  {tk.progress}%
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick-Create Event / Reminder / Task Modal (triggered by Time Drag, Month Drag, or + New Event) */}
      {quickCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
          onClick={() => setQuickCreate(null)}
        >
          <form
            onSubmit={handleSaveQuickCreate}
            onClick={(e) => e.stopPropagation()}
            className="tactile-modal w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Schedule on Calendar
              </h3>
              <button
                type="button"
                onClick={() => setQuickCreate(null)}
                className="p-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] tactile-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Item Kind Selector */}
              <TactileSegmented<'event' | 'reminder' | 'task'>
                layoutId="calendar-quick-create-kind"
                fullWidth
                value={quickCreate.itemKind}
                onChange={(kind) => setQuickCreate({ ...quickCreate, itemKind: kind })}
                options={[
                  { value: 'event', label: 'Event' },
                  { value: 'reminder', label: 'Reminder' },
                  { value: 'task', label: 'Project Task' },
                ]}
              />

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Title</label>
                <input
                  autoFocus={!quickCreate.openedViaTouch && !isTouchOrCompactViewport()}
                  required
                  type="text"
                  value={quickCreate.title}
                  onChange={(e) => setQuickCreate({ ...quickCreate, title: e.target.value })}
                  placeholder={
                    quickCreate.itemKind === 'task'
                      ? 'New project task name…'
                      : 'Meeting, site walk, or checkpoint…'
                  }
                  className={TACTILE_WELL_INPUT}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={quickCreate.date}
                    onChange={(e) =>
                      setQuickCreate({
                        ...quickCreate,
                        date: e.target.value,
                        endDate:
                          quickCreate.endDate < e.target.value
                            ? e.target.value
                            : quickCreate.endDate,
                      })
                    }
                    className={`${TACTILE_WELL_COMPACT} font-mono`}
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={quickCreate.endDate}
                    min={quickCreate.date}
                    onChange={(e) => setQuickCreate({ ...quickCreate, endDate: e.target.value })}
                    className={`${TACTILE_WELL_COMPACT} font-mono`}
                  />
                </div>
              </div>

              {quickCreate.itemKind !== 'task' && (
                <>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quickCreate.allDay}
                      onChange={(e) => setQuickCreate({ ...quickCreate, allDay: e.target.checked })}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span className="text-[var(--text-primary)]">All-day span</span>
                  </label>

                  {!quickCreate.allDay && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-[var(--text-secondary)] mb-1">
                          Start Time
                        </label>
                        <input
                          type="time"
                          value={quickCreate.time}
                          onChange={(e) => setQuickCreate({ ...quickCreate, time: e.target.value })}
                          className={`${TACTILE_WELL_COMPACT} font-mono`}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-[var(--text-secondary)] mb-1">
                          End Time
                        </label>
                        <input
                          type="time"
                          value={quickCreate.endTime}
                          onChange={(e) =>
                            setQuickCreate({ ...quickCreate, endTime: e.target.value })
                          }
                          className={`${TACTILE_WELL_COMPACT} font-mono`}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              {visibleProjects.length > 0 && (
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">
                    {quickCreate.itemKind === 'task'
                      ? 'Target Project'
                      : 'Related Project (Optional)'}
                  </label>
                  <select
                    value={quickCreate.projectId}
                    onChange={(e) => setQuickCreate({ ...quickCreate, projectId: e.target.value })}
                    className={TACTILE_WELL_COMPACT}
                  >
                    {quickCreate.itemKind !== 'task' && (
                      <option value="">— Personal / Workspace —</option>
                    )}
                    {visibleProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={quickCreate.notes}
                  onChange={(e) => setQuickCreate({ ...quickCreate, notes: e.target.value })}
                  placeholder="Optional details or location…"
                  className={TACTILE_WELL_COMPACT}
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickCreate(null)}
                className="tactile-btn-secondary px-3.5 py-2 text-xs"
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="tactile-btn-primary px-4 py-2 text-xs">
                {t('common.save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Calendar Right-Click Productivity Context Menu */}
      {calContext &&
        (() => {
          if (calContext.kind === 'task') {
            const ctxTask = tasks.find((tk) => tk.id === calContext.taskId);
            if (!ctxTask) return null;
            const proj = projectById.get(ctxTask.projectId);
            const runningTimer = activeTimers.find((entry) => entry.taskId === ctxTask.id);
            const isDone = ctxTask.status === 'completed';
            const items: ContextMenuItem[] = [
              {
                id: 'open',
                label: lang === 'id' ? 'Buka Detail Item' : 'Open Details',
                icon: <ExternalLink className="w-3.5 h-3.5" />,
                onSelect: () => onSelectTask(ctxTask),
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
                  else void startTimer(ctxTask.projectId, ctxTask.id);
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
                icon: <CheckCircle2 className="w-3.5 h-3.5" />,
                dividerBefore: true,
                onSelect: () =>
                  void updateTask(
                    ctxTask.projectId,
                    ctxTask.id,
                    isDone
                      ? { status: 'in_progress', progress: Math.min(ctxTask.progress, 50) }
                      : { status: 'completed', progress: 100 },
                    { cascadeDependencies: false }
                  ),
              },
              {
                id: 'delete',
                label: lang === 'id' ? 'Hapus Item' : 'Delete Work Item',
                icon: <Trash2 className="w-3.5 h-3.5" />,
                danger: true,
                dividerBefore: true,
                onSelect: () => void deleteTask(ctxTask.projectId, ctxTask.id),
              },
            ];
            return (
              <ProductivityContextMenu
                x={calContext.x}
                y={calContext.y}
                title={ctxTask.name}
                subtitle={`${proj?.name || 'Project'} · WBS ${ctxTask.wbsCode}`}
                highlightColor={ctxTask.highlightColor}
                highlightLabel={lang === 'id' ? 'Warna Highlight' : 'Highlight'}
                onSelectHighlight={(color) =>
                  void updateTask(
                    ctxTask.projectId,
                    ctxTask.id,
                    { highlightColor: color },
                    { cascadeDependencies: false }
                  )
                }
                items={items}
                onClose={() => setCalContext(null)}
              />
            );
          }

          if (calContext.kind === 'event') {
            const ctxEv = events.find((ev) => ev.id === calContext.eventId);
            if (!ctxEv) return null;
            const items: ContextMenuItem[] = [
              {
                id: 'edit',
                label: lang === 'id' ? 'Edit Jadwal' : 'Edit Event',
                icon: <Edit3 className="w-3.5 h-3.5" />,
                onSelect: () =>
                  openQuickCreate({
                    editingEventId: ctxEv.id,
                    itemKind: ctxEv.kind || 'event',
                    title: ctxEv.title,
                    date: ctxEv.date,
                    endDate: ctxEv.endDate || ctxEv.date,
                    time: ctxEv.time || '09:00',
                    endTime: ctxEv.endTime || '10:00',
                    allDay: ctxEv.allDay,
                    projectId: ctxEv.projectId || '',
                    notes: ctxEv.notes || '',
                    openedViaTouch: false,
                  }),
              },
              {
                id: 'duplicate',
                label: lang === 'id' ? 'Duplikat Jadwal' : 'Duplicate Event',
                icon: <Copy className="w-3.5 h-3.5" />,
                onSelect: () => handleDuplicateEvent(ctxEv),
              },
              {
                id: 'delete',
                label: lang === 'id' ? 'Hapus Jadwal' : 'Delete Event',
                icon: <Trash2 className="w-3.5 h-3.5" />,
                danger: true,
                dividerBefore: true,
                onSelect: () => handleDeleteEvent(ctxEv.id),
              },
            ];
            return (
              <ProductivityContextMenu
                x={calContext.x}
                y={calContext.y}
                title={ctxEv.title}
                subtitle={`${formatShortDate(ctxEv.date)}${
                  ctxEv.allDay ? ' · All day' : ` · ${ctxEv.time}–${ctxEv.endTime || ''}`
                }`}
                items={items}
                onClose={() => setCalContext(null)}
              />
            );
          }

          const slotItems: ContextMenuItem[] = [
            {
              id: 'new-event',
              label: lang === 'id' ? 'Buat Event di Sini' : 'New Event Here',
              icon: <CalendarIcon className="w-3.5 h-3.5" />,
              onSelect: () =>
                openQuickCreate({
                  itemKind: 'event',
                  date: calContext.date,
                  endDate: calContext.date,
                  time: calContext.time || '09:00',
                  endTime: calContext.endTime || '10:00',
                  allDay: false,
                  openedViaTouch: false,
                }),
            },
            {
              id: 'new-reminder',
              label: lang === 'id' ? 'Buat Pengingat di Sini' : 'New Reminder Here',
              icon: <Bell className="w-3.5 h-3.5" />,
              onSelect: () =>
                openQuickCreate({
                  itemKind: 'reminder',
                  date: calContext.date,
                  endDate: calContext.date,
                  time: calContext.time || '09:00',
                  endTime: calContext.endTime || '10:00',
                  allDay: false,
                  openedViaTouch: false,
                }),
            },
            {
              id: 'new-task',
              label: lang === 'id' ? 'Jadwalkan Task Proyek' : 'Schedule Project Task',
              icon: <Plus className="w-3.5 h-3.5" />,
              dividerBefore: true,
              onSelect: () =>
                openQuickCreate({
                  itemKind: 'task',
                  date: calContext.date,
                  endDate: calContext.date,
                  allDay: true,
                  openedViaTouch: false,
                }),
            },
          ];

          return (
            <ProductivityContextMenu
              x={calContext.x}
              y={calContext.y}
              title={formatShortDate(calContext.date)}
              subtitle={
                calContext.time
                  ? `${calContext.time}–${calContext.endTime || ''}`
                  : lang === 'id'
                    ? 'Slot Kalender'
                    : 'Calendar Slot'
              }
              items={slotItems}
              onClose={() => setCalContext(null)}
            />
          );
        })()}
    </div>
  );
};
