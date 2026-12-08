// Navigation and Social links order: one batch write of the complete ordered set, checked against the rows shown.
import {
  readStaffList,
  saveStaffLinkOrder,
  type StaffLinkOrderInput,
  type StaffListItem,
} from '../../lib/backend/editorial-api';
import { movedOrder } from './list-model';

export type LinkCollection = StaffLinkOrderInput['collection'];

/** The link-order route accepts at most this many links in one write. */
export const linkOrderCap = 100;

/** Why the shown links cannot move, or '' when they can. A move needs the whole set, with no search. */
export function moveBlock(searched: boolean, total: number) {
  if (searched) return 'Clear the search to change the order.';
  return total > linkOrderCap ? `The order can change only while there are ${linkOrderCap} links or fewer.` : '';
}

/**
 * The complete ordered set after moving `id` to the position of `targetId`. Rows the member saw keep the
 * revision shown, so a change made elsewhere since the list loaded fails as a conflict.
 */
export function linkOrderInput(
  collection: LinkCollection,
  links: readonly StaffListItem[],
  id: string,
  targetId: string,
  shown: readonly StaffListItem[] = links,
): StaffLinkOrderInput | null {
  const from = links.findIndex((link) => link.id === id);
  const to = links.findIndex((link) => link.id === targetId);
  if (from < 0 || to < 0 || from === to) return null;
  const seen = new Map(shown.map((link) => [link.id, link.orderRevision]));
  return {
    collection,
    entries: movedOrder(links, from, to).map((link) => ({
      id: link.id,
      expectedRevision: seen.get(link.id) ?? link.orderRevision ?? '',
    })),
  };
}

/**
 * Saves the new order once. The shown rows are the set when they hold every link; otherwise the other links are
 * read first. Returns false when the moved link or its target is no longer in the set.
 */
export async function saveLinkOrder(
  base: string,
  collection: LinkCollection,
  shown: readonly StaffListItem[],
  total: number,
  id: string,
  targetId: string,
) {
  let links = shown;
  if (shown.length < total) {
    const all: StaffListItem[] = [];
    let cursor: string | undefined;
    do {
      const page = await readStaffList(base, { collection, limit: 50, ...(cursor ? { cursor } : {}) });
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && all.length <= linkOrderCap);
    links = all;
  }
  const input = linkOrderInput(collection, links, id, targetId, shown);
  if (!input) return false;
  await saveStaffLinkOrder(base, input);
  return true;
}
