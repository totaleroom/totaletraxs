import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';
import { AppLanguage } from '../../types/project';

export interface ColumnHelpEntry {
  termEn: string;
  termId: string;
  summaryEn: string;
  summaryId: string;
  exampleEn?: string;
  exampleId?: string;
}

export const WORK_ITEM_COLUMN_HELP: Record<string, ColumnHelpEntry> = {
  row_num: {
    termEn: 'Row Number (#)',
    termId: 'Nomor Baris (#)',
    summaryEn:
      'Sequential display number of each work item. Type these numbers inside Predecessors to link tasks rapidly.',
    summaryId:
      'Nomor urut setiap task di daftar. Ketik nomor ini pada kolom Predecessors untuk menghubungkan task dengan cepat.',
    exampleEn: 'Example: type "1" or "1, 2" on row #7.',
    exampleId: 'Contoh: ketik "1" atau "1, 2" di baris #7.',
  },
  wbs: {
    termEn: 'WBS (Work Breakdown Structure)',
    termId: 'WBS (Struktur Rincian Kerja)',
    summaryEn:
      'Hierarchical outline code showing phase and sub-task depth (1, 1.1, 1.1.2). Updates automatically when you indent, outdent, or nest tasks.',
    summaryId:
      'Kode hierarki otomatis yang menunjukkan struktur fase dan sub-task (1, 1.1, 1.1.2). Berubah otomatis saat indent, outdent, atau drag sub-task.',
  },
  mode: {
    termEn: 'Scheduling Mode (Auto / Manual)',
    termId: 'Mode Jadwal (Auto / Manual)',
    summaryEn:
      'Auto recalculates Start/Finish automatically from predecessors and project calendar. Manual pins dates even when predecessors shift.',
    summaryId:
      'Auto menghitung ulang tanggal Start/Finish otomatis mengikuti predecessor & kalender kerja. Manual mengunci tanggal agar tidak bergeser otomatis.',
  },
  work_item: {
    termEn: 'Work Item & Hierarchy',
    termId: 'Item Kerja & Hierarki',
    summaryEn:
      'Task, summary phase, or milestone title. A message icon appears automatically when the task has notes, comments, or checklist items.',
    summaryId:
      'Judul task, fase ringkasan, atau milestone. Simbol pesan muncul otomatis jika task memiliki catatan, komentar, atau checklist.',
  },
  priority: {
    termEn: 'Priority Level',
    termId: 'Tingkat Prioritas',
    summaryEn:
      'Urgency ranking (Low, Medium, High, Critical) used for filtering, Kanban sorting, and focus triage.',
    summaryId:
      'Tingkat urgensi (Low, Medium, High, Critical) untuk penyaringan, pengurutan Kanban, dan fokus pengerjaan.',
  },
  duration: {
    termEn: 'Duration (Working Days)',
    termId: 'Durasi (Hari Kerja)',
    summaryEn:
      'Planned span in working days (excluding project holidays & weekends). Setting duration to 0 turns the task into a Milestone.',
    summaryId:
      'Lama pengerjaan dalam hari kerja (tidak termasuk akhir pekan/hari libur proyek). Durasi 0 hari menjadikan task sebagai Milestone.',
  },
  start: {
    termEn: 'Start Date & Drag-Link Dot',
    termId: 'Tanggal Mulai & Titik Hubung',
    summaryEn:
      'Scheduled start date. Pull the small circular dot beside Start onto another task’s Start or Finish to create SS or SF links.',
    summaryId:
      'Tanggal mulai terjadwal. Tarik titik bulat di samping Start ke Start/Finish task lain untuk membuat relasi SS atau SF.',
    exampleEn: 'SS = Start-to-Start · SF = Start-to-Finish',
    exampleId: 'SS = Mulai-ke-Mulai · SF = Mulai-ke-Selesai',
  },
  finish: {
    termEn: 'Finish Date & Drag-Link Dot',
    termId: 'Tanggal Selesai & Titik Hubung',
    summaryEn:
      'Scheduled completion date. Pull the dot beside Finish onto another task’s Start or Finish to create FS or FF links.',
    summaryId:
      'Tanggal selesai terjadwal. Tarik titik bulat di samping Finish ke Start/Finish task lain untuk membuat relasi FS atau FF.',
    exampleEn: 'FS = Finish-to-Start · FF = Finish-to-Finish',
    exampleId: 'FS = Selesai-ke-Mulai · FF = Selesai-ke-Selesai',
  },
  predecessors: {
    termEn: 'Predecessors (Dependencies)',
    termId: 'Predecessor (Ketergantungan)',
    summaryEn:
      'Tasks that govern when this task can start or finish. Supports row numbers or WBS codes with link type (FS/SS/FF/SF) and lag/lead days.',
    summaryId:
      'Task pendahulu yang menentukan jadwal task ini. Mendukung nomor baris atau kode WBS lengkap dengan tipe relasi (FS/SS/FF/SF) dan jeda hari (lag/lead).',
    exampleEn: 'Examples: "1", "1, 2", "3FS+2d", "4SS-1d"',
    exampleId: 'Contoh: "1", "1, 2", "3FS+2d", "4SS-1d"',
  },
  constraint: {
    termEn: 'Schedule Constraint',
    termId: 'Batasan Jadwal (Constraint)',
    summaryEn:
      'Date rule enforced by the CPM engine: ASAP (As Soon As Possible), ALAP (As Late As Possible), MSO/MFO (Must Start/Finish On), SNET/SNLT, FNET/FNLT.',
    summaryId:
      'Aturan tanggal mesin CPM: ASAP (secepatnya), ALAP (selambatnya), MSO/MFO (wajib mulai/selesai tepat tanggal), SNET/SNLT, FNET/FNLT.',
  },
  slack: {
    termEn: 'Total Slack / Float (CPM)',
    termId: 'Total Slack / Float (CPM)',
    summaryEn:
      'How many working days a task can slip without delaying the project finish date. 0d (CRIT) marks a task on the Critical Path.',
    summaryId:
      'Jumlah hari kerja toleransi keterlambatan sebelum menggeser tanggal selesai proyek. 0d (CRIT) menandakan jalur kritis (Critical Path).',
  },
  progress: {
    termEn: 'Percent Complete (% Done)',
    termId: 'Persentase Selesai (% Done)',
    summaryEn:
      'Completion progress from 0% to 100%. Summary phases roll up child progress automatically based on project rollup mode.',
    summaryId:
      'Progres penyelesaian 0% sampai 100%. Fase ringkasan menghitung akumulasi progres dari sub-task secara otomatis.',
  },
  hours: {
    termEn: 'Actual / Estimated Hours',
    termId: 'Jam Aktual / Estimasi',
    summaryEn:
      'Logged time from timers or manual entries compared against planned estimated effort hours.',
    summaryId:
      'Perbandingan jam kerja aktual (dari timer/entri manual) terhadap estimasi jam rencana.',
  },
  assignee: {
    termEn: 'Assignee (PIC)',
    termId: 'Penanggung Jawab (PIC)',
    summaryEn:
      'Primary owner responsible for executing this work item, synced with Resource Usage and Kanban grouping.',
    summaryId:
      'Orang yang bertanggung jawab atas pelaksanaan task ini, tersinkron dengan Resource Usage dan grup Kanban.',
  },
  notes: {
    termEn: 'Inline Notes',
    termId: 'Catatan Langsung (Notes)',
    summaryEn:
      'Quick notes editable right inside the table. Adding a note automatically reveals the message indicator icon beside the task name.',
    summaryId:
      'Catatan ringkas yang bisa langsung diketik di tabel. Mengisi catatan otomatis menampilkan simbol pesan di sebelah nama task.',
  },
};

