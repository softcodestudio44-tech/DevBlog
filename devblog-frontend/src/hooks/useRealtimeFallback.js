import { useEffect, useRef } from 'react';

// Safety net for when Supabase Realtime postgres_changes delivery is down or
// delayed: silently poll for new rows while the tab is visible and online.
// Real-time events still deliver instantly when the platform works; this only
// catches up rows the realtime pipeline missed.
export const useRealtimeFallback = (pollNew, intervalMs = 10000) => {
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (typeof pollNew !== 'function') return undefined;

    let cancelled = false;
    let timer = null;

    const canPoll = () => document.visibilityState === 'visible' && navigator.onLine;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (ms = intervalMs) => {
      clearTimer();
      if (cancelled || !canPoll()) return;
      timer = setTimeout(tick, ms);
    };

    const tick = async () => {
      timer = null;
      if (cancelled || inFlightRef.current || !canPoll()) return;
      inFlightRef.current = true;
      try {
        await pollNew();
      } catch {
        // transient network error; keep polling
      } finally {
        inFlightRef.current = false;
        schedule();
      }
    };

    const onResume = () => schedule(0);

    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('online', onResume);
    schedule();

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onResume);
    };
  }, [pollNew, intervalMs]);
};

export default useRealtimeFallback;
