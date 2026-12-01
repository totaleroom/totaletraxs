import React, { createContext, useContext, useEffect, useState } from 'react';

const TimerClockContext = createContext<number>(Date.now());

/**
 * Isolated 1-second timer heartbeat provider.
 * Keeps live timer ticks decoupled from WorkspaceContext so heavy views
 * (Gantt, Task Sheet, Kanban Board) never re-render every second while a timer runs.
 */
export const TimerClockProvider: React.FC<{ active: boolean; children: React.ReactNode }> = ({
  active,
  children,
}) => {
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  return <TimerClockContext.Provider value={nowTick}>{children}</TimerClockContext.Provider>;
};

export function useTimerClock(): number {
  return useContext(TimerClockContext);
}
