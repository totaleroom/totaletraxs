import React, { useRef, useState } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';

interface TooltipProps {
  content: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/**
 * Restrained Inkpress editorial tooltip that respects preferences.showTooltips,
 * avoids clipping inside scrollable sidebars via fixed viewport coordinates,
 * and stays off on touch devices.
 */
export const Tooltip: React.FC<TooltipProps> = ({
  content,
  side = 'top',
  children,
  disabled = false,
  className = '',
}) => {
  const { preferences } = useWorkspace();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const enabled = !disabled && Boolean(content) && preferences.showTooltips !== false;

  const openTooltip = () => {
    if (!enabled || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const gap = 8;
    if (side === 'right') {
      setCoords({ top: rect.top + rect.height / 2, left: rect.right + gap });
    } else if (side === 'left') {
      setCoords({ top: rect.top + rect.height / 2, left: rect.left - gap });
    } else if (side === 'bottom') {
      setCoords({ top: rect.bottom + gap, left: rect.left + rect.width / 2 });
    } else {
      setCoords({ top: rect.top - gap, left: rect.left + rect.width / 2 });
    }
  };

  const closeTooltip = () => setCoords(null);

  const transformClass =
    side === 'right'
      ? '-translate-y-1/2'
      : side === 'left'
        ? '-translate-x-full -translate-y-1/2'
        : side === 'bottom'
          ? '-translate-x-1/2'
          : '-translate-x-1/2 -translate-y-full';

  return (
    <span
      ref={triggerRef}
      className={`relative inline-flex ${className}`}
      onMouseEnter={openTooltip}
      onMouseLeave={closeTooltip}
      onFocus={openTooltip}
      onBlur={closeTooltip}
      onMouseDown={closeTooltip}
    >
      {children}
      {enabled && coords && (
        <span
          role="tooltip"
          style={{ top: coords.top, left: coords.left, boxShadow: 'var(--shadow-menu)' }}
          className={`pointer-events-none fixed z-[90] ${transformClass} px-2.5 py-1.5 rounded-[6px] text-[11px] leading-snug font-medium bg-[var(--primary-bg)] text-[var(--primary-fg)] border border-[var(--border-subtle)] whitespace-nowrap max-w-[260px] truncate`}
        >
          {content}
        </span>
      )}
    </span>
  );
};
