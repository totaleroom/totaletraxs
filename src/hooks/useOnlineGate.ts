import { useCallback, useEffect, useRef, useState } from 'react';

export interface OnlineGateState {
  /** True when the browser is online and core VPS heartbeat is reachable */
  isOnline: boolean;
  /** True once at least one live /api/health probe succeeded in the current online stretch */
  isVerified: boolean;
  /** True while a manual or initial probe is actively running */
  isChecking: boolean;
  /** Round-trip latency in ms from the latest /api/health check */
  latencyMs: number | null;
  /** Timestamp of the latest successful or attempted check */
  lastCheckedIso: string | null;
  /** Human-readable reason when offline */
  failureReason: string | null;
  /** Manually trigger an immediate connectivity check */
  checkNow: () => Promise<boolean>;
}

const ONLINE_POLL_MS = 15000;
const OFFLINE_RETRY_MS = 4000;
const PROBE_TIMEOUT_MS = 4500;

export function useOnlineGate(): OnlineGateState {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isVerified, setIsVerified] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedIso, setLastCheckedIso] = useState<string | null>(null);
  const [failureReason, setFailureReason] = useState<string | null>(null);

  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const consecutiveFailsRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const runProbeRef = useRef<(strictImmediate?: boolean) => Promise<boolean>>(async () => false);

  const runProbe = useCallback(async (strictImmediate = false): Promise<boolean> => {
    if (inFlightRef.current) return inFlightRef.current;

    const promise = (async () => {
      setIsChecking(true);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        consecutiveFailsRef.current += 1;
        setIsOnline(false);
        setIsVerified(false);
        setLatencyMs(null);
        setLastCheckedIso(new Date().toISOString());
        setFailureReason('Perangkat tidak terhubung ke jaringan internet.');
        setIsChecking(false);
        return false;
      }

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
      const started = performance.now();

      try {
        const res = await fetch(`/api/health?t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache',
            Pragma: 'no-cache',
          },
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as { ok?: boolean };
        if (!data || data.ok !== true) {
          throw new Error('Invalid core health payload');
        }

        const elapsed = Math.max(1, Math.round(performance.now() - started));
        consecutiveFailsRef.current = 0;
        setIsOnline(true);
        setIsVerified(true);
        setLatencyMs(elapsed);
        setFailureReason(null);
        setLastCheckedIso(new Date().toISOString());
        setIsChecking(false);
        return true;
      } catch (err) {
        window.clearTimeout(timeoutId);
        consecutiveFailsRef.current += 1;
        const msg =
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Core server tidak merespons (timeout).'
            : 'Tidak dapat menjangkau Core VPS. Periksa koneksi internet Anda.';

        // Immediate lock on strict check, offline event, or 2nd consecutive heartbeat miss
        if (strictImmediate || consecutiveFailsRef.current >= 2) {
          setIsOnline(false);
          setIsVerified(false);
          setLatencyMs(null);
          setFailureReason(msg);
        } else {
          // Fast confirmation retry in 1.2s so brief packet loss doesn't flicker
          if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void runProbeRef.current(true);
          }, 1200);
        }
        setLastCheckedIso(new Date().toISOString());
        setIsChecking(false);
        return false;
      }
    })();

    inFlightRef.current = promise;
    try {
      return await promise;
    } finally {
      inFlightRef.current = null;
    }
  }, []);

  useEffect(() => {
    runProbeRef.current = runProbe;
    return () => {
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [runProbe]);

  useEffect(() => {
    void runProbe(true);

    const handleOffline = () => {
      consecutiveFailsRef.current = 2;
      setIsOnline(false);
      setIsVerified(false);
      setLatencyMs(null);
      setFailureReason('Koneksi internet terputus.');
      setLastCheckedIso(new Date().toISOString());
    };

    const handleOnline = () => {
      void runProbe(true);
    };

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        void runProbe(false);
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [runProbe]);

  useEffect(() => {
    const intervalMs = isOnline ? ONLINE_POLL_MS : OFFLINE_RETRY_MS;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' || !isOnline) {
        void runProbe(!isOnline);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isOnline, runProbe]);

  return {
    isOnline,
    isVerified,
    isChecking,
    latencyMs,
    lastCheckedIso,
    failureReason,
    checkNow: () => runProbe(true),
  };
}
