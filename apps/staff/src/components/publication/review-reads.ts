import type { EditorialList, EditorialRecord } from '../../lib/backend/editorial-api';

export const changesPageSize = 25;

/**
 * Review changes reads one page of saved changes. A full page is one read. A short page that still has a cursor (a
 * Worker that filters rows after it reads them) is topped up with further reads until the page is full. Keep the
 * screen's reads behind this one function, so Review changes can switch to one combined Worker read.
 * Returns null when `current` reports that a newer read has replaced this one.
 */
export async function readChangesPage(
  read: (query: string) => Promise<EditorialList<EditorialRecord>>,
  criteria: { scope: string; q: string; cursor?: string | undefined },
  current: () => boolean = () => true,
) {
  const params = new URLSearchParams({ view: 'changes', scope: criteria.scope, q: criteria.q });
  const items: EditorialRecord[] = [];
  let draftsUnavailable = false;
  let next = criteria.cursor || undefined;
  do {
    params.set('limit', String(changesPageSize - items.length));
    if (next) params.set('cursor', next);
    else params.delete('cursor');
    const page = await read(params.toString());
    if (!current()) return null;
    items.push(...page.items);
    draftsUnavailable ||= !!page.priceDraftsUnavailable;
    next = page.nextCursor;
  } while (next && items.length < changesPageSize);
  return { items, next, draftsUnavailable };
}
