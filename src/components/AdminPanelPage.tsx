import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AuthAccountSummary, useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { TACTILE_WELL_COMPACT, TACTILE_WELL_INPUT } from './ui/TactileUI';
import { AdminSecurityPanel, type AdminSecurityStatusData } from './AdminSecurityPanel';

interface AdminCodeSummary {
  id: string;
  codePreview: string;
  label: string;
  assignedAccountId: string | null;
  assignedEmail: string | null;
  maxDevices: number;
  usedDeviceCount: number;
  boundAccountCount: number;
  status: 'active' | 'revoked' | 'expired';
  expiresAtIso: string | null;
  createdAtIso: string;
  createdBy: string;
}

interface AdminOverviewData {
  stats: {
    totalAccounts: number;
    pendingAccounts: number;
    activeAccounts: number;
    suspendedAccounts: number;
    totalBoundDevices: number;
    activeCodes: number;
  };
  accounts: AuthAccountSummary[];
  codes: AdminCodeSummary[];
  security?: AdminSecurityStatusData;
  serverTimeIso: string;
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

export const AdminPanelPage: React.FC = () => {
  const { sessionToken, isSuperAdmin, setPendingAccessRequestsCount } = useAuth();
  const { preferences, pushToast } = useWorkspace();
  const isId = (preferences.language || 'id') === 'id';

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'members' | 'codes' | 'security'>('members');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'suspended'>(
    'all'
  );
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(null);
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<string | null>(null);

  // Newly generated unique code banner (plaintext shown for 1-click copy)
  const [issuedCodeBanner, setIssuedCodeBanner] = useState<{
    plainCode: string;
    recipient: string;
    maxDevices: number;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Per-pending-request device quota picker
  const [pendingDeviceQuota, setPendingDeviceQuota] = useState<Record<string, number>>({});

  // Manual new code generator state
  const [newCodeLabel, setNewCodeLabel] = useState('');
  const [newCodeEmail, setNewCodeEmail] = useState('');
  const [newCodeMaxDevices, setNewCodeMaxDevices] = useState(2);
  const [newCodeExpiresDays, setNewCodeExpiresDays] = useState<string>('0');

  const fetchOverview = useCallback(async () => {
    if (!sessionToken || !isSuperAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as AdminOverviewData & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memuat data Panel Administrator.');
        return;
      }
      setOverview(data);
      setPendingAccessRequestsCount(data.stats?.pendingAccounts || 0);
    } catch {
      setErrorMsg('Tidak dapat menghubungi server VPS.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, isSuperAdmin, setPendingAccessRequestsCount]);

  useEffect(() => {
    if (!sessionToken || !isSuperAdmin) return undefined;
    let cancelled = false;
    async function loadInitial() {
      try {
        const res = await fetch('/api/admin/overview', {
          headers: { Authorization: `Bearer ${sessionToken}` },
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => ({}))) as AdminOverviewData & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setErrorMsg(data.error || 'Gagal memuat data Panel Administrator.');
          return;
        }
        setOverview(data);
        setPendingAccessRequestsCount(data.stats?.pendingAccounts || 0);
      } catch {
        if (!cancelled) setErrorMsg('Tidak dapat menghubungi server VPS.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [sessionToken, isSuperAdmin, setPendingAccessRequestsCount]);

  const copyToClipboard = async (text: string, keyId: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(keyId);
      pushToast(isId ? 'Kode Unik disalin' : 'Unique Code copied', text, 'accent');
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      pushToast(isId ? 'Gagal menyalin' : 'Copy failed', text, 'warning');
    }
  };

  const handleActivateMember = async (acc: AuthAccountSummary, issueCode = true) => {
    if (!sessionToken) return;
    const maxDevices = pendingDeviceQuota[acc.id] || acc.maxDevices || 2;
    setBusyId(`act_${acc.id}`);
    try {
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(acc.id)}/activate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ maxDevices, issueCode }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        plainCode?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        pushToast(isId ? 'Gagal aktivasi' : 'Activation failed', data.error, 'warning');
        return;
      }
      if (data.plainCode) {
        setIssuedCodeBanner({
          plainCode: data.plainCode,
          recipient: `${acc.displayName} (${acc.email})`,
          maxDevices,
        });
      }
      pushToast(
        isId ? 'Member diaktifkan' : 'Member activated',
        data.plainCode
          ? isId
            ? `Kode Unik dibuat untuk ${acc.email} (maks. ${maxDevices} perangkat).`
            : `Unique Code issued for ${acc.email} (max ${maxDevices} devices).`
          : `${acc.email} aktif.`,
        'accent'
      );
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSuspend = async (acc: AuthAccountSummary) => {
    if (!sessionToken) return;
    const nextStatus = acc.status === 'suspended' ? 'active' : 'suspended';
    setBusyId(`status_${acc.id}`);
    try {
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(acc.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        pushToast(
          isId ? 'Gagal memperbarui status' : 'Status update failed',
          data.error,
          'warning'
        );
        return;
      }
      pushToast(
        nextStatus === 'suspended'
          ? isId
            ? 'Akun ditangguhkan'
            : 'Account suspended'
          : isId
            ? 'Akun diaktifkan kembali'
            : 'Account reactivated',
        acc.email,
        nextStatus === 'suspended' ? 'warning' : 'accent'
      );
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateMaxDevices = async (acc: AuthAccountSummary, nextMax: number) => {
    if (!sessionToken) return;
    const clamped = Math.max(1, Math.min(20, nextMax));
    setBusyId(`quota_${acc.id}`);
    try {
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(acc.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ maxDevices: clamped }),
      });
      if (res.ok) {
        await fetchOverview();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeDevice = async (accountId: string, deviceId: string, deviceLabel: string) => {
    if (!sessionToken) return;
    setBusyId(`revdev_${deviceId}`);
    try {
      const res = await fetch(
        `/api/admin/accounts/${encodeURIComponent(accountId)}/devices/${encodeURIComponent(deviceId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${sessionToken}` },
        }
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        pushToast(
          isId ? 'Gagal mencabut perangkat' : 'Device revoke failed',
          data.error,
          'warning'
        );
        return;
      }
      pushToast(
        isId ? 'Perangkat dicabut' : 'Device revoked',
        `${deviceLabel} diputus dari sesi aktif.`,
        'warning'
      );
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMember = async (acc: AuthAccountSummary) => {
    if (!sessionToken || acc.role === 'super_admin') return;
    setBusyId(`del_${acc.id}`);
    try {
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(acc.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        removedDevicesCount?: number;
        removedCodesCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        pushToast(
          isId ? 'Gagal menghapus member' : 'Failed to delete member',
          data.error,
          'warning'
        );
        return;
      }
      setConfirmDeleteAccountId(null);
      if (expandedAccountId === acc.id) setExpandedAccountId(null);
      pushToast(
        isId ? 'Member dihapus permanen' : 'Member permanently deleted',
        isId
          ? `${acc.email} dihapus (${data.removedDevicesCount ?? 0} perangkat, ${data.removedCodesCount ?? 0} kode unik & buffer RAM dibersihkan).`
          : `${acc.email} removed (${data.removedDevicesCount ?? 0} devices, ${data.removedCodesCount ?? 0} unique codes & RAM buffer purged).`,
        'accent'
      );
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateManualCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setBusyId('create_code');
    try {
      const expiresInDays = Number(newCodeExpiresDays) > 0 ? Number(newCodeExpiresDays) : null;
      const res = await fetch('/api/admin/codes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          label: newCodeLabel.trim() || newCodeEmail.trim() || 'Kode Undangan Member',
          assignedEmail: newCodeEmail.trim() || null,
          maxDevices: newCodeMaxDevices,
          expiresInDays,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        plainCode?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.plainCode) {
        pushToast(isId ? 'Gagal membuat kode' : 'Code generation failed', data.error, 'warning');
        return;
      }
      setIssuedCodeBanner({
        plainCode: data.plainCode,
        recipient: newCodeEmail.trim() || newCodeLabel.trim() || 'Invite Member',
        maxDevices: newCodeMaxDevices,
      });
      setNewCodeLabel('');
      setNewCodeEmail('');
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleRevealAndCopyCode = async (codeId: string) => {
    if (!sessionToken) return;
    setBusyId(`reveal_${codeId}`);
    try {
      const res = await fetch(`/api/admin/codes/${encodeURIComponent(codeId)}/reveal`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        plainCode?: string;
        error?: string;
      };
      if (!res.ok || !data.plainCode) {
        pushToast(isId ? 'Gagal membaca kode' : 'Unable to reveal code', data.error, 'warning');
        return;
      }
      await copyToClipboard(data.plainCode, codeId);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeCode = async (codeId: string) => {
    if (!sessionToken) return;
    setBusyId(`revcode_${codeId}`);
    try {
      const res = await fetch(`/api/admin/codes/${encodeURIComponent(codeId)}/revoke`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (res.ok) {
        pushToast(isId ? 'Kode Unik dicabut' : 'Unique Code revoked', undefined, 'warning');
        await fetchOverview();
      }
    } finally {
      setBusyId(null);
    }
  };

  const pendingAccounts = useMemo(
    () => (overview?.accounts || []).filter((a) => a.status === 'pending'),
    [overview?.accounts]
  );

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (overview?.accounts || []).filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.displayName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.workspaceLabel.toLowerCase().includes(q)
      );
    });
  }, [overview?.accounts, searchQuery, statusFilter]);

  if (!isSuperAdmin) {
    return (
      <div className="tactile-card p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-[var(--red-9)] mx-auto" />
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {isId
            ? 'Akses Terbatas — Khusus Super Administrator'
            : 'Restricted — Super Administrator Only'}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          {isId
            ? 'Halaman ini hanya dapat diakses menggunakan sesi akun Super Administrator terverifikasi.'
            : 'This page requires an authenticated Super Administrator session.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pb-5 border-b border-[var(--border-subtle)] flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.08em] text-[var(--accent-primary)] font-semibold mb-1">
            <Shield className="w-3.5 h-3.5" />
            <span>
              {isId ? 'KONTROL AKSES VPS · INVITE-ONLY' : 'VPS ACCESS CONTROL · INVITE-ONLY'}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {isId ? 'Panel Administrator' : 'Administrator Panel'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {isId
              ? 'Kelola pendaftaran member baru, terbitkan Kode Unik Aktivasi, atur batas perangkat sync, dan pantau fingerprint perangkat aktif.'
              : 'Approve member requests, issue Unique Activation Codes, configure device quotas, and monitor bound device fingerprints.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void fetchOverview();
          }}
          disabled={loading}
          className="tactile-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isId ? 'Segarkan Data' : 'Refresh'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/60 text-xs text-[var(--red-11)]">
          {errorMsg}
        </div>
      )}

      {/* Newly Issued Unique Code Highlight Banner */}
      {issuedCodeBanner && (
        <section className="p-4 rounded-[10px] border-2 border-[var(--accent-6)] bg-[var(--accent-tint)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--accent-primary)] font-semibold">
              {isId ? 'KODE UNIK SIAP DIKIRIM KE MEMBER' : 'UNIQUE CODE READY TO SHARE'}
            </p>
            <p className="font-mono text-lg sm:text-xl font-bold tracking-[0.08em] text-[var(--text-primary)] select-all">
              {issuedCodeBanner.plainCode}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {isId
                ? `Untuk: ${issuedCodeBanner.recipient} · Kuota: maks. ${issuedCodeBanner.maxDevices} perangkat sync.`
                : `For: ${issuedCodeBanner.recipient} · Quota: max ${issuedCodeBanner.maxDevices} sync devices.`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void copyToClipboard(issuedCodeBanner.plainCode, 'banner');
              }}
              className="tactile-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              {copiedKey === 'banner' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{isId ? 'Salin Kode Unik' : 'Copy Code'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIssuedCodeBanner(null)}
              className="p-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              aria-label="Close banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* KPI Metrics Ledger */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="tactile-card p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
            {isId ? 'Menunggu Aktivasi' : 'Pending Queue'}
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              (overview?.stats.pendingAccounts || 0) > 0
                ? 'text-[var(--accent-primary)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {overview?.stats.pendingAccounts ?? 0}
          </p>
        </div>
        <div className="tactile-card p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
            {isId ? 'Member Aktif' : 'Active Members'}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {overview?.stats.activeAccounts ?? 0}
          </p>
        </div>
        <div className="tactile-card p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
            {isId ? 'Ditangguhkan' : 'Suspended'}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {overview?.stats.suspendedAccounts ?? 0}
          </p>
        </div>
        <div className="tactile-card p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
            {isId ? 'Perangkat Terikat' : 'Bound Devices'}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {overview?.stats.totalBoundDevices ?? 0}
          </p>
        </div>
        <div className="tactile-card p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
            {isId ? 'Kode Unik Aktif' : 'Active Codes'}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {overview?.stats.activeCodes ?? 0}
          </p>
        </div>
      </div>

      {/* Pending Access Requests Queue (Live Admin Notification Area) */}
      {pendingAccounts.length > 0 && (
        <section className="tactile-card p-5 space-y-4 border border-[var(--accent-6)]">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {isId
                  ? `Antrean Permintaan Akses Baru (${pendingAccounts.length})`
                  : `Pending Access Requests (${pendingAccounts.length})`}
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[var(--accent-primary)]">
              {isId
                ? 'Klik Aktivasi untuk langsung terbitkan Kode Unik'
                : 'Click Activate to issue a Unique Code'}
            </span>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {pendingAccounts.map((acc) => {
              const quota = pendingDeviceQuota[acc.id] || acc.maxDevices || 2;
              return (
                <div key={acc.id} className="py-3 first:pt-0 last:pb-0 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {acc.displayName}
                        </span>
                        <span className="font-mono text-xs text-[var(--text-secondary)]">
                          {acc.email}
                        </span>
                        <span className="text-[11px] text-[var(--text-tertiary)]">
                          · {acc.workspaceLabel}
                        </span>
                      </div>
                      {acc.note && (
                        <p className="text-xs text-[var(--text-secondary)] italic">
                          &ldquo;{acc.note}&rdquo;
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--text-tertiary)]">
                        {isId ? 'Diajukan pada' : 'Requested'}:{' '}
                        {formatDateTime(acc.createdAtIso, isId)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <span>{isId ? 'Batas Perangkat:' : 'Devices:'}</span>
                        <select
                          value={quota}
                          onChange={(e) =>
                            setPendingDeviceQuota((prev) => ({
                              ...prev,
                              [acc.id]: Number(e.target.value),
                            }))
                          }
                          className={`${TACTILE_WELL_COMPACT} h-8 px-2 text-xs font-mono`}
                        >
                          {[1, 2, 3, 4, 5, 8, 10].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          void handleActivateMember(acc, true);
                        }}
                        className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>
                          {busyId === `act_${acc.id}`
                            ? isId
                              ? 'Memproses…'
                              : 'Activating…'
                            : isId
                              ? 'Aktivasi & Buat Kode Unik'
                              : 'Activate & Issue Code'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          setConfirmDeleteAccountId(
                            confirmDeleteAccountId === acc.id ? null : acc.id
                          )
                        }
                        className="px-2.5 py-2 rounded-[7px] text-xs font-medium border border-[var(--red-6)] text-[var(--red-11)] hover:bg-[var(--red-2)] inline-flex items-center gap-1.5 transition-colors"
                        title={isId ? 'Tolak & hapus permintaan' : 'Reject & delete request'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isId ? 'Hapus' : 'Delete'}</span>
                      </button>
                    </div>
                  </div>

                  {confirmDeleteAccountId === acc.id && (
                    <div className="p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/65 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                      <span className="text-[var(--red-11)] leading-snug">
                        {isId
                          ? `Hapus permanen permintaan akses ${acc.email} dari server VPS?`
                          : `Permanently delete access request for ${acc.email} from VPS?`}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAccountId(null)}
                          className="tactile-btn-secondary px-2.5 py-1 text-xs"
                        >
                          {isId ? 'Batal' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => {
                            void handleDeleteMember(acc);
                          }}
                          className="px-3 py-1 rounded-[6px] bg-[var(--red-9)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          {busyId === `del_${acc.id}`
                            ? isId
                              ? 'Menghapus…'
                              : 'Deleting…'
                            : isId
                              ? 'Ya, Hapus'
                              : 'Confirm Delete'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Section Switch Tabs */}
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-2 flex-wrap">
        <button
          type="button"
          onClick={() => setActiveTab('members')}
          className={`px-3.5 py-2 rounded-[8px] text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            activeTab === 'members'
              ? 'bg-[var(--primary-bg)] text-[var(--primary-fg)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>{isId ? 'Member & Perangkat Aktif' : 'Members & Active Devices'}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('codes')}
          className={`px-3.5 py-2 rounded-[8px] text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            activeTab === 'codes'
              ? 'bg-[var(--primary-bg)] text-[var(--primary-fg)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>{isId ? 'Kode Unik Aktivasi' : 'Unique Activation Codes'}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`px-3.5 py-2 rounded-[8px] text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            activeTab === 'security'
              ? 'bg-[var(--primary-bg)] text-[var(--primary-fg)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{isId ? 'Keamanan & Pemulihan' : 'Security & Recovery'}</span>
          {overview?.security &&
            (overview.security.recoveryCodes.total === 0 ||
              overview.security.recoveryCodes.remaining <= 2) && (
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  activeTab === 'security' ? 'bg-amber-300' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
            )}
        </button>
      </div>

      {/* TAB 1: MEMBERS & DEVICES */}
      {activeTab === 'members' && (
        <section className="tactile-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isId ? 'Cari nama, email, atau workspace…' : 'Search name, email, or workspace…'
                }
                className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  ['all', isId ? 'Semua' : 'All'],
                  ['pending', isId ? 'Menunggu' : 'Pending'],
                  ['active', isId ? 'Aktif' : 'Active'],
                  ['suspended', isId ? 'Ditangguhkan' : 'Suspended'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-medium border transition-colors ${
                    statusFilter === key
                      ? 'border-[var(--accent-6)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-[8px] overflow-hidden">
            {filteredAccounts.length === 0 ? (
              <p className="p-6 text-center text-xs text-[var(--text-secondary)]">
                {isId
                  ? 'Belum ada data member yang sesuai filter.'
                  : 'No members match the current filter.'}
              </p>
            ) : (
              filteredAccounts.map((acc) => {
                const isExpanded = expandedAccountId === acc.id;
                return (
                  <div key={acc.id} className="bg-[var(--bg-surface)]">
                    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[var(--text-primary)]">
                            {acc.displayName}
                          </span>
                          <span className="font-mono text-xs text-[var(--text-secondary)]">
                            {acc.email}
                          </span>
                          {acc.role === 'super_admin' && (
                            <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-[4px] border border-[var(--accent-6)] text-[var(--accent-primary)]">
                              SUPER ADMIN
                            </span>
                          )}
                          <span
                            className={`font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-[4px] border ${
                              acc.status === 'active'
                                ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                                : acc.status === 'pending'
                                  ? 'border-amber-500/40 text-amber-700 dark:text-amber-400'
                                  : 'border-[var(--red-6)] text-[var(--red-11)]'
                            }`}
                          >
                            {acc.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                          <span>{acc.workspaceLabel}</span>
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Clock className="w-3 h-3 text-[var(--text-tertiary)]" />
                            {isId ? 'Login terakhir:' : 'Last login:'}{' '}
                            {formatDateTime(acc.lastLoginAtIso, isId)}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Laptop className="w-3 h-3 text-[var(--text-tertiary)]" />
                            {acc.activeDeviceCount}/{acc.maxDevices}{' '}
                            {isId ? 'perangkat' : 'devices'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {acc.role !== 'super_admin' && (
                          <div className="inline-flex items-center border border-[var(--border-subtle)] rounded-[6px] overflow-hidden text-xs font-mono">
                            <button
                              type="button"
                              disabled={busyId !== null || acc.maxDevices <= 1}
                              onClick={() => {
                                void handleUpdateMaxDevices(acc, acc.maxDevices - 1);
                              }}
                              className="px-2 py-1 hover:bg-[var(--bg-surface-subtle)] disabled:opacity-35"
                              title={isId ? 'Kurangi batas perangkat' : 'Decrease max devices'}
                            >
                              −
                            </button>
                            <span className="px-2 py-1 text-[11px] bg-[var(--bg-surface-subtle)] border-x border-[var(--border-subtle)]">
                              {acc.maxDevices} dev
                            </span>
                            <button
                              type="button"
                              disabled={busyId !== null || acc.maxDevices >= 20}
                              onClick={() => {
                                void handleUpdateMaxDevices(acc, acc.maxDevices + 1);
                              }}
                              className="px-2 py-1 hover:bg-[var(--bg-surface-subtle)] disabled:opacity-35"
                              title={isId ? 'Tambah batas perangkat' : 'Increase max devices'}
                            >
                              +
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedAccountId(isExpanded ? null : acc.id)}
                          className="tactile-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Laptop className="w-3.5 h-3.5" />
                          <span>
                            {isId ? 'Perangkat' : 'Devices'} ({acc.devices.length})
                          </span>
                        </button>

                        {acc.role !== 'super_admin' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() => {
                                void handleActivateMember(acc, true);
                              }}
                              className="tactile-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                              <span>
                                {acc.status === 'pending'
                                  ? isId
                                    ? 'Aktivasi + Kode'
                                    : 'Activate + Code'
                                  : isId
                                    ? 'Kode Baru'
                                    : 'New Code'}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() => {
                                void handleToggleSuspend(acc);
                              }}
                              className={`px-2.5 py-1.5 rounded-[7px] text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                                acc.status === 'suspended'
                                  ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                                  : 'border-[var(--red-6)] text-[var(--red-11)] hover:bg-[var(--red-2)]'
                              }`}
                            >
                              {acc.status === 'suspended' ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isId ? 'Aktifkan' : 'Restore'}</span>
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>{isId ? 'Suspend' : 'Suspend'}</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() =>
                                setConfirmDeleteAccountId(
                                  confirmDeleteAccountId === acc.id ? null : acc.id
                                )
                              }
                              className="px-2.5 py-1.5 rounded-[7px] text-xs font-medium border border-[var(--red-6)] text-[var(--red-11)] hover:bg-[var(--red-2)] inline-flex items-center gap-1.5 transition-colors"
                              title={
                                isId
                                  ? 'Hapus permanen member dari VPS'
                                  : 'Permanently delete member from VPS'
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{isId ? 'Hapus' : 'Delete'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Inline Two-Step Permanent Delete Confirmation */}
                    {confirmDeleteAccountId === acc.id && acc.role !== 'super_admin' && (
                      <div className="mx-4 mb-4 p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/65 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-[var(--red-11)]">
                            {isId
                              ? `Hapus permanen member ${acc.displayName} (${acc.email})?`
                              : `Permanently delete member ${acc.displayName} (${acc.email})?`}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {isId
                              ? 'Akun, seluruh perangkat terdaftar, kode unik terkait, dan paket RAM transit di VPS akan dihapus. Data lokal di perangkat pengguna tetap aman.'
                              : 'Removes the account, all bound devices, assigned unique codes, and any RAM transit drop on VPS. Local device data stays untouched.'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAccountId(null)}
                            className="tactile-btn-secondary px-3 py-1.5 text-xs"
                          >
                            {isId ? 'Batal' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => {
                              void handleDeleteMember(acc);
                            }}
                            className="px-3 py-1.5 rounded-[7px] bg-[var(--red-9)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                          >
                            {busyId === `del_${acc.id}`
                              ? isId
                                ? 'Menghapus…'
                                : 'Deleting…'
                              : isId
                                ? 'Ya, Hapus Permanen'
                                : 'Yes, Delete Permanently'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Expanded Bound Devices List */}
                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
                          {isId
                            ? 'Daftar Fingerprint Perangkat Terikat'
                            : 'Bound Device Fingerprints'}
                        </p>
                        {acc.devices.length === 0 ? (
                          <p className="text-xs text-[var(--text-secondary)]">
                            {isId
                              ? 'Belum ada perangkat yang diikat menggunakan Kode Unik.'
                              : 'No devices bound with a Unique Code yet.'}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {acc.devices.map((dev) => (
                              <div
                                key={dev.deviceId}
                                className="p-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {dev.label}
                                    </span>
                                    <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                                      {dev.deviceId}
                                    </span>
                                    {!dev.active && (
                                      <span className="font-mono text-[10px] text-[var(--red-11)] uppercase">
                                        {isId ? 'DICABUT' : 'REVOKED'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-[var(--text-secondary)]">
                                    {isId ? 'Terdaftar' : 'Bound'}:{' '}
                                    {formatDateTime(dev.boundAtIso, isId)} ·{' '}
                                    {isId ? 'Terakhir aktif' : 'Last seen'}:{' '}
                                    {formatDateTime(dev.lastSeenIso, isId)}
                                  </p>
                                </div>
                                {dev.active && (
                                  <button
                                    type="button"
                                    disabled={busyId !== null}
                                    onClick={() => {
                                      void handleRevokeDevice(acc.id, dev.deviceId, dev.label);
                                    }}
                                    className="px-2.5 py-1 rounded-[6px] border border-[var(--red-6)] text-[var(--red-11)] hover:bg-[var(--red-2)] text-[11px] font-medium inline-flex items-center gap-1"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>{isId ? 'Cabut Perangkat' : 'Revoke Device'}</span>
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* TAB 2: UNIQUE ACTIVATION CODES */}
      {activeTab === 'codes' && (
        <div className="space-y-5">
          {/* Issue New Unique Code Form */}
          <section className="tactile-card p-5 space-y-4">
            <div className="pb-3 border-b border-[var(--border-subtle)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {isId ? 'Terbitkan Kode Unik Aktivasi Baru' : 'Generate New Unique Activation Code'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {isId
                  ? 'Kode Unik mengikat fingerprint perangkat saat pertama kali login dan langsung membatasi jumlah perangkat yang dapat melakukan sync.'
                  : 'Unique Codes bind a user’s device fingerprint on first entry and enforce their maximum cross-device sync quota.'}
              </p>
            </div>

            <form
              onSubmit={handleCreateManualCode}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isId ? 'Label / Keterangan' : 'Label / Note'}
                </label>
                <input
                  type="text"
                  value={newCodeLabel}
                  onChange={(e) => setNewCodeLabel(e.target.value)}
                  placeholder={isId ? 'Mis. Tim Sipil — Budi' : 'e.g. Ops Lead — Sarah'}
                  className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isId ? 'Email Khusus (Opsional)' : 'Assigned Email (Optional)'}
                </label>
                <input
                  type="email"
                  value={newCodeEmail}
                  onChange={(e) => setNewCodeEmail(e.target.value)}
                  placeholder="member@company.com"
                  className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isId ? 'Batas Perangkat Sync' : 'Max Sync Devices'}
                </label>
                <select
                  value={newCodeMaxDevices}
                  onChange={(e) => setNewCodeMaxDevices(Number(e.target.value))}
                  className={`w-full h-9 px-2.5 text-xs font-mono ${TACTILE_WELL_COMPACT}`}
                >
                  {[1, 2, 3, 4, 5, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} {isId ? 'Perangkat' : 'Devices'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isId ? 'Masa Berlaku Kode' : 'Code Expiry'}
                </label>
                <select
                  value={newCodeExpiresDays}
                  onChange={(e) => setNewCodeExpiresDays(e.target.value)}
                  className={`w-full h-9 px-2.5 text-xs ${TACTILE_WELL_COMPACT}`}
                >
                  <option value="0">{isId ? 'Tanpa Batas Waktu' : 'Never Expires'}</option>
                  <option value="7">{isId ? '7 Hari' : '7 Days'}</option>
                  <option value="30">{isId ? '30 Hari' : '30 Days'}</option>
                  <option value="90">{isId ? '90 Hari' : '90 Days'}</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={busyId !== null}
                className="h-9 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isId ? 'Buat Kode Unik' : 'Issue Code'}</span>
              </button>
            </form>
          </section>

          {/* Codes Ledger */}
          <section className="tactile-card p-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase font-mono tracking-wider text-[var(--text-tertiary)]">
              {isId
                ? `Riwayat Kode Unik (${overview?.codes.length || 0})`
                : `Issued Codes (${overview?.codes.length || 0})`}
            </h3>

            <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-[8px] overflow-hidden">
              {(overview?.codes || []).length === 0 ? (
                <p className="p-6 text-center text-xs text-[var(--text-secondary)]">
                  {isId ? 'Belum ada Kode Unik yang diterbitkan.' : 'No Unique Codes issued yet.'}
                </p>
              ) : (
                (overview?.codes || []).map((code) => (
                  <div
                    key={code.id}
                    className="p-3.5 bg-[var(--bg-surface)] flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-semibold text-sm text-[var(--text-primary)]">
                          {code.codePreview}
                        </span>
                        <span
                          className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded-[4px] border ${
                            code.status === 'active'
                              ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                              : 'border-[var(--red-6)] text-[var(--red-11)]'
                          }`}
                        >
                          {code.status}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {code.usedDeviceCount}/{code.maxDevices}{' '}
                          {isId ? 'perangkat terpakai' : 'devices used'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {code.label}
                        {code.assignedEmail ? ` · ${code.assignedEmail}` : ''}
                        {code.expiresAtIso
                          ? ` · ${isId ? 'Berakhir' : 'Expires'} ${formatDateTime(code.expiresAtIso, isId)}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          void handleRevealAndCopyCode(code.id);
                        }}
                        className="tactile-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                      >
                        {copiedKey === code.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{isId ? 'Salin Kode' : 'Copy Code'}</span>
                      </button>

                      {code.status === 'active' && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => {
                            void handleRevokeCode(code.id);
                          }}
                          className="px-3 py-1.5 rounded-[7px] border border-[var(--red-6)] text-[var(--red-11)] hover:bg-[var(--red-2)] text-xs font-medium inline-flex items-center gap-1.5"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>{isId ? 'Cabut' : 'Revoke'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
      {/* TAB 3: SUPER ADMIN SECURITY & RECOVERY */}
      {activeTab === 'security' && sessionToken && (
        <AdminSecurityPanel
          sessionToken={sessionToken}
          security={overview?.security ?? null}
          isId={isId}
          onSecurityUpdated={(nextSecurity) => {
            setOverview((prev) => (prev ? { ...prev, security: nextSecurity } : prev));
          }}
          onNotify={(title, message, tone) => {
            pushToast(title, message, tone);
          }}
        />
      )}
    </div>
  );
};
