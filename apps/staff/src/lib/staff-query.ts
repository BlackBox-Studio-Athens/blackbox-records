import { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

// A document owns its cache. Protected reads are never persisted to browser storage.
export const staffQueries = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 300_000,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});

export function readStaffQuery<T>(key: readonly unknown[], read: () => Promise<T>): Promise<T> {
  return staffQueries.fetchQuery({ queryKey: key, queryFn: read, staleTime: 0 });
}

export function useStaffRead(
  key: readonly unknown[],
  read: () => Promise<unknown>,
  /** `returnEvery`: read again when the tab becomes visible or the window regains focus, at most once per that many ms. */
  options: { enabled?: boolean; interval?: number; returnEvery?: number } = {},
) {
  const readRef = useRef(read);
  readRef.current = read;
  const serialized = JSON.stringify(key);
  useEffect(() => {
    if (options.enabled === false) return;
    const queryKey = JSON.parse(serialized) as unknown[];
    const refresh = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void staffQueries
        .fetchQuery({
          queryKey,
          queryFn: async () => {
            await readRef.current();
            return true;
          },
        })
        .catch(() => {});
    };
    const poll = options.interval
      ? window.setInterval(() => {
          void staffQueries.invalidateQueries({ queryKey, refetchType: 'none' });
          refresh();
        }, options.interval)
      : undefined;
    let readAt = Date.now();
    const returned = () => {
      const due = options.returnEvery && Date.now() - readAt >= options.returnEvery;
      if (!due || document.visibilityState !== 'visible') return;
      readAt = Date.now();
      void staffQueries.invalidateQueries({ queryKey, refetchType: 'none' });
      refresh();
    };
    window.addEventListener('online', refresh);
    window.addEventListener('focus', returned);
    document.addEventListener('visibilitychange', returned);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', returned);
      document.removeEventListener('visibilitychange', returned);
    };
  }, [serialized, options.enabled, options.interval, options.returnEvery]);
}
