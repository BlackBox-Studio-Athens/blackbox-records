import { describe, expect, it } from 'vitest';
import type { StaffListItem, StaffListPage } from '../../lib/backend/editorial-api';
import { linkOrderInput, moveBlock } from './link-order';
import { listReadOf, pagePosition, resultTotal, staleLaterPage } from './list-model';

const page = (items: StaffListItem[], total = 135): StaffListPage => ({ items, total });

function link(id: string, orderRevision: string): StaffListItem {
  return {
    id,
    slug: id,
    updatedAt: '2026-12-01T10:00:00.000Z',
    data: { title: id },
    liveRevisionId: null,
    draftRevisionId: null,
    artistTitle: null,
    publicationState: 'published',
    acceptedRevisionId: null,
    selling: null,
    priceDraft: null,
    collection: 'socials',
    orderRevision,
  };
}

describe('paging text', () => {
  it('shows the range and the whole list size', () => {
    expect(pagePosition(1, 25, resultTotal(page([]), false))).toBe('1–25 of 135');
    expect(pagePosition(126, 10, 135)).toBe('126–135 of 135');
  });

  it('drops the size when search or filters narrow the list', () => {
    expect(pagePosition(26, 25, resultTotal(page([]), true))).toBe('26–50');
    expect(pagePosition(null, 25, 135)).toBe('25 shown');
  });

  it('tells an empty collection from a search with no results', () => {
    expect(listReadOf(page([], 0), 1).kind).toBe('empty');
    expect(listReadOf(page([]), 1).kind).toBe('no-results');
    expect(listReadOf(page([link('a', 'r1')]), 1).kind).toBe('ready');
  });

  it('reads the first page again when a later page comes back empty', () => {
    expect(staleLaterPage(page([]), '25')).toBe(true);
    expect(staleLaterPage(page([]), '')).toBe(false);
    expect(staleLaterPage(page([], 0), '25')).toBe(false);
    expect(staleLaterPage(page([link('a', 'r1')]), '25')).toBe(false);
  });
});

describe('link order', () => {
  const links = [link('a', 'r1'), link('b', 'r2'), link('c', 'r3')];

  it('sends the complete ordered set with each row revision', () => {
    expect(linkOrderInput('socials', links, 'c', 'b')).toEqual({
      collection: 'socials',
      entries: [
        { id: 'a', expectedRevision: 'r1' },
        { id: 'c', expectedRevision: 'r3' },
        { id: 'b', expectedRevision: 'r2' },
      ],
    });
    expect(linkOrderInput('socials', links, 'a', 'c')?.entries.map(({ id }) => id)).toEqual(['b', 'c', 'a']);
  });

  it('sends the revisions the member saw, not the ones read at save time', () => {
    const fresh = [link('a', 'r1'), link('b', 'r2-elsewhere'), link('c', 'r3')];
    expect(linkOrderInput('socials', fresh, 'c', 'b', links)?.entries).toContainEqual({
      id: 'b',
      expectedRevision: 'r2',
    });
  });

  it('refuses moves on a searched list and above the route cap', () => {
    expect(moveBlock(true, 3)).toBe('Clear the search to change the order.');
    expect(moveBlock(false, 101)).not.toBe('');
    expect(moveBlock(false, 100)).toBe('');
  });

  it('sends nothing when the move goes nowhere', () => {
    expect(linkOrderInput('socials', links, 'a', 'a')).toBeNull();
    expect(linkOrderInput('socials', links, 'a', 'gone')).toBeNull();
  });
});
