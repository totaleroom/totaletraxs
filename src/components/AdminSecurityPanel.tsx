import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Printer,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { TACTILE_WELL_INPUT } from './ui/TactileUI';

export interface AdminSecurityStatusData {
  adminEmail: string;
  passwordUpdatedAtIso: string | null;
  recoveryCodes: {
    total: number;
    remaining: number;
    used: number;
    generatedAtIso: string | null;
    lastUsedAtIso: string | null;
  };
}

interface AdminSecurityPanelProps {
  sessionToken: string;
  security: AdminSecurityStatusData | null;
  isId: boolean;
  onSecurityUpdated: (next: AdminSecurityStatusData) => void;
  onNotify: (title: string, message: string, tone?: 'accent' | 'warning' | 'neutral') => void;
}

function formatDateTime(iso?: string | null, isId = true): string {
  if (!iso) return isId ? 'Belum pernah' : 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(isId ? 'id-ID' : 'en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildRecoveryTextDocument(
  codes: string[],
  adminEmail: string,
  generatedAtIso: string | null,
  isId: boolean
): string {
  const dateLabel = formatDateTime(generatedAtIso || new Date().toISOString(), isId);
  const header = isId
    ? [
        'TOTALE TRAXS — KODE PEMULIHAN SUPER ADMIN',
        '==========================================',
        `Akun Admin : ${adminEmail}`,
        `Dibuat Pada: ${dateLabel}`,
        '',
        'PENTING:',
        '- Simpan lembar ini di tempat yang aman (misalnya dompet, brankas, atau pengelola kata sandi).',
        '- Setiap kode hanya dapat digunakan SATU KALI untuk mengatur ulang password saat lupa.',
        '- Membuat ulang kode baru di Panel Admin akan otomatis menonaktifkan kode lama.',
        '',
        'DAFTAR KODE PEMULIHAN:',
      ]
    : [
        'TOTALE TRAXS — SUPER ADMIN RECOVERY CODES',
        '==========================================',
        `Admin Account: ${adminEmail}`,
        `Generated At : ${dateLabel}`,
        '',
        'IMPORTANT:',
        '- Keep this sheet in a safe place (e.g., locked drawer, safe, or password manager).',
        '- Each code can be used ONCE to reset your Super Admin password if forgotten.',
        '- Regenerating recovery codes in the Admin Panel automatically invalidates older codes.',
        '',
        'RECOVERY CODES:',
      ];

  const rows = codes.map((code, i) => `  ${String(i + 1).padStart(2, '0')}.  [ ]  ${code}`);
  return [...header, ...rows, ''].join('\n');
}

function printRecoverySheet(
  codes: string[],
  adminEmail: string,
  generatedAtIso: string | null,
  isId: boolean
): boolean {
  try {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      return false;
    }

    doc.open();
    doc.close();

    const style = doc.createElement('style');
    style.textContent = `
      @page { margin: 18mm; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #111010;
        background: #ffffff;
        margin: 0;
        padding: 0;
      }
      .sheet {
        max-width: 640px;
        margin: 0 auto;
        border: 1.5px solid #111010;
        padding: 28px 32px;
      }
      .kicker {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: #b4341e;
        margin: 0 0 6px 0;
      }
      h1 {
        font-size: 22px;
        margin: 0 0 8px 0;
        letter-spacing: -0.02em;
      }
      .meta {
        font-size: 12px;
        color: #44403c;
        margin: 0 0 18px 0;
        padding-bottom: 14px;
        border-bottom: 1px solid #d6d3d1;
        line-height: 1.6;
      }
      .grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px 18px;
        margin: 18px 0 22px 0;
      }
      .item {
        display: flex;
        align-items: center;
        gap: 10px;
        border: 1px solid #d6d3d1;
        padding: 10px 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 14px;
        font-weight: 700;
        letter-spacing: 0.06em;
      }
      .box {
        width: 13px;
        height: 13px;
        border: 1.5px solid #57534e;
        flex-shrink: 0;
      }
      .idx {
        font-size: 11px;
        color: #78716c;
        font-weight: 500;
      }
      .notes {
        font-size: 11.5px;
        color: #44403c;
        line-height: 1.6;
        border-top: 1px solid #d6d3d1;
        padding-top: 14px;
        margin: 0;
      }
    `;
    doc.head.appendChild(style);

    const sheet = doc.createElement('div');
    sheet.className = 'sheet';

    const kicker = doc.createElement('p');
    kicker.className = 'kicker';
    kicker.textContent = 'TOTALE TRAXS · SUPER ADMIN RECOVERY SHEET';
    sheet.appendChild(kicker);

    const title = doc.createElement('h1');
    title.textContent = isId
      ? 'Kode Pemulihan Cadangan Super Admin'
      : 'Super Admin Backup Recovery Codes';
    sheet.appendChild(title);

    const meta = doc.createElement('p');
    meta.className = 'meta';
    const dateLabel = formatDateTime(generatedAtIso || new Date().toISOString(), isId);
    meta.textContent = isId
      ? `Akun: ${adminEmail}  ·  Dibuat: ${dateLabel}`
      : `Account: ${adminEmail}  ·  Generated: ${dateLabel}`;
    sheet.appendChild(meta);

    const grid = doc.createElement('div');
    grid.className = 'grid';
    codes.forEach((code, idx) => {
      const item = doc.createElement('div');
      item.className = 'item';

      const checkbox = doc.createElement('span');
      checkbox.className = 'box';
      item.appendChild(checkbox);

      const num = doc.createElement('span');
      num.className = 'idx';
      num.textContent = `${String(idx + 1).padStart(2, '0')}.`;
      item.appendChild(num);

      const codeSpan = doc.createElement('span');
      codeSpan.textContent = code;
      item.appendChild(codeSpan);

      grid.appendChild(item);
    });
    sheet.appendChild(grid);

    const notes = doc.createElement('p');
    notes.className = 'notes';
    notes.textContent = isId
      ? 'Simpan lembar ini di tempat aman. Setiap kode hanya berlaku satu kali untuk mengatur ulang password saat Anda lupa. Beri tanda centang pada kotak setelah kode dipakai. Membuat set kode baru di Panel Administrator akan otomatis menonaktifkan kode lama.'
      : 'Keep this sheet in a secure place. Each code works once to reset your password if forgotten. Check off each box after use. Regenerating codes in the Administrator Panel invalidates previous codes.';
    sheet.appendChild(notes);

    doc.body.appendChild(sheet);

    const cleanup = () => {
      window.setTimeout(() => {
        iframe.remove();
      }, 600);
    };
    iframe.contentWindow.addEventListener('afterprint', cleanup, { once: true });
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    window.setTimeout(cleanup, 15_000);
    return true;
  } catch {
    return false;
  }
}