interface ColumnHelpPopoverProps {
  helpKey: string;
  lang?: AppLanguage;
}

export const ColumnHelpPopover: React.FC<ColumnHelpPopoverProps> = ({
  helpKey,
  lang = 'en',
}) => {
  const entry = WORK_ITEM_COLUMN_HELP[helpKey];
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = 264;
    const height = 148;
    const pad = 10;
    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(pad, Math.min(window.innerWidth - width - pad, left));
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - pad) {
      top = Math.max(pad, rect.top - height - 8);
    }
    setCoords({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  if (!entry) return null;

  const title = lang === 'id' ? entry.termId : entry.termEn;
  const summary = lang === 'id' ? entry.summaryId : entry.summaryEn;
  const example = lang === 'id' ? entry.exampleId : entry.exampleEn;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`${lang === 'id' ? 'Penjelasan' : 'Help'}: ${title}`}
        aria-expanded={open}
        className={`inline-flex items-center justify-center w-4 h-4 rounded-full transition-colors align-middle shrink-0 ${
          open
            ? 'text-[var(--accent-primary)] bg-[var(--accent-tint)]'
            : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
        }`}
      >
        <HelpCircle className="w-3 h-3" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={title}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 264,
              zIndex: 130,
            }}
            onClick={(e) => e.stopPropagation()}
            className="tactile-menu p-3 text-left font-sans normal-case tracking-normal animate-plane-modal"
          >
            <div className="flex items-start justify-between gap-2 pb-1.5 mb-1.5 border-b border-[var(--border-subtle)]">
              <span className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                {title}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close help"
                className="p-0.5 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {summary}
            </p>
            {example && (
              <p className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] font-mono text-[10px] text-[var(--accent-primary)]">
                {example}
              </p>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
