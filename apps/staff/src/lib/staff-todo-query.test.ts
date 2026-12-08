import { afterEach, expect, it, vi } from 'vitest';
import type { Check, Todo } from './backend/editorial-api';
import { lastAvailableTodo, readStaffPublicationCheck, watchStaffPublicationCheck } from './staff-todo-query';

const website: Check = {
  kind: 'website',
  publicationId: '2d6d42da-79d9-4eb2-81af-60e93c0a682a',
  status: 'pending',
  entryId: 'news-1',
  collection: 'news',
  title: 'Latest news',
};
const item: Check = {
  kind: 'item',
  variantId: 'variant_release_1',
  status: 'pending',
  entryId: 'release-1',
  collection: 'releases',
  title: 'New release',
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

it('shares a targeted receipt request and leaves a missing receipt unconfirmed', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  const results = await Promise.all([readStaffPublicationCheck('', website), readStaffPublicationCheck('', website)]);
  expect(results).toEqual(['unconfirmed', 'unconfirmed']);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `/_emdash/api/blackbox/publications/${website.publicationId}`,
    expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'same-origin' }),
  );
});

it('checks the item operation and keeps it pending while its website receipt is live', async () => {
  const pending = {
    expectedRevision: 1,
    cmsRevision: 'cms-revision',
    requiresLiveConfirmation: false,
    title: 'Fixture item',
    cmsSourceId: item.entryId,
    collection: item.collection,
    operationStatus: 'pending',
    availability: 'published',
    pending: null,
    startedAt: 1,
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...pending, publicationStatus: 'live' }))
    .mockResolvedValueOnce(Response.json({ ...pending, publicationStatus: null }));
  vi.stubGlobal('fetch', fetch);
  expect(await readStaffPublicationCheck('', item)).toBe('pending');
  expect(await readStaffPublicationCheck('', item)).toBe('unconfirmed');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith(
    `/api/internal/variants/${item.variantId}/publication`,
    expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
  );
});

it('polls the named receipt at the agreed cadence and pauses while hidden or offline', async () => {
  vi.useFakeTimers();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const navigator = { onLine: true };
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', window);
  vi.stubGlobal('navigator', navigator);
  const changed = vi.fn();
  window.addEventListener('staff:editorial-change', changed);
  const report = vi.fn();
  let status: 'pending' | 'live' = 'pending';
  const fetch = vi.fn(async () => Response.json({ id: website.publicationId, status }));
  vi.stubGlobal('fetch', fetch);

  const stop = watchStaffPublicationCheck('', website, report);
  await vi.advanceTimersByTimeAsync(1_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(58_001);
  expect(fetch).toHaveBeenCalledTimes(31);
  expect(report).toHaveBeenLastCalledWith('pending');
  expect(changed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(29_999);
  expect(fetch).toHaveBeenCalledTimes(31);
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(31);

  status = 'live';
  navigator.onLine = false;
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(1_000);
  expect(fetch).toHaveBeenCalledTimes(31);
  navigator.onLine = true;
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(report).toHaveBeenLastCalledWith('live');
  expect(changed).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetch).toHaveBeenCalledTimes(32);
  stop();
});

it('ends polling at thirty minutes even if the receipt stays pending', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('navigator', { onLine: true });
  const fetch = vi.fn(async () => Response.json({ id: website.publicationId, status: 'pending' }));
  vi.stubGlobal('fetch', fetch);

  watchStaffPublicationCheck('https://deadline.staff.invalid', website, vi.fn());
  await vi.advanceTimersByTimeAsync(30 * 60_000 - 1);
  expect(fetch).toHaveBeenCalledTimes(88);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(88);
});
