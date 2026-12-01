import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface MobileGenieSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  maxHeightClass?: string;
  children: React.ReactNode;
}

const DISMISS_DISTANCE_PX = 88;
const DISMISS_VELOCITY_PX_PER_MS = 0.45;

/**
 * DieCut.Room MobileGenieSheet:
 * Floating centered card geometry on mobile portrait with:
 * - 36px x 4px centered grabber inside a 22px touch drag bar
 * - 1:1 downward pull tracking
 * - Soft upward rubber-band resistance: -Math.pow(|delta|, 0.72) * 1.4
 * - Live velocity & distance dismiss detection (88px or 0.45 px/ms)
 * - Dynamic scale interpolation (1 -> 0.96) and backdrop opacity fade during drag
 * - 360ms spring snap-back if released below dismiss threshold
 */
export const MobileGenieSheet: React.FC<MobileGenieSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerRight,
  footer,
  maxHeightClass = 'max-h-[86dvh]',
  children,
}) => {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragMetaRef = useRef<{
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const now = performance.now();
    dragMetaRef.current = {
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: now,
      velocityY: 0,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const meta = dragMetaRef.current;
    if (!meta) return;

    const now = performance.now();
    const dt = Math.max(1, now - meta.lastTime);
    meta.velocityY = (e.clientY - meta.lastY) / dt;
    meta.lastY = e.clientY;
    meta.lastTime = now;

    const rawDelta = e.clientY - meta.startY;
    if (rawDelta >= 0) {
      // 1:1 downward pull tracking
      setDragY(rawDelta);
    } else {
      // Soft upward rubber-band resistance
      const resisted = -Math.pow(Math.abs(rawDelta), 0.72) * 1.4;
      setDragY(resisted);
    }
  };

  const handlePointerUp = () => {
    const meta = dragMetaRef.current;
    if (!meta) return;

    const shouldDismiss =
      dragY > DISMISS_DISTANCE_PX ||
      (dragY > 24 && meta.velocityY > DISMISS_VELOCITY_PX_PER_MS);

    dragMetaRef.current = null;
    setIsDragging(false);

    if (shouldDismiss) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  const positivePull = Math.max(0, dragY);
  const progress = Math.min(1, positivePull / 260);
  const dynamicScale = 1 - progress * 0.04;
  const backdropOpacity = Math.max(0.12, 0.45 * (1 - progress * 0.75));

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end items-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      style={{
        backgroundColor: `rgba(18, 20, 24, ${backdropOpacity.toFixed(3)})`,
        backdropFilter: 'blur(3px)',
        transition: isDragging ? 'none' : 'background-color 220ms ease',
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Sheet'}
    >
      <div
        className={`w-full max-w-[480px] ${maxHeightClass} bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-[18px] border border-[var(--border-subtle)] flex flex-col overflow-hidden animate-genie-in`}
        style={{
          boxShadow: 'var(--shadow-modal)',
          transform:
            dragY !== 0
              ? `translate3d(0, ${dragY}px, 0) scale(${dynamicScale.toFixed(4)})`
              : undefined,
          transition: isDragging
            ? 'none'
            : 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: isDragging ? 'transform' : undefined,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 22px Touch Drag Grabber Zone */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="h-[22px] flex items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
          aria-label="Drag down to close"
        >
          <div className="w-9 h-1 rounded-full bg-[var(--ink-6)]" />
        </div>

        {(title || headerRight) && (
          <div className="px-4 pb-3 pt-0.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              {title && (
                <h3 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-[11px] font-mono text-[var(--text-tertiary)] truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {headerRight}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sheet"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)] tactile-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">{children}</div>

        {footer && (
          <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--ink-1-soft)] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
