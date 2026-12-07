import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Diamond,
  FolderKanban,
  User2,
} from 'lucide-react';
import { Project, ProjectHealthMetrics, ScheduledTaskAnalysis, Task } from '../../types/project';
import { formatShortDate } from '../../lib/scheduler';

export interface OrbitNode {
  id: string;
  label: string;
  sublabel: string;
  ring: 'inner' | 'outer';
  kind: 'project' | 'task' | 'milestone' | 'resource';
  state: 'active' | 'critical' | 'delayed' | 'completed' | 'idle';
  progress?: number;
  project?: Project;
  task?: Task;
}

interface OrbitMapProps {
  mode: 'portfolio' | 'project';
  centerTitle: string;
  centerMetric: string;
  centerSublabel: string;
  projects?: Project[];
  projectHealthMap?: Map<string, ProjectHealthMetrics>;
  tasks?: Task[];
  analysisMap?: Map<string, ScheduledTaskAnalysis>;
  lang?: 'en' | 'id';
  onOpenProject?: (projectId: string) => void;
  onSelectTask?: (task: Task) => void;
}

type OrbitFilter = 'all' | 'critical' | 'resources';

// Desktop radial canvas geometry (expanded for crisp zero-overlap separation)
const VIEW_W = 760;
const VIEW_H = 440;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;
const RX_INNER = 152;
const RY_INNER = 104;
const RX_OUTER = 286;
const RY_OUTER = 176;
const CORE_HALF_W = 58;
const CORE_HALF_H = 58;
const MAX_INNER_RADIAL = 5;
const MAX_OUTER_RADIAL = 6;

interface PositionedOrbitNode extends OrbitNode {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

/**
 * Deterministic 2D bounding-box relaxation pass so desktop orbital satellite cards
 * never collide with each other or with the central core circle.
 */
function resolveOrbitCollisions(initial: PositionedOrbitNode[]): PositionedOrbitNode[] {
  const nodes = initial.map((n) => ({ ...n }));
  const padX = 10;
  const padY = 8;

  for (let iter = 0; iter < 42; iter++) {
    let moved = false;

    // 1. Keep every node cleanly outside the center core exclusion zone
    for (const n of nodes) {
      const dx = n.x - CX;
      const dy = n.y - CY;
      const minX = CORE_HALF_W + n.halfW + 10;
      const minY = CORE_HALF_H + n.halfH + 10;
      if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
        const pushX = minX - Math.abs(dx);
        const pushY = minY - Math.abs(dy);
        if (pushX < pushY) {
          n.x += (dx >= 0 ? 1 : -1) * (pushX + 2);
        } else {
          n.y += (dy >= 0 ? 1 : -1) * (pushY + 2);
        }
        moved = true;
      }
    }

    // 2. Separate any overlapping node pairs along the minimum penetration axis
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = a.halfW + b.halfW + padX - Math.abs(dx);
        const overlapY = a.halfH + b.halfH + padY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX) {
            const dir = dy === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dy);
            const shift = overlapY / 2 + 1;
            a.y -= dir * shift;
            b.y += dir * shift;
          } else {
            const dir = dx === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dx);
            const shift = overlapX / 2 + 1;
            a.x -= dir * shift;
            b.x += dir * shift;
          }
        }
      }
    }

    // 3. Clamp inside safe canvas viewport margins
    for (const n of nodes) {
      const minX = n.halfW + 12;
      const maxX = VIEW_W - n.halfW - 12;
      const minY = n.halfH + 10;
      const maxY = VIEW_H - n.halfH - 10;
      n.x = Math.max(minX, Math.min(maxX, n.x));
      n.y = Math.max(minY, Math.min(maxY, n.y));
    }

    if (!moved) break;
  }

  return nodes;
}

/**
 * Adaptive Project & Resource Orbit Map.
 * - Desktop (`md:` and up): Collision-free 2-ring radial orbital canvas with hover trace & drilldown.
 * - Mobile (`< md`): Structured, zero-overlap editorial list grouped by Core, Inner Orbit & Outer Orbit.
 */
