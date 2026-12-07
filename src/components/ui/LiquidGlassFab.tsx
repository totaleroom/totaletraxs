import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Diamond, FolderPlus, ListPlus, Plus, Upload, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { addDays, todayIsoDate } from '../../lib/scheduler';
import { TactileSegmented, TACTILE_WELL_COMPACT, TACTILE_WELL_INPUT } from './TactileUI';

type QuickMode = 'task' | 'milestone' | 'project';

interface LiquidGlassFabProps {
  activeProjectId: string | null;
  onOpenImport: () => void;
  onProjectCreated: (projectId: string) => void;
  hasMobileTimer?: boolean;
}

/**
 * Floating Liquid Glass (+) Action Button with iOS 26 matched-transition morphing
 * (.buttonStyle(.glass) + .matchedTransitionSource -> .navigationTransition).
 * Morphs seamlessly via Motion layoutId directly into a frosted Quick-Create Studio Popover.
 */
export const LiquidGlassFab: React.FC<LiquidGlassFabProps> = ({
  activeProjectId,
  onOpenImport,
  onProjectCreated,
  hasMobileTimer = false,
}) => {
  const { projects, tasks, preferences, createTask, createProject, pushToast } = useWorkspace();
  const lang = preferences.language || 'en';

  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<QuickMode>(activeProjectId ? 'task' : 'task');
  const [title, setTitle] = useState('');
  const [projectOverride, setProjectOverride] = useState<string>('');
  const [durationDays, setDurationDays] = useState<number>(3);
  const [startDate, setStartDate] = useState<string>(todayIsoDate());
  const [submitting, setSubmitting] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeProjects = projects.filter((p) => p.status !== 'archived');

  const effectiveProjectId =
    (projectOverride && activeProjects.some((p) => p.id === projectOverride)
      ? projectOverride
      : '') ||
    activeProjectId ||
    activeProjects[0]?.id ||
    '';

  useEffect(() => {
    if (!isOpen) return undefined;
    const isTouchOrMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
    if (isTouchOrMobile) return undefined;
    const t = window.setTimeout(() => inputRef.current?.focus(), 90);
    return () => window.clearTimeout(t);
  }, [isOpen]);

  const handleModeChange = (nextMode: QuickMode) => {
    setMode(nextMode);
    const isTouchOrMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
    if (!isTouchOrMobile) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  // Global keyboard shortcut: 'N' outside inputs opens quick-create, 'Escape' morphs back
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
        return;
      }
      if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !isOpen) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if ((e.target as HTMLElement | null)?.isContentEditable) return;
        e.preventDefault();
        setIsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = title.trim();
    if (!cleaned || submitting) return;
    setSubmitting(true);

    try {
      if (mode === 'project') {
        const targetEnd = addDays(startDate, 30);
        const created = await createProject({
          name: cleaned,
          description: '',
          workspaceName: 'Studio Operations',
          category: 'Studio Craft',
          status: 'active',
          priority: 'medium',
          ownerName: preferences.displayName || 'Studio Lead',
          teamMembers: [preferences.displayName || 'Studio Lead'],
          startDate,
          targetEndDate: targetEnd,
          baselineEndDate: targetEnd,
          coverUrl: '',
          progressRollupMode: preferences.progressRollupMode || 'weighted',
          manualProgress: 0,
          notes: '',
          attachments: [],
        });
        setTitle('');
        setIsOpen(false);
        onProjectCreated(created.id);
        pushToast(
          lang === 'id' ? 'Proyek dibuka' : 'Project drafted',
          `"${created.name}" ${lang === 'id' ? 'siap di meja kerja.' : 'is ready on the drafting table.'}`,
          'accent'
        );
        return;
      }

      const pid = effectiveProjectId;
      if (!pid) {
        pushToast(
          lang === 'id' ? 'Buat proyek terlebih dahulu' : 'Create a project first',
          lang === 'id'
            ? 'Pilih tab Proyek untuk membuka lembar kerja pertama.'
            : 'Switch to Project mode to draft your first studio sheet.',
          'warning'
        );
        setMode('project');
        return;
      }

      const isMilestone = mode === 'milestone';
      const dur = isMilestone ? 0 : Math.max(1, durationDays);
      const projTasks = tasks.filter((tk) => tk.projectId === pid && tk.status !== 'archived');

      await createTask(pid, {
        parentId: '',
        wbsCode: `${projTasks.length + 1}`,
        orderIndex: projTasks.length,
        level: 'activity',
        name: cleaned,
        description: '',
        startDate,
        endDate: isMilestone ? startDate : addDays(startDate, Math.max(0, dur - 1)),
        baselineStartDate: startDate,
        baselineEndDate: isMilestone ? startDate : addDays(startDate, Math.max(0, dur - 1)),
        durationDays: dur,
        assigneeName: preferences.displayName || 'Studio Lead',
        status: 'not_started',
        priority: isMilestone ? 'high' : 'medium',
        progress: 0,
        isMilestone,
        dependencies: [],
        estimatedHours: isMilestone ? 0 : dur * 4,
        actualHours: 0,
        checklist: [],
        comments: [],
        attachments: [],
      });

      setTitle('');
      setIsOpen(false);
      pushToast(
        isMilestone
          ? lang === 'id'
            ? 'Milestone ditambahkan'
            : 'Milestone pinned'
          : lang === 'id'
            ? 'Item kerja ditambahkan'
            : 'Added to sheet',
        `"${cleaned}"`,
        'accent'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const bottomOffsetClass = hasMobileTimer
    ? 'bottom-[120px] lg:bottom-6'
    : 'bottom-[74px] lg:bottom-6';

  return (
    <>
      {/* Soft backdrop scrim when expanded */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="liquid-glass-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-40 bg-black/20 dark:bg-black/45 backdrop-blur-[2px]"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Anchored Morphing Container */}
      <div className={`fixed right-4 sm:right-6 ${bottomOffsetClass} z-50 flex flex-col items-end`}>
        <AnimatePresence mode="popLayout" initial={false}>
          {!isOpen ? (
            <motion.button
              key="liquid-glass-trigger"
              layoutId="liquid-glass-quick-create"
              type="button"
              onClick={() => setIsOpen(true)}
              aria-label={lang === 'id' ? 'Buat cepat (tekan N)' : 'Quick create (press N)'}
              title={lang === 'id' ? 'Buat cepat (N)' : 'Quick capture (N)'}
              transition={{ type: 'spring', stiffness: 440, damping: 32, mass: 0.75 }}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.94 }}
              className="liquid-glass w-12 h-12 rounded-full flex items-center justify-center text-[var(--text-primary)] hover:text-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            >
              <motion.span
                layoutId="liquid-glass-plus-icon"
                className="flex items-center justify-center"
              >
                <Plus className="w-5 h-5 stroke-[2.2]" />
              </motion.span>
            </motion.button>
          ) : (
            <motion.div
              key="liquid-glass-popover"
              layoutId="liquid-glass-quick-create"
              transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
              className="liquid-glass-popover w-[min(360px,calc(100vw-2rem))] rounded-[20px] overflow-hidden"
            >
              {/* Popover Header */}
              <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <motion.span
                    layoutId="liquid-glass-plus-icon"
                    className="w-6 h-6 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.4]" />
                  </motion.span>
                  <span className="font-editorial text-sm font-medium text-[var(--text-primary)]">
                    {lang === 'id' ? 'Catat Cepat' : 'Quick Capture'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close quick capture"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--ink-3)] tactile-press"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Popover Body */}
              <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
                <TactileSegmented<QuickMode>
                  layoutId="liquid-glass-mode-tabs"
                  fullWidth
                  value={mode}
                  onChange={handleModeChange}
                  options={[
                    {
                      value: 'task',
                      label: lang === 'id' ? 'Tugas' : 'Work Item',
                      icon: <ListPlus className="w-3 h-3" />,
                    },
                    {
                      value: 'milestone',
                      label: 'Milestone',
                      icon: <Diamond className="w-3 h-3" />,
                    },
                    {
                      value: 'project',
                      label: lang === 'id' ? 'Proyek' : 'Project',
                      icon: <FolderPlus className="w-3 h-3" />,
                    },
                  ]}
                />

                <div>
                  <input
                    ref={inputRef}
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      mode === 'project'
                        ? lang === 'id'
                          ? 'Nama proyek baru…'
                          : 'Name your new studio project…'
                        : mode === 'milestone'
                          ? lang === 'id'
                            ? 'Nama milestone kunci…'
                            : 'Name a key milestone…'
                          : lang === 'id'
                            ? 'Apa yang perlu dijadwalkan?'
                            : 'What needs to be scheduled?'
                    }
                    className={TACTILE_WELL_INPUT}
                  />
                </div>

                {mode !== 'project' && activeProjects.length > 0 && (
                  <div className="grid grid-cols-1 gap-2">
                    <select
                      value={effectiveProjectId}
                      onChange={(e) => setProjectOverride(e.target.value)}
                      aria-label="Target project"
                      className={TACTILE_WELL_COMPACT}
                    >
                      {activeProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={`grid gap-2 ${mode === 'task' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <div>
                    <label className="block text-[10px] font-mono text-[var(--text-tertiary)] mb-1">
                      {mode === 'milestone'
                        ? lang === 'id'
                          ? 'Tanggal Target'
                          : 'Target Date'
                        : lang === 'id'
                          ? 'Mulai'
                          : 'Start Date'}
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className={`${TACTILE_WELL_COMPACT} font-mono`}
                    />
                  </div>
                  {mode === 'task' && (
                    <div>
                      <label className="block text-[10px] font-mono text-[var(--text-tertiary)] mb-1">
                        {lang === 'id' ? 'Durasi (hari)' : 'Duration (days)'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={durationDays}
                        onChange={(e) => setDurationDays(Math.max(1, Number(e.target.value) || 1))}
                        className={`${TACTILE_WELL_COMPACT} font-mono`}
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onOpenImport();
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1.5 rounded-[6px] hover:bg-[var(--ink-3)] transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'id' ? 'Impor .mpp/.xml' : 'Import .mpp/.xml'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={submitting || !title.trim()}
                    className="tactile-btn-primary px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
                  >
                    {submitting
                      ? lang === 'id'
                        ? 'Menyimpan…'
                        : 'Saving…'
                      : lang === 'id'
                        ? 'Simpan'
                        : 'Add'}
                  </button>
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
};
