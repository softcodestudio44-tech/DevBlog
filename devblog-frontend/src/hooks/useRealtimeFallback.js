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

    const schedule = (ms = intervalMs) => {
      inFlightRef.current = false;
      if (!cancelled) {
        timer = setTimeout(tick, ms);
      }
    };

    const tick = async () => {
      if (cancelled || inFlightRef.current) return;
      if (document.visibilityState !== 'visible') return;
      if (!navigator.onLine) return;
      inFlightRef.current = true;
      try {
        await pollNew();
      } catch {
        // transient network error; keep polling
      } finally {
        schedule();
      }
    };

    schedule();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pollNew, intervalMs]);
};

export default useRealtimeFallback;