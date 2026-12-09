import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo } from 'react';
import type { Count, Read, Todo } from './backend/editorial-api';
import { staffQueries } from './staff-query';

// Overview and Review changes reads live apart, and load their APIs on first read, to keep route bundles small.
const readStaffTodo = async (base: string, signal?: AbortSignal) =>
  (await import('./backend/editorial-api')).readStaffTodo(base, signal);
const readStaffReviewCount = async (base: string, signal?: AbortSignal) =>
  (await import('./backend/editorial-api')).readStaffReviewCount(base, signal);

// To do reads on mount, on edits and when the member returns, at most once a minute; it never polls.
const todoReturnEvery = 60_000;

function lastReady<T>(current: Read<T>, previous?: Read<T>): Read<T> {
  return current.kind === 'ready' ? current : (previous ?? current);
}

export function lastAvailableTodo(current: Todo, previous?: Todo): Todo {
  return {
    changes: lastReady(current.changes, previous?.changes),
    orders: lastReady(current.orders, previous?.orders),
    checks: lastReady(current.checks, previous?.checks),
    recentlyDone: lastReady(current.recentlyDone, previous?.recentlyDone),
  };
}

type WorkspaceRead<T> = { data: T; lastAvailableData: T };

export function canReadStaffWorkspace() {
  return document.visibilityState === 'visible' && navigator.onLine;
}

function useStaffWorkspaceRead<T>(
  base: string,
  view: 'todo' | 'review-count',
  read: (base: string, signal?: AbortSignal) => Promise<T>,
  lastAvailable: (current: T, previous?: T) => T,
  active: boolean,
) {
  const options = useMemo(() => {
    const queryKey = ['staff-workspace', view, base] as const;
    return {
      queryKey,
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<WorkspaceRead<T>> => {
        const data = await read(base, signal);
        const previous = staffQueries.getQueryData<WorkspaceRead<T>>(queryKey)?.lastAvailableData;
        return { data, lastAvailableData: lastAvailable(data, previous) };
      },
      staleTime: view === 'todo' ? todoReturnEvery : 30_000,
    };
  }, [base, lastAvailable, read, view]);
  const query = useQuery({ ...options, enabled: false }, staffQueries);
  const fetchWorkspace = useCallback(
    async (staleTime = 0) => {
      if (canReadStaffWorkspace()) await staffQueries.fetchQuery({ ...options, staleTime }).catch(() => {});
    },
    [options],
  );
  useEffect(() => {
    if (!active) return;
    let activeRead = true;
    let queued = false;
    const invalidate = () =>
      staffQueries.invalidateQueries({ queryKey: options.queryKey, exact: true, refetchType: 'none' });
    const onReturn = () => void fetchWorkspace(options.staleTime);
    const onChange = () => {
      void invalidate();
      if (staffQueries.getQueryState(options.queryKey)?.fetchStatus !== 'fetching') {
        void fetchWorkspace();
      } else if (!queued) {
        // A read already in flight can reflect the state before this change.
        queued = true;
        void staffQueries
          .fetchQuery({ ...options, staleTime: 0 })
          .catch(() => undefined)
          .then(() => {
            queued = false;
            if (!activeRead) return;
            void invalidate();
            void fetchWorkspace();
          });
      }
    };
    void fetchWorkspace();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    window.addEventListener('staff:editorial-change', onChange);
    return () => {
      activeRead = false;
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      window.removeEventListener('staff:editorial-change', onChange);
    };
  }, [active, fetchWorkspace, options]);
  return {
    data: query.data?.data,
    lastAvailableData: query.data?.lastAvailableData,
    error: query.error,
    isFetching: query.isFetching,
    refresh: fetchWorkspace,
  };
}

export function useStaffTodo(base: string) {
  return useStaffWorkspaceRead(base, 'todo', readStaffTodo, lastAvailableTodo, true);
}

function todoCount(todo?: Todo): Read<Count> | undefined {
  const changes = todo?.changes;
  return changes?.kind === 'ready' ? { kind: 'ready', value: changes.value.count } : changes;
}

export function useStaffReviewCount(base: string, overview: boolean) {
  const todo = useStaffWorkspaceRead(base, 'todo', readStaffTodo, lastAvailableTodo, false);
  const count = useStaffWorkspaceRead(base, 'review-count', readStaffReviewCount, lastReady<Count>, !overview);
  if (!overview) return count;
  return { ...todo, data: todoCount(todo.data), lastAvailableData: todoCount(todo.lastAvailableData) };
}
