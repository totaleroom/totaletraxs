import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Microscope,
  Upload,
  X,
} from 'lucide-react';
import {
  analyzeUploadedFile,
  buildBundleFromDiagnosticReport,
  buildTasksFromTabularRows,
  ColumnMapping,
  ParsedImportBundle,
  runMppDiagnostics,
} from '../lib/importers';
import { useWorkspace } from '../context/WorkspaceContext';
import { PROJECT_COVERS } from '../data/sampleData';
import { sanitizeId } from '../lib/sanitize';
import { formatShortDate } from '../lib/scheduler';
import type { MppDiagnosticReport } from '../types/project';

interface ImportWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProjectImported: (projectId: string) => void;
}

type ModalMode = 'import' | 'diagnostics';
type WizardStep = 'upload' | 'preview' | 'mapping' | 'review';

export const ImportWizardModal: React.FC<ImportWizardModalProps> = ({
  isOpen,
  onClose,
  onProjectImported,
}) => {
  const {
    user,
    projects,
    preferences,
    createProject,
    updateProject,
    restoreFromBackup,
    pushToast,
  } = useWorkspace();

  const [modalMode, setModalMode] = useState<ModalMode>('import');
  const [step, setStep] = useState<WizardStep>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [bundle, setBundle] = useState<ParsedImportBundle | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [projectName, setProjectName] = useState('');
  const [category, setCategory] = useState('Imported Schedule');
  const [targetAttachProjectId, setTargetAttachProjectId] = useState<string>(projects[0]?.id || '');
  const [isCommitting, setIsCommitting] = useState(false);

  // MPP Diagnostics & External HTML Fact-Checker state
  const [diagMppFile, setDiagMppFile] = useState<File | null>(null);
  const [diagHtmlFile, setDiagHtmlFile] = useState<File | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagReport, setDiagReport] = useState<MppDiagnosticReport | null>(null);
  const [showStreamsDetail, setShowStreamsDetail] = useState(false);
  const [showHtmlExcerpt, setShowHtmlExcerpt] = useState(false);

  if (!isOpen) return null;

  const resetDiagnostics = () => {
    setDiagMppFile(null);
    setDiagHtmlFile(null);
    setDiagLoading(false);
    setDiagError(null);
    setDiagReport(null);
    setShowStreamsDetail(false);
    setShowHtmlExcerpt(false);
  };

  const reset = () => {
    setStep('upload');
    setBundle(null);
    setMapping(null);
    setProjectName('');
    setIsAnalyzing(false);
    setIsCommitting(false);
  };

  const handleClose = () => {
    reset();
    resetDiagnostics();
    setModalMode('import');
    onClose();
  };

  const executeDiagnostics = async (nextMpp: File | null, nextHtml: File | null) => {
    if (!nextMpp && !nextHtml) {
      setDiagReport(null);
      setDiagError(null);
      return;
    }
    setDiagLoading(true);
    setDiagError(null);
    try {
      const tempProjId = sanitizeId(`proj_diag_${Date.now()}`);
      const ownerId = user?.uid || 'local_owner';
      const report = await runMppDiagnostics(nextMpp, nextHtml, tempProjId, ownerId);
      setDiagReport(report);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Diagnostic inspection failed.');
    } finally {
      setDiagLoading(false);
    }
  };

  const handleDiagMppChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    setDiagMppFile(file);
    void executeDiagnostics(file, diagHtmlFile);
  };

  const handleDiagHtmlChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    setDiagHtmlFile(file);
    void executeDiagnostics(diagMppFile, file);
  };

  const handleCopyDiagReport = async () => {
    if (!diagReport?.copyableReportText) return;
    try {
      await navigator.clipboard.writeText(diagReport.copyableReportText);
      pushToast(
        'Diagnostic report copied',
        'Paste the forensic summary into chat to share stream offsets and fact-check findings.',
        'accent'
      );
    } catch {
      pushToast(
        'Clipboard unavailable',
        'Please copy the diagnostic summary directly from the browser prompt.',
        'warning'
      );
    }
  };

  const handleUseDiagInImport = () => {
    if (!diagReport || !diagReport.extractedTasks || diagReport.extractedTasks.length === 0) return;
    const nextBundle = buildBundleFromDiagnosticReport(diagReport);
    setBundle(nextBundle);
    setMapping(null);
    setProjectName(nextBundle.projectName);
    setModalMode('import');
    setStep('preview');
  };

  const processFile = async (file: File) => {
    setIsAnalyzing(true);
    try {
      const tempProjId = sanitizeId(`proj_imp_${Date.now()}`);
      const ownerId = user?.uid || 'local_owner';
      const analyzed = await analyzeUploadedFile(file, tempProjId, ownerId);
      setBundle(analyzed);
      setMapping(analyzed.suggestedMapping);
      setProjectName(analyzed.projectName);
      setStep('preview');
    } catch (err) {
      pushToast(
        'Could not analyze file',
        err instanceof Error ? err.message : 'Please check the file format.',
        'warning'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleUpdateMapping = (field: keyof ColumnMapping, header: string) => {
    if (!bundle || !mapping) return;
    const nextMapping = { ...mapping, [field]: header };
    setMapping(nextMapping);
    const rebuilt = buildTasksFromTabularRows(
      bundle.rawRows,
      nextMapping,
      sanitizeId(`proj_imp_${Date.now()}`),
      user?.uid || 'local_owner'
    );
    setBundle({
      ...bundle,
      tasks: rebuilt.tasks,
      issues: rebuilt.issues,
    });
  };

  const handleConfirmImport = async () => {
    if (!bundle) return;
    setIsCommitting(true);
    try {
      // Case 1: Restore portable backup JSON
      if (bundle.kind === 'totale_backup' && bundle.backupPayload) {
        await restoreFromBackup(bundle.backupPayload);
        handleClose();
        return;
      }

      // Case 2: Reference attachment (PDF / Image / .mpp reference)
      if (
        (bundle.kind === 'reference_attachment' || bundle.kind === 'mpp_unsupported') &&
        targetAttachProjectId
      ) {
        const target = projects.find((p) => p.id === targetAttachProjectId);
        if (target) {
          await updateProject(target.id, {
            attachments: [
              ...target.attachments,
              {
                id: `att_${Date.now()}`,
                name: bundle.fileName,
                mimeType:
                  bundle.kind === 'mpp_unsupported'
                    ? 'application/vnd.ms-project'
                    : 'application/octet-stream',
                sizeBytes: bundle.fileSizeBytes,
                addedAtIso: new Date().toISOString(),
                note:
                  bundle.kind === 'mpp_unsupported'
                    ? 'Original binary .mpp file stored as reference'
                    : 'Project reference attachment',
              },
            ],
          });
          pushToast(
            'Reference attached',
            `Attached ${bundle.fileName} to "${target.name}".`,
            'accent'
          );
          onProjectImported(target.id);
          handleClose();
          return;
        }
      }

      // Case 3: Structured project import (.xml, .traxs.json, .mpp sidecar, .xlsx, .csv)
      const meta = bundle.projectMeta || {};
      const created = await createProject(
        {
          workspaceName: meta.workspaceName || 'Imported Projects',
          category: category.trim() || meta.category || 'Imported Schedule',
          name: projectName.trim() || bundle.projectName,
          description: bundle.projectDescription,
          coverUrl: meta.coverUrl || PROJECT_COVERS.infrastructure,
          ownerName: meta.ownerName || preferences.displayName || 'Workspace Owner',
          teamMembers: Array.from(
            new Set([
              preferences.displayName || 'Workspace Owner',
              ...(meta.teamMembers || []),
              ...(meta.resources || []).map((r) => r.name),
              ...bundle.tasks.map((t) => t.assigneeName).filter(Boolean),
            ])
          ).slice(0, 30),
          status: meta.status || 'active',
          priority: meta.priority || 'medium',
          startDate: bundle.startDate,
          targetEndDate: bundle.targetEndDate,
          baselineEndDate: meta.baselineEndDate || bundle.targetEndDate,
          statusDate: meta.statusDate,
          defaultDurationUnit: meta.defaultDurationUnit || 'days',
          progressRollupMode:
            meta.progressRollupMode || preferences.progressRollupMode || 'weighted',
          manualProgress: meta.manualProgress ?? 0,
          notes: meta.notes || `Imported from ${bundle.fileName}. ${bundle.workingDaysNote}`,
          attachments: meta.attachments || [],
          calendar: meta.calendar,
          resources: meta.resources,
          assignments: meta.assignments,
          baselines: meta.baselines,
          activeBaselineId: meta.activeBaselineId,
        },
        bundle.tasks
      );
      pushToast(
        'Project imported',
        `Created "${created.name}" with ${bundle.tasks.length} editable activities.`,
        'accent'
      );
      onProjectImported(created.id);
      handleClose();
    } finally {
      setIsCommitting(false);
    }
  };

  const totalDeps = bundle ? bundle.tasks.reduce((sum, t) => sum + t.dependencies.length, 0) : 0;
  const parentIdSet = new Set(bundle ? bundle.tasks.map((t) => t.parentId).filter(Boolean) : []);
  const totalSummaries = parentIdSet.size;
  const totalMilestones = bundle ? bundle.tasks.filter((t) => t.isMilestone).length : 0;
  const hasTabularMapping = bundle && (bundle.kind === 'excel' || bundle.kind === 'csv');
  const taskRowLabelById = new Map<string, string>();
  if (bundle) {
    bundle.tasks.forEach((t, idx) => {
      taskRowLabelById.set(t.id, String(t.uid ?? idx + 1));
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="tactile-modal w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Import Project Schedule
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Microsoft Project (.mpp native, .pdf printout, .xml MSPDI), Totale Traxs
              (.traxs.json), Excel (.xlsx), CSV (.csv), or Backup (.json)
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close import modal"
            className="p-2 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] tactile-press"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch & Step Indicator */}
        <div className="px-6 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-0.5 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] rounded-[7px]">
            <button
              type="button"
              onClick={() => setModalMode('import')}
              className={`px-3 py-1 text-xs font-medium rounded-[5px] transition-colors whitespace-nowrap shrink-0 ${
                modalMode === 'import'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Standard Import
            </button>
            <button
              type="button"
              onClick={() => setModalMode('diagnostics')}
              className={`px-3 py-1 text-xs font-medium rounded-[5px] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                modalMode === 'diagnostics'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Microscope className="w-3.5 h-3.5" />
              <span>MPP Diagnostics</span>
            </button>
          </div>

          {modalMode === 'import' ? (
            <div className="flex items-center gap-4 text-xs font-mono">
              {[
                { id: 'upload', label: '01 Upload' },
                { id: 'preview', label: '02 Analyze & Preview' },
                ...(hasTabularMapping ? [{ id: 'mapping', label: '03 Map Columns' }] : []),
                {
                  id: 'review',
                  label: hasTabularMapping ? '04 Dependencies & Confirm' : '03 Review & Confirm',
                },
              ].map((s) => (
                <span
                  key={s.id}
                  className={
                    step === s.id
                      ? 'text-[var(--accent-primary)] font-medium'
                      : 'text-[var(--text-tertiary)]'
                  }
                >
                  {s.label}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-xs font-mono text-[var(--text-secondary)]">
              Binary OLE2 / MPP14 Forensics · External HTML Fact-Checker
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {modalMode === 'diagnostics' && (
            <div className="space-y-5">
              {/* Dual Intake Bar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        1. Binary MS Project File (.mpp)
                      </span>
                      {diagMppFile && (
                        <button
                          type="button"
                          onClick={() => {
                            setDiagMppFile(null);
                            void executeDiagnostics(null, diagHtmlFile);
                          }}
                          className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      Inspects OLE2 streams, XOR masks, MPP14 VarMeta/FixedMeta offsets, and
                      TBkndCons predecessor links in memory.
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                    <span className="text-xs font-mono text-[var(--text-secondary)] truncate">
                      {diagMppFile
                        ? `${diagMppFile.name} (${Math.max(1, Math.round(diagMppFile.size / 1024))} KB)`
                        : 'No .mpp selected'}
                    </span>
                    <label className="tactile-btn-primary px-3 py-1.5 text-xs cursor-pointer whitespace-nowrap shrink-0">
                      <span>{diagMppFile ? 'Replace .mpp' : 'Upload .mpp'}</span>
                      <input
                        type="file"
                        accept=".mpp"
                        onChange={handleDiagMppChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <FileCode2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span>2. External LLM HTML Note (.html, optional)</span>
                      </span>
                      {diagHtmlFile && (
                        <button
                          type="button"
                          onClick={() => {
                            setDiagHtmlFile(null);
                            void executeDiagnostics(diagMppFile, null);
                          }}
                          className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      Safely parses HTML notes or scripts as plain text (never executed) and
                      fact-checks technical claims against your .mpp file.
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                    <span className="text-xs font-mono text-[var(--text-secondary)] truncate">
                      {diagHtmlFile
                        ? `${diagHtmlFile.name} (${Math.max(1, Math.round(diagHtmlFile.size / 1024))} KB)`
                        : 'No .html selected'}
                    </span>
                    <label className="tactile-btn-secondary px-3 py-1.5 text-xs cursor-pointer whitespace-nowrap shrink-0">
                      <span>{diagHtmlFile ? 'Replace .html' : 'Upload .html'}</span>
                      <input
                        type="file"
                        accept=".html,.htm,.txt"
                        onChange={handleDiagHtmlChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {diagLoading && (
                <div className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono text-[var(--text-secondary)]">
                  Analyzing binary OLE2 streams, MPP14 offsets, and technical claims…
                </div>
              )}

              {diagError && (
                <div className="p-3.5 border border-[#FECACA] bg-red-500/10 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{diagError}</span>
                </div>
              )}

              {!diagLoading && !diagReport && !diagError && (
                <div className="py-8 text-center border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)]/50 px-6">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Upload a real .mpp file or an external .html report to start forensic inspection
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-lg mx-auto">
                    You can inspect OLE2 streams and test our upgraded MPP14 native extractor right
                    here, copy a compact diagnostic report for chat, or send extracted tasks
                    straight to your Gantt chart.
                  </p>
                </div>
              )}

              {!diagLoading && diagReport && (
                <div className="space-y-5">
                  {/* Container & Extraction Summary Strip */}
                  {diagReport.hasMppBinary && (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 border-y border-[var(--border-subtle)] py-3.5 text-xs">
                        <div>
                          <span className="text-[var(--text-secondary)] block">Container</span>
                          <span className="font-mono font-semibold text-[var(--text-primary)] block mt-0.5">
                            {diagReport.container.isValidOle2 ? 'Valid OLE2' : 'Invalid'}
                          </span>
                          <span className="text-[11px] text-[var(--text-tertiary)] truncate block">
                            {diagReport.container.totalStreamCount} streams
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--text-secondary)] block">XOR Mask</span>
                          <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums block mt-0.5">
                            {diagReport.container.xorMaskHex || 'None'}
                          </span>
                          <span className="text-[11px] text-[var(--text-tertiary)] block">
                            {diagReport.taskStreamProbe.fixedRecordLength > 0
                              ? `RL ${diagReport.taskStreamProbe.fixedRecordLength}B`
                              : 'Unprobed'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--text-secondary)] block">
                            Extracted Tasks
                          </span>
                          <span className="font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                            {diagReport.extractionSummary.taskCount}
                          </span>
                          <span className="text-[11px] text-[var(--text-tertiary)] block">
                            {diagReport.extractionSummary.summaryCount} summaries ·{' '}
                            {diagReport.extractionSummary.datedTaskCount} dated
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--text-secondary)] block">Predecessors</span>
                          <span className="font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                            {diagReport.extractionSummary.resolvedLinkCount}
                          </span>
                          <span className="text-[11px] text-[var(--text-tertiary)] block">
                            {diagReport.linkStreamProbe.deletedLinksSkipped} deleted skipped
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--text-secondary)] block">Date Span</span>
                          <span className="font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums block mt-1">
                            {diagReport.extractionSummary.startDate
                              ? `${formatShortDate(diagReport.extractionSummary.startDate)} → ${formatShortDate(diagReport.extractionSummary.endDate)}`
                              : '—'}
                          </span>
                        </div>
                      </div>

                      {/* Binary Stream Probe Summary */}
                      <div className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
                        <div className="px-4 py-2.5 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            Binary Stream & Offset Telemetry
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                            {diagReport.container.mppVersionHint}
                          </span>
                        </div>
                        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-[11px]">
                          <div>
                            <span className="text-[var(--text-tertiary)] block">
                              VarMeta Layout
                            </span>
                            <span className="text-[var(--text-primary)]">
                              {diagReport.taskStreamProbe.varMetaLayout}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-tertiary)] block">
                              Task Extraction Strategy
                            </span>
                            <span className="text-[var(--text-primary)]">
                              {diagReport.taskStreamProbe.parserStrategy}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-tertiary)] block">
                              TBkndTask/FixedMeta
                            </span>
                            <span className="text-[var(--text-primary)] tabular-nums">
                              {diagReport.taskStreamProbe.fixedMetaItemCount} items ×{' '}
                              {diagReport.taskStreamProbe.fixedMetaItemSize}B · Record Length{' '}
                              {diagReport.taskStreamProbe.fixedRecordLength}B
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-tertiary)] block">
                              TBkndCons Links
                            </span>
                            <span className="text-[var(--text-primary)] tabular-nums">
                              {diagReport.linkStreamProbe.consMetaCount} meta items (
                              {diagReport.linkStreamProbe.consMetaItemSize}B) ·{' '}
                              {diagReport.linkStreamProbe.activeBinaryLinks} active ·{' '}
                              {diagReport.linkStreamProbe.deletedLinksSkipped} deleted skipped
                            </span>
                          </div>
                        </div>

                        <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40">
                          <button
                            type="button"
                            onClick={() => setShowStreamsDetail((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                          >
                            {showStreamsDetail ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {showStreamsDetail ? 'Hide' : 'Inspect'} OLE2 Stream Tree (
                              {diagReport.container.streams.length}) & Header Hex
                            </span>
                          </button>
                          {showStreamsDetail && (
                            <div className="mt-3 space-y-3">
                              {diagReport.taskStreamProbe.headerHexSamples.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                    Stream Header Hex Previews (first 48 bytes)
                                  </p>
                                  {diagReport.taskStreamProbe.headerHexSamples.map((h) => (
                                    <div
                                      key={h.stream}
                                      className="font-mono text-[10px] p-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto"
                                    >
                                      <span className="text-[var(--accent-primary)] mr-2">
                                        {h.stream}:
                                      </span>
                                      <span className="text-[var(--text-secondary)]">{h.hex}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="max-h-44 overflow-y-auto border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                                <table className="w-full text-left border-collapse font-mono text-[11px]">
                                  <thead className="bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] sticky top-0">
                                    <tr>
                                      <th className="py-1.5 px-2.5">OLE2 Stream Path</th>
                                      <th className="py-1.5 px-2.5 text-right">Bytes</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--border-subtle)]">
                                    {diagReport.container.streams.map((st) => (
                                      <tr key={st.path}>
                                        <td className="py-1 px-2.5 text-[var(--text-primary)]">
                                          {st.path}
                                        </td>
                                        <td className="py-1 px-2.5 text-right text-[var(--text-secondary)] tabular-nums">
                                          {st.sizeBytes.toLocaleString()}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {/* External HTML Fact-Check Matrix */}
                  {diagReport.htmlAnalysis && (
                    <div className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
                      <div className="px-4 py-2.5 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          External LLM Fact-Check Matrix — {diagReport.htmlAnalysis.fileName}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {diagReport.htmlAnalysis.claims.length} claim(s) evaluated ·{' '}
                          {diagReport.htmlAnalysis.detectedScriptParser
                            ? 'Embedded MPP script detected'
                            : 'Text note'}
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {diagReport.htmlAnalysis.claims.map((c) => {
                          const verdictMeta =
                            c.verdict === 'verified'
                              ? {
                                  label: 'Verified Accurate',
                                  cls: 'text-emerald-700 dark:text-emerald-400',
                                }
                              : c.verdict === 'partial'
                                ? {
                                    label: 'Partially Accurate / Caveat',
                                    cls: 'text-amber-700 dark:text-amber-400',
                                  }
                                : c.verdict === 'inaccurate'
                                  ? { label: 'Inaccurate', cls: 'text-red-700 dark:text-red-400' }
                                  : { label: 'Context Note', cls: 'text-[var(--accent-primary)]' };
                          return (
                            <div key={c.id} className="p-3.5 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--text-primary)]">
                                  {c.topic}
                                </span>
                                <span
                                  className={`font-mono text-[11px] font-semibold ${verdictMeta.cls}`}
                                >
                                  {verdictMeta.label}
                                </span>
                              </div>
                              <p className="text-[var(--text-secondary)]">{c.claim}</p>
                              <p className="text-[var(--text-primary)] leading-relaxed">
                                {c.evidence}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40">
                        <button
                          type="button"
                          onClick={() => setShowHtmlExcerpt((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          {showHtmlExcerpt ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {showHtmlExcerpt ? 'Hide' : 'View'} Sanitized Plain-Text Excerpt
                          </span>
                        </button>
                        {showHtmlExcerpt && (
                          <pre className="mt-2.5 p-3 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap break-words max-h-56 overflow-y-auto">
                            {diagReport.htmlAnalysis.plainTextExcerpt ||
                              'No readable text extracted.'}
                          </pre>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Sample Extracted Tasks Preview */}
                  {diagReport.extractionSummary.sampleTasks.length > 0 && (
                    <div className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto max-h-64 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] sticky top-0">
                          <tr>
                            <th className="py-2 px-2.5 font-mono">ID</th>
                            <th className="py-2 px-2.5 font-mono">WBS</th>
                            <th className="py-2 px-2.5">Activity</th>
                            <th className="py-2 px-2.5 font-mono text-right">Dur</th>
                            <th className="py-2 px-2.5 font-mono">Dates</th>
                            <th className="py-2 px-2.5 font-mono">Predecessors</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {diagReport.extractionSummary.sampleTasks.map((t) => {
                            const indentClasses = ['pl-0', 'pl-3', 'pl-6', 'pl-9', 'pl-12'];
                            const indentClass =
                              indentClasses[
                                Math.min(indentClasses.length - 1, Math.max(0, t.outlineLevel - 1))
                              ];
                            return (
                              <tr
                                key={`${t.uid}-${t.wbsCode}`}
                                className={t.isSummary ? 'bg-[var(--bg-surface-subtle)]/70' : ''}
                              >
                                <td className="py-1.5 px-2.5 font-mono text-[var(--text-tertiary)] tabular-nums">
                                  {t.uid}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-[var(--text-secondary)] tabular-nums">
                                  {t.wbsCode}
                                </td>
                                <td
                                  className={`py-1.5 px-2.5 text-[var(--text-primary)] ${
                                    t.isSummary ? 'font-semibold' : ''
                                  }`}
                                >
                                  <span className={`inline-block ${indentClass}`}>{t.name}</span>
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                                  {t.isMilestone ? '0d' : `${t.durationDays}d`}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                                  {formatShortDate(t.startDate)} → {formatShortDate(t.endDate)}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-[var(--accent-primary)] tabular-nums">
                                  {t.predecessors || '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {modalMode === 'import' && step === 'upload' && (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-[10px] p-10 text-center transition-colors halftone-subtle ${
                  isDragging
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)]'
                }`}
              >
                <Upload className="w-6 h-6 text-[var(--accent-primary)] mx-auto mb-3" />
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {isAnalyzing
                    ? 'Analyzing schedule structure and dependencies…'
                    : 'Drop a project file here, or browse from your device'}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1.5 max-w-md mx-auto">
                  Preserves WBS hierarchy, start/finish dates, durations, milestones, progress, and
                  FS/SS/FF/SF predecessors.
                </p>
                <label className="tactile-btn-primary mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs cursor-pointer">
                  <span>Select File</span>
                  <input
                    type="file"
                    accept=".xml,.xlsx,.xls,.csv,.mpp,.json,.pdf,.png,.jpg,.jpeg"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs border-t border-[var(--border-subtle)] pt-5">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>Native .MPP & MS Project PDF</span>
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Extracts tasks, exact Start/Finish dates, days/wks durations, summary hierarchy,
                    and numeric FS predecessor links directly into your Gantt chart.
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <FileText className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>Microsoft Project XML</span>
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Full MSPDI XML decoding including OutlineLevel WBS, PredecessorLink types
                    (FS/SS/FF/SF), lag days, milestones, calendars, and resources.
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>Excel & CSV Schedules</span>
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Supports dd/mm/yy weekday dates, wks/days units, numeric FS predecessors (e.g.
                    3, 9,11, 22,24,25,26), and interactive column mapping.
                  </p>
                </div>
              </div>
            </>
          )}

          {modalMode === 'import' && step === 'preview' && bundle && (
            <div className="space-y-5">
              {/* File Summary */}
              <div className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {bundle.fileName}
                  </p>
                  <p className="text-xs font-mono text-[var(--text-secondary)] mt-0.5">
                    {Math.max(1, Math.round(bundle.fileSizeBytes / 1024))} KB ·{' '}
                    {bundle.workingDaysNote}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={reset}
                  className="text-xs text-[var(--accent-primary)] hover:underline"
                >
                  Choose another file
                </button>
              </div>

              {/* Issues / Honest Unsupported Disclosures */}
              {bundle.issues.length > 0 && (
                <div className="space-y-2">
                  {bundle.issues.map((issue, i) => (
                    <div
                      key={i}
                      className={`p-3 border text-xs flex items-start gap-2.5 ${
                        issue.severity === 'error'
                          ? 'bg-red-500/10 border-[#FECACA] text-red-600 dark:text-red-400'
                          : issue.severity === 'warning'
                            ? 'bg-amber-500/10 border-[#FDE68A] text-amber-600 dark:text-amber-400'
                            : 'bg-[var(--accent-tint)] border-[#D1DCE8] text-[var(--accent-primary)]'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        {issue.rowRef && <span className="font-mono mr-1.5">[{issue.rowRef}]</span>}
                        <span>{issue.message}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Authentic OLE2 Binary .mpp Inspection Card */}
              {bundle.mppInspection && (
                <div
                  className={`p-4 border space-y-2 text-xs ${
                    bundle.mppInspection.nativeExtracted
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                      : 'border-[var(--accent-primary)]/40 bg-[#FAFBFD]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      {bundle.mppInspection.nativeExtracted && (
                        <CheckCircle2 className="w-4 h-4 text-[var(--accent-primary)]" />
                      )}
                      <span>
                        {bundle.mppInspection.nativeExtracted
                          ? 'Native CFBF Extracted — Ready for Gantt'
                          : 'Binary .MPP Inspection Report'}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--accent-primary)]">
                      {bundle.mppInspection.isValidOle2
                        ? 'Valid OLE2 Container'
                        : 'Non-OLE2 / Invalid'}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{bundle.mppInspection.message}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px] pt-1 border-t border-[var(--border-subtle)]">
                    <div>
                      Version Hint: <strong>{bundle.mppInspection.mppVersionHint}</strong>
                    </div>
                    {bundle.mppInspection.nativeExtracted ? (
                      <>
                        <div>
                          Extracted Tasks:{' '}
                          <strong>
                            {bundle.mppInspection.extractedTaskCount ?? bundle.tasks.length}
                          </strong>
                        </div>
                        <div>
                          Resources:{' '}
                          <strong>{bundle.mppInspection.extractedResourceCount ?? 0}</strong>
                        </div>
                      </>
                    ) : (
                      <div>
                        Sidecar:{' '}
                        <strong>
                          {bundle.mppInspection.sidecarConfigured ? 'Configured' : 'Not configured'}
                        </strong>
                      </div>
                    )}
                  </div>
                  {bundle.mppInspection.streamsDetected.length > 0 && (
                    <p className="font-mono text-[10px] text-[var(--text-secondary)]">
                      Detected OLE2 Streams: {bundle.mppInspection.streamsDetected.join(', ')}
                    </p>
                  )}
                  {!bundle.mppInspection.nativeExtracted && (
                    <p className="text-[11px] text-[var(--text-primary)] pt-1">
                      <strong>Recommended:</strong> {bundle.mppInspection.recommendedAction}
                    </p>
                  )}
                </div>
              )}

              {bundle.unsupportedFeatures.length > 0 && (
                <div className="p-3.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
                  <p className="font-semibold text-[var(--text-primary)] mb-1">
                    Unsupported or Simplified Features
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-[var(--text-secondary)]">
                    {bundle.unsupportedFeatures.map((u, idx) => (
                      <li key={idx}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Reference attachment selector for PDF / Image / .mpp */}
              {(bundle.kind === 'reference_attachment' || bundle.kind === 'mpp_unsupported') && (
                <div className="p-4 border border-[var(--border-subtle)] space-y-3">
                  <label className="block text-xs font-medium text-[var(--text-primary)]">
                    Attach this file as a reference document to an existing project:
                  </label>
                  <select
                    value={targetAttachProjectId}
                    onChange={(e) => setTargetAttachProjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Recognized Project Info for Structured Imports */}
              {bundle.tasks.length > 0 && bundle.kind !== 'totale_backup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Project Name
                    </label>
                    <input
                      type="text"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[var(--border-subtle)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Category / Folder
                    </label>
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[var(--border-subtle)]"
                    />
                  </div>
                </div>
              )}

              {bundle.tasks.length > 0 && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 border-y border-[var(--border-subtle)] py-3.5 text-xs">
                    <div>
                      <span className="text-[var(--text-secondary)] block">Activities</span>
                      <span className="font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                        {bundle.tasks.length}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-secondary)] block">Summary Phases</span>
                      <span className="font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                        {totalSummaries}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-secondary)] block">Predecessor Links</span>
                      <span className="font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                        {totalDeps}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-secondary)] block">Date Span</span>
                      <span className="font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums block mt-1">
                        {formatShortDate(bundle.startDate)} →{' '}
                        {formatShortDate(bundle.targetEndDate)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-secondary)] block">
                        Resources / Milestones
                      </span>
                      <span className="font-mono text-base font-semibold text-[var(--text-primary)] tabular-nums">
                        {bundle.projectMeta?.resources?.length || 0} / {totalMilestones}
                      </span>
                    </div>
                  </div>

                  {bundle.kind !== 'totale_backup' && (
                    <div className="border border-[var(--border-subtle)] max-h-60 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)] sticky top-0">
                          <tr>
                            <th className="py-2 px-2.5 font-mono w-10">ID</th>
                            <th className="py-2 px-2.5">Task Name</th>
                            <th className="py-2 px-2.5 font-mono text-right whitespace-nowrap">
                              Dur
                            </th>
                            <th className="py-2 px-2.5 font-mono whitespace-nowrap">
                              Start → Finish
                            </th>
                            <th className="py-2 px-2.5 font-mono whitespace-nowrap">
                              Predecessors
                            </th>
                            <th className="py-2 px-2.5">Resource</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {bundle.tasks.slice(0, 60).map((t, idx) => {
                            const isSummary = parentIdSet.has(t.id);
                            const indentClasses = ['pl-0', 'pl-3.5', 'pl-7', 'pl-10', 'pl-12'];
                            const indentClass =
                              indentClasses[
                                Math.min(
                                  indentClasses.length - 1,
                                  Math.max(0, (t.outlineLevel || 1) - 1)
                                )
                              ];
                            const predLabels = t.dependencies.map((d) => {
                              const ref = taskRowLabelById.get(d.predecessorId) || '?';
                              const lag = d.lagDays
                                ? d.lagDays > 0
                                  ? `+${d.lagDays}d`
                                  : `${d.lagDays}d`
                                : '';
                              return `${ref}${d.type}${lag}`;
                            });
                            return (
                              <tr
                                key={t.id}
                                className={isSummary ? 'bg-[var(--bg-surface-subtle)]/70' : ''}
                              >
                                <td className="py-1.5 px-2.5 font-mono text-[var(--text-tertiary)] tabular-nums">
                                  {t.uid || idx + 1}
                                </td>
                                <td
                                  className={`py-1.5 px-2.5 text-[var(--text-primary)] ${
                                    isSummary ? 'font-semibold' : 'font-normal'
                                  }`}
                                >
                                  <span className={`inline-block ${indentClass}`}>{t.name}</span>
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                                  {t.isMilestone ? '0d' : `${t.durationDays}d`}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                                  {formatShortDate(t.startDate)} → {formatShortDate(t.endDate)}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-[var(--accent-primary)] tabular-nums">
                                  {predLabels.length > 0 ? predLabels.join(', ') : '—'}
                                </td>
                                <td className="py-1.5 px-2.5 text-[var(--text-secondary)] truncate max-w-[150px]">
                                  {t.assigneeName !== 'Unassigned' ? t.assigneeName : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {modalMode === 'import' && step === 'mapping' && bundle && mapping && (
            <div className="space-y-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Verify or adjust how spreadsheet columns map into Totale Traxs scheduling fields.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    ['name', 'Activity Name (required)'],
                    ['wbsCode', 'WBS / Outline Code'],
                    ['level', 'Hierarchy Level'],
                    ['startDate', 'Start Date'],
                    ['endDate', 'Finish / End Date'],
                    ['durationDays', 'Duration (Days)'],
                    ['assigneeName', 'Assignee / Resource'],
                    ['progress', 'Completion %'],
                    ['priority', 'Priority'],
                    ['predecessors', 'Predecessors (e.g. 2FS+1d)'],
                    ['isMilestone', 'Milestone Flag'],
                  ] as [keyof ColumnMapping, string][]
                ).map(([key, label]) => (
                  <div key={key} className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-[var(--text-primary)]">
                      {label}
                    </label>
                    <select
                      value={mapping[key]}
                      onChange={(e) => handleUpdateMapping(key, e.target.value)}
                      className="px-2.5 py-2 text-xs border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    >
                      <option value="">— Not mapped —</option>
                      {bundle.rawHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {modalMode === 'import' && step === 'review' && bundle && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs text-[var(--accent-primary)] font-medium">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Ready to create editable project &ldquo;{projectName || bundle.projectName}&rdquo;
                  with {bundle.tasks.length} activities and {totalDeps} dependency links.
                </span>
              </div>

              <div className="border border-[var(--border-subtle)] max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)] sticky top-0">
                    <tr>
                      <th className="py-2 px-2.5 font-mono">ID</th>
                      <th className="py-2 px-2.5 font-mono">WBS</th>
                      <th className="py-2 px-2.5">Activity</th>
                      <th className="py-2 px-2.5 font-mono text-right">Dur</th>
                      <th className="py-2 px-2.5 font-mono">Dates</th>
                      <th className="py-2 px-2.5 font-mono">Predecessors</th>
                      <th className="py-2 px-2.5">Resource</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {bundle.tasks.slice(0, 100).map((t, idx) => {
                      const isSummary = parentIdSet.has(t.id);
                      const indentClasses = ['pl-0', 'pl-3.5', 'pl-7', 'pl-10', 'pl-12'];
                      const indentClass =
                        indentClasses[
                          Math.min(indentClasses.length - 1, Math.max(0, (t.outlineLevel || 1) - 1))
                        ];
                      const predLabels = t.dependencies.map((d) => {
                        const ref = taskRowLabelById.get(d.predecessorId) || '?';
                        const lag = d.lagDays
                          ? d.lagDays > 0
                            ? `+${d.lagDays}d`
                            : `${d.lagDays}d`
                          : '';
                        return `${ref}${d.type}${lag}`;
                      });
                      return (
                        <tr
                          key={t.id}
                          className={isSummary ? 'bg-[var(--bg-surface-subtle)]/70' : ''}
                        >
                          <td className="py-2 px-2.5 font-mono text-[var(--text-tertiary)] tabular-nums">
                            {t.uid || idx + 1}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[var(--text-secondary)] tabular-nums">
                            {t.wbsCode}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-[var(--text-primary)] ${
                              isSummary ? 'font-semibold' : 'font-medium'
                            }`}
                          >
                            <span className={`inline-block ${indentClass}`}>{t.name}</span>
                          </td>
                          <td className="py-2 px-2.5 font-mono text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                            {t.isMilestone ? '0d' : `${t.durationDays}d`}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                            {formatShortDate(t.startDate)} → {formatShortDate(t.endDate)}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[var(--accent-primary)] tabular-nums">
                            {predLabels.length > 0 ? predLabels.join(', ') : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-[var(--text-secondary)] truncate max-w-[140px]">
                            {t.assigneeName !== 'Unassigned' ? t.assigneeName : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="tactile-btn-secondary px-4 py-2 text-xs whitespace-nowrap shrink-0"
          >
            Cancel
          </button>

          {modalMode === 'diagnostics' ? (
            <div className="flex items-center gap-2">
              {diagReport && (
                <button
                  type="button"
                  onClick={handleCopyDiagReport}
                  className="tactile-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Diagnostic Report</span>
                </button>
              )}
              {diagReport && diagReport.extractedTasks && diagReport.extractedTasks.length > 0 && (
                <button
                  type="button"
                  onClick={handleUseDiagInImport}
                  className="tactile-btn-primary px-4 py-2 text-xs whitespace-nowrap shrink-0"
                >
                  Open {diagReport.extractedTasks.length} Tasks in Import Preview
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {step === 'preview' && bundle && hasTabularMapping && (
                <button
                  type="button"
                  onClick={() => setStep('mapping')}
                  className="tactile-btn-primary px-4 py-2 text-xs"
                >
                  Map Columns
                </button>
              )}

              {step === 'preview' &&
                bundle &&
                !hasTabularMapping &&
                bundle.tasks.length > 0 &&
                bundle.kind !== 'totale_backup' && (
                  <button
                    type="button"
                    onClick={() => setStep('review')}
                    className="tactile-btn-secondary px-3.5 py-2 text-xs"
                  >
                    Review Tasks & Dependencies
                  </button>
                )}

              {step === 'mapping' && (
                <button
                  type="button"
                  onClick={() => setStep('review')}
                  className="tactile-btn-primary px-4 py-2 text-xs"
                >
                  Continue to Review
                </button>
              )}

              {((step === 'review' && bundle && bundle.tasks.length > 0) ||
                (step === 'preview' &&
                  bundle &&
                  (bundle.kind === 'totale_backup' ||
                    bundle.kind === 'reference_attachment' ||
                    bundle.kind === 'mpp_unsupported' ||
                    (!hasTabularMapping && bundle.tasks.length > 0)))) && (
                <button
                  type="button"
                  disabled={
                    isCommitting || (bundle.kind === 'totale_backup' && !bundle.backupPayload)
                  }
                  onClick={handleConfirmImport}
                  className="tactile-btn-primary px-4 py-2 text-xs disabled:opacity-40"
                >
                  {isCommitting
                    ? 'Importing…'
                    : bundle.kind === 'totale_backup'
                      ? 'Restore Workspace Backup'
                      : bundle.kind === 'reference_attachment' || bundle.kind === 'mpp_unsupported'
                        ? 'Attach as Reference'
                        : 'Create Editable Project & Open Gantt'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