export const AdminSecurityPanel: React.FC<AdminSecurityPanelProps> = ({
  sessionToken,
  security,
  isId,
  onSecurityUpdated,
  onNotify,
}) => {
  // Change password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Recovery code generation state
  const [regenPassword, setRegenPassword] = useState('');
  const [showRegenPw, setShowRegenPw] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const recovery = security?.recoveryCodes ?? {
    total: 0,
    remaining: 0,
    used: 0,
    generatedAtIso: null,
    lastUsedAtIso: null,
  };
  const hasCodes = recovery.total > 0;
  const isLowOrEmpty = hasCodes && recovery.remaining <= 2;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);

    if (!currentPassword.trim()) {
      setPwFeedback({
        tone: 'error',
        text: isId ? 'Masukkan kata sandi saat ini.' : 'Please enter your current password.',
      });
      return;
    }
    if (newPassword.trim().length < 10) {
      setPwFeedback({
        tone: 'error',
        text: isId
          ? 'Kata sandi baru minimal 10 karakter.'
          : 'New password must be at least 10 characters.',
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwFeedback({
        tone: 'error',
        text: isId
          ? 'Konfirmasi kata sandi baru tidak cocok.'
          : 'New password confirmation does not match.',
      });
      return;
    }

    setPwBusy(true);
    try {
      const res = await fetch('/api/admin/security/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        security?: AdminSecurityStatusData;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setPwFeedback({
          tone: 'error',
          text:
            data.error ||
            (isId ? 'Gagal memperbarui kata sandi.' : 'Could not update the password.'),
        });
        return;
      }

      if (data.security) {
        onSecurityUpdated(data.security);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      const okMsg = isId
        ? 'Kata sandi Super Admin berhasil diperbarui. Perangkat lain yang sedang login tetap aktif.'
        : 'Super Admin password updated. Other signed-in devices remain active.';
      setPwFeedback({ tone: 'success', text: okMsg });
      onNotify(
        isId ? 'Kata Sandi Diperbarui' : 'Password Updated',
        isId ? 'Kata sandi baru sudah aktif.' : 'Your new password is now active.',
        'accent'
      );
    } catch {
      setPwFeedback({
        tone: 'error',
        text: isId ? 'Tidak dapat menghubungi server.' : 'Could not reach the server.',
      });
    } finally {
      setPwBusy(false);
    }
  };

  const handleRegenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegenError(null);

    if (!regenPassword.trim()) {
      setRegenError(
        isId
          ? 'Masukkan kata sandi Super Admin saat ini untuk konfirmasi.'
          : 'Enter your current Super Admin password to confirm.'
      );
      return;
    }

    setRegenBusy(true);
    try {
      const res = await fetch('/api/admin/security/recovery-codes/regenerate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          currentPassword: regenPassword.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        plainCodes?: string[];
        security?: AdminSecurityStatusData;
        error?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.plainCodes)) {
        setRegenError(
          data.error ||
            (isId ? 'Gagal membuat Kode Pemulihan baru.' : 'Could not generate recovery codes.')
        );
        return;
      }

      if (data.security) {
        onSecurityUpdated(data.security);
      }
      setFreshCodes(data.plainCodes);
      setRegenPassword('');
      setCopiedAll(false);
      onNotify(
        isId ? '8 Kode Pemulihan Dibuat' : '8 Recovery Codes Generated',
        isId
          ? 'Segera simpan, unduh, atau cetak kode cadangan Anda.'
          : 'Save, download, or print your backup codes now.',
        'accent'
      );
    } catch {
      setRegenError(isId ? 'Tidak dapat menghubungi server.' : 'Could not reach the server.');
    } finally {
      setRegenBusy(false);
    }
  };

  const handleCopyAllCodes = async () => {
    if (!freshCodes) return;
    const text = buildRecoveryTextDocument(
      freshCodes,
      security?.adminEmail || 'Super Admin',
      recovery.generatedAtIso,
      isId
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      onNotify(
        isId ? 'Kode Pemulihan Disalin' : 'Recovery Codes Copied',
        isId ? '8 kode cadangan telah disalin ke clipboard.' : 'All 8 codes copied to clipboard.',
        'accent'
      );
      window.setTimeout(() => setCopiedAll(false), 2400);
    } catch {
      onNotify(
        isId ? 'Gagal Menyalin' : 'Copy Failed',
        isId
          ? 'Gunakan tombol Unduh (.txt) atau Cetak sebagai alternatif.'
          : 'Please use Download (.txt) or Print instead.',
        'warning'
      );
    }
  };

  const handleDownloadCodes = () => {
    if (!freshCodes) return;
    const text = buildRecoveryTextDocument(
      freshCodes,
      security?.adminEmail || 'Super Admin',
      recovery.generatedAtIso,
      isId
    );
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.download = `totale-traxs-recovery-codes-${dateStamp}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(
      isId ? 'Berkas Diunduh' : 'File Downloaded',
      `totale-traxs-recovery-codes-${dateStamp}.txt`,
      'accent'
    );
  };

  const handlePrintCodes = () => {
    if (!freshCodes) return;
    const ok = printRecoverySheet(
      freshCodes,
      security?.adminEmail || 'Super Admin',
      recovery.generatedAtIso,
      isId
    );
    if (!ok) {
      onNotify(
        isId ? 'Gagal Membuka Cetak' : 'Print Unavailable',
        isId
          ? 'Gunakan tombol Unduh (.txt) lalu cetak berkas teks tersebut.'
          : 'Please download the .txt file and print it directly.',
        'warning'
      );
    }
  };

  const newPwLen = newPassword.trim().length;

  return (
    <div className="space-y-5">
      {/* Newly Generated One-Time Plaintext Recovery Sheet */}
      {freshCodes && (
        <section className="p-5 rounded-[10px] border-2 border-[var(--accent-6)] bg-[var(--accent-tint)] space-y-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--accent-primary)] font-semibold">
                {isId ? 'SIMPAN SEKARANG · TAMPIL SATU KALI SAJA' : 'SAVE NOW · SHOWN ONCE ONLY'}
              </p>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {isId
                  ? '8 Kode Pemulihan Cadangan Super Admin'
                  : '8 Super Admin Backup Recovery Codes'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-2xl">
                {isId
                  ? 'Demi keamanan, kode asli ini tidak disimpan sebagai teks biasa di server dan tidak dapat dilihat ulang setelah Anda menutup lembar ini. Simpan di pengelola kata sandi, unduh berkas teks, atau cetak.'
                  : 'For your security, these codes are never stored in plain text on the server and cannot be viewed again after you close this sheet. Save them in a password manager, download the text file, or print them.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void handleCopyAllCodes();
                }}
                className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
              >
                {copiedAll ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{isId ? 'Salin Semua' : 'Copy All'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCodes}
                className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isId ? 'Unduh (.txt)' : 'Download (.txt)'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintCodes}
                className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isId ? 'Cetak' : 'Print'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {freshCodes.map((code, idx) => (
              <div
                key={code}
                className="px-3 py-2.5 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-surface)] flex items-center gap-2.5"
              >
                <span className="font-mono text-[11px] text-[var(--text-tertiary)] tabular-nums">
                  {String(idx + 1).padStart(2, '0')}.
                </span>
                <span className="font-mono text-sm font-bold tracking-[0.06em] text-[var(--text-primary)] tabular-nums select-all">
                  {code}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isId
                ? 'Setiap kode berlaku satu kali di halaman Masuk Admin → Lupa Password.'
                : 'Each code works once on Administrator Sign-In → Forgot Password.'}
            </p>
            <button
              type="button"
              onClick={() => setFreshCodes(null)}
              className="tactile-btn-secondary px-3 py-1.5 text-xs font-medium shrink-0"
            >
              {isId ? 'Saya Sudah Menyimpan Kode Ini' : 'I Have Saved These Codes'}
            </button>
          </div>
        </section>
      )}

      {/* Main Two-Column Security Workspace (Single-Elevation Surfaces) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* LEFT: Change Super Admin Password */}
        <section className="tactile-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[var(--accent-primary)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {isId ? 'Ganti Kata Sandi Super Admin' : 'Change Super Admin Password'}
                </h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {isId
                  ? 'Perbarui kata sandi akun pemilik Anda langsung dari sini. Perangkat lain yang sedang login akan tetap aktif.'
                  : 'Update your owner account password directly here. Other signed-in devices will stay logged in.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] rounded-[7px] px-3 py-2">
            <span className="truncate">{security?.adminEmail || '—'}</span>
            <span className="text-[var(--text-tertiary)] tabular-nums">
              {isId ? 'Diubah:' : 'Updated:'} {formatDateTime(security?.passwordUpdatedAtIso, isId)}
            </span>
          </div>

          {pwFeedback && (
            <div
              className={`p-3 rounded-[8px] border text-xs flex items-start gap-2 ${
                pwFeedback.tone === 'success'
                  ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                  : 'border-[var(--red-6)] bg-[var(--red-2)]/60 text-[var(--red-11)]'
              }`}
            >
              {pwFeedback.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-snug">{pwFeedback.text}</span>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isId ? 'Kata Sandi Saat Ini' : 'Current Password'}
              </label>
              <div className="relative">
                <input
                  type={showCurrentPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className={`w-full h-9 pl-3 pr-9 text-xs ${TACTILE_WELL_INPUT}`}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  aria-label={isId ? 'Tampilkan kata sandi' : 'Toggle password visibility'}
                >
                  {showCurrentPw ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {isId ? 'Kata Sandi Baru' : 'New Password'}
                </label>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    newPwLen >= 10
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[var(--text-tertiary)]'
                  }`}
                >
                  {newPwLen}/10+ {isId ? 'karakter' : 'chars'}
                </span>
              </div>
              <div className="relative">
                <input
                  type={showNewPw ? 'text' : 'password'}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={isId ? 'Minimal 10 karakter' : 'At least 10 characters'}
                  className={`w-full h-9 pl-3 pr-9 text-xs ${TACTILE_WELL_INPUT}`}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  aria-label={isId ? 'Tampilkan kata sandi baru' : 'Toggle new password visibility'}
                >
                  {showNewPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isId ? 'Ulangi Kata Sandi Baru' : 'Confirm New Password'}
              </label>
              <input
                type={showNewPw ? 'text' : 'password'}
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="••••••••••••"
                className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
              />
            </div>

            <button
              type="submit"
              disabled={pwBusy}
              className="w-full h-9 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-55"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {pwBusy
                  ? isId
                    ? 'Menyimpan…'
                    : 'Saving…'
                  : isId
                    ? 'Simpan Kata Sandi Baru'
                    : 'Save New Password'}
              </span>
            </button>
          </form>
        </section>

        {/* RIGHT: Backup Recovery Codes */}
        <section className="tactile-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--accent-primary)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {isId ? 'Kode Pemulihan Cadangan' : 'Backup Recovery Codes'}
                </h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {isId
                  ? 'Cadangan darurat jika suatu saat Anda lupa password. Simpan atau cetak 8 kode sekali pakai ini agar Anda selalu bisa memulihkan akses sendiri.'
                  : 'Your self-service safety net if you ever forget your password. Save or print these 8 one-time codes to recover access anytime.'}
              </p>
            </div>
          </div>

          {/* Recovery Status Ledger */}
          <div className="grid grid-cols-2 gap-3 border border-[var(--border-subtle)] rounded-[8px] p-3.5 bg-[var(--bg-surface-subtle)]">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
                {isId ? 'Status Kode Tersedia' : 'Available Codes'}
              </p>
              <p
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                  !hasCodes || recovery.remaining === 0
                    ? 'text-[var(--red-11)]'
                    : isLowOrEmpty
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {hasCodes
                  ? `${recovery.remaining} / ${recovery.total}`
                  : isId
                    ? 'Belum dibuat'
                    : 'Not set'}
              </p>
            </div>
            <div className="border-l border-[var(--border-subtle)] pl-3 space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
                {isId ? 'Terakhir Dibuat' : 'Last Generated'}
              </p>
              <p className="text-xs font-mono text-[var(--text-primary)] tabular-nums">
                {formatDateTime(recovery.generatedAtIso, isId)}
              </p>
              {recovery.lastUsedAtIso && (
                <p className="text-[11px] font-mono text-[var(--text-tertiary)] tabular-nums">
                  {isId ? 'Terakhir dipakai:' : 'Last used:'}{' '}
                  {formatDateTime(recovery.lastUsedAtIso, isId)}
                </p>
              )}
            </div>
          </div>

          {/* Contextual Alert for Unset or Low Codes */}
          {!hasCodes && (
            <div className="p-3 rounded-[8px] border border-amber-500/45 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span className="leading-snug">
                {isId
                  ? 'Anda belum memiliki Kode Pemulihan cadangan. Buat dan simpan 8 kode sekarang agar tidak terkunci jika lupa password.'
                  : 'You do not have backup recovery codes yet. Generate and save 8 codes now so you can always recover your account.'}
              </span>
            </div>
          )}

          {isLowOrEmpty && (
            <div className="p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/60 text-xs text-[var(--red-11)] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">
                {recovery.remaining === 0
                  ? isId
                    ? 'Seluruh Kode Pemulihan sudah terpakai. Segera buat 8 kode baru.'
                    : 'All recovery codes have been used. Generate a fresh set of 8 codes now.'
                  : isId
                    ? `Sisa Kode Pemulihan tinggal ${recovery.remaining}. Sebaiknya buat ulang 8 kode baru agar cadangan tetap aman.`
                    : `Only ${recovery.remaining} recovery code(s) remaining. Consider generating a fresh set of 8 codes.`}
              </span>
            </div>
          )}

          {regenError && (
            <div className="p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/60 text-xs text-[var(--red-11)] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{regenError}</span>
            </div>
          )}

          <form onSubmit={handleRegenerateCodes} className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isId
                  ? 'Konfirmasi Kata Sandi Admin Saat Ini'
                  : 'Confirm Current Super Admin Password'}
              </label>
              <div className="relative">
                <input
                  type={showRegenPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={regenPassword}
                  onChange={(e) => setRegenPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className={`w-full h-9 pl-3 pr-9 text-xs ${TACTILE_WELL_INPUT}`}
                />
                <button
                  type="button"
                  onClick={() => setShowRegenPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  aria-label={isId ? 'Tampilkan kata sandi' : 'Toggle password visibility'}
                >
                  {showRegenPw ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              {hasCodes && (
                <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)] leading-snug">
                  {isId
                    ? 'Membuat ulang akan mengganti dan menonaktifkan seluruh kode pemulihan lama yang belum dipakai.'
                    : 'Regenerating replaces and invalidates all previously unused recovery codes.'}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={regenBusy}
              className={`w-full h-9 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 ${
                hasCodes ? 'tactile-btn-secondary' : 'tactile-btn-primary'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regenBusy ? 'animate-spin' : ''}`} />
              <span>
                {regenBusy
                  ? isId
                    ? 'Membuat 8 Kode…'
                    : 'Generating 8 Codes…'
                  : hasCodes
                    ? isId
                      ? 'Buat Ulang 8 Kode Pemulihan Baru'
                      : 'Regenerate 8 New Recovery Codes'
                    : isId
                      ? 'Buat 8 Kode Pemulihan Sekarang'
                      : 'Generate 8 Recovery Codes Now'}
              </span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
