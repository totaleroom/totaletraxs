import React from 'react';
import { FolderCheck, Lock, RefreshCw, RotateCcw, WifiOff } from 'lucide-react';
import { DitherSurface } from './ui/DitherSurface';
import { TotaleTraxsLogo } from './ui/TotaleTraxsLogo';
import type { OnlineGateState } from '../hooks/useOnlineGate';
import type { VaultMetaRecord } from '../lib/localVault';

interface OfflineLockScreenProps {
  onlineGate: OnlineGateState;
  vaultMeta: VaultMetaRecord | null;
  lastSavedIso: string;
  language?: 'en' | 'id';
  onReturnToPortal: () => void;
}

export const OfflineLockScreen: React.FC<OfflineLockScreenProps> = ({
  onlineGate,
  vaultMeta,
  lastSavedIso,
  language = 'en',
  onReturnToPortal,
}) => {
  const isId = language === 'id';
  const savedTime = lastSavedIso
    ? new Date(lastSavedIso).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-lock-heading"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 overflow-hidden select-none"
    >
      {/* Dramatic full-motion dither curtain */}
      <div className="absolute inset-0 bg-[#0d0c0c]">
        <DitherSurface
          preset="dramatic-portal"
          seed={42}
          animated
          pixelScale={4}
          speed={0.45}
          intensity={0.75}
          className="opacity-70"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/55 to-black/75 backdrop-blur-[3px]"
          aria-hidden="true"
        />
      </div>

      {/* Crisp Editorial Lock Card */}
      <div className="relative z-10 w-full max-w-md bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-[12px] shadow-2xl overflow-hidden animate-plane-modal">
        {/* Top Signal Strip */}
        <div className="px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <TotaleTraxsLogo height={13} />
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--red-11)]">
            <span className="w-2 h-2 rounded-full bg-[var(--red-9)] animate-pulse" />
            <span>{isId ? 'OFFLINE LOCK' : 'CONNECTION LOCK'}</span>
          </span>
        </div>

        <div className="p-6 space-y-5">
          {/* Headline */}
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.08em] text-[var(--accent-primary)]">
              <Lock className="w-3.5 h-3.5" />
              <span>{isId ? 'Koneksi Internet Diperlukan' : 'Active Internet Required'}</span>
            </div>
            <h2
              id="offline-lock-heading"
              className="font-display text-2xl leading-[1.15] tracking-tight text-[var(--text-primary)]"
            >
              {isId
                ? 'Workspace dikunci sementara karena koneksi terputus.'
                : 'Workspace locked while internet connection is offline.'}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {onlineGate.failureReason ||
                (isId
                  ? 'Totale Traxs memerlukan koneksi aktif ke Core VPS agar dapat digunakan. Layar akan terbuka otomatis begitu internet kembali tersambung.'
                  : 'Totale Traxs requires an active connection to the core server. Your session will unlock automatically as soon as connectivity returns.')}
            </p>
          </div>

          {/* Non-destructive Local Vault Reassurance */}
          <div className="p-3.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <FolderCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{isId ? 'Data Lokal Anda 100% Aman' : 'Your Local Data Is Safe'}</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-tertiary)]">
                {savedTime}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {isId
                ? `Seluruh proyek dan perubahan terakhir tetap tersimpan utuh di ${
                    vaultMeta?.folderName
                      ? `folder "${vaultMeta.folderName}"`
                      : 'Local Vault perangkat Anda'
                  }. Tidak ada data yang hilang.`
                : `All projects and recent edits remain safely preserved in ${
                    vaultMeta?.folderName
                      ? `folder "${vaultMeta.folderName}"`
                      : 'your Local Device Vault'
                  }. Zero work is lost.`}
            </p>
          </div>

          {/* Auto-Reconnect Status & Controls */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                void onlineGate.checkNow();
              }}
              disabled={onlineGate.isChecking}
              className="w-full h-10 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-70"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${onlineGate.isChecking ? 'animate-spin' : ''}`} />
              <span>
                {onlineGate.isChecking
                  ? isId
                    ? 'Memeriksa Koneksi ke Core VPS…'
                    : 'Checking Core Connection…'
                  : isId
                    ? 'Cek Koneksi Sekarang'
                    : 'Check Connection Now'}
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isId ? 'Memeriksa otomatis setiap 4 detik…' : 'Auto-reconnecting every 4s…'}
                </span>
              </span>
              <button
                type="button"
                onClick={onReturnToPortal}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{isId ? 'Portal Welcome' : 'Welcome Portal'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
