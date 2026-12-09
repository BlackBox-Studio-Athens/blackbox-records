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

/**
 * A screen's data. Cached is the last read, shown at once while a new read runs; fresh is the read that just
 * finished. Writes accept only the fresh variant.
 */
export type ScreenData<T> =
  | { readonly kind: 'fresh'; readonly value: T; readonly readAt: number }
  | { readonly kind: 'cached'; readonly value: T; readonly readAt: number };
export type FreshData<T> = Extract<ScreenData<T>, { kind: 'fresh' }>;

export const freshData = <T>(value: T, readAt = Date.now()): FreshData<T> => ({ kind: 'fresh', value, readAt });
export const cachedData = <T>(data: ScreenData<T>): ScreenData<T> => ({ ...data, kind: 'cached' });
/** A write request built from fresh data is as fresh as that data. */
export const fromFresh = <T, U>(data: FreshData<T>, build: (value: T) => U): FreshData<U> =>
  freshData(build(data.value), data.readAt);
/** Screen data from a value and whether its read is still running. */
export const screenData = <T>(value: T, readAt: number, reading: boolean): ScreenData<T> =>
  reading ? { kind: 'cached', value, readAt } : freshData(value, readAt);
/** The fresh variant, or null while a read runs. */
export const freshOnly = <T>(data: ScreenData<T> | null | undefined): FreshData<T> | null =>
  data?.kind === 'fresh' ? data : null;

/** Starts a write from fresh data only: stock, price, order, publish and discard writes go through here. */
export function writeFromFresh<T, R>(data: FreshData<T>, write: (value: T) => Promise<R>): Promise<R> {
  // Types already refuse cached data; this guards callers that cast.
  if (data.kind !== 'fresh') return Promise.reject(new Error('Wait for the latest read before changing this.'));
  return write(data.value);
}

/** The screen data held in the shared cache for `key`, as cached, for a screen seen before. */
export function cachedStaffQuery<T>(key: readonly unknown[]): ScreenData<T> | null {
  const state = staffQueries.getQueryState<T>(key);
  return state?.data === undefined ? null : { kind: 'cached', value: state.data, readAt: state.dataUpdatedAt };
}

/** Reads again unless `freshForMs` allows a read that finished that recently, such as one a route change started. */
export function readStaffQuery<T>(key: readonly unknown[], read: () => Promise<T>, freshForMs = 0): Promise<T> {
  return staffQueries.fetchQuery({ queryKey: key, queryFn: read, staleTime: freshForMs });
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
