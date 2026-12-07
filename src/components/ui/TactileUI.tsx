import React from 'react';
import { motion } from 'motion/react';

export type TactileButtonVariant =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'ghost'
  | 'icon'
  | 'destructive'
  | 'destructive-confirm';

export type TactileButtonSize = 'xs' | 'sm' | 'md' | 'lg';

interface TactileButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: TactileButtonVariant;
  size?: TactileButtonSize;
}

const SIZE_CLASSES: Record<TactileButtonSize, string> = {
  xs: 'h-[28px] px-2.5 text-[11px] gap-1',
  sm: 'h-[30px] px-3 text-xs gap-1.5',
  md: 'h-[34px] px-3.5 text-xs gap-1.5',
  lg: 'h-[38px] px-4 text-[13px] gap-2',
};

const ICON_SIZE_CLASSES: Record<TactileButtonSize, string> = {
  xs: 'w-[28px] h-[28px] p-0',
  sm: 'w-[30px] h-[30px] p-0',
  md: 'w-[34px] h-[34px] p-0',
  lg: 'w-[40px] h-[40px] p-0',
};

const VARIANT_CLASSES: Record<TactileButtonVariant, string> = {
  primary: 'tactile-btn-primary font-semibold',
  secondary: 'tactile-btn-secondary font-medium',
  accent:
    'tactile-press rounded-[6px] bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--accent-6)] font-medium hover:brightness-[0.98]',
  ghost:
    'tactile-press rounded-[6px] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)] font-medium',
  icon: 'tactile-press rounded-[6px] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)]',
  destructive: 'tactile-btn-secondary text-[var(--red-11)] hover:bg-[var(--red-3)] font-medium',
  'destructive-confirm':
    'tactile-press rounded-[6px] bg-[var(--red-9)] text-white font-semibold hover:opacity-95 shadow-xs',
};

export const TactileButton = React.forwardRef<HTMLButtonElement, TactileButtonProps>(
  ({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }, ref) => {
    const sizeCls = variant === 'icon' ? ICON_SIZE_CLASSES[size] : SIZE_CLASSES[size];
    return (
      <button
        ref={ref}
        type={type}
        className={`inline-flex items-center justify-center whitespace-nowrap select-none disabled:opacity-40 disabled:pointer-events-none ${sizeCls} ${VARIANT_CLASSES[variant]} ${className}`}
        {...props}
      />
    );
  }
);
TactileButton.displayName = 'TactileButton';

export interface TactileSegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
}

interface TactileSegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly TactileSegmentOption<T>[];
  layoutId: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
  iconOnly?: boolean;
}

/**
 * DieCut.Room spring-animated recessed segmented control.
 * Uses a sunken --ink-3 track with a raised physical indicator sliding via motion layoutId.
 */
export function TactileSegmented<T extends string>({
  value,
  onChange,
  options,
  layoutId,
  size = 'sm',
  fullWidth = false,
  className = '',
  iconOnly = false,
}: TactileSegmentedProps<T>) {
  const heightCls =
    size === 'xs'
      ? 'h-[26px] text-[11px]'
      : size === 'md'
        ? 'h-[32px] text-xs'
        : 'h-[28px] text-[11px]';

  return (
    <div
      role="tablist"
      className={`p-[3px] rounded-[7px] bg-[var(--ink-3)] border border-[var(--border-subtle)]/70 ${
        fullWidth ? 'grid w-full' : 'inline-flex items-center'
      } ${className}`}
      style={
        fullWidth ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined
      }
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={opt.ariaLabel || opt.label}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[5px] font-medium whitespace-nowrap transition-colors duration-150 ${heightCls} ${
              iconOnly ? 'px-2' : 'px-2.5'
            } ${
              active
                ? 'text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.8 }}
                className="absolute inset-0 -z-10 rounded-[5px] bg-[var(--bg-surface)]"
                style={{ boxShadow: 'var(--shadow-segmented-pill)' }}
              />
            )}
            {opt.icon && (
              <span className={active ? 'text-[var(--accent-primary)]' : 'opacity-80'}>
                {opt.icon}
              </span>
            )}
            {!iconOnly && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Shared class strings for sunken DieCut.Room input wells so form controls stay uniform
 * across both standalone TactileInputWell wrappers and raw inputs.
 */
export const TACTILE_WELL_INPUT = 'tactile-well w-full h-[34px] px-3 text-[var(--text-field)]';

export const TACTILE_WELL_COMPACT = 'tactile-well w-full h-[30px] px-2.5 text-xs';

export const TACTILE_WELL_TEXTAREA =
  'tactile-well w-full px-3 py-2 text-[var(--text-field)] leading-relaxed';

export const TactileInputWell = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { compact?: boolean }
>(({ compact = false, className = '', ...props }, ref) => (
  <input
    ref={ref}
    className={`${compact ? TACTILE_WELL_COMPACT : TACTILE_WELL_INPUT} ${className}`}
    {...props}
  />
));
TactileInputWell.displayName = 'TactileInputWell';

export const TactileTextareaWell = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className = '', ...props }, ref) => (
  <textarea ref={ref} className={`${TACTILE_WELL_TEXTAREA} ${className}`} {...props} />
));
TactileTextareaWell.displayName = 'TactileTextareaWell';

export const TactileSelectWell = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }
>(({ compact = false, className = '', ...props }, ref) => (
  <select
    ref={ref}
    className={`${compact ? TACTILE_WELL_COMPACT : TACTILE_WELL_INPUT} ${className}`}
    {...props}
  />
));
TactileSelectWell.displayName = 'TactileSelectWell';

export const TactileCard: React.FC<React.HTMLAttributes<HTMLDivElement> & { padded?: boolean }> = ({
  padded = false,
  className = '',
  children,
  ...props
}) => (
  <div className={`tactile-card ${padded ? 'p-5' : ''} ${className}`} {...props}>
    {children}
  </div>
);
