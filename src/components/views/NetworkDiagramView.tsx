import React, { useMemo, useState } from 'react';
import { Diamond, ZoomIn, ZoomOut } from 'lucide-react';
import { Project, ScheduledTaskAnalysis, Task } from '../../types/project';
import { formatShortDate } from '../../lib/scheduler';
import { HalftoneEmptyState } from '../ui/EditorialPrimitives';

interface NetworkDiagramViewProps {
  project: Project;
  tasks: Task[];
  analysisMap: Map<string, ScheduledTaskAnalysis>;
  onSelectTask: (task: Task) => void;
}

const NODE_WIDTH = 228;
const NODE_HEIGHT = 112;
const COL_GAP = 72;
const ROW_GAP = 28;
const PAD = 32;

export const NetworkDiagramView: React.FC<NetworkDiagramViewProps> = ({
  tasks,
  analysisMap,
  onSelectTask,
}) => {
  const [scale, setScale] = useState<number>(1);
  const [onlyCritical, setOnlyCritical] = useState(false);

  const visibleTasks = useMemo(() => {
    const active = tasks.filter((t) => {
      if (t.status === 'archived') return false;
      const a = analysisMap.get(t.id);
      // Network diagram focuses on executable leaf tasks & milestones (or standalone root tasks)
      if (a?.isSummary) return false;
      if (onlyCritical && !a?.isCritical) return false;
      return true;
    });
    return active;
  }, [tasks, analysisMap, onlyCritical]);

  // Compute topological column depth (longest dependency path from start)
  const layout = useMemo(() => {
    const visibleIds = new Set(visibleTasks.map((t) => t.id));
    const taskById = new Map(visibleTasks.map((t) => [t.id, t]));
    const depthCache = new Map<string, number>();
    const visiting = new Set<string>();

    const getDepth = (id: string): number => {
      if (depthCache.has(id)) return depthCache.get(id)!;
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const t = taskById.get(id);
      let d = 0;
      if (t) {
        for (const dep of t.dependencies) {
          if (visibleIds.has(dep.predecessorId)) {
            d = Math.max(d, getDepth(dep.predecessorId) + 1);
          }
        }
      }
      visiting.delete(id);
      depthCache.set(id, d);
      return d;
    };

    const columns = new Map<number, Task[]>();
    let maxCol = 0;
    for (const t of visibleTasks) {
      const col = getDepth(t.id);
      maxCol = Math.max(maxCol, col);
      const list = columns.get(col) || [];
      list.push(t);
      columns.set(col, list);
    }

    // Sort tasks inside each column by critical first, then earlyStartDay, then orderIndex
    for (const [, list] of columns) {
      list.sort((a, b) => {
        const aa = analysisMap.get(a.id);
        const ab = analysisMap.get(b.id);
        if (aa?.isCritical && !ab?.isCritical) return -1;
        if (!aa?.isCritical && ab?.isCritical) return 1;
        return (aa?.earlyStartDay ?? 0) - (ab?.earlyStartDay ?? 0) || a.orderIndex - b.orderIndex;
      });
    }

    const positions = new Map<string, { x: number; y: number; col: number; row: number }>();
    let maxRows = 1;
    for (let c = 0; c <= maxCol; c++) {
      const list = columns.get(c) || [];
      maxRows = Math.max(maxRows, list.length);
      list.forEach((t, rowIdx) => {
        positions.set(t.id, {
          x: PAD + c * (NODE_WIDTH + COL_GAP),
          y: PAD + rowIdx * (NODE_HEIGHT + ROW_GAP),
          col: c,
          row: rowIdx,
        });
      });
    }

    const width = Math.max(820, PAD * 2 + (maxCol + 1) * NODE_WIDTH + maxCol * COL_GAP);
    const height = Math.max(
      420,
      PAD * 2 + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP
    );

    return { positions, width, height };
  }, [visibleTasks, analysisMap]);

  if (visibleTasks.length === 0) {
    return (
      <HalftoneEmptyState
        title={onlyCritical ? 'No critical tasks in filter' : 'No executable activities to plot'}
        description="Add tasks and predecessor links in Task Sheet or Gantt view to generate the PERT network diagram."
      />
    );
  }

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-[var(--text-primary)]">Network / PERT Diagram</span>
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
            {visibleTasks.length} nodes · ES/EF/LS/LF in working days
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyCritical((v) => !v)}
            className={`px-2.5 py-1 border text-xs font-medium ${
              onlyCritical
                ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            Critical Path Only
          </button>

          <div className="flex items-center border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.65, Number((s - 0.15).toFixed(2))))}
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Zoom out network diagram"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] text-[var(--text-primary)] border-x border-[var(--border-subtle)]">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(1.3, Number((s + 0.15).toFixed(2))))}
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Zoom in network diagram"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable PERT Canvas */}
      <div className="overflow-auto max-h-[640px] bg-[var(--bg-surface-subtle)] halftone-subtle">
        <div
          style={{
            width: layout.width * scale,
            height: layout.height * scale,
            position: 'relative',
          }}
        >
          <div
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              position: 'relative',
            }}
          >
            {/* SVG Dependency Connectors */}
            <svg
              width={layout.width}
              height={layout.height}
              className="absolute inset-0 pointer-events-none"
            >
              <defs>
                <marker
                  id="net-arrow"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0,0 L7,3.5 L0,7 Z" fill="#9B9A94" />
                </marker>
                <marker
                  id="net-arrow-crit"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0,0 L7,3.5 L0,7 Z" fill="#1E3A5F" />
                </marker>
              </defs>

              {visibleTasks.map((task) => {
                const targetPos = layout.positions.get(task.id);
                if (!targetPos) return null;
                const targetAnalysis = analysisMap.get(task.id);

                return task.dependencies.map((dep) => {
                  const sourcePos = layout.positions.get(dep.predecessorId);
                  if (!sourcePos) return null;
                  const sourceAnalysis = analysisMap.get(dep.predecessorId);
                  const isCrit = Boolean(sourceAnalysis?.isCritical && targetAnalysis?.isCritical);

                  const x1 = sourcePos.x + NODE_WIDTH;
                  const y1 = sourcePos.y + NODE_HEIGHT / 2;
                  const x2 = targetPos.x;
                  const y2 = targetPos.y + NODE_HEIGHT / 2;
                  const midX = x1 + (x2 - x1) / 2;
                  const pathD = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2 - 2} ${y2}`;
                  const label = `${dep.type}${dep.lagDays ? (dep.lagDays > 0 ? `+${dep.lagDays}d` : `${dep.lagDays}d`) : ''}`;

                  return (
                    <g key={`${dep.predecessorId}_${task.id}_${dep.type}`}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isCrit ? '#1E3A5F' : '#B5B3AB'}
                        strokeWidth={isCrit ? 1.8 : 1.1}
                        strokeDasharray={dep.type === 'FS' ? undefined : '4 2'}
                        markerEnd={isCrit ? 'url(#net-arrow-crit)' : 'url(#net-arrow)'}
                      />
                      <text
                        x={midX}
                        y={(y1 + y2) / 2 - 4}
                        textAnchor="middle"
                        fontSize="10"
                        fontFamily="IBM Plex Mono, monospace"
                        fill={isCrit ? '#1E3A5F' : '#666560'}
                      >
                        {label}
                      </text>
                    </g>
                  );
                });
              })}
            </svg>

            {/* PERT Task Nodes */}
            {visibleTasks.map((task) => {
              const pos = layout.positions.get(task.id);
              if (!pos) return null;
              const a = analysisMap.get(task.id);
              const isCrit = Boolean(a?.isCritical);
              const isDelayed = Boolean(a?.isDelayed);

              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task)}
                  style={{
                    left: pos.x,
                    top: pos.y,
                    width: NODE_WIDTH,
                    height: NODE_HEIGHT,
                  }}
                  className={`absolute text-left bg-[var(--bg-surface)] border transition-shadow hover:shadow-md flex flex-col justify-between p-2.5 ${
                    isDelayed
                      ? 'border-red-500/40'
                      : isCrit
                        ? 'border-[var(--accent-primary)] bg-[#FAFBFD]'
                        : 'border-[#D5D3CB]'
                  }`}
                >
                  {/* Top Row: WBS + Duration + Milestone/Critical tag */}
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1">
                    <span className="font-mono text-[10px] text-[var(--text-secondary)] flex items-center gap-1">
                      {task.isMilestone && (
                        <Diamond className="w-3 h-3 text-[var(--accent-primary)] fill-[var(--accent-primary)]" />
                      )}
                      {task.wbsCode}
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        isDelayed
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : isCrit
                            ? 'text-[var(--accent-primary)] font-semibold'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {task.isMilestone ? '0d ◆' : `${task.durationDays}d`} · {task.progress}%
                    </span>
                  </div>

                  {/* Middle: Activity Name + Dates */}
                  <div className="my-1">
                    <p className="text-xs font-semibold text-[var(--text-primary)] line-clamp-1">
                      {task.name}
                    </p>
                    <p className="font-mono text-[10px] text-[var(--text-secondary)] mt-0.5">
                      {formatShortDate(task.startDate)} → {formatShortDate(task.endDate)}
                    </p>
                  </div>

                  {/* Bottom CPM Matrix: ES / EF / LS / LF / Slack */}
                  <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[var(--border-subtle)] font-mono text-[10px] tabular-nums">
                    <div>
                      <span className="text-[var(--text-tertiary)]">E:</span>{' '}
                      <span className="text-[var(--text-primary)]">
                        {a?.earlyStartDay ?? 0}–{a?.earlyFinishDay ?? 0}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-tertiary)]">L:</span>{' '}
                      <span className="text-[var(--text-primary)]">
                        {a?.lateStartDay ?? 0}–{a?.lateFinishDay ?? 0}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[var(--text-tertiary)]">Slk:</span>{' '}
                      <span
                        className={
                          isCrit
                            ? 'text-[var(--accent-primary)] font-semibold'
                            : 'text-[var(--text-primary)]'
                        }
                      >
                        {a?.floatDays ?? 0}d
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