export const OrbitMap: React.FC<OrbitMapProps> = ({
  mode,
  centerTitle,
  centerMetric,
  centerSublabel,
  projects = [],
  projectHealthMap,
  tasks = [],
  analysisMap,
  lang = 'en',
  onOpenProject,
  onSelectTask,
}) => {
  const [filter, setFilter] = useState<OrbitFilter>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showAllDesktopList, setShowAllDesktopList] = useState(false);

  const nodes = useMemo<OrbitNode[]>(() => {
    if (mode === 'portfolio') {
      const list: OrbitNode[] = [];
      const activeProjects = projects.filter((p) => p.status !== 'archived').slice(0, 8);
      activeProjects.forEach((p) => {
        const h = projectHealthMap?.get(p.id);
        const state: OrbitNode['state'] =
          h && h.delayedTasks > 0
            ? 'delayed'
            : h && h.criticalTasks > 0
              ? 'critical'
              : h && h.completionPercent >= 100
                ? 'completed'
                : 'active';
        list.push({
          id: `proj_${p.id}`,
          label: p.name,
          sublabel: `${h?.completionPercent ?? 0}% · ${formatShortDate(h?.computedEndDate || p.targetEndDate)}`,
          ring: 'inner',
          kind: 'project',
          state,
          progress: h?.completionPercent ?? 0,
          project: p,
        });
      });

      const milestones = tasks
        .filter((t) => t.isMilestone && t.status !== 'archived' && t.status !== 'completed')
        .slice(0, 5);
      milestones.forEach((m) => {
        list.push({
          id: `ms_${m.id}`,
          label: m.name,
          sublabel: `Milestone · ${formatShortDate(m.endDate)}`,
          ring: 'outer',
          kind: 'milestone',
          state: m.priority === 'critical' ? 'critical' : 'active',
          task: m,
        });
      });

      const ownerCounts = new Map<string, number>();
      tasks.forEach((t) => {
        if (t.status !== 'completed' && t.status !== 'archived' && t.assigneeName) {
          ownerCounts.set(t.assigneeName, (ownerCounts.get(t.assigneeName) || 0) + 1);
        }
      });
      Array.from(ownerCounts.entries())
        .toSorted((a, b) => b[1] - a[1])
        .slice(0, 5)
        .forEach(([name, count]) => {
          list.push({
            id: `res_${name}`,
            label: name,
            sublabel: `${count} ${lang === 'id' ? 'tugas aktif' : 'active items'}`,
            ring: 'outer',
            kind: 'resource',
            state: count >= 5 ? 'delayed' : 'idle',
          });
        });

      return list;
    }

    // Project mode: Inner ring = Critical/Delayed & Active tasks, Outer ring = Milestones & Assignees
    const list: OrbitNode[] = [];
    const open = tasks.filter((t) => t.status !== 'archived');
    const prioritized = open
      .toSorted((a, b) => {
        const aScore =
          (analysisMap?.get(a.id)?.isDelayed ? 4 : 0) +
          (analysisMap?.get(a.id)?.isCritical ? 2 : 0) +
          (a.status === 'in_progress' ? 1 : 0);
        const bScore =
          (analysisMap?.get(b.id)?.isDelayed ? 4 : 0) +
          (analysisMap?.get(b.id)?.isCritical ? 2 : 0) +
          (b.status === 'in_progress' ? 1 : 0);
        return bScore - aScore;
      })
      .slice(0, 8);

    prioritized.forEach((tk) => {
      const an = analysisMap?.get(tk.id);
      const state: OrbitNode['state'] =
        tk.status === 'completed'
          ? 'completed'
          : an?.isDelayed
            ? 'delayed'
            : an?.isCritical
              ? 'critical'
              : tk.status === 'in_progress'
                ? 'active'
                : 'idle';
      list.push({
        id: `tk_${tk.id}`,
        label: tk.name,
        sublabel: `${tk.wbsCode} · ${tk.progress}% · ${formatShortDate(tk.endDate)}`,
        ring: 'inner',
        kind: tk.isMilestone ? 'milestone' : 'task',
        state,
        progress: tk.progress,
        task: tk,
      });
    });

    const assigneeMap = new Map<string, number>();
    open.forEach((tk) => {
      if (tk.assigneeName && tk.status !== 'completed') {
        assigneeMap.set(tk.assigneeName, (assigneeMap.get(tk.assigneeName) || 0) + 1);
      }
    });
    Array.from(assigneeMap.entries())
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, 6)
      .forEach(([name, count]) => {
        list.push({
          id: `pres_${name}`,
          label: name,
          sublabel: `${count} ${lang === 'id' ? 'tugas' : 'items'}`,
          ring: 'outer',
          kind: 'resource',
          state: count >= 4 ? 'delayed' : 'active',
        });
      });

    return list;
  }, [mode, projects, projectHealthMap, tasks, analysisMap, lang]);

  const filteredNodes = useMemo(() => {
    if (filter === 'critical') {
      return nodes.filter(
        (n) => n.state === 'delayed' || n.state === 'critical' || n.kind === 'milestone'
      );
    }
    if (filter === 'resources') {
      return nodes.filter((n) => n.kind === 'resource' || n.kind === 'project');
    }
    return nodes;
  }, [nodes, filter]);

  const innerAll = useMemo(() => filteredNodes.filter((n) => n.ring === 'inner'), [filteredNodes]);
  const outerAll = useMemo(() => filteredNodes.filter((n) => n.ring === 'outer'), [filteredNodes]);

  // Desktop radial subset (capped to guarantee generous whitespace + zero overlap)
  const innerRadial = useMemo(() => innerAll.slice(0, MAX_INNER_RADIAL), [innerAll]);
  const outerRadial = useMemo(() => outerAll.slice(0, MAX_OUTER_RADIAL), [outerAll]);
  const hiddenCount =
    Math.max(0, innerAll.length - innerRadial.length) +
    Math.max(0, outerAll.length - outerRadial.length);

  const positioned = useMemo<PositionedOrbitNode[]>(() => {
    const items: PositionedOrbitNode[] = [];
    const innerStep = (Math.PI * 2) / Math.max(1, innerRadial.length);
    const outerStep = (Math.PI * 2) / Math.max(1, outerRadial.length);

    innerRadial.forEach((node, idx) => {
      // Avoid placing cards strictly at top/bottom poles when count is even; stagger neatly
      const angle =
        idx * innerStep - Math.PI / 2 + (innerRadial.length % 2 === 0 ? innerStep / 2 : 0);
      items.push({
        ...node,
        x: CX + Math.cos(angle) * RX_INNER,
        y: CY + Math.sin(angle) * RY_INNER,
        halfW: 72,
        halfH: 22,
      });
    });

    outerRadial.forEach((node, idx) => {
      // Offset azimuth relative to inner ring so connectors and cards breathe
      const angle = idx * outerStep - Math.PI / 2 + outerStep / 2;
      items.push({
        ...node,
        x: CX + Math.cos(angle) * RX_OUTER,
        y: CY + Math.sin(angle) * RY_OUTER,
        halfW: 66,
        halfH: 16,
      });
    });

    return resolveOrbitCollisions(items);
  }, [innerRadial, outerRadial]);

  const hoveredNode = positioned.find((n) => n.id === hoveredId) || null;
  const flaggedCount = nodes.filter((n) => n.state === 'delayed' || n.state === 'critical').length;

  const handleNodeClick = (node: OrbitNode) => {
    if (node.project && onOpenProject) {
      onOpenProject(node.project.id);
    } else if (node.task && onSelectTask) {
      onSelectTask(node.task);
    }
  };

  const renderIcon = (node: OrbitNode) => {
    if (node.kind === 'project') return <FolderKanban className="w-3.5 h-3.5 shrink-0" />;
    if (node.kind === 'milestone') return <Diamond className="w-3.5 h-3.5 shrink-0" />;
    if (node.kind === 'resource') return <User2 className="w-3.5 h-3.5 shrink-0" />;
    if (node.state === 'delayed') return <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
    if (node.state === 'completed') return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    return <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />;
  };

  const renderKindLabel = (kind: OrbitNode['kind']) => {
    if (kind === 'project') return lang === 'id' ? 'PROYEK' : 'PROJECT';
    if (kind === 'milestone') return 'MILESTONE';
    if (kind === 'resource') return lang === 'id' ? 'TIM' : 'PEOPLE';
    return lang === 'id' ? 'TUGAS' : 'TASK';
  };

  const renderMobileRow = (node: OrbitNode) => {
    const isAlert = node.state === 'delayed' || node.state === 'critical';
    const clickable = Boolean(node.project || node.task);
    return (
      <button
        key={node.id}
        type="button"
        onClick={() => handleNodeClick(node)}
        disabled={!clickable}
        className={`w-full min-h-[44px] px-3.5 py-2 text-left flex items-center justify-between gap-2.5 transition-colors ${
          clickable
            ? 'active:bg-[var(--bg-surface-hover)] hover:bg-[var(--bg-surface-hover)] cursor-pointer'
            : 'cursor-default'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`shrink-0 ${
              isAlert ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            {renderIcon(node)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[var(--text-primary)] truncate leading-snug">
              {node.label}
            </p>
            <p className="text-[11px] font-mono text-[var(--text-tertiary)] truncate tabular-nums">
              {node.sublabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isAlert && (
            <span className="font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
              {node.state === 'delayed'
                ? lang === 'id'
                  ? 'Terlambat'
                  : 'Delayed'
                : lang === 'id'
                  ? 'Kritis'
                  : 'Critical'}
            </span>
          )}
          {clickable && <ChevronRight className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />}
        </div>
      </button>
    );
  };

  return (
    <div className="tactile-card overflow-hidden flex flex-col">
      {/* Header Strip */}
      <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-[var(--text-primary)] tracking-tight truncate">
            {mode === 'portfolio'
              ? lang === 'id'
                ? 'Peta Orbit Studio & Proyek'
                : 'Studio Project & Resource Orbit'
              : lang === 'id'
                ? 'Peta Orbit Jalur Kritis & Tim'
                : 'Project Critical & Resource Orbit'}
          </h2>
          <p className="hidden md:block text-[11px] text-[var(--text-secondary)] mt-0.5">
            {lang === 'id'
              ? 'Arahkan kursor untuk sorot jalur · klik simpul untuk membuka langsung'
              : 'Hover a satellite to trace its orbit · click any node to inspect'}
          </p>
        </div>

        <div className="flex items-center rounded-[7px] bg-[var(--ink-4)]/70 p-[2px] border border-[var(--border-subtle)] shrink-0">
          {(
            [
              ['all', lang === 'id' ? 'Semua' : 'All'],
              ['critical', lang === 'id' ? 'Kritis' : 'Critical'],
              ['resources', lang === 'id' ? 'Tim' : 'People'],
            ] as [OrbitFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2.5 py-1 rounded-[5px] text-[11px] font-medium transition-all whitespace-nowrap ${
                filter === id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-segmented-pill)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* MOBILE VIEW (< md): Zero-Overlap Structured Editorial List */}
      <div className="md:hidden bg-[var(--bg-surface)]">
        {/* Core Summary Strip */}
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/50 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="font-mono text-[10px] font-semibold text-[var(--accent-primary)] uppercase tracking-wider block truncate">
              {centerTitle}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)] truncate block">
              {centerSublabel}
            </span>
          </div>
          <div className="text-right shrink-0">
            <span className="font-editorial text-xl font-medium text-[var(--text-primary)] leading-none tabular-nums block">
              {centerMetric}
            </span>
            {flaggedCount > 0 && (
              <span className="font-mono text-[10px] text-[var(--accent-primary)] tabular-nums">
                {flaggedCount} {lang === 'id' ? 'perhatian' : 'flagged'}
              </span>
            )}
          </div>
        </div>

        {filteredNodes.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-[var(--text-tertiary)]">
            {lang === 'id'
              ? 'Tidak ada simpul untuk filter ini.'
              : 'No satellites match this orbit filter.'}
          </div>
        ) : (
          <div>
            {innerAll.length > 0 && (
              <div>
                <div className="px-3.5 py-1.5 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                    {mode === 'portfolio'
                      ? lang === 'id'
                        ? 'Orbit Dalam · Proyek Aktif'
                        : 'Inner Orbit · Active Projects'
                      : lang === 'id'
                        ? 'Orbit Dalam · Prioritas & Kritis'
                        : 'Inner Orbit · Priority & Critical'}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-tertiary)] tabular-nums">
                    {innerAll.length}
                  </span>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {innerAll.map(renderMobileRow)}
                </div>
              </div>
            )}

            {outerAll.length > 0 && (
              <div className={innerAll.length > 0 ? 'border-t border-[var(--border-subtle)]' : ''}>
                <div className="px-3.5 py-1.5 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                    {lang === 'id'
                      ? 'Orbit Luar · Milestone & Tim'
                      : 'Outer Orbit · Milestones & People'}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-tertiary)] tabular-nums">
                    {outerAll.length}
                  </span>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {outerAll.map(renderMobileRow)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* DESKTOP VIEW (md+): Collision-Free Radial Orbital Canvas */}
      <div className="hidden md:block relative w-full h-[420px] lg:h-[440px] bg-[var(--bg-surface)] overflow-hidden select-none">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {/* Concentric Orbital Rings */}
          <ellipse
            cx={CX}
            cy={CY}
            rx={RX_OUTER}
            ry={RY_OUTER}
            fill="none"
            stroke="var(--border-subtle)"
            strokeDasharray="2 5"
          />
          <ellipse
            cx={CX}
            cy={CY}
            rx={RX_INNER}
            ry={RY_INNER}
            fill="none"
            stroke="var(--border-subtle)"
          />
          <line
            x1={0}
            y1={CY}
            x2={VIEW_W}
            y2={CY}
            stroke="var(--border-subtle)"
            strokeOpacity={0.45}
          />
          <line
            x1={CX}
            y1={0}
            x2={CX}
            y2={VIEW_H}
            stroke="var(--border-subtle)"
            strokeOpacity={0.45}
          />

          {/* Connectors from Center Core to Every Satellite */}
          {positioned.map((node) => {
            const isHighlighted = hoveredId === null || hoveredId === node.id;
            const isAlert = node.state === 'delayed' || node.state === 'critical';
            const strokeColor = isAlert ? 'var(--accent-primary)' : 'var(--border-strong)';
            const ctrlX = (CX + node.x) / 2 + (node.y - CY) * 0.1;
            const ctrlY = (CY + node.y) / 2 - (node.x - CX) * 0.06;
            return (
              <g key={`link_${node.id}`} opacity={isHighlighted ? 1 : 0.16}>
                <path
                  d={`M ${CX} ${CY} Q ${ctrlX} ${ctrlY} ${node.x} ${node.y}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={hoveredId === node.id ? 1.8 : 1}
                  strokeOpacity={hoveredId === node.id ? 0.95 : 0.42}
                />
                {(node.state === 'active' || isAlert) && (
                  <path
                    d={`M ${CX} ${CY} Q ${ctrlX} ${ctrlY} ${node.x} ${node.y}`}
                    fill="none"
                    stroke={isAlert ? 'var(--accent-primary)' : 'var(--text-primary)'}
                    strokeWidth={1.25}
                    strokeOpacity={0.6}
                    className="animate-orbit-signal"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Central Studio / Project Core */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-[96px] h-[96px] rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-[var(--shadow-card)] flex flex-col items-center justify-center text-center px-2">
          <span className="font-mono text-[9px] text-[var(--accent-primary)] font-semibold uppercase tracking-wider truncate max-w-[80px]">
            {centerTitle}
          </span>
          <span className="font-editorial text-2xl font-medium text-[var(--text-primary)] leading-none mt-1 tabular-nums">
            {centerMetric}
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)] mt-1 truncate max-w-[80px]">
            {centerSublabel}
          </span>
        </div>

        {/* Interactive Orbiting Satellite Nodes (collision-free coordinates) */}
        {positioned.map((node, idx) => {
          const leftPct = (node.x / VIEW_W) * 100;
          const topPct = (node.y / VIEW_H) * 100;
          const isAlert = node.state === 'delayed' || node.state === 'critical';
          const isDimmed = hoveredId !== null && hoveredId !== node.id;
          const clickable = Boolean(node.project || node.task);

          return (
            <motion.button
              key={node.id}
              type="button"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: isDimmed ? 0.35 : 1, scale: hoveredId === node.id ? 1.03 : 1 }}
              transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.18) }}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(node.id)}
              onBlur={() => setHoveredId(null)}
              onClick={() => handleNodeClick(node)}
              disabled={!clickable}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 ${
                node.ring === 'inner' ? 'max-w-[144px] px-2.5 py-1.5' : 'max-w-[132px] px-2 py-1'
              } rounded-[7px] text-left border transition-colors ${
                hoveredId === node.id ? 'z-30' : 'z-20'
              } ${
                isAlert
                  ? 'bg-[var(--bg-surface)] border-[var(--accent-6)] text-[var(--text-primary)] shadow-[var(--shadow-button)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] shadow-[var(--shadow-button)]'
              } ${clickable ? 'hover:border-[var(--border-strong)] cursor-pointer' : 'cursor-default'}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={
                    isAlert ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                  }
                >
                  {renderIcon(node)}
                </span>
                <span className="text-[11px] font-medium truncate">{node.label}</span>
              </div>
              {node.ring === 'inner' && (
                <div className="mt-0.5 text-[10px] font-mono text-[var(--text-tertiary)] truncate tabular-nums">
                  {node.sublabel}
                </div>
              )}
            </motion.button>
          );
        })}

        {positioned.length === 0 && (
          <div className="absolute inset-x-0 bottom-5 text-center text-xs text-[var(--text-tertiary)]">
            {lang === 'id'
              ? 'Tidak ada simpul untuk filter ini.'
              : 'No satellites match this orbit filter.'}
          </div>
        )}
      </div>

      {/* Optional Expandable Full Satellite Directory on Desktop when overflow exists */}
      {showAllDesktopList && hiddenCount > 0 && (
        <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 gap-px bg-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {filteredNodes.map((node) => {
            const isAlert = node.state === 'delayed' || node.state === 'critical';
            const clickable = Boolean(node.project || node.task);
            return (
              <button
                key={`dir_${node.id}`}
                type="button"
                disabled={!clickable}
                onClick={() => handleNodeClick(node)}
                className="bg-[var(--bg-surface)] px-3 py-2 text-left hover:bg-[var(--bg-surface-hover)] flex items-center justify-between gap-2 transition-colors disabled:cursor-default"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                    {node.label}
                  </p>
                  <p className="text-[10px] font-mono text-[var(--text-tertiary)] truncate tabular-nums">
                    {renderKindLabel(node.kind)} · {node.sublabel}
                  </p>
                </div>
                {isAlert && (
                  <span className="font-mono text-[10px] text-[var(--accent-primary)] shrink-0">
                    {node.state === 'delayed' ? 'Delayed' : 'Critical'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Desktop Live Inspection Readout Footer */}
      <div className="hidden md:flex px-5 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] items-center justify-between gap-3 text-[11px] min-h-[38px]">
        {hoveredNode ? (
          <>
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`font-mono font-semibold shrink-0 ${
                  hoveredNode.state === 'delayed' || hoveredNode.state === 'critical'
                    ? 'text-[var(--accent-primary)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {renderKindLabel(hoveredNode.kind)}
              </span>
              <span className="text-[var(--text-tertiary)]">·</span>
              <span className="font-medium text-[var(--text-primary)] truncate">
                {hoveredNode.label}
              </span>
            </div>
            <span className="font-mono text-[var(--text-secondary)] shrink-0 tabular-nums">
              {hoveredNode.sublabel}
            </span>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2.5">
              <span className="text-[var(--text-secondary)]">
                {positioned.length}{' '}
                {lang === 'id' ? 'simpul aktif di orbit' : 'live satellites in orbit'}
              </span>
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllDesktopList((v) => !v)}
                  className="font-mono text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                >
                  {showAllDesktopList
                    ? lang === 'id'
                      ? 'Sembunyikan daftar'
                      : 'Hide full list'
                    : `+${hiddenCount} ${lang === 'id' ? 'lainnya' : 'more'}`}
                </button>
              )}
            </div>
            <span className="font-mono text-[var(--text-tertiary)] tabular-nums">
              {flaggedCount} {lang === 'id' ? 'perlu perhatian' : 'flagged vermilion'}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
