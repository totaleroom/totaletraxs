import React, { useEffect, useRef, useState } from 'react';
import { motion, useSpring, useTransform } from 'motion/react';
import { DitherSurface } from './DitherSurface';
import { Project, ProjectHealthMetrics } from '../../types/project';
import { formatShortDate } from '../../lib/scheduler';

/* ============================================================================
 * 1. KineticNumber — ObsidianUI-inspired smooth rolling numeric odometer
 * ============================================================================ */
interface KineticNumberProps {
  value: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}

export const KineticNumber: React.FC<KineticNumberProps> = ({
  value,
  suffix = '',
  prefix = '',
  className = '',
}) => {
  const spring = useSpring(value, {
    stiffness: 180,
    damping: 26,
    mass: 0.7,
  });
  const rounded = useTransform(spring, (latest) => Math.round(latest));
  const [displayValue, setDisplayValue] = useState<number>(Math.round(value));

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  useEffect(() => {
    const unsubscribe = rounded.on('change', (v) => setDisplayValue(v));
    return unsubscribe;
  }, [rounded]);

  return (
    <span className={`tabular-nums inline-flex items-baseline ${className}`}>
      {prefix}
      <motion.span
        key={displayValue}
        initial={{ y: 3, opacity: 0.72 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
        className="inline-block"
      >
        {displayValue}
      </motion.span>
      {suffix}
    </span>
  );
};

/* ============================================================================
 * 2. StippleEmptyState — Full-Height Editorial Print Empty Canvas with
 *    Organic Liquid-Ink Stipple Calligraphy (/assets/aistudio/image_1e837b60.png)
 * ============================================================================ */
interface StippleEmptyStateProps {
  eyebrow?: string;
  title: string;
  description: string;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  compact?: boolean;
  className?: string;
}

export const StippleEmptyState: React.FC<StippleEmptyStateProps> = ({
  eyebrow,
  title,
  description,
  primaryActionLabel,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
  compact = false,
  className = '',
}) => {
  return (
    <div
      className={`relative overflow-hidden flex flex-col items-center justify-center text-center px-6 ${
        compact ? 'py-10 min-h-[260px]' : 'flex-1 min-h-[380px] py-14'
      } ${className}`}
    >
      {/* Whisper-soft monochrome dither horizon */}
      <div className="absolute inset-0 opacity-35 dark:opacity-25 pointer-events-none">
        <DitherSurface preset="monochrome-paper" seed={29} animated={false} pixelScale={4} />
      </div>

      {/* Subtle architectural registration hairlines */}
      <div
        className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-[var(--border-subtle)] opacity-50 pointer-events-none"
        aria-hidden="true"
      />
      <div
        className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-[var(--border-subtle)] opacity-35 pointer-events-none"
        aria-hidden="true"
      />

      <div className="relative z-10 max-w-md mx-auto flex flex-col items-center">
        {/* User's organic stipple liquid-ink calligraphy artwork screen-printed on canvas */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
          className={`${compact ? 'w-44 h-20 mb-4' : 'w-64 sm:w-80 h-28 sm:h-36 mb-6'} flex items-center justify-center select-none`}
        >
          <img
            src="/assets/aistudio/image_1e837b60.png"
            alt="Organic stipple ink flourish"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain stipple-ink-art"
          />
        </motion.div>

        {eyebrow && (
          <p className="text-[11px] font-mono text-[var(--accent-primary)] tracking-wide mb-1.5">
            {eyebrow}
          </p>
        )}

        <h3 className="font-editorial text-xl sm:text-2xl font-medium tracking-tight text-[var(--text-primary)] leading-snug">
          {title}
        </h3>

        <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-2 leading-relaxed max-w-sm">
          {description}
        </p>

        {(primaryActionLabel || secondaryActionLabel) && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {primaryActionLabel && onPrimaryAction && (
              <button
                type="button"
                onClick={onPrimaryAction}
                className="tactile-btn-primary px-4 py-2 text-xs font-semibold whitespace-nowrap"
              >
                {primaryActionLabel}
              </button>
            )}
            {secondaryActionLabel && onSecondaryAction && (
              <button
                type="button"
                onClick={onSecondaryAction}
                className="tactile-btn-secondary px-4 py-2 text-xs font-medium whitespace-nowrap"
              >
                {secondaryActionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. HoverProjectPreview — ObsidianUI-inspired floating editorial hover card
 * ============================================================================ */
interface HoverProjectPreviewProps {
  project: Project;
  health?: ProjectHealthMetrics;
  children: React.ReactNode;
}

export const HoverProjectPreview: React.FC<HoverProjectPreviewProps> = ({
  project,
  health,
  children,
}) => {
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const timerRef = useRef<number | null>(null);

  const seed = project.id
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 17);

  const handleEnter = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const cardW = 280;
      const cardH = 196;
      let left = rect.right + 14;
      if (left + cardW > window.innerWidth - 16) {
        left = Math.max(16, rect.left - cardW - 14);
      }
      let top = rect.top - 12;
      if (top + cardH > window.innerHeight - 16) {
        top = Math.max(16, window.innerHeight - cardH - 16);
      }
      setPos({ top, left });
      setOpen(true);
    }, 180);
  };

  const handleLeave = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setOpen(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const progress = health?.completionPercent ?? project.manualProgress ?? 0;

  return (
    <div
      ref={triggerRef}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className="relative"
    >
      {children}
      {open && pos && (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.97 }}
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-[90] w-[280px] tactile-menu overflow-hidden pointer-events-none"
        >
          <div className="relative h-20 w-full overflow-hidden border-b border-[var(--border-subtle)]">
            <DitherSurface preset="cover-print" seed={seed} animated={false} pixelScale={3} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
            <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between gap-2 text-white">
              <span className="font-editorial text-sm font-medium leading-tight truncate">
                {project.name}
              </span>
              <span className="font-mono text-[11px] font-semibold tabular-nums shrink-0">
                {progress}%
              </span>
            </div>
          </div>
          <div className="p-3 space-y-2 text-xs">
            <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
              {project.description || 'Active studio schedule with full Gantt & WBS tracking.'}
            </p>
            <div className="h-1 w-full bg-[var(--ink-3)] overflow-hidden rounded-full">
              <div
                className="h-full bg-[var(--accent-primary)] transition-all"
                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)] font-mono tabular-nums pt-0.5">
              <span>{project.ownerName}</span>
              <span>Due {formatShortDate(health?.computedEndDate || project.targetEndDate)}</span>
            </div>
            {health && (health.delayedTasks > 0 || health.criticalTasks > 0) && (
              <div className="flex items-center gap-2 text-[11px] pt-1 border-t border-[var(--border-subtle)]">
                {health.criticalTasks > 0 && (
                  <span className="text-[var(--text-primary)] font-mono tabular-nums">
                    {health.criticalTasks} critical
                  </span>
                )}
                {health.criticalTasks > 0 && health.delayedTasks > 0 && (
                  <span className="text-[var(--text-tertiary)]">·</span>
                )}
                {health.delayedTasks > 0 && (
                  <span className="text-[var(--accent-primary)] font-mono font-medium tabular-nums">
                    {health.delayedTasks} delayed
                  </span>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
};
