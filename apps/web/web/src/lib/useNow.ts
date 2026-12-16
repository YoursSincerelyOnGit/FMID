import { useEffect, useState } from 'react';

/** Re-renders every `ms` so time-based labels (check-in open / ended) update without a click. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** Calls `reload` every `ms` while the page is visible, so the schedule stays current on a phone left open. */
export function useAutoRefresh(reload: () => void, ms = 60_000) {
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, ms);
    return () => clearInterval(t);
  }, [reload, ms]);
}
