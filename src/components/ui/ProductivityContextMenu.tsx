import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Check } from 'lucide-react';
import type { TaskHighlightColor } from '../../types/project';
import { TASK_HIGHLIGHT_PRESETS } from '../../lib/taskHighlights';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface ProductivityContextMenuProps {
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  /** Optional inline row highlight swatch bar for task/item menus */
  highlightColor?: TaskHighlightColor;
  onSelectHighlight?: (color: TaskHighlightColor) => void;
  highlightLabel?: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

/**
 * Preserves native browser context menu (copy/paste/cut) when right-clicking directly inside text inputs.
 */
export function shouldIgnoreContextMenu(e: React.MouseEvent): boolean {
  const target = e.target as HTMLElement | null;
  if (!target) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    if (type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit') {
      return true;
    }
  }
  if (target.isContentEditable) return true;
  return false;
}

export const ProductivityContextMenu: React.FC<ProductivityContextMenuProps> = ({
  x,
  y,
  title,
  subtitle,
  highlightColor,
  onSelectHighlight,
  highlightLabel = 'Highlight',
  items,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const updatePosition = () => {
      const rect = el.getBoundingClientRect();
      const pad = 10;
      const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
      const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
      setPos({
        left: Math.min(Math.max(pad, x), maxLeft),
        top: Math.min(Math.max(pad, y), maxTop),
      });
    };
    updatePosition();
    const ro = new ResizeObserver(updatePosition);
    ro.observe(el);
    return () => ro.disconnect();
  }, [x, y]);

  useEffect(() => {
    const handlePointerDown = (ev: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    const handleDismiss = () => onClose();

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [onClose]);

  const activeHighlight: TaskHighlightColor = highlightColor || 'none';

  const content = (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[120] min-w-[228px] max-w-[272px] tactile-menu border border-[var(--border-strong)] rounded-[10px] py-1.5 shadow-2xl select-none animate-plane-modal"
    >
      {(title || subtitle) && (
        <div className="px-3 py-1.5 border-b border-[var(--border-subtle)] mb-1">
          {subtitle && (
            <p className="font-mono text-[10px] text-[var(--text-tertiary)] truncate tabular-nums">
              {subtitle}
            </p>
          )}
          {title && (
            <p className="text-xs font-semibold text-[var(--text-primary)] truncate">{title}</p>
          )}
        </div>
      )}

      {onSelectHighlight && (
        <div className="px-3 py-2 border-b border-[var(--border-subtle)] mb-1">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
              {highlightLabel}
            </span>
            {activeHighlight !== 'none' && (
              <button
                type="button"
                onClick={() => {
                  onSelectHighlight('none');
                  onClose();
                }}
                className="text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="No highlight"
              aria-label="No highlight"
              onClick={() => {
                onSelectHighlight('none');
                onClose();
              }}
              className={`w-6 h-6 rounded-[6px] border flex items-center justify-center transition-transform hover:scale-105 ${
                activeHighlight === 'none'
                  ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-tertiary)]'
              }`}
            >
              <Ban className="w-3 h-3" />
            </button>
            {TASK_HIGHLIGHT_PRESETS.map((preset) => {
              const isSelected = activeHighlight === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.labelEn}
                  aria-label={preset.labelEn}
                  onClick={() => {
                    onSelectHighlight(preset.id);
                    onClose();
                  }}
                  className={`w-6 h-6 rounded-[6px] border flex items-center justify-center transition-transform hover:scale-105 ${preset.swatchClass} ${
                    isSelected
                      ? 'ring-2 ring-[var(--accent-primary)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                      : ''
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3 text-neutral-900 dark:text-white" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="px-1 space-y-0.5 max-h-[65vh] overflow-y-auto">
        {items.map((item) => (
          <React.Fragment key={item.id}>
            {item.dividerBefore && (
              <div className="my-1 border-t border-[var(--border-subtle)]" role="separator" />
            )}
            <button
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect();
                onClose();
              }}
              className={`w-full px-2.5 py-1.5 rounded-[6px] text-left text-xs flex items-center justify-between gap-2.5 transition-colors disabled:opacity-40 disabled:pointer-events-none ${
                item.danger
                  ? 'text-[var(--red-11)] hover:bg-[var(--red-3)]'
                  : item.active
                    ? 'text-[var(--accent-primary)] font-semibold bg-[var(--accent-tint)]/60'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                {item.icon && (
                  <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center opacity-85">
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </span>
              {item.active ? (
                <Check className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
              ) : item.hint ? (
                <span className="font-mono text-[10px] text-[var(--text-tertiary)] shrink-0">
                  {item.hint}
                </span>
              ) : null}
            </button>
          </React.Fragment>
        ))}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
};
