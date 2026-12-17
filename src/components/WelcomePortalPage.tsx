import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  Monitor,
  Moon,
  RefreshCw,
  Share,
  Shield,
  Sun,
  User,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { DitherSurface } from './ui/DitherSurface';
import { TotaleTraxsLogo } from './ui/TotaleTraxsLogo';
import { TACTILE_WELL_INPUT } from './ui/TactileUI';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { OnlineGateState } from '../hooks/useOnlineGate';
import type { ThemeMode } from '../types/project';

interface WelcomePortalPageProps {
  onlineGate: OnlineGateState;
  onEnterWorkspace: () => void;
}

type PortalTab = 'code' | 'request' | 'admin';

const THEME_CYCLE: ThemeMode[] = ['light', 'dark', 'system'];

function formatUniqueCodeInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return cleaned.slice(0, 24);
}

export const WelcomePortalPage: React.FC<WelcomePortalPageProps> = ({
  onlineGate,
  onEnterWorkspace,
}) => {
  const {
    deviceIdentity,
    bootstrapStatus,
    lastAccountHint,
    sessionNotice,
    clearSessionNotice,
    loginWithFingerprint,
    activateDeviceWithCode,
    requestAccess,
    setupSuperAdmin,
    loginAdmin,
    resetAdminPasswordWithRecoveryCode,
  } = useAuth();

  const { preferences, updatePreferences, pushToast } = useWorkspace();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const lang = preferences.language || 'en';
  const isId = lang === 'id';
  const themeMode: ThemeMode = preferences.themeMode || 'light';
  const ThemeIcon = themeMode === 'dark' ? Moon : themeMode === 'system' ? Monitor : Sun;

  const [activeTab, setActiveTab] = useState<PortalTab>('code');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [portalNotice, setPortalNotice] = useState<{
    tone: 'error' | 'info' | 'success';
    text: string;
  } | null>(null);
  const [showDesktopInstallGuide, setShowDesktopInstallGuide] = useState(false);

  // Tab 1: Activate with Unique Code
  const [uniqueCode, setUniqueCode] = useState('');
  const [codeEmail, setCodeEmail] = useState(lastAccountHint?.email || '');
  const [codeDisplayName, setCodeDisplayName] = useState('');
  const [showOptionalCodeDetails, setShowOptionalCodeDetails] = useState(false);

  // Tab 2: Request Access
  const [reqName, setReqName] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [reqWorkspace, setReqWorkspace] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [requestSubmitted, setRequestSubmitted] = useState(false);

  // Tab 3: Super Admin Login / First-time Setup / Recovery Code Reset
  const [adminEmailInput, setAdminEmailInput] = useState<string | null>(null);
  const [adminDisplayName, setAdminDisplayName] = useState('Super Administrator');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminRecoveryMode, setAdminRecoveryMode] = useState(false);
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryNewPw, setShowRecoveryNewPw] = useState(false);

  const adminEmail = adminEmailInput !== null ? adminEmailInput : '';

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(themeMode);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    void updatePreferences({ themeMode: next });
  };

  const toggleLanguage = () => {
    void updatePreferences({ language: isId ? 'en' : 'id' });
  };

  const ensureOnline = async (): Promise<boolean> => {
    if (onlineGate.isOnline) return true;
    setBusyAction('checking_online');
    const ok = await onlineGate.checkNow();
    setBusyAction(null);
    if (!ok) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Koneksi internet diperlukan untuk memverifikasi akses Anda.'
          : 'An active internet connection is required to verify your access.',
      });
      return false;
    }
    return true;
  };

  const handleFingerprintLogin = async (hintEmail?: string) => {
    setPortalNotice(null);
    clearSessionNotice();
    if (!(await ensureOnline())) return;

    setBusyAction('fingerprint');
    const res = await loginWithFingerprint(hintEmail);
    setBusyAction(null);

    if (!res.ok) {
      setPortalNotice({
        tone: 'error',
        text:
          res.error ||
          (isId
            ? 'Perangkat ini belum terdaftar. Masukkan Kode Unik Anda untuk aktivasi pertama kali.'
            : 'This device is not recognized yet. Enter your Unique Code to activate it once.'),
      });
      return;
    }

    onEnterWorkspace();
  };

  const handleActivateWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalNotice(null);
    clearSessionNotice();

    const cleanedCode = uniqueCode.trim().toUpperCase();
    if (!cleanedCode) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Masukkan Kode Unik undangan Anda terlebih dahulu.'
          : 'Please enter your invitation Unique Code first.',
      });
      return;
    }

    if (!(await ensureOnline())) return;

    setBusyAction('activate_code');
    const res = await activateDeviceWithCode({
      uniqueCode: cleanedCode,
      email: codeEmail.trim() || undefined,
      displayName: codeDisplayName.trim() || undefined,
    });
    setBusyAction(null);

    if (!res.ok) {
      setPortalNotice({
        tone: 'error',
        text:
          res.error ||
          (isId
            ? 'Kode Unik tidak valid atau sudah digunakan.'
            : 'Invalid or unavailable Unique Code.'),
      });
      return;
    }

    onEnterWorkspace();
  };

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalNotice(null);
    clearSessionNotice();

    if (!reqName.trim() || !reqEmail.trim()) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Nama lengkap dan alamat email wajib diisi.'
          : 'Full name and email address are required.',
      });
      return;
    }

    if (!(await ensureOnline())) return;

    setBusyAction('request_access');
    const res = await requestAccess({
      displayName: reqName.trim(),
      email: reqEmail.trim(),
      workspaceLabel: reqWorkspace.trim() || undefined,
      note: reqNote.trim() || undefined,
    });
    setBusyAction(null);

    if (!res.ok) {
      setPortalNotice({
        tone: 'error',
        text:
          res.error ||
          (isId ? 'Gagal mengirim permintaan akses.' : 'Could not submit your access request.'),
      });
      return;
    }

    setRequestSubmitted(true);
    setCodeEmail(reqEmail.trim());
    setPortalNotice({
      tone: 'success',
      text:
        res.message ||
        (isId
          ? 'Permintaan akses Anda telah diterima. Setelah diaktifkan oleh Administrator, Anda akan menerima Kode Unik untuk masuk.'
          : 'Your access request has been received. Once approved by the Administrator, you will receive a Unique Code to enter.'),
    });
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalNotice(null);
    clearSessionNotice();

    const needsInitialSetup = Boolean(bootstrapStatus && !bootstrapStatus.adminInitialized);

    if (!adminEmail.trim() || !adminPassword) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Masukkan email dan kata sandi Administrator.'
          : 'Please enter the Administrator email and password.',
      });
      return;
    }

    if (needsInitialSetup) {
      if (adminPassword.length < 10) {
        setPortalNotice({
          tone: 'error',
          text: isId
            ? 'Kata sandi Administrator minimal 10 karakter.'
            : 'Administrator password must be at least 10 characters.',
        });
        return;
      }
      if (adminPassword !== adminConfirmPassword) {
        setPortalNotice({
          tone: 'error',
          text: isId
            ? 'Konfirmasi kata sandi tidak cocok.'
            : 'Password confirmation does not match.',
        });
        return;
      }
    }

    if (!(await ensureOnline())) return;

    setBusyAction('admin_auth');
    const res = needsInitialSetup
      ? await setupSuperAdmin({
          email: adminEmail.trim(),
          password: adminPassword,
          displayName: adminDisplayName.trim() || 'Super Administrator',
        })
      : await loginAdmin({
          email: adminEmail.trim(),
          password: adminPassword,
        });
    setBusyAction(null);

    if (!res.ok) {
      setPortalNotice({
        tone: 'error',
        text:
          res.error ||
          (isId
            ? 'Autentikasi Administrator gagal. Periksa email dan kata sandi.'
            : 'Administrator authentication failed. Check email and password.'),
      });
      return;
    }

    onEnterWorkspace();
  };

  const handleAdminRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalNotice(null);
    clearSessionNotice();

    const trimmedEmail = adminEmail.trim();
    const cleanedRecoveryCode = recoveryCodeInput.trim().toUpperCase();
    const trimmedNewPw = recoveryNewPassword.trim();

    if (!trimmedEmail || !cleanedRecoveryCode) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Masukkan email Super Admin dan salah satu Kode Pemulihan cadangan Anda.'
          : 'Please enter the Super Admin email and one of your backup Recovery Codes.',
      });
      return;
    }

    if (trimmedNewPw.length < 10) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Kata sandi baru minimal 10 karakter.'
          : 'New password must be at least 10 characters.',
      });
      return;
    }

    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setPortalNotice({
        tone: 'error',
        text: isId
          ? 'Konfirmasi kata sandi baru tidak cocok.'
          : 'New password confirmation does not match.',
      });
      return;
    }

    if (!(await ensureOnline())) return;

    setBusyAction('admin_recovery');
    const res = await resetAdminPasswordWithRecoveryCode({
      email: trimmedEmail,
      recoveryCode: cleanedRecoveryCode,
      newPassword: trimmedNewPw,
    });
    setBusyAction(null);

    if (!res.ok) {
      setPortalNotice({
        tone: 'error',
        text:
          res.error ||
          (isId
            ? 'Email atau Kode Pemulihan tidak valid, atau kode sudah pernah digunakan.'
            : 'Invalid email or Recovery Code, or the code has already been used.'),
      });
      return;
    }

    const remaining = res.remainingRecoveryCodes;
    pushToast(
      isId ? 'Kata Sandi Super Admin Direset' : 'Super Admin Password Reset',
      typeof remaining === 'number'
        ? isId
          ? `Akses berhasil dipulihkan. Sisa Kode Pemulihan cadangan: ${remaining}.`
          : `Access restored. Remaining backup recovery codes: ${remaining}.`
        : isId
          ? 'Kata sandi baru sudah aktif dan perangkat ini telah masuk.'
          : 'Your new password is active and this device is signed in.',
      typeof remaining === 'number' && remaining <= 2 ? 'warning' : 'accent'
    );
    setRecoveryCodeInput('');
    setRecoveryNewPassword('');
    setRecoveryConfirmPassword('');
    setAdminRecoveryMode(false);
    onEnterWorkspace();
  };

  const cliBootstrapLocked = Boolean(
    bootstrapStatus && !bootstrapStatus.adminInitialized && bootstrapStatus.cliBootstrapRequired
  );
  const needsAdminSetup = Boolean(
    bootstrapStatus && !bootstrapStatus.adminInitialized && !bootstrapStatus.cliBootstrapRequired
  );

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden overflow-y-auto bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Full-Bleed Ordered Bayer Dither Atmospheric Canvas */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <DitherSurface
          preset="dramatic-portal"
          seed={19}
          animated
          forceAnimate
          pixelScale={3}
          speed={1.35}
          intensity={0.92}
          interactive
          className="w-full h-full"
        />
        <div
          className="absolute inset-0 bg-gradient-to-br from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/56 to-transparent dark:from-[#0c0b0b]/88 dark:via-[#0c0b0b]/52 dark:to-transparent"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)]/84 via-transparent to-[var(--bg-canvas)]/48 dark:from-[#0c0b0b]/86 dark:via-transparent dark:to-[#0c0b0b]/48"
          aria-hidden="true"
        />
      </div>

      {/* Top Portal Bar */}
      <header className="relative z-20 w-full border-b border-[var(--border-subtle)]/75 bg-[var(--bg-canvas)]/68 backdrop-blur-md">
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
                  ? 'Aplikasi Desktop'
                  : 'Desktop Studio'
                : isId
                  ? 'Ruang Perencanaan Proyek'
                  : 'Project Planning Studio'}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Subtle Connection Indicator */}
            <button
              type="button"
              onClick={() => {
                void onlineGate.checkNow();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] text-[11px] font-mono transition-colors"
              title={isId ? 'Periksa koneksi' : 'Check connection'}
            >
              {onlineGate.isOnline ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-[var(--text-primary)] font-semibold">
                    {isId ? 'TERHUBUNG' : 'ONLINE'}
                  </span>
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

      {/* Main Editorial Stage */}
      <main className="relative z-10 flex-1 flex items-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-[1280px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* LEFT EDITORIAL COLUMN — Curious, Calm, Migration-Focused */}
          <div className="lg:col-span-7 space-y-6 sm:space-y-8">
            <div className="space-y-4">
              <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-[0.12em] text-[var(--accent-primary)] font-semibold">
                <span>{isId ? 'BAB BARU MANAJEMEN PROYEK' : 'A NEW CHAPTER IN PLANNING'}</span>
                <span className="h-px flex-1 max-w-[84px] bg-[var(--accent-primary)]/45" />
                <span className="text-[var(--text-secondary)]">
                  {isId ? 'AKSES UNDANGAN' : 'INVITE-ONLY'}
                </span>
              </div>

              <h1 className="font-display text-[clamp(2.35rem,5vw,4.25rem)] leading-[1.04] tracking-[-0.03em] text-[var(--text-primary)]">
                {isId ? (
                  <>
                    Jadwal proyek yang rumit, akhirnya terasa{' '}
                    <span className="italic text-[var(--accent-primary)]">
                      tenang &amp; ringan.
                    </span>
                  </>
                ) : (
                  <>
                    Complex schedules, finally feeling{' '}
                    <span className="italic text-[var(--accent-primary)]">
                      calm &amp; effortless.
                    </span>
                  </>
                )}
              </h1>

              <p className="max-w-xl text-sm sm:text-[15.5px] leading-relaxed text-[var(--text-secondary)]">
                {isId
                  ? 'Masih berkutat dengan Microsoft Project yang terasa berat atau spreadsheet yang mudah berantakan? Bawa jadwal lama Anda masuk ke Totale Traxs — dalam sekejap, seluruh linimasa, ketergantungan tugas, dan tenggat penting tersusun jernih dan siap Anda kendalikan.'
                  : 'Still wrestling with heavy Microsoft Project files or fragile spreadsheets? Bring your existing schedules into Totale Traxs — within seconds, every timeline, dependency, and critical deadline comes into focus, ready to steer.'}
              </p>
            </div>

            {/* Editorial Hairline Ledger — Pure Human Benefits, Zero Technical Jargon */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-[var(--border-strong)]/60">
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                  {isId ? '01 · MIGRASI MUDAH' : '01 · SEAMLESS SWITCH'}
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isId ? 'Pindah Tanpa Mulai dari Nol' : 'Bring Your Existing Plans'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {isId
                    ? 'Buka file Microsoft Project (.mpp), XML, maupun Excel lama Anda dan lanjutkan bekerja seketika.'
                    : 'Open your Microsoft Project (.mpp), XML, or Excel schedules and continue right where you left off.'}
                </p>
              </div>

              <div className="space-y-1 sm:border-l sm:border-[var(--border-subtle)] sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                  {isId ? '02 · FOKUS PENUH' : '02 · INSTANT CLARITY'}
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isId ? 'Respon Sekejap Mata' : 'Move Dates Without Lag'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {isId
                    ? 'Geser satu jadwal dan lihat dampaknya ke seluruh proyek secara langsung, tanpa jeda menunggu.'
                    : 'Shift any milestone and see the ripple across hundreds of tasks instantly, without waiting.'}
                </p>
              </div>

              <div className="space-y-1 sm:border-l sm:border-[var(--border-subtle)] sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                  {isId ? '03 · PRIVASI UTUH' : '03 · PRIVATELY YOURS'}
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isId ? 'Tetap Sepenuhnya Milik Anda' : 'Always in Your Hands'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {isId
                    ? 'Proyek tersimpan aman di perangkat Anda sendiri, dan bisa disinkronkan secara pribadi saat berganti layar.'
                    : 'Your projects stay privately on your own devices, with personal sync whenever you move between screens.'}
                </p>
              </div>
            </div>

            {/* Subtle Desktop App Install Row */}
            <div className="pt-1 flex flex-wrap items-center gap-3">
              {isInstalled ? (
                <div className="inline-flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)]">
                  <Laptop className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>
                    {isId ? 'Terpasang sebagai Aplikasi Desktop' : 'Installed as Desktop App'}
                  </span>
                </div>
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={() => {
                    void install();
                  }}
                  className="h-9 px-4 text-xs font-semibold tactile-btn-secondary inline-flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span>{isId ? 'Pasang di Perangkat Ini' : 'Install on This Device'}</span>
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
                        ? 'Pasang di Layar Utama'
                        : 'Add to Home Screen'
                      : isId
                        ? 'Pasang sebagai Aplikasi Desktop'
                        : 'Install as Desktop App'}
                  </span>
                </button>
              )}

              {showDesktopInstallGuide && !isInstalled && (
                <div className="w-full max-w-lg p-3.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-md text-xs text-[var(--text-secondary)] flex items-start justify-between gap-3">
                  <p className="leading-relaxed">
                    {isIOS
                      ? isId
                        ? 'Di Safari, ketuk tombol Share lalu pilih "Add to Home Screen" untuk membuka Totale Traxs layar penuh layaknya aplikasi.'
                        : 'In Safari, tap Share and select "Add to Home Screen" to launch Totale Traxs full-screen like a native app.'
                      : isId
                        ? 'Di Chrome, Edge, atau Brave, klik ikon Install di ujung kanan bilah alamat untuk membuka Totale Traxs langsung dari desktop Anda.'
                        : 'In Chrome, Edge, or Brave, click the Install icon in the address bar to launch Totale Traxs directly from your desktop.'}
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

          {/* RIGHT ACCESS PORTAL CARD */}
          <div className="lg:col-span-5">
            <section className="bg-[var(--bg-surface)]/96 backdrop-blur-md border border-[var(--border-strong)] rounded-[12px] shadow-2xl overflow-hidden">
              {/* Portal Tabs */}
              <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/90">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('code');
                    setPortalNotice(null);
                  }}
                  className={`py-3 px-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                    activeTab === 'code'
                      ? 'border-[var(--accent-primary)] text-[var(--text-primary)] bg-[var(--bg-surface)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>{isId ? 'Masuk' : 'Sign In'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('request');
                    setPortalNotice(null);
                  }}
                  className={`py-3 px-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                    activeTab === 'request'
                      ? 'border-[var(--accent-primary)] text-[var(--text-primary)] bg-[var(--bg-surface)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{isId ? 'Minta Akses' : 'Request'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('admin');
                    setPortalNotice(null);
                  }}
                  className={`py-3 px-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                    activeTab === 'admin'
                      ? 'border-[var(--accent-primary)] text-[var(--text-primary)] bg-[var(--bg-surface)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span>Admin</span>
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4">
                {/* Offline Notice */}
                {!onlineGate.isOnline && (
                  <div className="p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/70 flex items-start gap-2.5 text-xs">
                    <WifiOff className="w-4 h-4 text-[var(--red-11)] shrink-0 mt-0.5" />
                    <div className="space-y-0.5 flex-1">
                      <p className="font-semibold text-[var(--red-11)]">
                        {isId ? 'Koneksi Internet Terputus' : 'You Are Offline'}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {isId
                          ? 'Sambungkan internet untuk memverifikasi akses perangkat Anda.'
                          : 'Connect to the internet to verify your device access.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Session Notice (e.g., revoked device / suspended account) */}
                {sessionNotice && (
                  <div className="p-3 rounded-[8px] border border-[var(--red-6)] bg-[var(--red-2)]/65 text-[var(--red-11)] text-xs flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{sessionNotice}</p>
                    </div>
                    <button
                      type="button"
                      onClick={clearSessionNotice}
                      className="p-0.5 opacity-75 hover:opacity-100 shrink-0"
                      aria-label="Dismiss notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Portal Action Notice */}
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

                {/* === TAB 1: SIGN IN / UNIQUE CODE ACTIVATION === */}
                {activeTab === 'code' && (
                  <div className="space-y-4">
                    {/* Quick 1-Click Fingerprint Re-Entry when device was previously bound */}
                    {lastAccountHint && (
                      <div className="p-3.5 rounded-[9px] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/6 space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <Fingerprint className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--text-primary)]">
                              {isId ? 'Perangkat Dikenali' : 'Recognized Device'}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] truncate">
                              {lastAccountHint.email}
                              {deviceIdentity?.deviceLabel
                                ? ` · ${deviceIdentity.deviceLabel}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!onlineGate.isOnline || busyAction !== null}
                          onClick={() => {
                            void handleFingerprintLogin(lastAccountHint.email);
                          }}
                          className="w-full h-10 px-3.5 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-55"
                        >
                          <Fingerprint className="w-4 h-4 shrink-0" />
                          <span>
                            {busyAction === 'fingerprint'
                              ? isId
                                ? 'Memverifikasi Perangkat…'
                                : 'Verifying Device…'
                              : isId
                                ? 'Masuk Otomatis dengan Perangkat Ini'
                                : 'Instant Sign-In on This Device'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleActivateWithCode} className="space-y-3.5">
                      <div className="space-y-1">
                        <h2 className="font-display text-xl tracking-tight text-[var(--text-primary)]">
                          {isId ? 'Aktivasi Kode Unik' : 'Enter Your Unique Code'}
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {isId
                            ? 'Masukkan Kode Unik dari undangan Anda satu kali saja. Setelah aktif, perangkat ini langsung dikenali setiap kali Anda kembali.'
                            : 'Enter your invitation Unique Code just once. After activation, this device is remembered automatically whenever you return.'}
                        </p>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {isId ? 'Kode Unik Akses' : 'Unique Access Code'}
                        </label>
                        <div className="relative">
                          <KeyRound className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={uniqueCode}
                            onChange={(e) => setUniqueCode(formatUniqueCodeInput(e.target.value))}
                            placeholder="TRXS-XXXX-XXXX-XXXX"
                            autoComplete="off"
                            spellCheck={false}
                            className={`w-full h-10 pl-8 pr-3 text-xs font-mono tracking-wider uppercase ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                            {isId ? 'Email Anda' : 'Your Email'}
                          </label>
                          <span className="text-[10px] text-[var(--text-tertiary)]">
                            {isId
                              ? 'Opsional jika kode khusus email'
                              : 'Optional if code is pre-assigned'}
                          </span>
                        </div>
                        <div className="relative">
                          <Mail className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            value={codeEmail}
                            onChange={(e) => setCodeEmail(e.target.value)}
                            placeholder="nama@perusahaan.com"
                            className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      {showOptionalCodeDetails && (
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Nama Tampilan (Opsional)' : 'Display Name (Optional)'}
                          </label>
                          <div className="relative">
                            <User className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={codeDisplayName}
                              onChange={(e) => setCodeDisplayName(e.target.value)}
                              placeholder={isId ? 'Nama Anda' : 'Your Name'}
                              className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                            />
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={!onlineGate.isOnline || busyAction !== null}
                        className={`w-full h-10 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 ${
                          lastAccountHint ? 'tactile-btn-secondary' : 'tactile-btn-primary'
                        }`}
                      >
                        <span>
                          {busyAction === 'activate_code'
                            ? isId
                              ? 'Mengaktifkan Perangkat…'
                              : 'Activating Device…'
                            : isId
                              ? 'Aktifkan Perangkat & Masuk'
                              : 'Activate Device & Enter'}
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                        {!lastAccountHint ? (
                          <button
                            type="button"
                            disabled={!onlineGate.isOnline || busyAction !== null}
                            onClick={() => {
                              void handleFingerprintLogin(codeEmail.trim() || undefined);
                            }}
                            className="inline-flex items-center gap-1.5 text-[var(--accent-primary)] hover:underline font-medium disabled:opacity-50"
                          >
                            <Fingerprint className="w-3.5 h-3.5" />
                            <span>
                              {isId
                                ? 'Sudah pernah aktif? Masuk otomatis'
                                : 'Already activated? Instant sign-in'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowOptionalCodeDetails((v) => !v)}
                            className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                          >
                            {showOptionalCodeDetails
                              ? isId
                                ? 'Sembunyikan nama'
                                : 'Hide name'
                              : isId
                                ? '+ Tambah nama tampilan'
                                : '+ Add display name'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('request');
                            setPortalNotice(null);
                          }}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium"
                        >
                          {isId ? 'Belum punya kode?' : 'Need an invite?'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* === TAB 2: REQUEST ACCESS (NEW USER) === */}
                {activeTab === 'request' && (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl tracking-tight text-[var(--text-primary)]">
                        {isId ? 'Ajukan Akses Undangan' : 'Request Your Invitation'}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {isId
                          ? 'Daftarkan diri Anda untuk mendapatkan Kode Unik. Begitu disetujui Administrator, Anda dapat langsung mulai dan membawa proyek lama Anda.'
                          : 'Register to receive your personal Unique Code. Once approved by the Administrator, you can step right in and import your existing projects.'}
                      </p>
                    </div>

                    {requestSubmitted ? (
                      <div className="p-4 rounded-[9px] border border-emerald-500/35 bg-emerald-500/8 space-y-3">
                        <div className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-[var(--text-primary)]">
                              {isId ? 'Permintaan Anda Sudah Tercatat' : 'Your Request Is In Queue'}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                              {isId
                                ? `Kami telah mengirimkan notifikasi ke Administrator untuk ${reqEmail}. Setelah menerima Kode Unik, masukkan kode tersebut di tab Masuk.`
                                : `We notified the Administrator for ${reqEmail}. Once you receive your Unique Code, enter it on the Sign In tab.`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('code');
                              setPortalNotice(null);
                            }}
                            className="h-9 px-3.5 text-xs font-semibold tactile-btn-primary inline-flex items-center gap-1.5"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>{isId ? 'Masukkan Kode Unik' : 'Enter Unique Code'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRequestSubmitted(false);
                              setPortalNotice(null);
                            }}
                            className="h-9 px-3 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            {isId ? 'Daftar Email Lain' : 'Use Another Email'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handleRequestAccess} className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                              {isId ? 'Nama Lengkap *' : 'Full Name *'}
                            </label>
                            <div className="relative">
                              <User className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                required
                                value={reqName}
                                onChange={(e) => setReqName(e.target.value)}
                                placeholder={isId ? 'Raka Pratama' : 'Jordan Blake'}
                                className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                              {isId ? 'Email *' : 'Email *'}
                            </label>
                            <div className="relative">
                              <Mail className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="email"
                                required
                                value={reqEmail}
                                onChange={(e) => setReqEmail(e.target.value)}
                                placeholder="nama@perusahaan.com"
                                className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                              />
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Nama Tim / Perusahaan' : 'Team or Company'}
                          </label>
                          <input
                            type="text"
                            value={reqWorkspace}
                            onChange={(e) => setReqWorkspace(e.target.value)}
                            placeholder={
                              isId
                                ? 'Studio Konstruksi / Tim Produk'
                                : 'Architecture / Product Studio'
                            }
                            className={`w-full h-9 px-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Catatan Singkat (Opsional)' : 'Short Note (Optional)'}
                          </label>
                          <textarea
                            rows={2}
                            value={reqNote}
                            onChange={(e) => setReqNote(e.target.value)}
                            placeholder={
                              isId
                                ? 'Misal: Ingin memindahkan jadwal proyek dari Microsoft Project.'
                                : 'e.g. Planning to move our schedules over from Microsoft Project.'
                            }
                            className={`w-full p-2.5 text-xs resize-none ${TACTILE_WELL_INPUT}`}
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={!onlineGate.isOnline || busyAction !== null}
                          className="w-full h-10 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-55"
                        >
                          <span>
                            {busyAction === 'request_access'
                              ? isId
                                ? 'Mengirim Permintaan…'
                                : 'Submitting Request…'
                              : isId
                                ? 'Kirim Permintaan Akses'
                                : 'Submit Access Request'}
                          </span>
                          <ArrowRight className="w-4 h-4 shrink-0" />
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* === TAB 3: SUPER ADMINISTRATOR === */}
                {activeTab === 'admin' && cliBootstrapLocked && (
                  <div className="space-y-3.5">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl tracking-tight text-[var(--text-primary)]">
                        {isId
                          ? 'Setup Super Admin via CLI Server'
                          : 'Server CLI Bootstrap Required'}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {isId
                          ? 'Untuk mencegah pengambilalihan akun awal di server produksi, inisialisasi Super Admin pertama kali dikunci hanya melalui terminal lokal VPS.'
                          : 'To prevent first-run takeover in production, initial Super Admin setup is locked to the local VPS terminal.'}
                      </p>
                    </div>
                    <div className="p-3 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] space-y-2 text-xs">
                      <p className="font-medium text-[var(--text-primary)]">
                        {isId
                          ? 'Inisialisasi Super Admin dilakukan melalui CLI lokal oleh administrator server.'
                          : 'Initial Super Admin setup must be executed via local server CLI by the system administrator.'}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {isId
                          ? 'Setelah selesai di terminal, muat ulang halaman ini untuk masuk menggunakan email dan kata sandi Super Admin Anda.'
                          : 'Once completed in the terminal, reload this page to sign in with your Super Admin credentials.'}
                      </p>
                    </div>
                  </div>
                )}

                {activeTab === 'admin' &&
                  !cliBootstrapLocked &&
                  adminRecoveryMode &&
                  !needsAdminSetup && (
                    <form onSubmit={handleAdminRecoverySubmit} className="space-y-3.5">
                      <div className="space-y-1">
                        <h2 className="font-display text-xl tracking-tight text-[var(--text-primary)]">
                          {isId ? 'Pulihkan Akses Administrator' : 'Recover Administrator Access'}
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {isId
                            ? 'Gunakan salah satu Kode Pemulihan cadangan sekali pakai Anda untuk menetapkan kata sandi baru. Perangkat lain yang sedang login tetap aktif.'
                            : 'Use one of your one-time backup Recovery Codes to set a new password. Other signed-in devices stay logged in.'}
                        </p>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {isId ? 'Email Super Admin' : 'Super Admin Email'}
                        </label>
                        <div className="relative">
                          <Mail className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            required
                            value={adminEmail}
                            onChange={(e) => setAdminEmailInput(e.target.value)}
                            placeholder={bootstrapStatus?.superAdminEmailHint || 'admin@domain.com'}
                            className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {isId ? 'Kode Pemulihan Cadangan' : 'Backup Recovery Code'}
                        </label>
                        <div className="relative">
                          <KeyRound className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            autoComplete="one-time-code"
                            value={recoveryCodeInput}
                            onChange={(e) =>
                              setRecoveryCodeInput(formatUniqueCodeInput(e.target.value))
                            }
                            placeholder="TRXS-XXXX-XXXX"
                            className={`w-full h-9 pl-8 pr-3 font-mono text-xs uppercase tracking-[0.06em] ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                            {isId ? 'Kata Sandi Baru' : 'New Password'}
                          </label>
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              recoveryNewPassword.trim().length >= 10
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[var(--text-tertiary)]'
                            }`}
                          >
                            {recoveryNewPassword.trim().length}/10+ {isId ? 'karakter' : 'chars'}
                          </span>
                        </div>
                        <div className="relative">
                          <Lock className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showRecoveryNewPw ? 'text' : 'password'}
                            required
                            minLength={10}
                            autoComplete="new-password"
                            value={recoveryNewPassword}
                            onChange={(e) => setRecoveryNewPassword(e.target.value)}
                            placeholder={isId ? 'Minimal 10 karakter' : 'At least 10 characters'}
                            className={`w-full h-9 pl-8 pr-9 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowRecoveryNewPw((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            aria-label={
                              isId ? 'Tampilkan kata sandi' : 'Toggle password visibility'
                            }
                          >
                            {showRecoveryNewPw ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {isId ? 'Konfirmasi Kata Sandi Baru' : 'Confirm New Password'}
                        </label>
                        <div className="relative">
                          <Lock className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showRecoveryNewPw ? 'text' : 'password'}
                            required
                            minLength={10}
                            autoComplete="new-password"
                            value={recoveryConfirmPassword}
                            onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                            placeholder="••••••••••••"
                            className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={!onlineGate.isOnline || busyAction !== null}
                        className="w-full h-10 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-55"
                      >
                        <Shield className="w-4 h-4 shrink-0" />
                        <span>
                          {busyAction === 'admin_recovery'
                            ? isId
                              ? 'Memulihkan Akses…'
                              : 'Restoring Access…'
                            : isId
                              ? 'Reset Kata Sandi & Masuk'
                              : 'Reset Password & Sign In'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => {
                          setAdminRecoveryMode(false);
                          setPortalNotice(null);
                        }}
                        className="w-full py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>
                          {isId ? 'Kembali ke Masuk dengan Kata Sandi' : 'Back to Password Sign-In'}
                        </span>
                      </button>
                    </form>
                  )}

                {activeTab === 'admin' &&
                  !cliBootstrapLocked &&
                  (!adminRecoveryMode || needsAdminSetup) && (
                    <form onSubmit={handleAdminSubmit} className="space-y-3.5">
                      <div className="space-y-1">
                        <h2 className="font-display text-xl tracking-tight text-[var(--text-primary)]">
                          {needsAdminSetup
                            ? isId
                              ? 'Aktifkan Super Admin'
                              : 'Initialize Super Admin'
                            : isId
                              ? 'Masuk Administrator'
                              : 'Administrator Sign-In'}
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {needsAdminSetup
                            ? isId
                              ? 'Tetapkan kata sandi awal (min. 10 karakter) untuk akun Super Administrator utama guna mengelola undangan dan perangkat pengguna.'
                              : 'Set the initial password (min. 10 characters) for your primary Super Administrator account to approve members and issue Unique Codes.'
                            : isId
                              ? 'Kelola permintaan akses pengguna, terbitkan Kode Unik, dan pantau perangkat aktif.'
                              : 'Manage member access requests, issue Unique Codes, and monitor active devices.'}
                        </p>
                      </div>

                      {needsAdminSetup && (
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Nama Administrator' : 'Administrator Name'}
                          </label>
                          <div className="relative">
                            <User className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={adminDisplayName}
                              onChange={(e) => setAdminDisplayName(e.target.value)}
                              placeholder="Super Administrator"
                              className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {isId ? 'Email Super Admin' : 'Super Admin Email'}
                        </label>
                        <div className="relative">
                          <Mail className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            required
                            value={adminEmail}
                            onChange={(e) => setAdminEmailInput(e.target.value)}
                            placeholder={bootstrapStatus?.superAdminEmailHint || 'admin@domain.com'}
                            className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {isId ? 'Kata Sandi' : 'Password'}
                        </label>
                        <div className="relative">
                          <Lock className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="password"
                            required
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            placeholder="••••••••••••"
                            className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                          />
                        </div>
                      </div>

                      {needsAdminSetup && (
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {isId ? 'Konfirmasi Kata Sandi' : 'Confirm Password'}
                          </label>
                          <div className="relative">
                            <Lock className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="password"
                              required
                              value={adminConfirmPassword}
                              onChange={(e) => setAdminConfirmPassword(e.target.value)}
                              placeholder="••••••••••••"
                              className={`w-full h-9 pl-8 pr-3 text-xs ${TACTILE_WELL_INPUT}`}
                            />
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={!onlineGate.isOnline || busyAction !== null}
                        className="w-full h-10 px-4 text-xs font-semibold tactile-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-55"
                      >
                        <Shield className="w-4 h-4 shrink-0" />
                        <span>
                          {busyAction === 'admin_auth'
                            ? isId
                              ? 'Memverifikasi…'
                              : 'Verifying…'
                            : needsAdminSetup
                              ? isId
                                ? 'Simpan & Masuk sebagai Admin'
                                : 'Initialize & Enter as Admin'
                              : isId
                                ? 'Masuk Panel Administrator'
                                : 'Sign In as Administrator'}
                        </span>
                      </button>

                      {!needsAdminSetup && lastAccountHint?.role === 'super_admin' && (
                        <button
                          type="button"
                          disabled={!onlineGate.isOnline || busyAction !== null}
                          onClick={() => {
                            void handleFingerprintLogin(lastAccountHint.email);
                          }}
                          className="w-full h-9 px-3 text-xs font-medium tactile-btn-secondary inline-flex items-center justify-center gap-1.5"
                        >
                          <Fingerprint className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                          <span>
                            {isId
                              ? 'Masuk Instan dengan Perangkat Admin Ini'
                              : 'Instant Sign-In on This Admin Device'}
                          </span>
                        </button>
                      )}

                      {!needsAdminSetup && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => {
                            setAdminRecoveryMode(true);
                            setPortalNotice(null);
                          }}
                          className="w-full pt-1 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors text-center"
                        >
                          {isId
                            ? 'Lupa kata sandi? Gunakan Kode Pemulihan'
                            : 'Forgot password? Use a Recovery Code'}
                        </button>
                      )}
                    </form>
                  )}

                {/* Calm Device Footer */}
                {deviceIdentity && (
                  <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[10px] text-[var(--text-tertiary)] font-mono">
                    <span className="truncate">{deviceIdentity.deviceLabel}</span>
                    <span className="shrink-0">
                      {isId ? 'Akses Terlindungi' : 'Protected Access'}
                    </span>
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
