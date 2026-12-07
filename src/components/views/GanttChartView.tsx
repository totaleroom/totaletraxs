import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Diamond,
  Download,
  ExternalLink,
  Link2,
  Maximize2,
  MessageSquare,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { GanttCustomColors, Project, ScheduledTaskAnalysis, Task } from '../../types/project';
import {
  addDays,
  addWorkingDays,
  buildOrderedTaskTree,
  buildTaskRowNumberMap,
  diffDays,
  formatShortDate,
  getProjectCalendar,
  parseIsoDate,
  todayIsoDate,
} from '../../lib/scheduler';
import { computeFixedVirtualRange, getVisibleIndicesWithPinned } from '../../lib/virtualWindow';
import { getTaskRowHighlightClass } from '../../lib/taskHighlights';
import { getTaskMessageIndicatorInfo, getTaskRealDateAlertKind } from '../../lib/realDateRadar';
import { exportProjectToGanttSvg } from '../../lib/importers';
import {
  GANTT_COLOR_THEMES,
  getContrastTextColor,
  getThemeById,
  resolveGanttColors,
} from '../../lib/ganttThemes';
import { translate } from '../../lib/i18n';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Tooltip } from '../ui/Tooltip';
import { StippleEmptyState } from '../ui/KineticPrimitives';
import { MobileGenieSheet } from '../ui/MobileGenieSheet';
import {
  ContextMenuItem,
  ProductivityContextMenu,
  shouldIgnoreContextMenu,
} from '../ui/ProductivityContextMenu';

type ZoomScale = 'day' | 'week' | 'month' | 'quarter' | 'year';

const PX_PER_DAY: Record<ZoomScale, number> = {
  day: 36,
  week: 18,
  month: 9,
  quarter: 4.5,
  year: 2,
};

interface GanttChartViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  showBaseline: boolean;
  showCriticalPath: boolean;
  showDependencies: boolean;
  trackingMode?: boolean;
  onToggleTrackingMode?: () => void;
  onSelectTask: (task: Task) => void;
}

interface DragState {
  taskId: string;
  mode: 'move' | 'resize';
  originX: number;
  initialStart: string;
  initialEnd: string;
  deltaDays: number;
}

interface LinkDragState {
  sourceTaskId: string;
  sourceX: number;
  sourceY: number;
  currentX: number;
  currentY: number;
  hoverTargetId: string | null;
}

const COLOR_PICKER_FIELDS: { key: keyof GanttCustomColors; label: string }[] = [
  { key: 'standardBg', label: 'Standard Bar Fill' },
  { key: 'standardBorder', label: 'Standard Border' },
  { key: 'progressFill', label: 'Standard Progress' },
  { key: 'criticalBg', label: 'Critical Bar Fill' },
  { key: 'criticalBorder', label: 'Critical Border' },
  { key: 'criticalFill', label: 'Critical Progress' },
  { key: 'delayedBg', label: 'Delayed Bar Fill' },
  { key: 'delayedBorder', label: 'Delayed Border' },
  { key: 'delayedFill', label: 'Delayed Progress' },
  { key: 'milestone', label: 'Milestone Diamond' },
  { key: 'summary', label: 'Summary Bracket' },
  { key: 'baseline', label: 'Baseline Bar' },
];

