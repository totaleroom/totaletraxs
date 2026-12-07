import React, { useState } from 'react';
import { Download, WifiOff, AlertTriangle, RotateCcw } from 'lucide-react';
import { PriorityLevel, ProjectStatus, TaskStatus } from '../../types/project';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWAInstall';

/**
 * Crisp Plane-calibrated progress indicator with hairline track and tabular percent.
 */
export const AsciiProgress: React.FC<{
  percent: number;
  slots?: number;
  showBar?: boolean;
  accent?: boolean;
  compact?: boolean;
}> = ({ percent, slots = 10, showBar = true, accent = false, compact = false }) => {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const filled = Math.round((clamped / 100) * slots);
  const asciiGlyphs = '▪'.repeat(filled) + '▫'.repeat(Math.max(0, slots - filled));

  return (
    <div className={`inline-flex items-center gap-2 ${compact ? 'text-xs' : 'text-[13px]'}`}>
      <span
        className={`font-mono tracking-[0.04em] select-none hidden xl:inline ${
          accent ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
        }`}
        aria-hidden="true"
      >
        {asciiGlyphs}
      </span>
      {showBar && (
        <div className="w-14 h-1.5 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
          <div
            className={`h-full rounded-full transition-transform duration-200 origin-left ${
              accent ? 'bg-[var(--accent-primary)]' : 'bg-emerald-600 dark:bg-emerald-500'
            }`}
            style={{ transform: `scaleX(${clamped / 100})` }}
          />
        </div>
      )}
      <span className="font-mono tabular-nums text-[var(--text-primary)] font-medium min-w-[3ch] text-right">
        {clamped}%
      </span>
    </div>
  );
};

/**
 * Geometry-matched loading skeleton for lazy-loaded Plane views & tables.
 */
