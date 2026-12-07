import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flame,
  GitMerge,
  KeyRound,
  RefreshCw,
  Replace,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  compareWorkspaceSnapshots,
  decryptWorkspaceFromTransit,
  encryptWorkspaceForTransit,
  MIN_SYNC_PASSPHRASE_LENGTH,
  SyncComparisonReport,
  SyncWorkspaceSnapshot,
  TransitEnvelopePayload,
} from '../lib/e2eeSync';
import { formatByteSize } from '../lib/localVault';
import { TACTILE_WELL_INPUT } from './ui/TactileUI';

interface PendingDropInfo {
  dropId: string;
  senderDeviceId: string;
  senderDeviceLabel: string;
  createdAtIso: string;
  expiresAtIso: string;
  remainingSeconds: number;
  remainingPulls?: number;
  summary: {
    projectCount: number;
    taskCount: number;
    payloadBytes: number;
    snapshotIso: string;
  };
}

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export const CrossDeviceSyncCard: React.FC = () => {
  const { sessionToken, deviceIdentity, account } = useAuth();
  const {
    projects,
    tasks,
    lastSavedIso,
    preferences,
    buildSyncSnapshot,
    applySyncedWorkspaceSnapshot,
    pushToast,
  } = useWorkspace();

  const isId = (preferences.language || 'id') === 'id';

  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<PendingDropInfo | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [busyAction, setBusyAction] = useState<'status' | 'push' | 'pull' | 'burn' | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'error' | 'success' | 'info';
    text: string;
  } | null>(null);

  // Conflict comparison modal state after successful E2EE decryption
  const [decryptedIncoming, setDecryptedIncoming] = useState<SyncWorkspaceSnapshot | null>(null);
  const [comparison, setComparison] = useState<SyncComparisonReport | null>(null);
  const [conflictChoices, setConflictChoices] = useState<Record<string, 'incoming' | 'local'>>({});
  const [pendingBurnRetry, setPendingBurnRetry] = useState<{
    dropId: string;
    burnToken: string;
  } | null>(null);

  const refreshTransitStatus = useCallback(async () => {
    if (!sessionToken) return;
    setBusyAction('status');
    try {
      const res = await fetch('/api/transit/status', {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        hasPendingDrop: boolean;
        drop: PendingDropInfo | null;
      };
      setPendingDrop(data.hasPendingDrop ? data.drop : null);
      setRemainingSec(data.drop?.remainingSeconds || 0);
    } catch {
      // ignore transient offline state
    } finally {
      setBusyAction(null);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return undefined;
    let cancelled = false;
    async function loadInitial() {
      try {
        const res = await fetch('/api/transit/status', {
          headers: { Authorization: `Bearer ${sessionToken}` },
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          hasPendingDrop: boolean;
          drop: PendingDropInfo | null;
        };
        if (cancelled) return;
        setPendingDrop(data.hasPendingDrop ? data.drop : null);
        setRemainingSec(data.drop?.remainingSeconds || 0);
      } catch {
        // ignore transient offline state
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [sessionToken]);

  useEffect(() => {
    if (!pendingDrop || remainingSec <= 0) return undefined;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setPendingDrop(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingDrop, remainingSec]);

  const handlePushToRamBridge = async () => {
    if (!sessionToken) return;
    setStatusNotice(null);
    if (passphrase.trim().length < MIN_SYNC_PASSPHRASE_LENGTH) {
      setStatusNotice({
        tone: 'error',
        text: isId
          ? `Masukkan Passphrase Sync pribadi (minimal ${MIN_SYNC_PASSPHRASE_LENGTH} karakter) untuk mengenkripsi proyek Anda sebelum dikirim ke RAM relay.`
          : `Enter your personal Sync Passphrase (min. ${MIN_SYNC_PASSPHRASE_LENGTH} characters) to encrypt your projects before transit.`,
      });
      return;
    }

    setBusyAction('push');
    try {
      const snapshot = buildSyncSnapshot();
      const envelope = await encryptWorkspaceForTransit(snapshot, passphrase);
      const res = await fetch('/api/transit/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ envelope, ttlMinutes: 15 }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        ttlSeconds?: number;
        byteSize?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setStatusNotice({
          tone: 'error',
          text:
            data.error ||
            (isId ? 'Gagal mengirim paket transit.' : 'Failed to push transit package.'),
        });
        return;
      }

      setStatusNotice({
        tone: 'success',
        text: isId
          ? `Paket terenkripsi AES-256 (${formatByteSize(data.byteSize || 0)}) siap di RAM Drop-Box selama 15 menit. Buka perangkat kedua Anda dan klik "Ambil & Sinkronkan".`
          : `AES-256 encrypted bundle (${formatByteSize(data.byteSize || 0)}) is staged in VPS RAM for 15 minutes. Open your second device and click "Pull & Sync".`,
      });
      await refreshTransitStatus();
    } catch (err) {
      setStatusNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Encryption error.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullFromRamBridge = async () => {
    if (!sessionToken) return;
    setStatusNotice(null);
    if (passphrase.trim().length < MIN_SYNC_PASSPHRASE_LENGTH) {
      setStatusNotice({
        tone: 'error',
        text: isId
          ? `Masukkan Passphrase Sync pribadi (minimal ${MIN_SYNC_PASSPHRASE_LENGTH} karakter) yang sama dengan perangkat pengirim untuk membuka paket.`
          : `Enter the same personal Sync Passphrase (min. ${MIN_SYNC_PASSPHRASE_LENGTH} characters) used on the sending device.`,
      });
      return;
    }

    setBusyAction('pull');
    try {
      const res = await fetch('/api/transit/pull', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ burnImmediately: false }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        dropId?: string;
        burnToken?: string;
        envelope?: TransitEnvelopePayload;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.envelope) {
        setStatusNotice({
          tone: 'error',
          text:
            data.error ||
            (isId
              ? 'Tidak ada paket menunggu di RAM relay.'
              : 'No pending transit bundle in relay RAM.'),
        });
        await refreshTransitStatus();
        return;
      }

      const incoming = await decryptWorkspaceFromTransit(data.envelope, passphrase);

      // Burn-after-read immediately once AES-GCM decryption succeeds, and verify server confirmation
      let burnConfirmed = false;
      if (data.dropId && data.burnToken) {
        try {
          const burnRes = await fetch('/api/transit/burn', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({ dropId: data.dropId, burnToken: data.burnToken }),
          });
          const burnData = (await burnRes.json().catch(() => ({}))) as {
            ok?: boolean;
            burned?: boolean;
          };
          burnConfirmed = Boolean(burnRes.ok && burnData.burned);
        } catch {
          burnConfirmed = false;
        }
      }

      if (burnConfirmed) {
        setPendingBurnRetry(null);
        setPendingDrop(null);
        setRemainingSec(0);
      } else if (data.dropId && data.burnToken) {
        setPendingBurnRetry({ dropId: data.dropId, burnToken: data.burnToken });
        void refreshTransitStatus();
      }

      const report = compareWorkspaceSnapshots(
        { projects, tasks, savedAtIso: lastSavedIso },
        incoming
      );
      const initialChoices: Record<string, 'incoming' | 'local'> = {};
      for (const c of report.conflictingProjects) {
        initialChoices[c.projectId] = c.recommendedWinner === 'local' ? 'local' : 'incoming';
      }

      setDecryptedIncoming(incoming);
      setComparison(report);
      setConflictChoices(initialChoices);
      setStatusNotice(
        burnConfirmed
          ? {
              tone: 'info',
              text: isId
                ? 'Paket berhasil didekripsi & terkonfirmasi dimusnahkan dari RAM relay (Burn-After-Read). Pilih cara penerapan di bawah.'
                : 'Package decrypted & confirmed burned from relay RAM immediately. Choose how to apply below.',
            }
          : {
              tone: 'error',
              text: isId
                ? 'Paket berhasil didekripsi, tetapi konfirmasi penghapusan di RAM relay belum diterima. Klik "Hapus Paket dari RAM Sekarang" agar tidak menunggu TTL 15 menit.'
                : 'Package decrypted, but relay RAM burn confirmation failed. Click "Retry RAM Burn Now" below instead of waiting for the 15-minute TTL.',
            }
      );
    } catch (err) {
      setStatusNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal mendekripsi paket.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryBurn = async () => {
    if (!sessionToken || !pendingBurnRetry) return;
    setBusyAction('burn');
    try {
      const burnRes = await fetch('/api/transit/burn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(pendingBurnRetry),
      });
      const burnData = (await burnRes.json().catch(() => ({}))) as {
        ok?: boolean;
        burned?: boolean;
      };
      if (burnRes.ok && (burnData.burned || burnData.ok)) {
        setPendingBurnRetry(null);
        setPendingDrop(null);
        setRemainingSec(0);
        setStatusNotice({
          tone: 'success',
          text: isId
            ? 'Paket terenkripsi berhasil dimusnahkan dari RAM relay.'
            : 'Encrypted bundle confirmed burned from relay RAM.',
        });
      } else {
        setStatusNotice({
          tone: 'error',
          text: isId
            ? 'Masih gagal menghubungi relay untuk burn paket. Anda juga bisa memakai tombol "Hanguskan Sekarang".'
            : 'Still unable to confirm RAM burn. You can retry or click "Burn Now".',
        });
      }
    } catch {
      setStatusNotice({
        tone: 'error',
        text: isId
          ? 'Koneksi ke server relay terganggu saat mencoba burn paket.'
          : 'Network error while retrying RAM burn.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBurnPendingDrop = async () => {
    if (!sessionToken) return;
    setBusyAction('burn');
    try {
      await fetch('/api/transit/drop', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      setPendingDrop(null);
      setRemainingSec(0);
      pushToast(
        isId ? 'Paket RAM dihapus' : 'RAM drop burned',
        isId
          ? 'Paket transit dibersihkan dari memori VPS.'
          : 'Transit package cleared from VPS RAM.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyResolvedSync = async (mode: 'smart_merge' | 'overwrite_local') => {
    if (!decryptedIncoming) return;
    await applySyncedWorkspaceSnapshot(decryptedIncoming, mode, conflictChoices);
    setDecryptedIncoming(null);
    setComparison(null);
    setStatusNotice({
      tone: 'success',
      text: isId
        ? 'Sinkronisasi lintas perangkat selesai dan tersimpan ke Local Vault perangkat ini.'
        : 'Cross-device sync completed and saved into this device’s Local Vault.',
    });
  };

  const isFromThisDevice =
    pendingDrop && deviceIdentity && pendingDrop.senderDeviceId === deviceIdentity.deviceId;

  return (
    <section className="tactile-card p-6 space-y-5 border border-[var(--border-strong)]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[var(--accent-primary)] mt-0.5 shrink-0" />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {isId
                  ? 'Sync Antar Perangkat · Jembatan RAM VPS (Zero-Storage)'
                  : 'Cross-Device Sync · Zero-Storage VPS RAM Bridge'}
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-[4px] border border-[var(--accent-6)] text-[var(--accent-primary)]">
                E2EE AES-256
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {isId
                ? 'Isi snapshot proyek dienkripsi penuh (AES-256-GCM) di browser memakai Passphrase Sync pribadi Anda (min. 10 karakter). Relay hanya menitipkan ciphertext di RAM maks. 15 menit (~12 MiB plaintext standar) dengan metadata amplop minimal (jumlah proyek/tugas, ukuran, label perangkat, TTL) dan memusnahkannya setelah diambil.'
                : 'Workspace snapshots are encrypted end-to-end (AES-256-GCM) in your browser using your personal Sync Passphrase (min. 10 chars). The relay holds ciphertext in RAM for up to 15 minutes (~12 MiB default plaintext budget) with minimal routing metadata (counts, size, device label, TTL) and burns it after pull.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => {
            void refreshTransitStatus();
          }}
          className="tactile-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'status' ? 'animate-spin' : ''}`} />
          <span>{isId ? 'Cek Paket' : 'Check Drop-Box'}</span>
        </button>
      </div>

      {/* Bound Account & Device Quota Strip */}
      {account && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs">
          <span className="text-[var(--text-secondary)]">
            {isId ? 'Akun terikat:' : 'Bound account:'}{' '}
            <strong className="font-mono text-[var(--text-primary)]">{account.email}</strong>
          </span>
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
            {deviceIdentity?.deviceLabel || 'Device'} · {account.activeDeviceCount}/
            {account.maxDevices} {isId ? 'kuota perangkat' : 'device quota'}
          </span>
        </div>
      )}

      {/* Pending RAM Drop-Box Status Banner */}
      {pendingDrop && (
        <div className="p-3.5 rounded-[8px] border border-[var(--accent-6)] bg-[var(--accent-tint)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <Clock className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
              <span>
                {isFromThisDevice
                  ? isId
                    ? 'Paket dari perangkat ini sedang menunggu diambil di perangkat lain'
                    : 'Bundle from this device is waiting for your other device'
                  : isId
                    ? `Paket masuk tersedia dari ${pendingDrop.senderDeviceLabel}`
                    : `Incoming bundle ready from ${pendingDrop.senderDeviceLabel}`}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] font-mono">
              {pendingDrop.summary.projectCount} {isId ? 'proyek' : 'projects'} ·{' '}
              {pendingDrop.summary.taskCount} {isId ? 'tugas' : 'tasks'} ·{' '}
              {formatByteSize(pendingDrop.summary.payloadBytes)} ·{' '}
              {isId ? 'Hangus otomatis dalam' : 'Auto-burns in'}{' '}
              <strong className="text-[var(--accent-primary)] tabular-nums">
                {formatCountdown(remainingSec)}
              </strong>
            </p>
          </div>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleBurnPendingDrop();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] border border-[var(--red-6)] text-[var(--red-11)] hover:bg-[var(--red-2)] text-xs font-medium shrink-0"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>{isId ? 'Hanguskan Sekarang' : 'Burn Now'}</span>
          </button>
        </div>
      )}

      {/* Passphrase Input + 1-Click Actions */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-5">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            {isId ? 'Passphrase Sync Pribadi (E2EE)' : 'Personal Sync Passphrase (E2EE)'}
          </label>
          <div className="relative">
            <KeyRound className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type={showPassphrase ? 'text' : 'password'}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder={
                isId
                  ? `Minimal ${MIN_SYNC_PASSPHRASE_LENGTH} karakter rahasia Anda…`
                  : `Min. ${MIN_SYNC_PASSPHRASE_LENGTH} secret characters…`
              }
              autoComplete="off"
              className={`w-full h-10 pl-8 pr-9 text-xs ${TACTILE_WELL_INPUT}`}
            />
            <button
              type="button"
              onClick={() => setShowPassphrase((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              aria-label="Toggle passphrase visibility"
            >
              {showPassphrase ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="md:col-span-7 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handlePushToRamBridge();
            }}
            className="flex-1 min-w-[175px] h-10 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <ArrowUpFromLine className="w-3.5 h-3.5" />
            <span>
              {busyAction === 'push'
                ? isId
                  ? 'Mengenkripsi & Mengirim…'
                  : 'Encrypting & Pushing…'
                : isId
                  ? 'Kirim ke Perangkat Lain'
                  : 'Push to Other Device'}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handlePullFromRamBridge();
            }}
            className="flex-1 min-w-[175px] h-10 px-4 text-xs font-semibold tactile-btn-secondary inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <ArrowDownToLine className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>
              {busyAction === 'pull'
                ? isId
                  ? 'Mengunduh & Mendekripsi…'
                  : 'Pulling & Decrypting…'
                : isId
                  ? 'Ambil & Sinkronkan (1-Klik)'
                  : 'Pull & Sync (1-Click)'}
            </span>
          </button>
        </div>
      </div>

      {/* Notice */}
      {statusNotice && (
        <div
          className={`p-3 rounded-[8px] border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
            statusNotice.tone === 'error'
              ? 'border-[var(--red-6)] bg-[var(--red-2)]/60 text-[var(--red-11)]'
              : statusNotice.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          <div className="flex items-start gap-2">
            {statusNotice.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <p className="leading-relaxed">{statusNotice.text}</p>
          </div>
          {pendingBurnRetry && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                void handleRetryBurn();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] border border-[var(--red-6)] bg-[var(--bg-surface)] text-[var(--red-11)] hover:bg-[var(--red-2)] text-xs font-semibold shrink-0"
            >
              <Flame className="w-3.5 h-3.5" />
              <span>{isId ? 'Hapus Paket dari RAM Sekarang' : 'Retry RAM Burn Now'}</span>
            </button>
          )}
        </div>
      )}

      {/* Sync Compare & Resolve Panel (Gabung vs Timpa) */}
      {comparison && decryptedIncoming && (
        <div className="p-4 rounded-[10px] border-2 border-[var(--accent-6)] bg-[var(--bg-surface-subtle)] space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent-primary)] font-semibold">
                {isId ? 'PRATINJAU & RESOLUSI SINKRONISASI' : 'SYNC PREVIEW & CONFLICT RESOLUTION'}
              </p>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                {isId
                  ? `Data dari ${comparison.sourceDeviceLabel} (${comparison.totalIncomingProjects} proyek, ${comparison.totalIncomingTasks} tugas)`
                  : `Incoming from ${comparison.sourceDeviceLabel} (${comparison.totalIncomingProjects} projects, ${comparison.totalIncomingTasks} tasks)`}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setDecryptedIncoming(null);
                setComparison(null);
              }}
              className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              aria-label="Cancel sync preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
            <div className="p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <span className="text-[10px] text-[var(--text-tertiary)] block">
                {isId ? 'PROYEK BARU' : 'NEW PROJECTS'}
              </span>
              <strong className="text-sm text-emerald-600 dark:text-emerald-400">
                +{comparison.addedProjects.length}
              </strong>
            </div>
            <div className="p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <span className="text-[10px] text-[var(--text-tertiary)] block">
                {isId ? 'BERBEDA (KONFLIK)' : 'DIFFERENCES'}
              </span>
              <strong className="text-sm text-[var(--accent-primary)]">
                {comparison.conflictingProjects.length}
              </strong>
            </div>
            <div className="p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <span className="text-[10px] text-[var(--text-tertiary)] block">
                {isId ? 'HANYA DI LOKAL' : 'LOCAL ONLY'}
              </span>
              <strong className="text-sm text-[var(--text-primary)]">
                {comparison.localOnlyProjects.length}
              </strong>
            </div>
            <div className="p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <span className="text-[10px] text-[var(--text-tertiary)] block">
                {isId ? 'IDENTIK' : 'IDENTICAL'}
              </span>
              <strong className="text-sm text-[var(--text-secondary)]">
                {comparison.identicalProjects.length}
              </strong>
            </div>
          </div>

          {comparison.conflictingProjects.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {isId
                  ? 'Pilih versi yang dipertahankan untuk proyek yang berbeda (mode Gabung):'
                  : 'Choose which version to keep for differing projects (Smart Merge):'}
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {comparison.conflictingProjects.map((diff) => {
                  const chosen = conflictChoices[diff.projectId] || 'incoming';
                  return (
                    <div
                      key={diff.projectId}
                      className="p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-primary)] truncate">
                          {diff.projectName}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] font-mono">
                          {isId ? 'Lokal' : 'Local'}: {diff.localTaskCount} task ·{' '}
                          {isId ? 'Masuk' : 'Incoming'}: {diff.incomingTaskCount} task
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setConflictChoices((prev) => ({
                              ...prev,
                              [diff.projectId]: 'incoming',
                            }))
                          }
                          className={`px-2.5 py-1 rounded-[5px] text-[11px] font-medium border ${
                            chosen === 'incoming'
                              ? 'border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-semibold'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {isId ? 'Pakai Data Masuk' : 'Use Incoming'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConflictChoices((prev) => ({
                              ...prev,
                              [diff.projectId]: 'local',
                            }))
                          }
                          className={`px-2.5 py-1 rounded-[5px] text-[11px] font-medium border ${
                            chosen === 'local'
                              ? 'border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-semibold'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {isId ? 'Pertahankan Lokal' : 'Keep Local'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => {
                void handleApplyResolvedSync('smart_merge');
              }}
              className="tactile-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>{isId ? 'Gabung Cerdas (Disarankan)' : 'Smart Merge (Recommended)'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void handleApplyResolvedSync('overwrite_local');
              }}
              className="tactile-btn-secondary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Replace className="w-3.5 h-3.5" />
              <span>
                {isId ? 'Timpa Lokal dengan Data Masuk' : 'Overwrite Local with Incoming'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDecryptedIncoming(null);
                setComparison(null);
              }}
              className="px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {isId ? 'Batalkan' : 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