export const GanttChartView: React.FC<GanttChartViewProps> = ({
  project,
  tasks,
  analysisMap,
  showBaseline,
  showCriticalPath,
  showDependencies,
  trackingMode = false,
  onSelectTask,
}) => {
  const {
    preferences,
    activeTimers,
    updatePreferences,
    createTask,
    updateTask,
    deleteTask,
    duplicateTask,
    addDependency,
    startTimer,
    pauseTimer,
    pushToast,
  } = useWorkspace();

  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);
  const isComfortableTouch = preferences.touchMode === 'comfortable';

  const ganttColors = useMemo(
    () => resolveGanttColors(preferences.ganttThemeId, preferences.ganttCustomColors),
    [preferences.ganttThemeId, preferences.ganttCustomColors]
  );
  const activeTheme = useMemo(
    () => getThemeById(preferences.ganttThemeId),
    [preferences.ganttThemeId]
  );

  const [zoom, setZoom] = useState<ZoomScale>('day');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [mobilePane, setMobilePane] = useState<'timeline' | 'list'>('timeline');
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [linkDrag, setLinkDrag] = useState<LinkDragState | null>(null);

  // Color Studio Popover state
  const [showColorStudio, setShowColorStudio] = useState(false);
  const [colorStudioTab, setColorStudioTab] = useState<'templates' | 'picker'>('templates');

  // Right-click productivity context menu state
  const [contextMenu, setContextMenu] = useState<{ taskId: string; x: number; y: number } | null>(
    null
  );

  // Direct Task Creation inside Gantt
  const calendar = getProjectCalendar(project);
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskStart, setNewTaskStart] = useState(project.startDate || todayIsoDate());
  const [newTaskDur, setNewTaskDur] = useState(5);
  const [showMobileQuickAdd, setShowMobileQuickAdd] = useState(false);
  const quickAddInputRef = useRef<HTMLInputElement>(null);

  const leftListRef = useRef<HTMLDivElement>(null);
  const headerScrollRef = useRef<HTMLDivElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const timelineViewportRef = useRef<HTMLDivElement>(null);
  const gridBodyRef = useRef<HTMLDivElement>(null);
  const [isPanning, setIsPanning] = useState(false);

  // Interactive column & precision date inspection (auto-hover + click-to-pin)
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);
  const [scrollMetrics, setScrollMetrics] = useState({ scrollLeft: 0, clientWidth: 0 });
  const [verticalViewport, setVerticalViewport] = useState({ scrollTop: 0, viewportHeight: 0 });
  const pinnedDateRef = useRef<string | null>(null);

  useEffect(() => {
    pinnedDateRef.current = pinnedDate;
  }, [pinnedDate]);

  const ROW_HEIGHT = trackingMode ? 54 : isComfortableTouch ? 48 : 44;
  const pxPerDay = PX_PER_DAY[zoom];
  const today = todayIsoDate();
  const effectiveShowBaseline = trackingMode ? true : showBaseline;

  const syncVerticalViewport = useCallback(
    (nextScrollTop: number, nextHeight: number) => {
      setVerticalViewport((prev) => {
        const prevBucket = Math.floor(Math.max(0, prev.scrollTop) / ROW_HEIGHT);
        const nextBucket = Math.floor(Math.max(0, nextScrollTop) / ROW_HEIGHT);
        if (prevBucket === nextBucket && Math.abs(nextHeight - prev.viewportHeight) < 4) {
          return prev;
        }
        return {
          scrollTop: Math.max(0, nextScrollTop),
          viewportHeight: Math.max(0, nextHeight),
        };
      });
    },
    [ROW_HEIGHT]
  );

  const activeBaseline = useMemo(() => {
    if (!project.baselines || project.baselines.length === 0) return null;
    return (
      project.baselines.find((b) => b.id === project.activeBaselineId) ||
      project.baselines[project.baselines.length - 1]
    );
  }, [project.baselines, project.activeBaselineId]);

  const baselineMap = useMemo(
    () => new Map((activeBaseline?.tasks || []).map((b) => [b.taskId, b])),
    [activeBaseline]
  );

  const orderedRows = useMemo(
    () => buildOrderedTaskTree(tasks, collapsedIds),
    [tasks, collapsedIds]
  );

  const virtualRange = useMemo(
    () =>
      computeFixedVirtualRange(
        orderedRows.length,
        ROW_HEIGHT,
        verticalViewport.scrollTop,
        verticalViewport.viewportHeight,
        10
      ),
    [orderedRows.length, ROW_HEIGHT, verticalViewport.scrollTop, verticalViewport.viewportHeight]
  );

  const visibleRowsSlice = useMemo(
    () => orderedRows.slice(virtualRange.startIndex, virtualRange.endIndex),
    [orderedRows, virtualRange.startIndex, virtualRange.endIndex]
  );

  const draggedRowIndex = useMemo(
    () => (dragState ? orderedRows.findIndex((r) => r.task.id === dragState.taskId) : -1),
    [dragState, orderedRows]
  );

  const barRowIndices = useMemo(
    () =>
      getVisibleIndicesWithPinned(
        virtualRange.startIndex,
        virtualRange.endIndex,
        orderedRows.length,
        draggedRowIndex >= 0 ? [draggedRowIndex] : []
      ),
    [virtualRange.startIndex, virtualRange.endIndex, orderedRows.length, draggedRowIndex]
  );

  const rowNumberById = useMemo(() => buildTaskRowNumberMap(tasks), [tasks]);
  const taskById = useMemo(() => new Map(tasks.map((tk) => [tk.id, tk])), [tasks]);

  const handleTaskContextMenu = useCallback((e: React.MouseEvent, task: Task) => {
    if (shouldIgnoreContextMenu(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setPinnedDate(null);
    setContextMenu({ taskId: task.id, x: e.clientX, y: e.clientY });
  }, []);

  const hasRows = orderedRows.length > 0;

  // Smooth mouse-wheel scrolling over the Gantt timeline pane & date header:
  // - Trackpad horizontal deltaX glides naturally
  // - Shift+Wheel, wheel over the date header, or wheel when vertical scroll isn't needed/at bounds
  //   translates vertical mouse wheel directly into horizontal timeline scrolling
  useEffect(() => {
    if (!hasRows) return;
    const timelineEl = timelineScrollRef.current;
    const headerEl = headerScrollRef.current;
    if (!timelineEl) return;

    const handleWheel = (e: WheelEvent, forceHorizontal: boolean) => {
      if (e.ctrlKey || e.metaKey) return;
      const canScrollX = timelineEl.scrollWidth > timelineEl.clientWidth + 1;
      if (!canScrollX) return;

      const unitScale =
        e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? timelineEl.clientWidth * 0.85 : 1;
      const dx = e.deltaX * unitScale;
      const dy = e.deltaY * unitScale;

      if (Math.abs(dx) > Math.abs(dy)) {
        if (forceHorizontal) {
          timelineEl.scrollLeft += dx;
          e.preventDefault();
        }
        return;
      }
      if (dy === 0) return;

      const canScrollVertically = timelineEl.scrollHeight > timelineEl.clientHeight + 2;
      const atTopEdge = timelineEl.scrollTop <= 0;
      const atBottomEdge =
        timelineEl.scrollTop + timelineEl.clientHeight >= timelineEl.scrollHeight - 1;
      const verticalRoomInDir =
        canScrollVertically && ((dy < 0 && !atTopEdge) || (dy > 0 && !atBottomEdge));

      if (e.shiftKey || forceHorizontal || !verticalRoomInDir) {
        const nextLeft = Math.max(
          0,
          Math.min(timelineEl.scrollWidth - timelineEl.clientWidth, timelineEl.scrollLeft + dy)
        );
        if (nextLeft !== timelineEl.scrollLeft || e.shiftKey || forceHorizontal) {
          timelineEl.scrollLeft = nextLeft;
          e.preventDefault();
        }
      }
    };

    const onTimelineWheel = (e: WheelEvent) => handleWheel(e, false);
    const onHeaderWheel = (e: WheelEvent) => handleWheel(e, true);

    timelineEl.addEventListener('wheel', onTimelineWheel, { passive: false });
    headerEl?.addEventListener('wheel', onHeaderWheel, { passive: false });
    return () => {
      timelineEl.removeEventListener('wheel', onTimelineWheel);
      headerEl?.removeEventListener('wheel', onHeaderWheel);
    };
  }, [hasRows]);

  const { timelineStart, totalDays } = useMemo(() => {
    let minD = project.startDate || today;
    let maxD = project.targetEndDate || addDays(today, 30);
    for (const { task } of orderedRows) {
      if (task.startDate < minD) minD = task.startDate;
      if (task.endDate > maxD) maxD = task.endDate;
      const bRec = baselineMap.get(task.id);
      const bStart = bRec?.startDate || task.baselineStartDate;
      const bEnd = bRec?.endDate || task.baselineEndDate;
      if (bStart && bStart < minD) minD = bStart;
      if (bEnd && bEnd > maxD) maxD = bEnd;
    }
    if (today < minD) minD = today;
    if (today > maxD) maxD = today;

    const paddedStart = addDays(minD, -5);
    const paddedEnd = addDays(maxD, 16);
    return {
      timelineStart: paddedStart,
      totalDays: Math.max(30, diffDays(paddedStart, paddedEnd) + 1),
    };
  }, [orderedRows, project.startDate, project.targetEndDate, today, baselineMap]);

  const timelineWidth = Math.round(totalDays * pxPerDay);

  const headerTicks = useMemo(() => {
    const ticks: {
      label: string;
      sublabel?: string;
      leftPx: number;
      widthPx: number;
      isWeekend?: boolean;
    }[] = [];

    if (zoom === 'day') {
      for (let i = 0; i < totalDays; i++) {
        const iso = addDays(timelineStart, i);
        const dt = parseIsoDate(iso);
        const dow = dt.getUTCDay();
        ticks.push({
          label: String(dt.getUTCDate()),
          sublabel:
            dt.getUTCDate() === 1 || i === 0
              ? dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
              : ['S', 'M', 'T', 'W', 'T', 'F', 'S'][dow],
          leftPx: i * pxPerDay,
          widthPx: pxPerDay,
          isWeekend: dow === 0 || dow === 6,
        });
      }
    } else if (zoom === 'week') {
      for (let i = 0; i < totalDays; i += 7) {
        const iso = addDays(timelineStart, i);
        ticks.push({
          label: formatShortDate(iso),
          leftPx: i * pxPerDay,
          widthPx: Math.min(7, totalDays - i) * pxPerDay,
        });
      }
    } else {
      const step = zoom === 'month' ? 30 : zoom === 'quarter' ? 90 : 180;
      for (let i = 0; i < totalDays; i += step) {
        const iso = addDays(timelineStart, i);
        const dt = parseIsoDate(iso);
        const label =
          zoom === 'month'
            ? dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' })
            : zoom === 'quarter'
              ? `Q${Math.floor(dt.getUTCMonth() / 3) + 1} ${dt.getUTCFullYear()}`
              : `H${dt.getUTCMonth() < 6 ? 1 : 2} ${dt.getUTCFullYear()}`;
        ticks.push({
          label,
          leftPx: i * pxPerDay,
          widthPx: Math.min(step, totalDays - i) * pxPerDay,
        });
      }
    }
    return ticks;
  }, [zoom, totalDays, timelineStart, pxPerDay]);

  const todayX = diffDays(timelineStart, today) * pxPerDay + pxPerDay / 2;

  const resolveDateFromClientX = useCallback(
    (clientX: number): string | null => {
      const timelineEl = timelineScrollRef.current;
      const headerEl = headerScrollRef.current;
      const refEl = timelineEl || headerEl;
      if (!refEl) return null;
      const rect = refEl.getBoundingClientRect();
      const scrollLeft = timelineEl ? timelineEl.scrollLeft : refEl.scrollLeft;
      const x = clientX - rect.left + scrollLeft;
      if (x < 0 || x > timelineWidth) return null;
      const dayIdx = Math.max(0, Math.min(totalDays - 1, Math.floor(x / pxPerDay)));
      return addDays(timelineStart, dayIdx);
    },
    [pxPerDay, timelineStart, timelineWidth, totalDays]
  );

  // Sync vertical scroll between Left WBS list and Right Timeline body + horizontal scroll with Header
  const handleTimelineScroll = useCallback(() => {
    const timelineEl = timelineScrollRef.current;
    if (!timelineEl) return;
    const nextScrollLeft = timelineEl.scrollLeft;
    const nextClientWidth = timelineEl.clientWidth;

    if (headerScrollRef.current && headerScrollRef.current.scrollLeft !== nextScrollLeft) {
      headerScrollRef.current.scrollLeft = nextScrollLeft;
    }
    if (leftListRef.current && leftListRef.current.scrollTop !== timelineEl.scrollTop) {
      leftListRef.current.scrollTop = timelineEl.scrollTop;
    }

    setScrollMetrics((prev) =>
      prev.scrollLeft === nextScrollLeft && prev.clientWidth === nextClientWidth
        ? prev
        : { scrollLeft: nextScrollLeft, clientWidth: nextClientWidth }
    );
    syncVerticalViewport(
      timelineEl.scrollTop,
      Math.max(timelineEl.clientHeight, leftListRef.current?.clientHeight || 0)
    );

    // Auto-clear pinned date if horizontal scroll moves it outside the visible viewport
    const currentPinned = pinnedDateRef.current;
    if (currentPinned && nextClientWidth > 0) {
      const pinnedX = diffDays(timelineStart, currentPinned) * pxPerDay + pxPerDay / 2;
      if (
        pinnedX < nextScrollLeft - pxPerDay ||
        pinnedX > nextScrollLeft + nextClientWidth + pxPerDay
      ) {
        setPinnedDate(null);
      }
    }
  }, [pxPerDay, timelineStart, syncVerticalViewport]);

  const handleLeftListScroll = () => {
    const leftEl = leftListRef.current;
    const timelineEl = timelineScrollRef.current;
    if (!leftEl) return;
    if (timelineEl && timelineEl.scrollTop !== leftEl.scrollTop) {
      timelineEl.scrollTop = leftEl.scrollTop;
    }
    syncVerticalViewport(
      leftEl.scrollTop,
      Math.max(timelineEl?.clientHeight || 0, leftEl.clientHeight)
    );
  };

  // Track timeline viewport width & initial scroll metrics for sticky badges & off-screen Today pill
  useEffect(() => {
    if (!hasRows) return undefined;
    const timelineEl = timelineScrollRef.current;
    const leftEl = leftListRef.current;
    if (!timelineEl && !leftEl) return undefined;

    const syncMetrics = () => {
      if (timelineEl) {
        const nextLeft = timelineEl.scrollLeft;
        const nextWidth = timelineEl.clientWidth;
        setScrollMetrics((prev) =>
          prev.scrollLeft === nextLeft && prev.clientWidth === nextWidth
            ? prev
            : { scrollLeft: nextLeft, clientWidth: nextWidth }
        );
      }
      syncVerticalViewport(
        Math.max(timelineEl?.scrollTop || 0, leftEl?.scrollTop || 0),
        Math.max(timelineEl?.clientHeight || 0, leftEl?.clientHeight || 0)
      );
    };

    syncMetrics();
    const ro = new ResizeObserver(syncMetrics);
    if (timelineEl) {
      ro.observe(timelineEl);
      if (timelineEl.firstElementChild) {
        ro.observe(timelineEl.firstElementChild);
      }
    }
    if (leftEl) {
      ro.observe(leftEl);
    }
    return () => ro.disconnect();
  }, [hasRows, syncVerticalViewport]);

  // Dismiss pinned date on Escape key or clicking anywhere outside the timeline viewport
  useEffect(() => {
    if (!pinnedDate) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinnedDate(null);
      }
    };

    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-gantt-date-badge="true"]')) return;
      if (
        timelineViewportRef.current?.contains(target) ||
        target.closest('[data-gantt-header="true"]')
      ) {
        if (target.closest('button, input, select, textarea, a, [data-gantt-interactive="true"]')) {
          setPinnedDate(null);
        }
        return;
      }
      setPinnedDate(null);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    };
  }, [pinnedDate]);

  const handleTimelineHoverMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch' || isPanning || dragState || linkDrag) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-gantt-date-badge="true"], [data-gantt-today-pill="true"]')) {
        return;
      }
      const nextDate = resolveDateFromClientX(e.clientX);
      setHoverDate((prev) => (prev === nextDate ? prev : nextDate));
    },
    [dragState, isPanning, linkDrag, resolveDateFromClientX]
  );

  const handleTimelineHoverLeave = useCallback(() => {
    setHoverDate(null);
  }, []);

  // Combined click-to-pin (<5px drag deadzone) & grab-to-pan (>=5px movement)
  const handleStartTimelinePan = (
    e: React.PointerEvent<HTMLDivElement>,
    allowVerticalPan = true
  ) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (dragState || linkDrag) return;

    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'button, input, select, textarea, a, [data-gantt-interactive="true"], [data-gantt-date-badge="true"], [data-gantt-today-pill="true"]'
      )
    ) {
      return;
    }

    const timelineEl = timelineScrollRef.current;
    if (!timelineEl) return;

    // On touch devices, allow native scrolling and support quick tap-to-pin
    if (e.pointerType === 'touch') {
      const tapStartX = e.clientX;
      const tapStartY = e.clientY;
      const onTouchUp = (ev: PointerEvent) => {
        window.removeEventListener('pointerup', onTouchUp);
        if (Math.hypot(ev.clientX - tapStartX, ev.clientY - tapStartY) < 8) {
          const clicked = resolveDateFromClientX(ev.clientX);
          if (clicked) {
            setPinnedDate((prev) => (prev === clicked ? null : clicked));
          }
        }
      };
      window.addEventListener('pointerup', onTouchUp);
      return;
    }

    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startScrollLeft = timelineEl.scrollLeft;
    const startScrollTop = timelineEl.scrollTop;
    let didPan = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!didPan && Math.hypot(dx, dy) >= 5) {
        didPan = true;
        setIsPanning(true);
        setPinnedDate(null);
        setHoverDate(null);
      }
      if (didPan) {
        timelineEl.scrollLeft = startScrollLeft - dx;
        if (allowVerticalPan) {
          timelineEl.scrollTop = startScrollTop - dy;
        }
      }
    };

    const onEnd = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);

      if (didPan) {
        setIsPanning(false);
        return;
      }

      const clickedDate = resolveDateFromClientX(ev.clientX);
      if (clickedDate) {
        setPinnedDate((prev) => (prev === clickedDate ? null : clickedDate));
      } else {
        setPinnedDate(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const inspectedDate = pinnedDate ?? hoverDate;
  const isDatePinned = Boolean(pinnedDate);

  const inspectedInfo = useMemo(() => {
    if (!inspectedDate) return null;
    const dayIdx = diffDays(timelineStart, inspectedDate);
    if (dayIdx < 0 || dayIdx >= totalDays) return null;

    const dayLeftPx = dayIdx * pxPerDay;
    const dayCenterX = dayLeftPx + pxPerDay / 2;
    const dayWidthPx = Math.max(2, pxPerDay);

    const enclosingTick =
      headerTicks.find((tk) => dayCenterX >= tk.leftPx && dayCenterX < tk.leftPx + tk.widthPx) ||
      headerTicks[headerTicks.length - 1];

    const activeRowIds = new Set<string>();
    let activeLeafCount = 0;

    for (const { task, hasChildren } of orderedRows) {
      const analysis = analysisMap.get(task.id);
      const isSummary = analysis?.isSummary || hasChildren;
      const s = analysis?.effectiveStartDate || task.startDate;
      const e = analysis?.effectiveEndDate || task.endDate;
      if (s <= inspectedDate && e >= inspectedDate) {
        if (!isSummary) {
          activeRowIds.add(task.id);
          activeLeafCount += 1;
        }
      }
    }

    const dt = parseIsoDate(inspectedDate);
    const formattedDate = dt.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });

    return {
      iso: inspectedDate,
      formattedDate,
      dayLeftPx,
      dayCenterX,
      dayWidthPx,
      colLeftPx: enclosingTick ? enclosingTick.leftPx : dayLeftPx,
      colWidthPx: enclosingTick ? enclosingTick.widthPx : dayWidthPx,
      activeRowIds,
      activeLeafCount,
    };
  }, [
    inspectedDate,
    timelineStart,
    totalDays,
    pxPerDay,
    headerTicks,
    orderedRows,
    analysisMap,
    lang,
  ]);

  const todayOffscreen: 'left' | 'right' | null = useMemo(() => {
    if (scrollMetrics.clientWidth <= 0) return null;
    if (todayX < 0 || todayX > timelineWidth) return null;
    if (todayX < scrollMetrics.scrollLeft + 24) return 'left';
    if (todayX > scrollMetrics.scrollLeft + scrollMetrics.clientWidth - 24) return 'right';
    return null;
  }, [scrollMetrics.clientWidth, scrollMetrics.scrollLeft, todayX, timelineWidth]);

  const handleQuickAddFromDate = (isoDate: string) => {
    setNewTaskStart(isoDate);
    setPinnedDate(null);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setShowMobileQuickAdd(true);
      return;
    }
    quickAddInputRef.current?.focus();
    quickAddInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    pushToast(
      lang === 'id' ? 'Tanggal mulai diisi' : 'Start date prefilled',
      lang === 'id'
        ? `Siap menambah tugas baru mulai ${isoDate}.`
        : `Ready to schedule a new activity starting ${isoDate}.`,
      'accent'
    );
  };

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleFitToScreen = () => {
    const avail = timelineScrollRef.current?.clientWidth || 900;
    const neededPxPerDay = avail / Math.max(1, totalDays);
    if (neededPxPerDay >= 24) setZoom('day');
    else if (neededPxPerDay >= 12) setZoom('week');
    else if (neededPxPerDay >= 6) setZoom('month');
    else if (neededPxPerDay >= 3) setZoom('quarter');
    else setZoom('year');
    timelineScrollRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };

  const handleQuickCreateInGantt = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTaskName.trim();
    if (!name) return;

    const active = tasks.filter((tk) => tk.status !== 'archived');
    const start =
      newTaskStart ||
      (active[active.length - 1]?.endDate
        ? addWorkingDays(active[active.length - 1].endDate, 1, calendar)
        : project.startDate || today);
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
    setNewTaskStart(addWorkingDays(end, 1, calendar));
    setShowMobileQuickAdd(false);
    pushToast('Task created in Gantt', `"${name}" scheduled ${start} → ${end}.`, 'accent');
  };

  const handleSelectTheme = (themeId: string) => {
    updatePreferences({ ganttThemeId: themeId, ganttCustomColors: undefined });
  };

  const handleColorTokenChange = (key: keyof GanttCustomColors, hex: string) => {
    const next: GanttCustomColors = {
      ...ganttColors,
      [key]: hex,
    };
    updatePreferences({ ganttCustomColors: next });
  };

  const handleResetColors = () => {
    updatePreferences({ ganttThemeId: 'astryx_ink', ganttCustomColors: undefined });
    pushToast('Palette reset', 'Restored default Astryx Ink Gantt palette.');
  };

  const handleStartDrag = (e: React.PointerEvent, task: Task, mode: 'move' | 'resize') => {
    e.stopPropagation();
    setPinnedDate(null);
    setHoverDate(null);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      taskId: task.id,
      mode,
      originX: e.clientX,
      initialStart: task.startDate,
      initialEnd: task.endDate,
      deltaDays: 0,
    });
  };

  const handleStartLinkDrag = (
    e: React.PointerEvent,
    taskId: string,
    endX: number,
    centerY: number
  ) => {
    e.stopPropagation();
    setPinnedDate(null);
    setHoverDate(null);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setLinkDrag({
      sourceTaskId: taskId,
      sourceX: endX,
      sourceY: centerY,
      currentX: endX,
      currentY: centerY,
      hoverTargetId: null,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (dragState) {
      const dx = e.clientX - dragState.originX;
      const deltaDays = Math.round(dx / pxPerDay);
      if (deltaDays !== dragState.deltaDays) {
        setDragState((prev) => (prev ? { ...prev, deltaDays } : null));
      }
      return;
    }
    if (linkDrag && gridBodyRef.current) {
      const rect = gridBodyRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rowIdx = Math.floor(y / ROW_HEIGHT);
      const targetRow = orderedRows[rowIdx];
      const hoverId =
        targetRow && targetRow.task.id !== linkDrag.sourceTaskId ? targetRow.task.id : null;
      setLinkDrag((prev) =>
        prev ? { ...prev, currentX: x, currentY: y, hoverTargetId: hoverId } : null
      );
    }
  };

  const handlePointerUp = async () => {
    if (linkDrag) {
      const { sourceTaskId, hoverTargetId } = linkDrag;
      setLinkDrag(null);
      if (hoverTargetId && hoverTargetId !== sourceTaskId) {
        const res = await addDependency(
          project.id,
          hoverTargetId,
          { predecessorId: sourceTaskId, type: 'FS', lagDays: 0 },
          true
        );
        if (!res.ok) {
          pushToast('Link rejected', res.error || 'Cannot create dependency.', 'warning');
        }
      }
      return;
    }

    if (!dragState) return;
    const { taskId, mode, initialStart, initialEnd, deltaDays } = dragState;
    setDragState(null);
    if (deltaDays === 0) return;

    const targetTask = tasks.find((tk) => tk.id === taskId);
    if (!targetTask) return;

    if (mode === 'move') {
      const newStart = addDays(initialStart, deltaDays);
      const newEnd = targetTask.isMilestone ? newStart : addDays(initialEnd, deltaDays);
      await updateTask(
        project.id,
        taskId,
        { startDate: newStart, endDate: newEnd },
        { cascadeDependencies: true }
      );
    } else {
      const newEnd = addDays(initialEnd, deltaDays);
      if (newEnd >= initialStart) {
        await updateTask(project.id, taskId, { endDate: newEnd }, { cascadeDependencies: true });
      }
    }
  };

  const scrollToToday = () => {
    if (!timelineScrollRef.current) return;
    const targetLeft = Math.max(0, todayX - timelineScrollRef.current.clientWidth / 3);
    timelineScrollRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  const rowGeometry = useMemo(() => {
    const map = new Map<
      string,
      { rowIdx: number; startX: number; endX: number; centerY: number }
    >();

    orderedRows.forEach(({ task }, idx) => {
      const analysis = analysisMap.get(task.id);
      let s = analysis?.effectiveStartDate || task.startDate;
      let e = analysis?.effectiveEndDate || task.endDate;

      if (dragState && dragState.taskId === task.id) {
        if (dragState.mode === 'move') {
          s = addDays(dragState.initialStart, dragState.deltaDays);
          e = task.isMilestone ? s : addDays(dragState.initialEnd, dragState.deltaDays);
        } else {
          const candidateEnd = addDays(dragState.initialEnd, dragState.deltaDays);
          e = candidateEnd >= s ? candidateEnd : s;
        }
      }

      const startX = diffDays(timelineStart, s) * pxPerDay;
      const spanDays = task.isMilestone ? 0 : Math.max(1, diffDays(s, e) + 1);
      const endX = task.isMilestone ? startX + pxPerDay * 0.5 : startX + spanDays * pxPerDay;

      map.set(task.id, {
        rowIdx: idx,
        startX,
        endX,
        centerY: idx * ROW_HEIGHT + ROW_HEIGHT / 2,
      });
    });

    return map;
  }, [orderedRows, analysisMap, dragState, timelineStart, pxPerDay, ROW_HEIGHT]);

  const draggedTask = dragState ? tasks.find((tk) => tk.id === dragState.taskId) : null;
  const contextTask = contextMenu ? (taskById.get(contextMenu.taskId) ?? null) : null;

  const ganttContextItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextTask) return [];
    const runningTimer = activeTimers.find((entry) => entry.taskId === contextTask.id);
    const isManual = contextTask.schedulingMode === 'manual';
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
        id: 'milestone',
        label: contextTask.isMilestone
          ? lang === 'id'
            ? 'Ubah ke Bar Aktivitas'
            : 'Convert to Activity Bar'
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
        id: 'mode',
        label: isManual
          ? lang === 'id'
            ? 'Aktifkan Jadwal Auto'
            : 'Switch to Auto Scheduled'
          : lang === 'id'
            ? 'Kunci Jadwal Manual'
            : 'Switch to Manual Scheduled',
        icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
        hint: isManual ? 'MAN' : 'AUTO',
        onSelect: () =>
          void updateTask(
            project.id,
            contextTask.id,
            { schedulingMode: isManual ? 'auto' : 'manual' },
            { cascadeDependencies: false }
          ),
      },
      {
        id: 'toggle-complete',
        label: isDone
          ? lang === 'id'
            ? 'Tandai Sedang Berjalan'
            : 'Mark In Progress'
          : lang === 'id'
            ? 'Tandai Selesai (100%)'
            : 'Mark Completed (100%)',
        icon: <Check className="w-3.5 h-3.5" />,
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
        id: 'duplicate',
        label: lang === 'id' ? 'Duplikat Aktivitas' : 'Duplicate Activity',
        icon: <Copy className="w-3.5 h-3.5" />,
        dividerBefore: true,
        onSelect: () => void duplicateTask(project.id, contextTask.id),
      },
      {
        id: 'delete',
        label: lang === 'id' ? 'Hapus Aktivitas' : 'Delete Activity',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        dividerBefore: true,
        onSelect: () => void deleteTask(project.id, contextTask.id),
      },
    ];
  }, [
    contextTask,
    activeTimers,
    lang,
    onSelectTask,
    pauseTimer,
    startTimer,
    project.id,
    calendar,
    updateTask,
    duplicateTask,
    deleteTask,
  ]);

  return (
    <div className="tactile-card overflow-visible flex-1 min-h-0 flex flex-col">
      {/* Gantt Toolbar (1-Row Scrollable Compact Strip on Mobile; Full Bar on Desktop) */}
      <div className="shrink-0 px-2 md:px-4 py-1.5 md:py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] rounded-t-[8px] flex items-center justify-between gap-2 md:gap-3 relative z-30">
        <div className="flex items-center gap-1.5 md:gap-2 flex-nowrap md:flex-wrap overflow-x-auto md:overflow-visible no-scrollbar min-w-0 flex-1 md:flex-initial">
          {/* Mobile Pane Switcher */}
          <div className="flex md:hidden items-center rounded-[7px] bg-[var(--ink-3)] border border-[var(--ink-4)] p-[2px] shrink-0">
            <button
              type="button"
              onClick={() => setMobilePane('list')}
              className={`px-2 py-1 rounded-[5px] text-[11px] font-medium whitespace-nowrap transition-all ${
                mobilePane === 'list'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)] font-semibold'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              List
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('timeline')}
              className={`px-2 py-1 rounded-[5px] text-[11px] font-medium whitespace-nowrap transition-all ${
                mobilePane === 'timeline'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)] font-semibold'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Chart
            </button>
          </div>

          {/* Mobile Compact Zoom Dropdown (replaces 5-button row on < md) */}
          <select
            value={zoom}
            aria-label="Timeline zoom scale"
            onChange={(e) => setZoom(e.target.value as ZoomScale)}
            className="md:hidden tactile-well h-[30px] px-2 text-[11px] font-medium capitalize shrink-0"
          >
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="quarter">Quarter</option>
            <option value="year">Year</option>
          </select>

          {/* Desktop 5-Scale Segmented Bar */}
          <div className="hidden md:flex items-center rounded-[8px] bg-[var(--ink-3)] border border-[var(--ink-4)] p-[3px] shrink-0">
            {(['day', 'week', 'month', 'quarter', 'year'] as ZoomScale[]).map((scale) => (
              <button
                key={scale}
                type="button"
                onClick={() => setZoom(scale)}
                className={`px-2.5 py-1 rounded-[6px] text-xs font-medium capitalize transition-all whitespace-nowrap tactile-press ${
                  zoom === scale
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {scale}
              </button>
            ))}
          </div>

          <Tooltip content="Fit full project schedule into view" side="bottom">
            <button
              type="button"
              onClick={handleFitToScreen}
              className="tactile-btn-secondary inline-flex items-center gap-1 h-[30px] px-2 md:px-2.5 text-[11px] md:text-xs whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3 h-3" />
              <span>{t('gantt.fit')}</span>
            </button>
          </Tooltip>

          <Tooltip content="Jump timeline to today" side="bottom">
            <button
              type="button"
              onClick={scrollToToday}
              className="h-[30px] px-2 md:px-2.5 text-[11px] md:text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-[6px] whitespace-nowrap shrink-0"
            >
              {t('gantt.today')}
            </button>
          </Tooltip>

          {/* Gantt Color Studio Button (12 Creative Templates + Color Picker) */}
          <div className="relative shrink-0">
            <Tooltip content={t('gantt.colorsTooltip')} side="bottom">
              <button
                type="button"
                onClick={() => setShowColorStudio((v) => !v)}
                className={`inline-flex items-center gap-1 h-[30px] px-2 md:px-2.5 text-[11px] md:text-xs font-medium border rounded-[6px] transition-colors whitespace-nowrap ${
                  showColorStudio
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('gantt.colors')}</span>
                <span className="inline-flex items-center gap-0.5 ml-0.5">
                  <span
                    className="w-2.5 h-2.5 inline-block border border-black/15"
                    style={{ backgroundColor: ganttColors.progressFill }}
                  />
                  <span
                    className="w-2.5 h-2.5 inline-block border border-black/15"
                    style={{ backgroundColor: ganttColors.criticalFill }}
                  />
                </span>
              </button>
            </Tooltip>

            {showColorStudio && (
              <div className="fixed inset-x-3 top-28 md:absolute md:inset-x-auto md:top-auto md:left-0 mt-1.5 md:w-[440px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg z-50 rounded-[8px] overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Gantt Color Studio
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Active: {preferences.ganttCustomColors ? 'Custom Palette' : activeTheme.name}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetColors}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                      title="Reset to default Astryx Ink"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowColorStudio(false)}
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex border-b border-[var(--border-subtle)] text-xs bg-[var(--bg-surface)]">
                  <button
                    type="button"
                    onClick={() => setColorStudioTab('templates')}
                    className={`flex-1 py-2 font-medium border-b-2 ${
                      colorStudioTab === 'templates'
                        ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                        : 'border-transparent text-[var(--text-secondary)]'
                    }`}
                  >
                    12 Color Pair Templates
                  </button>
                  <button
                    type="button"
                    onClick={() => setColorStudioTab('picker')}
                    className={`flex-1 py-2 font-medium border-b-2 ${
                      colorStudioTab === 'picker'
                        ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                        : 'border-transparent text-[var(--text-secondary)]'
                    }`}
                  >
                    Custom Color Picker
                  </button>
                </div>

                {colorStudioTab === 'templates' ? (
                  <div className="p-3 grid grid-cols-2 gap-2 max-h-80 overflow-y-auto">
                    {GANTT_COLOR_THEMES.map((theme) => {
                      const isSelected =
                        !preferences.ganttCustomColors &&
                        (preferences.ganttThemeId || 'astryx_ink') === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => handleSelectTheme(theme.id)}
                          className={`p-2.5 text-left border transition-colors ${
                            isSelected
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                              : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1.5">
                            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {theme.name}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                            )}
                          </div>
                          {/* Dual-tone mini bar preview */}
                          <div className="space-y-1 mb-1.5">
                            <div
                              className="h-2.5 w-full relative overflow-hidden border"
                              style={{
                                backgroundColor: theme.standardBg,
                                borderColor: theme.standardBorder,
                              }}
                            >
                              <div
                                className="h-full w-3/5"
                                style={{ backgroundColor: theme.progressFill }}
                              />
                            </div>
                            <div className="flex items-center gap-1">
                              <div
                                className="h-2 flex-1 relative overflow-hidden border"
                                style={{
                                  backgroundColor: theme.criticalBg,
                                  borderColor: theme.criticalBorder,
                                }}
                              >
                                <div
                                  className="h-full w-1/2"
                                  style={{ backgroundColor: theme.criticalFill }}
                                />
                              </div>
                              <span
                                className="w-2.5 h-2.5 rotate-45 inline-block shrink-0"
                                style={{ backgroundColor: theme.milestone }}
                              />
                            </div>
                          </div>
                          <p className="text-[10px] text-[var(--text-secondary)] truncate">
                            {theme.tagline}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3 grid grid-cols-2 gap-2.5 max-h-80 overflow-y-auto">
                    {COLOR_PICKER_FIELDS.map(({ key, label }) => (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-2 p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px]"
                      >
                        <span className="text-[var(--text-primary)] truncate">{label}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                            {ganttColors[key]}
                          </span>
                          <input
                            type="color"
                            value={ganttColors[key]}
                            onChange={(e) => handleColorTokenChange(key, e.target.value)}
                            className="w-6 h-6 border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer p-0"
                          />
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <Tooltip content="Add a new task directly inside Gantt" side="bottom">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                  setShowMobileQuickAdd(true);
                } else {
                  quickAddInputRef.current?.focus();
                }
              }}
              aria-label={t('gantt.addTask')}
              className="tactile-btn-primary inline-flex items-center gap-1 h-[30px] px-2.5 text-[11px] md:text-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('gantt.addTask')}</span>
            </button>
          </Tooltip>

          <Tooltip content="Export vector SVG with active Gantt color palette" side="bottom">
            <button
              type="button"
              onClick={() => {
                exportProjectToGanttSvg(project, tasks, ganttColors);
                pushToast('Exported SVG', 'Vector Gantt chart (.svg) downloaded.');
              }}
              className="hidden md:inline-flex tactile-btn-secondary items-center gap-1 h-[30px] px-2.5 text-xs whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3" />
              <span>SVG</span>
            </button>
          </Tooltip>
        </div>

        {/* Live Drag Feedback or Editorial Legend */}
        {draggedTask && dragState ? (
          <div className="text-xs font-mono text-[var(--accent-primary)] font-medium">
            {dragState.mode === 'move' ? 'Shifting' : 'Resizing'} &ldquo;{draggedTask.name}&rdquo;{' '}
            {dragState.deltaDays >= 0 ? `+${dragState.deltaDays}d` : `${dragState.deltaDays}d`}{' '}
            (auto-cascades dependents)
          </div>
        ) : linkDrag ? (
          <div className="text-xs font-mono text-[var(--accent-primary)] font-medium flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5" />
            <span>Drop onto another activity row to create FS dependency</span>
          </div>
        ) : (
          <div className="hidden xl:flex items-center gap-4 text-[11px] text-[var(--text-secondary)]">
            {trackingMode && (
              <span className="font-semibold text-[var(--text-primary)]">
                Tracking: {activeBaseline ? activeBaseline.name : 'Initial Baseline'}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-2 inline-block border"
                style={{
                  backgroundColor: ganttColors.progressFill,
                  borderColor: ganttColors.standardBorder,
                }}
              />
              Standard
            </span>
            {showCriticalPath && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-2 inline-block border"
                  style={{
                    backgroundColor: ganttColors.criticalFill,
                    borderColor: ganttColors.criticalBorder,
                  }}
                />
                Critical
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-2 inline-block border"
                style={{
                  backgroundColor: ganttColors.delayedFill,
                  borderColor: ganttColors.delayedBorder,
                }}
              />
              Delayed
            </span>
            {effectiveShowBaseline && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-1.5 inline-block"
                  style={{ backgroundColor: ganttColors.baseline }}
                />
                Baseline
              </span>
            )}
          </div>
        )}
      </div>

      {/* Full-Height Stipple Ink Empty Canvas when 0 tasks, keeping Quick-Add Footer pinned below */}
      {orderedRows.length === 0 ? (
        <StippleEmptyState
          eyebrow={lang === 'id' ? 'LINIMASA GANTT · KOSONG' : 'GANTT DRAFTING SHEET · EMPTY'}
          title={
            lang === 'id' ? 'Linimasa Anda siap digoreskan.' : 'Your timeline canvas is wide open.'
          }
          description={
            lang === 'id'
              ? 'Tambahkan aktivitas pertama atau tandai milestone di bilah bawah, lalu seret balok untuk menyusun jadwal secara langsung.'
              : 'Sketch your first activity or pin a milestone in the drafting bar below — then drag bars and link predecessors directly on the sheet.'
          }
          primaryActionLabel={
            lang === 'id' ? '+ Tulis Aktivitas Pertama' : '+ Sketch First Activity'
          }
          onPrimaryAction={() => {
            setNewTaskDur(3);
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              setShowMobileQuickAdd(true);
            } else {
              quickAddInputRef.current?.focus();
            }
          }}
          secondaryActionLabel={lang === 'id' ? '◆ Tandai Milestone' : '◆ Pin Milestone'}
          onSecondaryAction={() => {
            setNewTaskDur(0);
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              setShowMobileQuickAdd(true);
            } else {
              quickAddInputRef.current?.focus();
            }
          }}
          className="flex-1 bg-[var(--bg-surface)]"
        />
      ) : (
        /* Synchronized Two-Pane Full-Height Gantt (Pinned Header Row + Lockstep 2D Scroll Body) */
        <div
          className="flex-1 min-h-0 flex flex-col relative select-none overflow-hidden bg-[var(--bg-surface)]"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          {/* Pinned Header Row (Never scrolls out of view vertically) */}
          <div className="shrink-0 flex border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] z-20">
            <div
              className={`shrink-0 h-[44px] px-3 border-r border-[var(--border-subtle)] flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)] ${
                mobilePane === 'list' ? 'w-full md:w-[310px]' : 'hidden md:flex md:w-[310px]'
              }`}
            >
              <span># · WBS · Activity</span>
              <span className="font-mono">{trackingMode ? 'Var' : 'Dur'}</span>
            </div>

            <div
              className={`flex-1 relative h-[44px] overflow-hidden ${
                mobilePane === 'timeline' ? 'block' : 'hidden md:block'
              }`}
              onPointerMove={handleTimelineHoverMove}
              onPointerLeave={handleTimelineHoverLeave}
            >
              <div
                ref={headerScrollRef}
                onPointerDown={(e) => handleStartTimelinePan(e, false)}
                data-gantt-header="true"
                className={`w-full h-full overflow-hidden relative ${
                  isPanning ? 'cursor-grabbing' : 'cursor-crosshair'
                }`}
              >
                <div style={{ width: timelineWidth }} className="relative h-full">
                  {/* Enclosing Period Column Highlight in Sticky Header */}
                  {inspectedInfo && (
                    <div
                      style={{ left: inspectedInfo.colLeftPx, width: inspectedInfo.colWidthPx }}
                      className={`absolute top-0 bottom-0 pointer-events-none transition-colors duration-75 ${
                        isDatePinned
                          ? 'bg-[var(--accent-tint)] border-x border-[var(--accent-6)]'
                          : 'bg-[var(--ink-4)]/60'
                      }`}
                    />
                  )}

                  {headerTicks.map((tick, i) => (
                    <div
                      key={i}
                      style={{ left: tick.leftPx, width: tick.widthPx }}
                      className={`absolute top-0 bottom-0 border-r border-[var(--border-subtle)] px-1 flex flex-col justify-center ${
                        tick.isWeekend ? 'bg-[var(--bg-surface-hover)]/70' : ''
                      }`}
                    >
                      {tick.sublabel && (
                        <span className="text-[10px] font-mono text-[var(--text-tertiary)] leading-none">
                          {tick.sublabel}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-[var(--text-primary)] leading-tight truncate">
                        {tick.label}
                      </span>
                    </div>
                  ))}

                  {/* Sticky Today Tag & Connector Cap (Pinned in Header — Always visible on vertical scroll) */}
                  {todayX >= 0 && todayX <= timelineWidth && (
                    <div
                      style={{ left: todayX }}
                      className="absolute top-0 bottom-0 pointer-events-none z-20"
                    >
                      <div className="absolute top-0 bottom-0 -translate-x-1/2 w-[1.5px] bg-[var(--accent-primary)]" />
                      <div className="absolute top-0.5 -translate-x-1/2 bg-[var(--accent-primary)] text-white font-mono text-[9px] font-semibold leading-none px-1.5 py-0.5 rounded-[3px] whitespace-nowrap shadow-xs">
                        {t('gantt.today')}
                      </div>
                      <div
                        className="absolute bottom-0 -translate-x-1/2 w-0 h-0 border-l-[4px] border-r-[4px] border-t-[4px] border-l-transparent border-r-transparent"
                        style={{ borderTopColor: 'var(--accent-primary)' }}
                      />
                    </div>
                  )}

                  {/* Precision Day Vertical Tick Cap in Header for Non-Day Scales */}
                  {inspectedInfo && (
                    <div
                      style={{ left: inspectedInfo.dayCenterX }}
                      className={`absolute bottom-0 h-2.5 -translate-x-1/2 pointer-events-none z-20 ${
                        isDatePinned
                          ? 'w-[1.5px] bg-[var(--text-primary)]'
                          : 'w-px bg-[var(--text-tertiary)]'
                      }`}
                    />
                  )}
                </div>
              </div>

              {/* Viewport-Pinned Clamped Date Inspection Badge (Always readable on vertical scroll & all zoom levels) */}
              {inspectedInfo &&
                scrollMetrics.clientWidth > 0 &&
                (() => {
                  const viewportX = inspectedInfo.dayCenterX - scrollMetrics.scrollLeft;
                  const isInHorizontalView =
                    viewportX >= -pxPerDay && viewportX <= scrollMetrics.clientWidth + pxPerDay;
                  if (!isInHorizontalView) return null;

                  const approxHalf = isDatePinned ? 132 : 92;
                  const minLeft = Math.min(approxHalf + 8, scrollMetrics.clientWidth / 2);
                  const maxLeft = Math.max(minLeft, scrollMetrics.clientWidth - approxHalf - 8);
                  const clampedLeft = Math.max(minLeft, Math.min(maxLeft, viewportX));

                  const countLabel =
                    lang === 'id'
                      ? `${inspectedInfo.activeLeafCount} aktif`
                      : `${inspectedInfo.activeLeafCount} active`;

                  return (
                    <div
                      data-gantt-date-badge="true"
                      style={{ left: clampedLeft }}
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 rounded-[6px] px-2 py-1 text-[11px] font-mono tabular-nums whitespace-nowrap transition-opacity ${
                        isDatePinned
                          ? 'pointer-events-auto bg-[var(--primary-bg)] text-[var(--primary-fg)] border border-[var(--border-strong)] shadow-[var(--shadow-menu)]'
                          : 'pointer-events-none bg-[var(--bg-surface)]/95 text-[var(--text-primary)] border border-[var(--border-strong)] shadow-[var(--shadow-button)] backdrop-blur-xs'
                      }`}
                    >
                      <span className="font-semibold tracking-tight">
                        {inspectedInfo.formattedDate}
                      </span>
                      <span
                        className={`text-[10px] px-1 py-0.25 rounded-[3px] ${
                          isDatePinned
                            ? 'bg-white/15 dark:bg-black/15 text-[var(--primary-fg)]'
                            : 'bg-[var(--ink-3)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {countLabel}
                      </span>
                      {isDatePinned && (
                        <>
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickAddFromDate(inspectedInfo.iso);
                            }}
                            title={
                              lang === 'id'
                                ? `Tambah tugas mulai ${inspectedInfo.iso}`
                                : `Add task starting ${inspectedInfo.iso}`
                            }
                            aria-label={
                              lang === 'id'
                                ? `Tambah tugas mulai ${inspectedInfo.iso}`
                                : `Add task starting ${inspectedInfo.iso}`
                            }
                            className="ml-0.5 w-5 h-5 rounded-[4px] inline-flex items-center justify-center bg-[var(--accent-primary)] text-white hover:brightness-110 transition-all"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPinnedDate(null);
                            }}
                            title={lang === 'id' ? 'Lepas sorotan (Esc)' : 'Clear highlight (Esc)'}
                            aria-label={lang === 'id' ? 'Lepas sorotan' : 'Clear highlight'}
                            className="w-5 h-5 rounded-[4px] inline-flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15 dark:hover:bg-black/15 transition-all"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })()}

              {/* Off-Screen Horizontal Today Directional Indicator */}
              {todayOffscreen && (
                <button
                  type="button"
                  data-gantt-today-pill="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollToToday();
                  }}
                  title={
                    lang === 'id' ? 'Lompat ke garis hari ini (Today)' : 'Jump back to Today marker'
                  }
                  className={`absolute top-1/2 -translate-y-1/2 z-40 inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[var(--bg-surface)] text-[var(--accent-primary)] border border-[var(--accent-6)] font-mono text-[10px] font-semibold shadow-[var(--shadow-button)] hover:bg-[var(--accent-tint)] tactile-press ${
                    todayOffscreen === 'left' ? 'left-2' : 'right-2'
                  }`}
                >
                  {todayOffscreen === 'left' && <ArrowLeft className="w-3 h-3 shrink-0" />}
                  <span>{t('gantt.today')}</span>
                  {todayOffscreen === 'right' && <ArrowRight className="w-3 h-3 shrink-0" />}
                </button>
              )}
            </div>
          </div>

          {/* Synchronized Scrollable Body Row */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Left WBS Task Column (Synced vertically 1:1 with Right Timeline Canvas) */}
            <div
              ref={leftListRef}
              onScroll={handleLeftListScroll}
              className={`shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                mobilePane === 'list' ? 'w-full md:w-[310px]' : 'hidden md:block md:w-[310px]'
              }`}
            >
              <div className="pb-3">
                {virtualRange.paddingTop > 0 && (
                  <div aria-hidden="true" style={{ height: virtualRange.paddingTop }} />
                )}
                {visibleRowsSlice.map(({ task, depth, hasChildren }) => {
                  const analysis = analysisMap.get(task.id);
                  const isSummary = analysis?.isSummary || hasChildren;
                  const isLinkTarget = linkDrag?.hoverTargetId === task.id;
                  const isActiveOnInspectedDate = Boolean(inspectedInfo?.activeRowIds.has(task.id));
                  const rowNum = rowNumberById.get(task.id) ?? 0;
                  const highlightBg = getTaskRowHighlightClass(task.highlightColor);
                  const realDateKind = getTaskRealDateAlertKind(task, analysis);
                  const msgInfo = getTaskMessageIndicatorInfo(task);
                  return (
                    <div
                      key={task.id}
                      onContextMenu={(e) => handleTaskContextMenu(e, task)}
                      style={{
                        height: ROW_HEIGHT,
                        boxShadow: isActiveOnInspectedDate
                          ? 'inset 2px 0 0 var(--accent-primary)'
                          : undefined,
                      }}
                      className={`px-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 transition-colors ${
                        isLinkTarget
                          ? 'bg-[var(--accent-tint)]'
                          : isActiveOnInspectedDate
                            ? 'bg-[var(--accent-tint)]/60'
                            : highlightBg
                              ? highlightBg
                              : isSummary
                                ? 'bg-[var(--bg-surface-subtle)] hover:bg-[var(--bg-surface-hover)]'
                                : 'hover:bg-[var(--bg-surface-hover)]'
                      } ${realDateKind !== 'none' ? 'aurora-red-row' : ''}`}
                    >
                      <div
                        className="flex items-center gap-1.5 min-w-0 flex-1"
                        style={{ paddingLeft: `${depth * 14}px` }}
                      >
                        {hasChildren ? (
                          <button
                            type="button"
                            onClick={() => toggleCollapse(task.id)}
                            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            {collapsedIds.has(task.id) ? (
                              <ChevronRight className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0" />
                        )}
                        <span className="font-mono text-[10px] text-[var(--text-tertiary)] tabular-nums shrink-0 w-5 text-right">
                          {rowNum}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-tertiary)] shrink-0">
                          {task.wbsCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPinnedDate(null);
                            onSelectTask(task);
                          }}
                          className={`text-xs truncate text-left hover:text-[var(--accent-primary)] ${
                            isSummary
                              ? 'font-semibold text-[var(--text-primary)]'
                              : 'font-medium text-[var(--text-primary)]'
                          }`}
                        >
                          {task.name}
                        </button>
                        {msgInfo.hasAny && (
                          <MessageSquare className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                        )}
                      </div>
                      {trackingMode ? (
                        <span
                          className={`font-mono text-[11px] tabular-nums shrink-0 ${
                            (analysis?.baselineVarianceDays ?? 0) > 0
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : (analysis?.baselineVarianceDays ?? 0) < 0
                                ? 'text-[var(--accent-primary)]'
                                : 'text-[var(--text-tertiary)]'
                          }`}
                        >
                          {analysis?.baselineVarianceDays
                            ? `${analysis.baselineVarianceDays > 0 ? '+' : ''}${analysis.baselineVarianceDays}d`
                            : '0d'}
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums shrink-0">
                          {task.isMilestone ? '◆' : `${task.durationDays}d`}
                        </span>
                      )}
                    </div>
                  );
                })}
                {virtualRange.paddingBottom > 0 && (
                  <div aria-hidden="true" style={{ height: virtualRange.paddingBottom }} />
                )}
              </div>
            </div>

            {/* Right 2D Scrollable Timeline Canvas (Always fills full height & all rows — zero white gap) */}
            <div
              ref={(el) => {
                timelineScrollRef.current = el;
                timelineViewportRef.current = el;
              }}
              onScroll={handleTimelineScroll}
              onPointerDown={(e) => handleStartTimelinePan(e, true)}
              onPointerMove={handleTimelineHoverMove}
              onPointerLeave={handleTimelineHoverLeave}
              className={`flex-1 min-h-0 overflow-auto bg-[var(--bg-surface)] relative ${
                isPanning ? 'cursor-grabbing' : 'cursor-crosshair'
              } ${mobilePane === 'timeline' ? 'block' : 'hidden md:block'}`}
            >
              {/* Full-Height Continuous Drafting Grid Body */}
              <div
                ref={gridBodyRef}
                style={{
                  width: timelineWidth,
                  height: orderedRows.length * ROW_HEIGHT + 12,
                  minHeight: '100%',
                }}
                className="relative"
              >
                {/* Continuous Vertical Drafting Columns & Weekend Shading */}
                {headerTicks.map((tick, i) => (
                  <div
                    key={`col_${i}`}
                    style={{ left: tick.leftPx, width: tick.widthPx }}
                    className={`absolute top-0 bottom-0 border-r border-[var(--border-subtle)]/45 pointer-events-none ${
                      zoom === 'day' && tick.isWeekend ? 'bg-[var(--bg-surface-subtle)]/80' : ''
                    }`}
                  />
                ))}

                {/* Enclosing Period Column Highlight (Day / Week / Month / Quarter / Year) */}
                {inspectedInfo && (
                  <div
                    style={{ left: inspectedInfo.colLeftPx, width: inspectedInfo.colWidthPx }}
                    className={`absolute top-0 bottom-0 pointer-events-none z-[1] transition-colors duration-75 ${
                      isDatePinned
                        ? 'bg-[var(--accent-tint)]/75 border-x border-[var(--accent-6)]/70'
                        : 'bg-[var(--ink-4)]/40'
                    }`}
                  />
                )}

                {/* Precision Day Slice Tint for Non-Day Scales when wide enough */}
                {inspectedInfo && zoom !== 'day' && pxPerDay >= 4 && (
                  <div
                    style={{ left: inspectedInfo.dayLeftPx, width: inspectedInfo.dayWidthPx }}
                    className={`absolute top-0 bottom-0 pointer-events-none z-[2] ${
                      isDatePinned ? 'bg-[var(--accent-primary)]/12' : 'bg-[var(--text-primary)]/8'
                    }`}
                  />
                )}

                {/* Horizontal row hairlines + Synced Row Highlight + Active-Date Highlighting */}
                {visibleRowsSlice.map(({ task }, offset) => {
                  const idx = virtualRange.startIndex + offset;
                  const isActiveOnInspectedDate = Boolean(inspectedInfo?.activeRowIds.has(task.id));
                  const highlightBg = getTaskRowHighlightClass(task.highlightColor);
                  return (
                    <div
                      key={`line_${task.id}`}
                      style={{ top: idx * ROW_HEIGHT, height: ROW_HEIGHT }}
                      className={`absolute left-0 right-0 border-b border-[var(--border-subtle)] pointer-events-none transition-colors ${
                        linkDrag?.hoverTargetId === task.id
                          ? 'bg-[var(--accent-tint)]'
                          : isActiveOnInspectedDate
                            ? 'bg-[var(--accent-tint)]/35'
                            : highlightBg
                              ? highlightBg
                              : ''
                      }`}
                    />
                  );
                })}

                {/* Precision Day Vertical Guide Line (Hover dashed / Pinned solid) */}
                {inspectedInfo && (
                  <div
                    style={{
                      left: inspectedInfo.dayCenterX,
                      borderLeftStyle: isDatePinned ? 'solid' : 'dashed',
                    }}
                    className={`absolute top-0 bottom-0 -translate-x-1/2 pointer-events-none z-[19] ${
                      isDatePinned
                        ? 'border-l-[1.5px] border-[var(--text-primary)]/75'
                        : 'border-l border-[var(--text-tertiary)]/75'
                    }`}
                  />
                )}

                {/* Continuous Today Vertical Rule (Paired with Sticky Today Tag in Pinned Header) */}
                {todayX >= 0 && todayX <= timelineWidth && (
                  <div
                    style={{ left: todayX }}
                    className="absolute top-0 bottom-0 -translate-x-1/2 w-[1.5px] bg-[var(--accent-primary)] z-20 pointer-events-none"
                  />
                )}

                {/* SVG Dependency Connectors + Live Drag-to-Link Line */}
                {(showDependencies || linkDrag) && (
                  <svg
                    width={timelineWidth}
                    height={orderedRows.length * ROW_HEIGHT}
                    className="absolute inset-0 pointer-events-none z-10"
                  >
                    <defs>
                      <marker
                        id="arrow-std"
                        markerWidth="6"
                        markerHeight="6"
                        refX="5"
                        refY="3"
                        orient="auto"
                      >
                        <path d="M0,0 L6,3 L0,6 Z" fill="#9B9A94" />
                      </marker>
                      <marker
                        id="arrow-crit"
                        markerWidth="6"
                        markerHeight="6"
                        refX="5"
                        refY="3"
                        orient="auto"
                      >
                        <path d="M0,0 L6,3 L0,6 Z" fill={ganttColors.criticalBorder} />
                      </marker>
                    </defs>
                    {showDependencies &&
                      (() => {
                        const svgBandTop = Math.max(0, virtualRange.paddingTop - ROW_HEIGHT * 2);
                        const svgBandBottom = (virtualRange.endIndex + 2) * ROW_HEIGHT;
                        return orderedRows.map(({ task }) => {
                          const succGeom = rowGeometry.get(task.id);
                          if (!succGeom) return null;
                          const succAnalysis = analysisMap.get(task.id);

                          return task.dependencies.map((dep) => {
                            const predGeom = rowGeometry.get(dep.predecessorId);
                            if (!predGeom) return null;
                            const minY = Math.min(predGeom.centerY, succGeom.centerY);
                            const maxY = Math.max(predGeom.centerY, succGeom.centerY);
                            if (maxY < svgBandTop || minY > svgBandBottom) return null;
                            const predAnalysis = analysisMap.get(dep.predecessorId);
                            const isCritLink =
                              showCriticalPath &&
                              predAnalysis?.isCritical &&
                              succAnalysis?.isCritical;

                            const x1 =
                              dep.type === 'SS' || dep.type === 'SF'
                                ? predGeom.startX
                                : predGeom.endX;
                            const y1 = predGeom.centerY;
                            const x2 =
                              dep.type === 'FF' || dep.type === 'SF'
                                ? succGeom.endX
                                : succGeom.startX;
                            const y2 = succGeom.centerY;

                            const elbow = 10;
                            let dPath: string;
                            if (x2 >= x1 + elbow) {
                              const midX = x1 + Math.max(elbow, (x2 - x1) / 2);
                              dPath = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2 - 2} ${y2}`;
                            } else {
                              const midY = y1 + (y2 > y1 ? ROW_HEIGHT / 2 : -ROW_HEIGHT / 2);
                              dPath = `M ${x1} ${y1} L ${x1 + elbow} ${y1} L ${x1 + elbow} ${midY} L ${
                                x2 - elbow
                              } ${midY} L ${x2 - elbow} ${y2} L ${x2 - 2} ${y2}`;
                            }

                            return (
                              <path
                                key={`${dep.predecessorId}_${task.id}_${dep.type}`}
                                d={dPath}
                                fill="none"
                                stroke={isCritLink ? ganttColors.criticalBorder : '#B5B3AB'}
                                strokeWidth={isCritLink ? 1.5 : 1}
                                strokeDasharray={dep.type === 'FS' ? undefined : '3 2'}
                                markerEnd={isCritLink ? 'url(#arrow-crit)' : 'url(#arrow-std)'}
                              />
                            );
                          });
                        });
                      })()}

                    {linkDrag && (
                      <line
                        x1={linkDrag.sourceX}
                        y1={linkDrag.sourceY}
                        x2={linkDrag.currentX}
                        y2={linkDrag.currentY}
                        stroke={ganttColors.criticalBorder}
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        markerEnd="url(#arrow-crit)"
                      />
                    )}
                  </svg>
                )}

                {/* Task Bars, Parent Summary Brackets, Baselines & Milestones */}
                {barRowIndices.map((idx) => {
                  const { task, hasChildren } = orderedRows[idx];
                  const analysis = analysisMap.get(task.id);
                  const isSummary = analysis?.isSummary || hasChildren;
                  const geom = rowGeometry.get(task.id);
                  if (!geom) return null;

                  const topY = idx * ROW_HEIGHT;
                  const barWidth = Math.max(12, geom.endX - geom.startX);
                  const effProg = analysis?.effectiveProgress ?? task.progress;

                  const bRec = baselineMap.get(task.id);
                  const bStart = bRec?.startDate || task.baselineStartDate || task.startDate;
                  const bEnd = bRec?.endDate || task.baselineEndDate || task.endDate;
                  const baseStartX = diffDays(timelineStart, bStart) * pxPerDay;
                  const baseSpan = task.isMilestone ? 0 : Math.max(1, diffDays(bStart, bEnd) + 1);
                  const baseWidth = Math.max(8, baseSpan * pxPerDay);

                  let barBgHex = ganttColors.standardBg;
                  let barBorderHex = ganttColors.standardBorder;
                  let progressHex = ganttColors.progressFill;

                  if (analysis?.isDelayed) {
                    barBgHex = ganttColors.delayedBg;
                    barBorderHex = ganttColors.delayedBorder;
                    progressHex = ganttColors.delayedFill;
                  } else if (showCriticalPath && analysis?.isCritical) {
                    barBgHex = ganttColors.criticalBg;
                    barBorderHex = ganttColors.criticalBorder;
                    progressHex = ganttColors.criticalFill;
                  }

                  const labelTextColor =
                    effProg > 45
                      ? getContrastTextColor(progressHex)
                      : getContrastTextColor(barBgHex);

                  return (
                    <div
                      key={task.id}
                      onContextMenu={(e) => handleTaskContextMenu(e, task)}
                      style={{ top: topY, height: ROW_HEIGHT }}
                      className="absolute left-0 right-0 z-10 group"
                    >
                      {/* Baseline Bar (thicker in Tracking dual-bar mode) */}
                      {effectiveShowBaseline && !task.isMilestone && !isSummary && (
                        <div
                          style={{
                            left: baseStartX,
                            width: baseWidth,
                            top: trackingMode ? ROW_HEIGHT - 16 : ROW_HEIGHT - 8,
                            height: trackingMode ? 8 : 3,
                            backgroundColor: ganttColors.baseline,
                          }}
                          className="absolute pointer-events-none opacity-85"
                          title={`Baseline: ${bStart} → ${bEnd}`}
                        />
                      )}

                      {/* Parent Summary Bracket */}
                      {isSummary ? (
                        <div
                          data-gantt-interactive="true"
                          style={{
                            left: geom.startX,
                            width: barWidth,
                            top: trackingMode ? 14 : 15,
                            backgroundColor: ganttColors.summary,
                          }}
                          onClick={() => {
                            setPinnedDate(null);
                            onSelectTask(task);
                          }}
                          className="absolute h-[8px] cursor-pointer"
                          title={`${task.name} (${effProg}%)`}
                        >
                          <div
                            className="absolute left-0 top-[8px] w-0 h-0 border-t-[5px] border-r-[5px] border-r-transparent"
                            style={{ borderTopColor: ganttColors.summary }}
                          />
                          <div
                            className="absolute right-0 top-[8px] w-0 h-0 border-t-[5px] border-l-[5px] border-l-transparent"
                            style={{ borderTopColor: ganttColors.summary }}
                          />
                          <span className="absolute left-full ml-2 -top-1 text-[11px] font-mono text-[var(--text-secondary)] whitespace-nowrap">
                            {effProg}%
                          </span>
                        </div>
                      ) : task.isMilestone ? (
                        <div
                          data-gantt-interactive="true"
                          style={{
                            left: geom.startX + pxPerDay * 0.5 - 8,
                            top: trackingMode ? 14 : 14,
                          }}
                          onPointerDown={(e) => handleStartDrag(e, task, 'move')}
                          onClick={() => {
                            setPinnedDate(null);
                            onSelectTask(task);
                          }}
                          className="absolute flex items-center gap-2 cursor-grab active:cursor-grabbing touch-none"
                          title={`Milestone: ${task.name} (${task.endDate})`}
                        >
                          <Diamond
                            className="w-4 h-4 shrink-0"
                            style={{
                              color: analysis?.isDelayed
                                ? ganttColors.delayedFill
                                : ganttColors.milestone,
                              fill: analysis?.isDelayed
                                ? ganttColors.delayedFill
                                : ganttColors.milestone,
                            }}
                          />
                          <span className="text-[11px] font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {task.name}
                          </span>
                        </div>
                      ) : (
                        /* Draggable + Resizable Bar (Touch-ready) */
                        <div
                          data-gantt-interactive="true"
                          style={{
                            left: geom.startX,
                            width: barWidth,
                            top: trackingMode ? 8 : 10,
                            height: trackingMode ? 21 : isComfortableTouch ? 26 : 22,
                            backgroundColor: barBgHex,
                            border: `1px solid ${barBorderHex}`,
                          }}
                          onPointerDown={(e) => handleStartDrag(e, task, 'move')}
                          onDoubleClick={() => {
                            setPinnedDate(null);
                            onSelectTask(task);
                          }}
                          className={`absolute overflow-hidden cursor-grab active:cursor-grabbing touch-none ${
                            dragState?.taskId === task.id
                              ? 'ring-2 ring-[var(--accent-primary)] z-30'
                              : ''
                          }`}
                          title={`${task.name} · ${task.startDate} → ${task.endDate} · ${effProg}%`}
                        >
                          <div
                            className="h-full transition-all"
                            style={{
                              width: `${effProg}%`,
                              backgroundColor: progressHex,
                              opacity: 0.9,
                            }}
                          />

                          {barWidth > 68 && (
                            <span
                              style={{ color: labelTextColor }}
                              className="absolute inset-y-0 left-2 right-4 flex items-center text-[11px] font-medium truncate pointer-events-none"
                            >
                              {task.name}
                            </span>
                          )}

                          <div
                            onPointerDown={(e) => handleStartDrag(e, task, 'resize')}
                            className={`absolute right-0 top-0 bottom-0 cursor-ew-resize hover:bg-black/20 touch-none ${
                              isComfortableTouch ? 'w-4' : 'w-3'
                            }`}
                            title="Drag to resize duration"
                          />
                        </div>
                      )}

                      {/* Drag-to-Link Dependency Handle Dot (touch-friendly target) */}
                      {!isSummary && (
                        <button
                          type="button"
                          onPointerDown={(e) =>
                            handleStartLinkDrag(e, task.id, geom.endX, geom.centerY)
                          }
                          style={{
                            left: geom.endX + 2,
                            top: trackingMode ? 11 : 13,
                          }}
                          title="Drag to another activity row to link FS predecessor"
                          className={`absolute w-5 h-5 -mt-1 flex items-center justify-center touch-none cursor-crosshair z-20 transition-opacity ${
                            isComfortableTouch
                              ? 'opacity-85 hover:opacity-100'
                              : 'opacity-40 sm:opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full border bg-[var(--bg-surface)] block"
                            style={{ borderColor: ganttColors.criticalBorder }}
                          />
                        </button>
                      )}

                      {/* Floating Right Label for Narrow Bars */}
                      {!isSummary && !task.isMilestone && barWidth <= 68 && (
                        <button
                          type="button"
                          onClick={() => onSelectTask(task)}
                          style={{ left: geom.endX + 22, top: trackingMode ? 10 : 13 }}
                          className="absolute text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                        >
                          {task.name}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Direct Inline Task Creation Footer pinned at bottom on Desktop (md+); Mobile uses + button -> Bottom Sheet */}
      <form
        onSubmit={handleQuickCreateInGantt}
        className="hidden md:flex shrink-0 mt-auto px-4 lg:pr-20 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] rounded-b-[8px] flex-wrap items-center gap-2 text-xs"
      >
        <input
          ref={quickAddInputRef}
          type="text"
          value={newTaskName}
          onChange={(e) => setNewTaskName(e.target.value)}
          placeholder={t('gantt.addTaskPlaceholder')}
          className="tactile-well flex-1 min-w-[220px] px-3 py-2"
        />
        <Tooltip content="Start Date" side="top">
          <input
            type="date"
            value={newTaskStart}
            onChange={(e) => setNewTaskStart(e.target.value)}
            className="tactile-well px-2.5 py-2 font-mono"
          />
        </Tooltip>
        <Tooltip content="Working duration in days (0 = Milestone)" side="top">
          <div className="tactile-well inline-flex items-center px-2">
            <input
              type="number"
              min={0}
              max={365}
              value={newTaskDur}
              onChange={(e) => setNewTaskDur(Number(e.target.value))}
              className="w-14 py-2 font-mono bg-transparent focus:outline-none text-right"
            />
            <span className="text-[11px] text-[var(--text-secondary)] ml-1">d</span>
          </div>
        </Tooltip>
        <button
          type="submit"
          className="tactile-btn-primary inline-flex items-center gap-1.5 px-4 py-2 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t('gantt.addTask')}</span>
        </button>
      </form>

      {/* Mobile Quick-Add Bottom Sheet (replaces bulky bottom footer; no autoFocus keyboard popup) */}
      <MobileGenieSheet
        open={showMobileQuickAdd}
        onClose={() => setShowMobileQuickAdd(false)}
        title={t('gantt.addTask')}
        subtitle={
          lang === 'id'
            ? 'Isi durasi 0 hari untuk menambahkan milestone'
            : 'Enter 0 duration days to pin a milestone'
        }
      >
        <form onSubmit={handleQuickCreateInGantt} className="space-y-3 text-xs pb-2">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">
              {lang === 'id' ? 'Nama Aktivitas' : 'Activity Title'}
            </label>
            <input
              type="text"
              required
              value={newTaskName}
              onChange={(e) => setNewTaskName(e.target.value)}
              placeholder={t('gantt.addTaskPlaceholder')}
              className="tactile-well w-full min-h-[40px] px-3 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">
                {lang === 'id' ? 'Tanggal Mulai' : 'Start Date'}
              </label>
              <input
                type="date"
                value={newTaskStart}
                onChange={(e) => setNewTaskStart(e.target.value)}
                className="tactile-well w-full min-h-[40px] px-2.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">
                {lang === 'id' ? 'Durasi (hari kerja)' : 'Duration (days)'}
              </label>
              <input
                type="number"
                min={0}
                max={365}
                value={newTaskDur}
                onChange={(e) => setNewTaskDur(Number(e.target.value))}
                className="tactile-well w-full min-h-[40px] px-2.5 font-mono text-xs"
              />
            </div>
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
              <span>{t('gantt.addTask')}</span>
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
          items={ganttContextItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
