import { afterEach, expect, it, vi } from 'vitest';
import type { Check, Todo } from './backend/editorial-api';
import { lastAvailableTodo } from './staff-todo-query';

const website: Check = {
  kind: 'website',
  publicationId: '2d6d42da-79d9-4eb2-81af-60e93c0a682a',
  status: 'pending',
  entryId: 'news-1',
  collection: 'news',
  title: 'Latest news',
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('retains the last ready value of each unavailable source without changing the latest response', () => {
  const unavailable = { kind: 'unavailable' } as const;
  const original: Todo = {
    changes: { kind: 'ready', value: { count: { total: true, count: 1 }, firstEntries: [] } },
    orders: {
      kind: 'ready',
      value: {
        toShip: { kind: 'empty' },
        waitingForStock: { total: true, count: 0 },
        needsReview: { total: false, atLeast: 2 },
      },
    },
    checks: unavailable,
    recentlyDone: {
      kind: 'ready',
      value: [{ kind: 'website_publication', finishedAt: '2026-12-07T11:00:00Z', entryCount: 1, action: 'publish' }],
    },
  };
  const latest: Todo = {
    changes: unavailable,
    orders: {
      kind: 'ready',
      value: {
        toShip: { kind: 'unconfirmed' },
        waitingForStock: { total: true, count: 3 },
        needsReview: { total: false, atLeast: 2 },
      },
    },
    checks: { kind: 'ready', value: { kind: 'partial', entries: [website] } },
    recentlyDone: unavailable,
  };
  expect(lastAvailableTodo(original)).toEqual(original);
  const retained = lastAvailableTodo(latest, original);
  expect(retained).toEqual({ ...latest, changes: original.changes, recentlyDone: original.recentlyDone });
  expect(latest.changes).toEqual(unavailable);
  const recovered: Todo = {
    changes: { kind: 'ready', value: { count: { total: true, count: 0 }, firstEntries: [] } },
    orders: unavailable,
    checks: unavailable,
    recentlyDone: { kind: 'ready', value: [] },
  };
  expect(lastAvailableTodo(recovered, retained)).toEqual({
    ...retained,
    changes: recovered.changes,
    recentlyDone: recovered.recentlyDone,
  });
});
