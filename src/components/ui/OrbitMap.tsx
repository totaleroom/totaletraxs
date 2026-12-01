import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Diamond, FolderKanban, User2 } from 'lucide-react';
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

/**
 * Radial Project & Resource Orbit Map (inspired by AffectUI Tool Access Map).
 * Displays a central studio/project core encircled by live satellite nodes
 * with animated orbital signal lines, hover path isolation, and direct drilldown.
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

  const nodes = useMemo<OrbitNode[]>(() => {
    if (mode === 'portfolio') {
      const list: OrbitNode[] = [];
      const activeProjects = projects.filter((p) => p.status !== 'archived').slice(0, 6);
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

      // Outer ring: Milestones & Resource Leads
      const milestones = tasks
        .filter((t) => t.isMilestone && t.status !== 'archived' && t.status !== 'completed')
        .slice(0, 4);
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
        .slice(0, 4)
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
    const prioritized = [...open]
      .sort((a, b) => {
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
      .slice(0, 6);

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
      return nodes.filter((n) => n.state === 'delayed' || n.state === 'critical' || n.kind === 'milestone');
    }
    if (filter === 'resources') {
      return nodes.filter((n) => n.kind === 'resource' || n.kind === 'project');
    }
    return nodes;
  }, [nodes, filter]);

  const innerNodes = filteredNodes.filter((n) => n.ring === 'inner');
  const outerNodes = filteredNodes.filter((n) => n.ring === 'outer');

  // Compute deterministic coordinates inside 520×340 viewBox
  const CX = 260;
  const CY = 170;
  const RX_INNER = 114;
  const RY_INNER = 82;
  const RX_OUTER = 204;
  const RY_OUTER = 132;

  const positioned = useMemo(() => {
    const items: Array<OrbitNode & { x: number; y: number }> = [];
    innerNodes.forEach((node, idx) => {
      const angle = (idx / Math.max(1, innerNodes.length)) * Math.PI * 2 - Math.PI / 2;
      items.push({
        ...node,
        x: CX + Math.cos(angle) * RX_INNER,
        y: CY + Math.sin(angle) * RY_INNER,
      });
    });
    outerNodes.forEach((node, idx) => {
      const angle = (idx / Math.max(1, outerNodes.length)) * Math.PI * 2 - Math.PI / 3;
      items.push({
        ...node,
        x: CX + Math.cos(angle) * RX_OUTER,
        y: CY + Math.sin(angle) * RY_OUTER,
      });
    });
    return items;
  }, [innerNodes, outerNodes]);

  const hoveredNode = positioned.find((n) => n.id === hoveredId) || null;

  const handleNodeClick = (node: OrbitNode) => {
    if (node.project && onOpenProject) {
      onOpenProject(node.project.id);
    } else if (node.task && onSelectTask) {
      onSelectTask(node.task);
    }
  };

  const renderIcon = (node: OrbitNode) => {
    if (node.kind === 'project') return <FolderKanban className="w-3 h-3 shrink-0" />;
    if (node.kind === 'milestone') return <Diamond className="w-3 h-3 shrink-0" />;
    if (node.kind === 'resource') return <User2 className="w-3 h-3 shrink-0" />;
    if (node.state === 'delayed') return <AlertTriangle className="w-3 h-3 shrink-0" />;
    if (node.state === 'completed') return <CheckCircle2 className="w-3 h-3 shrink-0" />;
    return <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />;
  };

  return (
    <div className="tactile-card overflow-hidden flex flex-col">
      {/* Header Strip */}
      <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold text-[var(--text-primary)] tracking-tight">
            {mode === 'portfolio'
              ? lang === 'id'
                ? 'Peta Orbit Studio & Proyek'
                : 'Studio Project & Resource Orbit'
              : lang === 'id'
              ? 'Peta Orbit Jalur Kritis & Tim'
              : 'Project Critical & Resource Orbit'}
          </h2>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {lang === 'id'
              ? 'Arahkan kursor untuk sorot jalur · klik simpul untuk membuka langsung'
              : 'Hover a satellite to trace its orbit · click any node to inspect'}
          </p>
        </div>

        <div className="flex items-center rounded-[7px] bg-[var(--ink-4)]/70 p-[2px] border border-[var(--border-subtle)]">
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

      {/* Interactive Radial Canvas */}
      <div className="relative w-full h-[300px] sm:h-[340px] bg-[var(--bg-surface)] overflow-hidden select-none">
        {/* Subtle editorial crosshairs */}
        <svg
          viewBox="0 0 520 340"
          preserveAspectRatio="xMidYMid meet"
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
          <line x1={0} y1={CY} x2={520} y2={CY} stroke="var(--border-subtle)" strokeOpacity={0.45} />
          <line x1={CX} y1={0} x2={CX} y2={340} stroke="var(--border-subtle)" strokeOpacity={0.45} />

          {/* Connectors from Center Core to Every Satellite */}
          {positioned.map((node) => {
            const isHighlighted = hoveredId === null || hoveredId === node.id;
            const isAlert = node.state === 'delayed' || node.state === 'critical';
            const strokeColor = isAlert ? 'var(--accent-primary)' : 'var(--border-strong)';
            const ctrlX = (CX + node.x) / 2 + (node.y - CY) * 0.14;
            const ctrlY = (CY + node.y) / 2 - (node.x - CX) * 0.08;
            return (
              <g key={`link_${node.id}`} opacity={isHighlighted ? 1 : 0.18}>
                <path
                  d={`M ${CX} ${CY} Q ${ctrlX} ${ctrlY} ${node.x} ${node.y}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={hoveredId === node.id ? 1.8 : 1}
                  strokeOpacity={hoveredId === node.id ? 0.95 : 0.45}
                />
                {(node.state === 'active' || isAlert) && (
                  <path
                    d={`M ${CX} ${CY} Q ${ctrlX} ${ctrlY} ${node.x} ${node.y}`}
                    fill="none"
                    stroke={isAlert ? 'var(--accent-primary)' : 'var(--text-primary)'}
                    strokeWidth={1.3}
                    strokeOpacity={0.65}
                    className="animate-orbit-signal"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Central Studio / Project Core */}
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-[104px] h-[104px] rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-[var(--shadow-card)] flex flex-col items-center justify-center text-center px-2"
        >
          <span className="font-mono text-[10px] text-[var(--accent-primary)] font-semibold uppercase tracking-wider truncate max-w-[84px]">
            {centerTitle}
          </span>
          <span className="font-editorial text-2xl font-medium text-[var(--text-primary)] leading-none mt-1 tabular-nums">
            {centerMetric}
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)] mt-1 truncate max-w-[86px]">
            {centerSublabel}
          </span>
        </div>

        {/* Interactive Orbiting Satellite Nodes */}
        {positioned.map((node, idx) => {
          const leftPct = (node.x / 520) * 100;
          const topPct = (node.y / 340) * 100;
          const isAlert = node.state === 'delayed' || node.state === 'critical';
          const isDimmed = hoveredId !== null && hoveredId !== node.id;
          const clickable = Boolean(node.project || node.task);

          return (
            <motion.button
              key={node.id}
              type="button"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: isDimmed ? 0.35 : 1, scale: hoveredId === node.id ? 1.04 : 1 }}
              transition={{ duration: 0.18, delay: Math.min(idx * 0.025, 0.2) }}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(node.id)}
              onBlur={() => setHoveredId(null)}
              onClick={() => handleNodeClick(node)}
              disabled={!clickable}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 max-w-[148px] px-2.5 py-1.5 rounded-[7px] text-left border transition-colors ${
                isAlert
                  ? 'bg-[var(--bg-surface)] border-[var(--accent-6)] text-[var(--text-primary)] shadow-[var(--shadow-button)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] shadow-[var(--shadow-button)]'
              } ${clickable ? 'hover:border-[var(--border-strong)] cursor-pointer' : 'cursor-default'}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={isAlert ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}>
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
          <div className="absolute inset-x-0 bottom-4 text-center text-xs text-[var(--text-tertiary)]">
            {lang === 'id'
              ? 'Tidak ada simpul untuk filter ini.'
              : 'No satellites match this orbit filter.'}
          </div>
        )}
      </div>

      {/* Live Inspection Readout Footer */}
      <div className="px-4 sm:px-5 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-3 text-[11px] min-h-[38px]">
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
                {hoveredNode.kind === 'project'
                  ? 'PROJECT'
                  : hoveredNode.kind === 'milestone'
                  ? 'MILESTONE'
                  : hoveredNode.kind === 'resource'
                  ? 'PERSON'
                  : 'WORK ITEM'}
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
            <span className="text-[var(--text-secondary)]">
              {positioned.length}{' '}
              {lang === 'id' ? 'simpul aktif di orbit' : 'live satellites in orbit'}
            </span>
            <span className="font-mono text-[var(--text-tertiary)] tabular-nums">
              {nodes.filter((n) => n.state === 'delayed' || n.state === 'critical').length}{' '}
              {lang === 'id' ? 'perlu perhatian' : 'flagged vermilion'}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
