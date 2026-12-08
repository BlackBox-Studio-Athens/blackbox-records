import { describe, expect, it } from 'vitest';
import type { Todo } from '../lib/backend/editorial-api';
import { overviewTodo, rowHref, rowKey } from './overview-todo';

const nothing: Todo = {
  changes: { kind: 'ready', value: { count: { total: true, count: 0 }, firstEntries: [] } },
  orders: {
    kind: 'ready',
    value: {
      toShip: { kind: 'empty' },
      waitingForStock: { total: true, count: 0 },
      needsReview: { total: true, count: 0 },
    },
  },
  checks: { kind: 'ready', value: { kind: 'complete', entries: [] } },
  recentlyDone: { kind: 'ready', value: [] },
};

describe('overviewTodo', () => {
  it('is quiet only when every source confirms nothing is waiting', () => {
    expect(overviewTodo(undefined, undefined, false).mode).toBe('loading');
    expect(overviewTodo(nothing, nothing, false).mode).toBe('quiet');
    const lowerBoundZero: Todo = {
      ...nothing,
      changes: { kind: 'ready', value: { count: { total: false, atLeast: 0 }, firstEntries: [] } },
    };
    expect(overviewTodo(lowerBoundZero, lowerBoundZero, false)).toMatchObject({
      mode: 'unconfirmed',
      unconfirmed: ['changes'],
    });
    const ordersDown: Todo = { ...nothing, orders: { kind: 'unavailable' } };
    expect(overviewTodo(ordersDown, ordersDown, false)).toMatchObject({ mode: 'unconfirmed', failed: ['orders'] });
  });

  it('lists checks, orders to ship, review, waiting and changes in that order', () => {
    const busy: Todo = {
      changes: {
        kind: 'ready',
        value: {
          count: { total: true, count: 2 },
          firstEntries: [{ entryId: 'lotus', collection: 'releases', title: 'Lotus' }],
        },
      },
      orders: {
        kind: 'ready',
        value: {
          toShip: { kind: 'ready', count: { total: false, atLeast: 50 }, oldest: { kind: 'unknown' } },
          waitingForStock: { total: true, count: 1 },
          needsReview: { total: true, count: 1 },
        },
      },
      checks: {
        kind: 'ready',
        value: {
          kind: 'complete',
          entries: [
            {
              kind: 'website',
              status: 'pending',
              entryId: 'resurrection',
              collection: 'distro',
              title: 'Resurrection',
              publicationId: '6f1c2b8e-4c1a-4f7e-9a3b-2d8e5f0c1a7b',
            },
          ],
        },
      },
      recentlyDone: { kind: 'unavailable' },
    };
    const todo = overviewTodo(busy, busy, false);
    expect(todo.mode).toBe('busy');
    expect(todo.rows.map((row) => row.kind)).toEqual(['check', 'ship', 'needs-review', 'waiting', 'changes']);
    expect(todo.failed).toEqual(['recentlyDone']);
  });

  it('keeps one row per variant when two variants of one release need a check', () => {
    const variant = (variantId: string) =>
      ({
        kind: 'item',
        variantId,
        status: 'failed',
        entryId: 'release-1',
        collection: 'releases',
        title: 'New release',
      }) as const;
    const twoVariants: Todo = {
      ...nothing,
      checks: { kind: 'ready', value: { kind: 'complete', entries: [variant('vinyl'), variant('cd')] } },
    };
    const keys = overviewTodo(twoVariants, twoVariants, false).rows.map(rowKey);
    expect(keys).toEqual(['check:item:vinyl', 'check:item:cd']);
  });

  it('opens each row where its work is done', () => {
    const check = {
      kind: 'website',
      status: 'pending',
      entryId: 'r1',
      collection: 'distro',
      title: 'R',
      publicationId: 'p',
    } as const;
    expect(rowHref({ kind: 'check', check })).toBe('/content/?collection=distro&id=r1');
    expect(rowHref({ kind: 'needs-review', count: { total: true, count: 1 } })).toBe('/orders/?status=needs_review');
    expect(rowHref({ kind: 'changes', count: { total: true, count: 2 }, firstEntries: [] })).toBe('/review/');
  });
});
