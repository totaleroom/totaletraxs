import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  clearPersistedAuthSession,
  getOrCreateLocalDeviceIdentity,
  loadLastKnownAccountHint,
  loadPersistedAuthSession,
  LocalDeviceIdentity,
  savePersistedAuthSession,
} from '../lib/deviceIdentity';

export type AccountRole = 'super_admin' | 'member';
export type AccountStatus = 'pending' | 'active' | 'suspended';

export interface AuthDeviceSummary {
  deviceId: string;
  label: string;
  platform: string;
  boundAtIso: string;
  lastSeenIso: string;
  revokedAtIso?: string | null;
  active: boolean;
}

export interface AuthAccountSummary {
  id: string;
  email: string;
  displayName: string;
  workspaceLabel: string;
  note: string;
  role: AccountRole;
  status: AccountStatus;
  maxDevices: number;
  activeDeviceCount: number;
  devices: AuthDeviceSummary[];
  createdAtIso: string;
  activatedAtIso?: string | null;
  lastLoginAtIso?: string | null;
}

export interface BootstrapStatus {
  adminInitialized: boolean;
  superAdminEmailHint: string;
  inviteOnly: boolean;
  cliBootstrapRequired: boolean;
}

interface AuthContextValue {
  authReady: boolean;
  deviceIdentity: LocalDeviceIdentity | null;
  sessionToken: string | null;
  account: AuthAccountSummary | null;
  currentDevice: AuthDeviceSummary | null;
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  pendingAccessRequestsCount: number;
  bootstrapStatus: BootstrapStatus | null;
  lastAccountHint: { accountId: string; email: string; role: AccountRole } | null;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  refreshBootstrapStatus: () => Promise<BootstrapStatus | null>;
  verifyCurrentSession: () => Promise<boolean>;
  loginWithFingerprint: (email?: string) => Promise<{ ok: boolean; error?: string }>;
  activateDeviceWithCode: (input: {
    uniqueCode: string;
    email?: string;
    displayName?: string;
    workspaceLabel?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  requestAccess: (input: {
    displayName: string;
    email: string;
    workspaceLabel?: string;
    note?: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
  setupSuperAdmin: (input: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  loginAdmin: (input: {
    email: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  resetAdminPasswordWithRecoveryCode: (input: {
    email: string;
    recoveryCode: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; remainingRecoveryCodes?: number; error?: string }>;
  logout: () => Promise<void>;
  setPendingAccessRequestsCount: React.Dispatch<React.SetStateAction<number>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [deviceIdentity, setDeviceIdentity] = useState<LocalDeviceIdentity | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [account, setAccount] = useState<AuthAccountSummary | null>(null);
  const [currentDevice, setCurrentDevice] = useState<AuthDeviceSummary | null>(null);
  const [pendingAccessRequestsCount, setPendingAccessRequestsCount] = useState(0);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);
  const [lastAccountHint, setLastAccountHint] = useState<{
    accountId: string;
    email: string;
    role: AccountRole;
  } | null>(() => loadLastKnownAccountHint());
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const identityRef = useRef<LocalDeviceIdentity | null>(null);

  const ensureIdentity = useCallback(async (): Promise<LocalDeviceIdentity> => {
    if (identityRef.current) return identityRef.current;
    const id = await getOrCreateLocalDeviceIdentity();
    identityRef.current = id;
    setDeviceIdentity(id);
    return id;
  }, []);

  const refreshBootstrapStatus = useCallback(async (): Promise<BootstrapStatus | null> => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('/api/auth/bootstrap-status', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as BootstrapStatus;
      setBootstrapStatus(data);
      return data;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, []);

  const applyAuthenticatedState = useCallback(
    (token: string, acc: AuthAccountSummary, dev: AuthDeviceSummary) => {
      setSessionToken(token);
      setAccount(acc);
      setCurrentDevice(dev);
      setSessionNotice(null);
      savePersistedAuthSession({
        token,
        accountId: acc.id,
        email: acc.email,
        role: acc.role,
        deviceId: dev.deviceId,
        savedAtIso: new Date().toISOString(),
      });
      setLastAccountHint({
        accountId: acc.id,
        email: acc.email,
        role: acc.role,
      });
    },
    []
  );

  const verifyCurrentSession = useCallback(async (): Promise<boolean> => {
    const id = await ensureIdentity();
    const persisted = loadPersistedAuthSession();
    if (!persisted?.token) {
      setSessionToken(null);
      setAccount(null);
      setCurrentDevice(null);
      return false;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('/api/auth/verify-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${persisted.token}`,
        },
        body: JSON.stringify({
          deviceId: id.deviceId,
          deviceFingerprint: id.deviceFingerprint,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        // Clear invalid/revoked session cleanly; keep local vault untouched
        if (res.status === 401 || res.status === 403) {
          clearPersistedAuthSession();
          setSessionToken(null);
          setAccount(null);
          setCurrentDevice(null);
          setPendingAccessRequestsCount(0);
          if (errData.error) {
            setSessionNotice(errData.error);
          }
        }
        return false;
      }

      const data = (await res.json()) as {
        ok: boolean;
        account: AuthAccountSummary;
        device: AuthDeviceSummary;
        pendingAccessRequestsCount?: number;
      };
      if (!data.ok || !data.account) return false;

      setSessionToken(persisted.token);
      setAccount(data.account);
      setCurrentDevice(data.device);
      setPendingAccessRequestsCount(data.pendingAccessRequestsCount || 0);
      setLastAccountHint({
        accountId: data.account.id,
        email: data.account.email,
        role: data.account.role,
      });
      return true;
    } catch {
      // Network offline: keep persisted token so OfflineLockScreen handles disconnect gracefully
      return false;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, [ensureIdentity]);

  // Boot: generate cryptographic device identity, check bootstrap status, and auto-verify persistent session
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        await ensureIdentity();
        await Promise.all([refreshBootstrapStatus(), verifyCurrentSession()]);
      } finally {
        if (!cancelled) {
          setAuthReady(true);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [ensureIdentity, refreshBootstrapStatus, verifyCurrentSession]);

  // Periodic background session & pending-request heartbeat (every 60s when online and authenticated)
  useEffect(() => {
    if (!sessionToken || !account) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void verifyCurrentSession();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [sessionToken, account, verifyCurrentSession]);

  const loginWithFingerprint = useCallback(
    async (email?: string): Promise<{ ok: boolean; error?: string }> => {
      const id = await ensureIdentity();
      try {
        const res = await fetch('/api/auth/fingerprint-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: id.deviceId,
            deviceFingerprint: id.deviceFingerprint,
            email: email || undefined,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          account?: AuthAccountSummary;
          device?: AuthDeviceSummary;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.token || !data.account || !data.device) {
          return { ok: false, error: data.error || 'Perangkat belum terdaftar.' };
        }
        applyAuthenticatedState(data.token, data.account, data.device);
        if (data.account.role === 'super_admin') {
          void verifyCurrentSession();
        }
        return { ok: true };
      } catch {
        return {
          ok: false,
          error: 'Tidak dapat menghubungi server VPS untuk verifikasi perangkat.',
        };
      }
    },
    [ensureIdentity, applyAuthenticatedState, verifyCurrentSession]
  );

  const activateDeviceWithCode = useCallback(
    async (input: {
      uniqueCode: string;
      email?: string;
      displayName?: string;
      workspaceLabel?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const id = await ensureIdentity();
      try {
        const res = await fetch('/api/auth/activate-device', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uniqueCode: input.uniqueCode,
            email: input.email,
            displayName: input.displayName,
            workspaceLabel: input.workspaceLabel,
            deviceId: id.deviceId,
            deviceFingerprint: id.deviceFingerprint,
            deviceLabel: id.deviceLabel,
            platform: id.platform,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          account?: AuthAccountSummary;
          device?: AuthDeviceSummary;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.token || !data.account || !data.device) {
          return { ok: false, error: data.error || 'Aktivasi Kode Unik gagal.' };
        }
        applyAuthenticatedState(data.token, data.account, data.device);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server VPS.' };
      }
    },
    [ensureIdentity, applyAuthenticatedState]
  );

  const requestAccess = useCallback(
    async (input: {
      displayName: string;
      email: string;
      workspaceLabel?: string;
      note?: string;
    }): Promise<{ ok: boolean; message?: string; error?: string }> => {
      try {
        const res = await fetch('/api/auth/request-access', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Gagal mengirim permintaan akses.' };
        }
        return { ok: true, message: data.message };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server VPS.' };
      }
    },
    []
  );

  const setupSuperAdmin = useCallback(
    async (input: {
      email: string;
      password: string;
      displayName?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const id = await ensureIdentity();
      try {
        const res = await fetch('/api/auth/admin/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: input.email,
            password: input.password,
            displayName: input.displayName,
            deviceId: id.deviceId,
            deviceFingerprint: id.deviceFingerprint,
            deviceLabel: id.deviceLabel,
            platform: id.platform,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          account?: AuthAccountSummary;
          device?: AuthDeviceSummary;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.token || !data.account || !data.device) {
          return { ok: false, error: data.error || 'Inisialisasi Super Admin gagal.' };
        }
        applyAuthenticatedState(data.token, data.account, data.device);
        void refreshBootstrapStatus();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server VPS.' };
      }
    },
    [ensureIdentity, applyAuthenticatedState, refreshBootstrapStatus]
  );

  const loginAdmin = useCallback(
    async (input: {
      email: string;
      password: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const id = await ensureIdentity();
      try {
        const res = await fetch('/api/auth/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: input.email,
            password: input.password,
            deviceId: id.deviceId,
            deviceFingerprint: id.deviceFingerprint,
            deviceLabel: id.deviceLabel,
            platform: id.platform,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          account?: AuthAccountSummary;
          device?: AuthDeviceSummary;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.token || !data.account || !data.device) {
          return { ok: false, error: data.error || 'Login Super Admin gagal.' };
        }
        applyAuthenticatedState(data.token, data.account, data.device);
        void verifyCurrentSession();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server VPS.' };
      }
    },
    [ensureIdentity, applyAuthenticatedState, verifyCurrentSession]
  );

  const resetAdminPasswordWithRecoveryCode = useCallback(
    async (input: {
      email: string;
      recoveryCode: string;
      newPassword: string;
    }): Promise<{ ok: boolean; remainingRecoveryCodes?: number; error?: string }> => {
      const id = await ensureIdentity();
      try {
        const res = await fetch('/api/auth/admin/reset-password-with-recovery-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: input.email,
            recoveryCode: input.recoveryCode,
            newPassword: input.newPassword,
            deviceId: id.deviceId,
            deviceFingerprint: id.deviceFingerprint,
            deviceLabel: id.deviceLabel,
            platform: id.platform,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          account?: AuthAccountSummary;
          device?: AuthDeviceSummary;
          remainingRecoveryCodes?: number;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.token || !data.account || !data.device) {
          return {
            ok: false,
            error: data.error || 'Pemulihan kata sandi Super Admin gagal.',
          };
        }
        applyAuthenticatedState(data.token, data.account, data.device);
        void verifyCurrentSession();
        return { ok: true, remainingRecoveryCodes: data.remainingRecoveryCodes };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server VPS.' };
      }
    },
    [ensureIdentity, applyAuthenticatedState, verifyCurrentSession]
  );

  const logout = useCallback(async () => {
    const activeToken = sessionToken || loadPersistedAuthSession()?.token || null;
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : undefined,
      });
    } catch {
      // ignore network errors on logout
    }
    clearPersistedAuthSession();
    setSessionToken(null);
    setAccount(null);
    setCurrentDevice(null);
    setPendingAccessRequestsCount(0);
  }, [sessionToken]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        deviceIdentity,
        sessionToken,
        account,
        currentDevice,
        isAuthenticated: Boolean(sessionToken && account),
        isSuperAdmin: account?.role === 'super_admin',
        pendingAccessRequestsCount,
        bootstrapStatus,
        lastAccountHint,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        refreshBootstrapStatus,
        verifyCurrentSession,
        loginWithFingerprint,
        activateDeviceWithCode,
        requestAccess,
        setupSuperAdmin,
        loginAdmin,
        resetAdminPasswordWithRecoveryCode,
        logout,
        setPendingAccessRequestsCount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
