import { expect, test, vi } from 'vitest';
import type { EditorialRecord } from '../../lib/backend/editorial-api';
import { readChangesPage } from './review-reads';

const rows = (count: number, from = 0) =>
  Array.from(
    { length: count },
    (_, index) => ({ id: `r${from + index}`, slug: `r${from + index}`, data: {} }) as EditorialRecord,
  );

test('a full page of changes is one read, even when more changes wait behind a cursor', async () => {
  const read = vi.fn(async () => ({ items: rows(25), nextCursor: 'more' }));
  const page = await readChangesPage(read, { scope: 'all', q: '' });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith('view=changes&scope=all&q=&limit=25');
  expect(page).toMatchObject({ next: 'more', draftsUnavailable: false });
  expect(page?.items).toHaveLength(25);
});

test('a short page with a cursor is topped up until the page is full', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce({ items: rows(10), nextCursor: 'a' })
    .mockResolvedValueOnce({ items: rows(15, 10), nextCursor: 'b', priceDraftsUnavailable: true });
  const page = await readChangesPage(read, { scope: 'website', q: 'tape', cursor: 'start' });
  expect(read.mock.calls.map(([query]) => query)).toEqual([
    'view=changes&scope=website&q=tape&limit=25&cursor=start',
    'view=changes&scope=website&q=tape&limit=15&cursor=a',
  ]);
  expect(page).toMatchObject({ next: 'b', draftsUnavailable: true });
});

test('a newer read replaces an older one before it fills', async () => {
  const read = vi.fn(async () => ({ items: rows(5), nextCursor: 'a' }));
  expect(await readChangesPage(read, { scope: 'all', q: '' }, () => false)).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});
