import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FolderCheck,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Laptop,
  Monitor,
  Moon,
  RefreshCw,
  Share,
  ShieldCheck,
  Sun,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { DitherSurface } from './ui/DitherSurface';
import { TotaleTraxsLogo } from './ui/TotaleTraxsLogo';
import { TACTILE_WELL_INPUT } from './ui/TactileUI';
import { useWorkspace } from '../context/WorkspaceContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { OnlineGateState } from '../hooks/useOnlineGate';
import { formatByteSize } from '../lib/localVault';
import type { ThemeMode } from '../types/project';

interface WelcomePortalPageProps {
  onlineGate: OnlineGateState;
  onEnterWorkspace: () => void;
}

const THEME_CYCLE: ThemeMode[] = ['light', 'dark', 'system'];

export const WelcomePortalPage: React.FC<WelcomePortalPageProps> = ({
  onlineGate,
  onEnterWorkspace,
}) => {
  const {
    user,
    vaultMeta,
    vaultEnv,
    vaultStorageBytes,
    vaultPermissionState,
    projects,
    tasks,
    preferences,
    updatePreferences,
    updateLocalProfile,
    connectNativeVaultFolder,
    connectBrowserVault,
    unlockPersistedVaultFolder,
  } = useWorkspace();

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const lang = preferences.language || 'en';
  const isId = lang === 'id';
  const themeMode: ThemeMode = preferences.themeMode || 'light';
  const ThemeIcon = themeMode === 'dark' ? Moon : themeMode === 'system' ? Monitor : Sun;

  const isReturningConfigured = Boolean(vaultMeta?.configured);

  const [isReconfiguring, setIsReconfiguring] = useState(false);
  const [displayName, setDisplayName] = useState(
    user?.displayName || preferences.displayName || 'Alex Rivera'
  );
  const [workspaceLabel, setWorkspaceLabel] = useState(
    user?.workspaceLabel || 'Engineering Studio'
  );
  const [browserFolderName, setBrowserFolderName] = useState(
    vaultMeta?.folderName || 'TotaleTraxs-Vault'
  );
  const [showBrowserVaultFallback, setShowBrowserVaultFallback] = useState(
    !vaultEnv.canUseNativeFolderPicker
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [portalNotice, setPortalNotice] = useState<{
    tone: 'error' | 'info' | 'success';
    text: string;
  } | null>(null);
  const [showDesktopInstallGuide, setShowDesktopInstallGuide] = useState(false);

  const activeProjectsCount = useMemo(
    () => projects.filter((p) => p.status !== 'archived').length,
    [projects]
  );

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(themeMode);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    void updatePreferences({ themeMode: next });
  };

  const toggleLanguage = () => {
    void updatePreferences({ language: isId ? 'en' : 'id' });
  };

  const handlePickOsFolder = async () => {
    const cleanedName = displayName.trim();
    if (!cleanedName) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Masukkan Nama Operator terlebih dahulu sebelum memilih folder.'
          : 'Please enter your Operator Name before linking a local folder.',
      });
      return;
    }

    setBusyAction('picking_folder');
    setPortalNotice(null);

    const res = await connectNativeVaultFolder({
      displayName: cleanedName,
      workspaceLabel: workspaceLabel.trim() || 'Primary Studio',
    });

    setBusyAction(null);

    if (res.cancelled) return;

    if (!res.ok) {
      if (res.iframeBlocked) {
        setShowBrowserVaultFallback(true);
      }
      setPortalNotice({
        tone: 'error',
        text:
          res.error ||
          (isId ? 'Gagal menautkan folder lokal.' : 'Unable to link the selected local folder.'),
      });
      return;
    }

    setIsReconfiguring(false);
    setPortalNotice({
      tone: 'success',
      text: res.loadedExisting
        ? isId
          ? `Vault lama ditemukan dan dimuat dari folder "${res.folderName}".`
          : `Existing vault detected and loaded from "${res.folderName}".`
        : isId
        ? `Struktur folder "${res.folderName}" berhasil dibuat (projects/, workspace/, backups/).`
        : `Local vault structure initialized inside "${res.folderName}" (projects/, workspace/, backups/).`,
    });
  };

  const handleInitBrowserVault = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedName = displayName.trim();
    if (!cleanedName) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Masukkan Nama Operator terlebih dahulu.'
          : 'Please enter your Operator Name first.',
      });
      return;
    }

    setBusyAction('browser_vault');
    setPortalNotice(null);

    const res = await connectBrowserVault(browserFolderName, {
      displayName: cleanedName,
      workspaceLabel: workspaceLabel.trim() || 'Primary Studio',
    });

    setBusyAction(null);

    if (!res.ok) {
      setPortalNotice({
        tone: 'error',
        text: res.error || 'Unable to initialize managed browser vault.',
      });
      return;
    }

    setIsReconfiguring(false);
    setPortalNotice({
      tone: 'success',
      text: isId
        ? `Managed Device Vault "${res.folderName}" siap digunakan.`
        : `Managed Device Vault "${res.folderName}" is ready.`,
    });
  };

  const handleUnlockAndEnter = async () => {
    setPortalNotice(null);

    if (!onlineGate.isOnline) {
      setBusyAction('checking_online');
      const ok = await onlineGate.checkNow();
      setBusyAction(null);
      if (!ok) {
        setPortalNotice({
          tone: 'error',
          text: isId
            ? 'Koneksi internet aktif diperlukan untuk masuk ke Totale Traxs.'
            : 'An active internet connection is required to enter Totale Traxs.',
        });
        return;
      }
    }

    if (!vaultMeta?.configured) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Pilih atau buat folder Local Vault terlebih dahulu.'
          : 'Please select or create a Local Vault folder first.',
      });
      return;
    }

    setBusyAction('entering');
    if (
      displayName.trim() &&
      (displayName.trim() !== user?.displayName ||
        workspaceLabel.trim() !== user?.workspaceLabel)
    ) {
      await updateLocalProfile({
        displayName: displayName.trim(),
        workspaceLabel: workspaceLabel.trim() || 'Primary Studio',
      });
    }

    const unlockRes = await unlockPersistedVaultFolder();
    setBusyAction(null);

    if (!unlockRes.ok) {
      if (unlockRes.needsRepick) {
        setIsReconfiguring(true);
      }
      setPortalNotice({
        tone: 'error',
        text:
          unlockRes.error ||
          (isId
            ? 'Izin folder lokal diperlukan. Klik lagi atau pilih ulang folder Anda.'
            : 'Folder write permission is required. Click again or re-select your folder.'),
      });
      return;
    }

    onEnterWorkspace();
  };

  const showSetupMode = !isReturningConfigured || isReconfiguring;

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden overflow-y-auto bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Independent Full-Bleed Dramatic Full-Motion Ordered Bayer Dither Stage */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <DitherSurface
          preset="dramatic-portal"
          seed={19}
          animated
          pixelScale={3}
          speed={1.35}
          intensity={0.92}
          interactive
          className="w-full h-full"
        />
        {/* Editorial atmospheric scrim preserving vibrant dither movement while ensuring crisp contrast */}
        <div
          className="absolute inset-0 bg-gradient-to-br from-[var(--bg-canvas)]/88 via-[var(--bg-canvas)]/52 to-transparent dark:from-[#0c0b0b]/86 dark:via-[#0c0b0b]/48 dark:to-transparent"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)]/80 via-transparent to-[var(--bg-canvas)]/45 dark:from-[#0c0b0b]/85 dark:via-transparent dark:to-[#0c0b0b]/45"
          aria-hidden="true"
        />
      </div>

      {/* Top Portal Bar */}
      <header className="relative z-20 w-full border-b border-[var(--border-subtle)]/75 bg-[var(--bg-canvas)]/65 backdrop-blur-md">
        <div className="max-w-[1280px] mx-auto h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <TotaleTraxsLogo height={16} />
            <span
              className="hidden md:inline text-[var(--border-strong)] select-none"
              aria-hidden="true"
            >
              /
            </span>
            <span className="hidden md:inline font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--text-secondary)] truncate">
              {isInstalled
                ? isId
                  ? 'Desktop PWA · Local Vault'
                  : 'Desktop PWA · Local Vault'
                : isId
                ? 'Portal Masuk · Penyimpanan Lokal'
                : 'Portal Entry · Local Device Vault'}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Live Core VPS Connectivity Readout */}
            <button
              type="button"
              onClick={() => {
                void onlineGate.checkNow();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] text-[11px] font-mono transition-colors"
              title={
                isId
                  ? 'Klik untuk verifikasi ulang koneksi Core VPS'
                  : 'Click to re-verify Core VPS connection'
              }
            >
              {onlineGate.isOnline ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-[var(--text-primary)] font-semibold">ONLINE</span>
                  {onlineGate.latencyMs !== null && (
                    <span className="hidden sm:inline text-[var(--text-tertiary)] tabular-nums">
                      {onlineGate.latencyMs}ms
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-[var(--red-9)] animate-pulse shrink-0" />
                  <span className="text-[var(--red-11)] font-semibold">OFFLINE</span>
                </>
              )}
              <RefreshCw
                className={`w-3 h-3 text-[var(--text-tertiary)] ${
                  onlineGate.isChecking ? 'animate-spin' : ''
                }`}
              />
            </button>

            {/* Language Switch */}
            <button
              type="button"
              onClick={toggleLanguage}
              className="h-8 px-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] font-mono text-[11px] font-semibold text-[var(--text-primary)] transition-colors"
              aria-label="Toggle language"
            >
              {isId ? 'ID' : 'EN'}
            </button>

            {/* Theme Cycle */}
            <button
              type="button"
              onClick={cycleTheme}
              aria-label="Toggle theme"
              className="w-8 h-8 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-primary)] transition-colors"
            >
              <ThemeIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Independent Editorial Stage */}
      <main className="relative z-10 flex-1 flex items-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-[1280px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* LEFT EDITORIAL COLUMN */}
          <div className="lg:col-span-7 space-y-6 sm:space-y-8">
            <div className="space-y-4">
              <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-[0.12em] text-[var(--accent-primary)] font-semibold">
                <span>01 / ZERO VENDOR LOCK-IN</span>
                <span className="h-px flex-1 max-w-[90px] bg-[var(--accent-primary)]/45" />
                <span className="text-[var(--text-secondary)]">
                  {isId ? 'CLIENT-SPEED ENGINE' : 'CLIENT-SPEED ENGINE'}
                </span>
              </div>

              <h1 className="font-display text-[clamp(2.35rem,5vw,4.35rem)] leading-[1.03] tracking-[-0.03em] text-[var(--text-primary)]">
                {isId ? (
                  <>
                    Jadwal presisi di perangkat Anda.{' '}
                    <span className="italic text-[var(--accent-primary)]">Cepat tanpa batas.</span>
                  </>
                ) : (
                  <>
                    Precision scheduling.{' '}
                    <span className="italic text-[var(--accent-primary)]">
                      Owned in your own folder.
                    </span>
                  </>
                )}
              </h1>

              <p className="max-w-xl text-sm sm:text-[15px] leading-relaxed text-[var(--text-secondary)]">
                {isId
                  ? 'Totale Traxs mengandalkan kecepatan penuh browser dan penyimpanan folder lokal langsung di komputer Anda — tanpa database cloud berbayar, tanpa vendor lock-in, dengan verifikasi koneksi aktif ke core server.'
                  : 'Totale Traxs runs its CPM scheduling engine directly on your device and writes every project into your own local folder — zero cloud storage lock-in, instant local responsiveness, with live core verification.'}
              </p>
            </div>

            {/* Editorial Hairline Ledger (Zero-pill discipline) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[var(--border-strong)]/60">
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                  {isId ? 'PENYIMPANAN LOKAL' : 'LOCAL STORAGE'}
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isId ? 'Folder Perangkat + IndexedDB' : 'OS Folder + IndexedDB'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {isId
                    ? 'Berkas .traxs.json portabel langsung di disk Anda.'
                    : 'Portable .traxs.json files written straight to your drive.'}
                </p>
              </div>

              <div className="space-y-1 sm:border-l sm:border-[var(--border-subtle)] sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                  {isId ? 'KECEPATAN PROSES' : 'COMPUTE ENGINE'}
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isId ? 'Sub-Milidetik di Browser' : 'Sub-Millisecond Local CPM'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {isId
                    ? 'Gantt, WBS, Kanban & Calendar tanpa lag server.'
                    : 'Gantt, WBS, Board & Calendar powered by your device CPU.'}
                </p>
              </div>

              <div className="space-y-1 sm:border-l sm:border-[var(--border-subtle)] sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                  {isId ? 'GERBANG ONLINE' : 'ONLINE GATE'}
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  {onlineGate.isOnline ? (
                    <>
                      <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {isId ? 'Terhubung ke Core' : 'Core Connected'}
                        {onlineGate.latencyMs ? ` (${onlineGate.latencyMs}ms)` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3.5 h-3.5 text-[var(--red-9)]" />
                      <span className="text-[var(--red-11)]">
                        {isId ? 'Koneksi Terputus' : 'Offline'}
                      </span>
                    </>
                  )}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {isId
                    ? 'Kunci otomatis saat internet terputus tanpa hilang data.'
                    : 'Auto-locks safely on disconnect with zero data loss.'}
                </p>
              </div>
            </div>

            {/* Desktop PWA Install Row */}
            <div className="pt-1 flex flex-wrap items-center gap-3">
              {isInstalled ? (
                <div className="inline-flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)]">
                  <Laptop className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>
                    {isId
                      ? 'Berjalan sebagai Aplikasi Desktop Standalone (PWA)'
                      : 'Running as Standalone Desktop App (PWA)'}
                  </span>
                </div>
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={() => {
                    void install();
                  }}
                  className="h-10 px-4 text-xs font-semibold tactile-btn-secondary inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>
                    {isId ? 'Install ke Desktop (PWA)' : 'Install Desktop App (PWA)'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowDesktopInstallGuide((v) => !v)}
                  className="h-9 px-3.5 text-xs font-medium tactile-btn-secondary inline-flex items-center gap-2"
                >
                  {isIOS ? (
                    <Share className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  ) : (
                    <Laptop className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  )}
                  <span>
                    {isIOS
                      ? isId
                        ? 'Pasang di Layar Utama iOS'
                        : 'Add to iOS Home Screen'
                      : isId
                      ? 'Cara Install PWA Desktop'
                      : 'Install as Desktop App (PWA)'}
                  </span>
                </button>
              )}

              {showDesktopInstallGuide && !isInstalled && (
                <div className="w-full max-w-lg p-3.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-md text-xs text-[var(--text-secondary)] flex items-start justify-between gap-3">
                  <p className="leading-relaxed">
                    {isIOS
                      ? isId
                        ? 'Di Safari iOS, ketuk tombol Share di bawah lalu pilih "Add to Home Screen" untuk meluncurkan Totale Traxs layar penuh.'
                        : 'In iOS Safari, tap the Share button and choose "Add to Home Screen" to launch Totale Traxs standalone.'
                      : isId
                      ? 'Di Chrome, Edge, atau Brave Desktop, klik ikon "Install App" di sisi kanan address bar (atau menu Browser → Cast, Save, and Share → Install Totale Traxs).'
                      : 'In Chrome, Edge, or Brave Desktop, click the Install icon in the address bar (or Browser menu → Install Totale Traxs) to launch this portal as a standalone desktop app.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowDesktopInstallGuide(false)}
                    className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] shrink-0"
                    aria-label="Close install guide"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PORTAL ACCESS & LOCAL VAULT CARD */}
          <div className="lg:col-span-5">
            <section className="bg-[var(--bg-surface)]/96 backdrop-blur-md border border-[var(--border-strong)] rounded-[12px] shadow-2xl overflow-hidden">
              {/* Card Header */}
              <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/90 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {showSetupMode
                      ? isId
                        ? 'Inisialisasi Local Vault'
                        : 'Local Vault Setup'
                      : isId
                      ? 'Portal Akses Workspace'
                      : 'Workspace Access Portal'}
                  </span>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                  {showSetupMode
                    ? isId
                      ? 'LANGKAH WAJIB'
                      : 'FIRST-RUN SETUP'
                    : vaultMeta?.mode === 'filesystem'
                    ? 'OS FOLDER'
                    : 'BROWSER VAULT'}
                </span>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                {/* Offline Warning Banner inside Portal Card */}
                {!onlineGate.isOnline && (
                  <div className="p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/70 flex items-start gap-2.5 text-xs">
                    <WifiOff className="w-4 h-4 text-[var(--red-11)] shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <p className="font-semibold text-[var(--red-11)]">
                        {isId
                          ? 'Koneksi Internet Diperlukan untuk Masuk'
                          : 'Internet Connection Required to Enter'}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {onlineGate.failureReason ||
                          (isId
                            ? 'Sambungkan internet lalu tekan tombol cek ulang agar portal dapat memverifikasi Core server.'
                            : 'Connect to the internet and retry so the portal can verify the core server.')}
                      </p>
                    </div>
                  </div>
                )}

                {/* Notice Alert */}
                {portalNotice && (
                  <div
                    className={`p-3 rounded-[8px] border text-xs flex items-start gap-2.5 ${
                      portalNotice.tone === 'error'
                        ? 'border-[var(--red-6)] bg-[var(--red-2)]/60 text-[var(--red-11)]'
                        : portalNotice.tone === 'success'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {portalNotice.tone === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <p className="leading-relaxed">{portalNotice.text}</p>
                  </div>
                )}

                {showSetupMode ? (
                  /* === FIRST-RUN / RECONFIGURE FLOW === */
                  <div className="space-y-5">
                    {/* Step 1: Local Profile */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-primary)]">
                          {isId ? '1. Profil Operator Lokal' : '1. Local Operator Profile'}
                        </span>
                        <span className="text-[11px] text-[var(--text-tertiary)]">
                          {isId ? 'Tanpa akun cloud' : 'No cloud login'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Nama Operator' : 'Operator Name'}
                          </label>
                          <div className="relative">
                            <User className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              placeholder="Alex Rivera"
                              className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Label Workspace' : 'Workspace Label'}
                          </label>
                          <input
                            type="text"
                            value={workspaceLabel}
                            onChange={(e) => setWorkspaceLabel(e.target.value)}
                            placeholder="Engineering Studio"
                            className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Step 2: Mandatory Local Folder Selection */}
                    <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-primary)]">
                          {isId
                            ? '2. Wajib Pilih / Buat Folder Lokal'
                            : '2. Select or Create Local Vault Folder'}
                        </span>
                      </div>

                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {isId
                          ? 'Pilih folder baru atau folder Totale Traxs yang sudah ada di perangkat Anda. Aplikasi akan membuat struktur otomatis: projects/, workspace/, dan backups/.'
                          : 'Pick an empty folder or an existing Totale Traxs folder on your computer. The app automatically structures projects/, workspace/, and backups/ inside it.'}
                      </p>

                      {vaultEnv.supportsFileSystemAccess && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => {
                            void handlePickOsFolder();
                          }}
                          className="w-full h-11 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-65"
                        >
                          <FolderPlus className="w-4 h-4 shrink-0" />
                          <span>
                            {busyAction === 'picking_folder'
                              ? isId
                                ? 'Membuka Dialog Folder OS…'
                                : 'Opening OS Folder Picker…'
                              : isId
                              ? 'Pilih / Buat Folder Lokal di Perangkat'
                              : 'Select or Create Local Folder on Device'}
                          </span>
                        </button>
                      )}

                      {/* Graceful Managed Browser Vault Fallback for Safari / Firefox / Mobile / Embedded Iframe */}
                      {(showBrowserVaultFallback || !vaultEnv.canUseNativeFolderPicker) && (
                        <form
                          onSubmit={handleInitBrowserVault}
                          className="p-3.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                              {isId
                                ? 'Managed Device Vault (Browser OPFS + IndexedDB)'
                                : 'Managed Device Vault (Browser OPFS + IndexedDB)'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                            {vaultEnv.isEmbeddedIframe
                              ? isId
                                ? 'Mode preview iframe membatasi dialog folder OS. Buat nama folder lokal terkelola di perangkat ini sekarang (bisa dialihkan ke folder OS saat dibuka di tab penuh / PWA).'
                                : 'Embedded preview restricts OS folder dialogs. Create your managed device vault folder now (switchable to a native OS folder in full tab or Desktop PWA).'
                              : isId
                              ? 'Browser ini memakai penyimpanan private folder perangkat (OPFS + IndexedDB) dengan ekspor 1-klik.'
                              : 'This browser stores your vault in private device storage (OPFS + IndexedDB) with 1-click JSON export.'}
                          </p>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={browserFolderName}
                              onChange={(e) => setBrowserFolderName(e.target.value)}
                              placeholder="TotaleTraxs-Vault"
                              className={`flex-1 h-9 px-3 text-xs font-mono ${TACTILE_WELL_INPUT}`}
                            />
                            <button
                              type="submit"
                              disabled={busyAction !== null}
                              className="h-9 px-3.5 text-xs font-semibold tactile-btn-secondary whitespace-nowrap"
                            >
                              {busyAction === 'browser_vault'
                                ? isId
                                  ? 'Membuat…'
                                  : 'Creating…'
                                : isId
                                ? 'Buat Vault'
                                : 'Create Vault'}
                            </button>
                          </div>
                        </form>
                      )}

                      {!showBrowserVaultFallback && vaultEnv.canUseNativeFolderPicker && (
                        <button
                          type="button"
                          onClick={() => setShowBrowserVaultFallback(true)}
                          className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                        >
                          {isId
                            ? 'Atau gunakan Managed Browser Vault tanpa dialog OS'
                            : 'Or use Managed Browser Vault instead'}
                        </button>
                      )}

                      {isReturningConfigured && isReconfiguring && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setIsReconfiguring(false)}
                            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            ← {isId ? 'Batal, kembali ke vault tersimpan' : 'Cancel, keep existing vault'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* === RETURNING OPERATOR FAST-ENTRY FLOW === */
                  <div className="space-y-5">
                    <div className="space-y-1">
                      <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                        {isId ? 'SELAMAT DATANG KEMBALI' : 'WELCOME BACK'}
                      </p>
                      <h2 className="font-display text-2xl tracking-tight text-[var(--text-primary)]">
                        {user?.displayName || preferences.displayName || 'Workspace Owner'}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {user?.workspaceLabel || 'Primary Studio'}
                      </p>
                    </div>

                    {/* Linked Local Vault Summary */}
                    <div className="p-3.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <FolderCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold font-mono text-[var(--text-primary)] truncate">
                              {vaultMeta?.folderName || 'TotaleTraxs-Vault'}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              {vaultMeta?.mode === 'filesystem'
                                ? vaultPermissionState === 'granted'
                                  ? isId
                                    ? 'Folder OS terhubung & siap tulis'
                                    : 'OS folder connected & writable'
                                  : isId
                                  ? 'Klik tombol di bawah untuk membuka izin baca-tulis folder'
                                  : 'Click below to unlock OS folder read/write access'
                                : isId
                                ? 'Managed Device Vault (OPFS + IndexedDB)'
                                : 'Managed Device Vault (OPFS + IndexedDB)'}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[var(--border-subtle)]/80 text-center">
                        <div>
                          <p className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                            {activeProjectsCount}
                          </p>
                          <p className="text-[10px] text-[var(--text-tertiary)]">
                            {isId ? 'Proyek' : 'Projects'}
                          </p>
                        </div>
                        <div className="border-x border-[var(--border-subtle)]/80">
                          <p className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                            {tasks.length}
                          </p>
                          <p className="text-[10px] text-[var(--text-tertiary)]">
                            {isId ? 'Aktivitas' : 'Activities'}
                          </p>
                        </div>
                        <div>
                          <p className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatByteSize(vaultStorageBytes)}
                          </p>
                          <p className="text-[10px] text-[var(--text-tertiary)]">
                            {isId ? 'Ukuran' : 'Footprint'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Primary Enter Workspace CTA */}
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        disabled={!onlineGate.isOnline || busyAction !== null}
                        onClick={() => {
                          void handleUnlockAndEnter();
                        }}
                        className="w-full h-11 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed"
                      >
                        <span>
                          {busyAction === 'entering'
                            ? isId
                              ? 'Membuka Local Vault…'
                              : 'Unlocking Local Vault…'
                            : !onlineGate.isOnline
                            ? isId
                              ? 'Offline — Sambungkan Internet'
                              : 'Offline — Connect Internet'
                            : vaultMeta?.mode === 'filesystem' &&
                              vaultPermissionState !== 'granted'
                            ? isId
                              ? 'Buka Izin Folder & Masuk Workspace'
                              : 'Unlock Folder & Enter Workspace'
                            : isId
                            ? 'Masuk ke Workspace'
                            : 'Enter Workspace'}
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setPortalNotice(null);
                            setIsReconfiguring(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>
                            {isId ? 'Ganti Folder / Edit Profil' : 'Switch Folder / Edit Profile'}
                          </span>
                        </button>

                        <span className="inline-flex items-center gap-1 text-[var(--text-tertiary)]">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>{isId ? '100% Lokal' : '100% Local'}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
};