export const AsciiSkeleton: React.FC<{ rows?: number; title?: string }> = ({
  rows = 6,
  title = 'Loading workspace',
}) => {
  return (
    <div className="tactile-card p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-4 h-4 rounded-full ascii-skeleton-bar" />
          <span className="text-xs font-medium text-[var(--text-secondary)]">{title}</span>
        </div>
        <div className="h-3 w-24 ascii-skeleton-bar" />
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="grid grid-cols-12 items-center gap-3 py-2 border-b border-[var(--border-subtle)]/60 last:border-b-0"
          >
            <div className="col-span-1 h-3 ascii-skeleton-bar" />
            <div className="col-span-5 h-3.5 ascii-skeleton-bar" />
            <div className="col-span-2 h-3 ascii-skeleton-bar" />
            <div className="col-span-2 h-3 ascii-skeleton-bar" />
            <div className="col-span-2 h-3 ascii-skeleton-bar" />
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Calm Precision Tactile empty state with single solid ink primary CTA.
 */
export const HalftoneEmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
}> = ({ title, description, actionLabel, onAction, secondaryLabel, onSecondaryAction }) => (
  <div className="relative tactile-card overflow-hidden">
    <div
      className="h-12 halftone-fade border-b border-[var(--border-subtle)]/60"
      aria-hidden="true"
    />
    <div className="px-6 py-10 max-w-lg mx-auto text-center">
      <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1.5 text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
        {description}
      </p>
      {(actionLabel || secondaryLabel) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="h-[34px] px-4 text-xs font-semibold tactile-btn-primary whitespace-nowrap"
            >
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="h-[34px] px-4 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  </div>
);

/**
 * Plane-style semantic state ring SVG + clean unboxed label (accessible, never color-only).
 */
export const StateIcon: React.FC<{ status: TaskStatus | ProjectStatus; className?: string }> = ({
  status,
  className = 'w-3.5 h-3.5 shrink-0',
}) => {
  switch (status) {
    case 'completed':
      return (
        <svg
          viewBox="0 0 16 16"
          className={`${className} text-emerald-600 dark:text-emerald-400`}
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6.5" fill="currentColor" />
          <path
            d="M5.2 8.2L7.1 10.1L11 6.2"
            stroke="white"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'in_progress':
    case 'active':
      return (
        <svg
          viewBox="0 0 16 16"
          className={`${className} text-amber-500 dark:text-amber-400`}
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8 2A6 6 0 0 1 14 8H8V2Z" fill="currentColor" />
        </svg>
      );
    case 'in_review':
      return (
        <svg
          viewBox="0 0 16 16"
          className={`${className} text-[var(--accent-primary)]`}
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8 2A6 6 0 1 1 2 8H8V2Z" fill="currentColor" />
        </svg>
      );
    case 'blocked':
    case 'at_risk':
      return (
        <svg
          viewBox="0 0 16 16"
          className={`${className} text-[var(--red-9)]`}
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M5.8 5.8L10.2 10.2M10.2 5.8L5.8 10.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'on_hold':
    case 'archived':
      return (
        <svg
          viewBox="0 0 16 16"
          className={`${className} text-[var(--text-tertiary)]`}
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="2.5 2"
          />
        </svg>
      );
    default:
      return (
        <svg
          viewBox="0 0 16 16"
          className={`${className} text-[var(--text-tertiary)]`}
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
  }
};

export const StatusText: React.FC<{ status: TaskStatus | ProjectStatus }> = ({ status }) => {
  const map: Record<string, { label: string; tone: string }> = {
    not_started: { label: 'Not started', tone: 'text-[var(--text-secondary)]' },
    planning: { label: 'Planning', tone: 'text-[var(--text-secondary)]' },
    in_progress: { label: 'In progress', tone: 'text-[var(--amber-11)]' },
    active: { label: 'Active', tone: 'text-[var(--accent-11)]' },
    in_review: { label: 'In review', tone: 'text-[var(--accent-11)]' },
    blocked: { label: 'Blocked', tone: 'text-[var(--red-11)]' },
    at_risk: { label: 'At risk', tone: 'text-[var(--amber-11)]' },
    on_hold: { label: 'On hold', tone: 'text-[var(--text-secondary)]' },
    completed: { label: 'Completed', tone: 'text-[var(--green-11)]' },
    archived: { label: 'Archived', tone: 'text-[var(--text-tertiary)]' },
  };
  const info = map[status] || { label: status, tone: 'text-[var(--text-secondary)]' };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${info.tone}`}
    >
      <StateIcon status={status} />
      <span>{info.label}</span>
    </span>
  );
};

/**
 * Plane-style priority signal bars + clean text label.
 */
export const PriorityText: React.FC<{ priority: PriorityLevel; showLabel?: boolean }> = ({
  priority,
  showLabel = true,
}) => {
  const map: Record<PriorityLevel, { label: string; bars: number; tone: string }> = {
    low: { label: 'Low', bars: 1, tone: 'text-emerald-600 dark:text-emerald-400' },
    medium: { label: 'Medium', bars: 2, tone: 'text-amber-600 dark:text-amber-400' },
    high: { label: 'High', bars: 3, tone: 'text-orange-600 dark:text-orange-400' },
    critical: { label: 'Urgent', bars: 4, tone: 'text-red-600 dark:text-red-400 font-semibold' },
  };
  const info = map[priority] || map.medium;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap ${info.tone}`}>
      <svg viewBox="0 0 14 12" className="w-3 h-3 shrink-0" aria-hidden="true">
        <rect
          x="1"
          y="8"
          width="2.2"
          height="3"
          rx="0.6"
          fill="currentColor"
          opacity={info.bars >= 1 ? 1 : 0.25}
        />
        <rect
          x="4.6"
          y="5.5"
          width="2.2"
          height="5.5"
          rx="0.6"
          fill="currentColor"
          opacity={info.bars >= 2 ? 1 : 0.25}
        />
        <rect
          x="8.2"
          y="3"
          width="2.2"
          height="8"
          rx="0.6"
          fill="currentColor"
          opacity={info.bars >= 3 ? 1 : 0.25}
        />
        <rect
          x="11.4"
          y="1"
          width="2.2"
          height="10"
          rx="0.6"
          fill="currentColor"
          opacity={info.bars >= 4 ? 1 : 0.2}
        />
      </svg>
      {showLabel && <span>{info.label}</span>}
    </span>
  );
};

/**
 * In-app PWA Install Prompt button (Chromium/Android native prompt + iOS Safari guided sheet).
 */
export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return compact ? null : (
      <span className="text-xs text-[var(--text-secondary)]">
        Installed as standalone application
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center justify-center gap-2 h-[34px] px-3.5 text-xs font-semibold tactile-btn-primary whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install Totale Traxs</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center justify-center gap-2 h-[34px] px-3 text-xs font-medium tactile-btn-secondary whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install on iOS</span>
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
            <div className="w-full max-w-sm tactile-modal p-6 animate-plane-modal">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                Install on iPhone or iPad
              </h3>
              <ol className="mt-3 space-y-2 text-[13px] text-[var(--text-secondary)] list-decimal list-inside">
                <li>Tap the Share icon in the Safari toolbar.</li>
                <li>Scroll down and choose Add to Home Screen.</li>
                <li>Tap Add to launch Totale Traxs in standalone mode.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full h-[36px] text-xs font-semibold tactile-btn-primary"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return compact ? null : (
    <span className="text-xs text-[var(--text-secondary)]">
      Use your browser menu to install Totale Traxs as a desktop or mobile app.
    </span>
  );
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="bg-amber-600 text-white px-4 py-1.5 text-xs flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5" />
      <span>
        Offline mode active — working from cached workspace data. Changes sync automatically when
        reconnected.
      </span>
    </div>
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      let parsedDetail = this.state.message;
      try {
        const obj = JSON.parse(this.state.message);
        if (obj.error) {
          parsedDetail = `${obj.operationType?.toUpperCase() || 'SYNC'} on ${obj.path || 'workspace'}: ${obj.error}`;
        }
      } catch {
        // plain text error
      }
      return (
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
          <div className="max-w-lg w-full tactile-modal p-8">
            <div className="flex items-center gap-2 text-[var(--red-11)] mb-3">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-xs font-mono font-medium uppercase tracking-wider">
                Workspace Recovery
              </span>
            </div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Totale Traxs encountered a synchronization error
            </h1>
            <p className="mt-2 text-[13px] text-[var(--text-secondary)] break-words">
              {parsedDetail}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="mt-6 inline-flex items-center gap-2 h-[36px] px-4 text-xs font-semibold tactile-btn-primary"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reload Workspace</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
