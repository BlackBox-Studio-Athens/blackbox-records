// Closed states and plain-language text of the content lists (Releases to Social links).
import type {
  StaffListCollection,
  StaffListItem,
  StaffListPage,
  StaffListSelling,
  StaffWebsiteState,
} from '../../lib/backend/editorial-api';

export const stateWord: Record<StaffWebsiteState, string> = {
  changes: 'Unpublished changes',
  draft: 'Draft',
  checkNeeded: 'Check needed',
  checkUnknown: 'Status unavailable',
  pending: 'Updating website…',
  published: 'On the website',
};

/** `ListRead`: one closed read state per list. Loading keeps the previous page on screen. */
export type ListRead =
  | { kind: 'loading'; previous: ListPage | null }
  | { kind: 'ready'; page: ListPage }
  | { kind: 'empty' }
  | { kind: 'no-results'; page: ListPage }
  | { kind: 'failed'; reason: string };

/** A read page with its place in the list; `first` is unknown when the page trail was lost. */
export type ListPage = StaffListPage & { first: number | null };

export function listReadOf(page: StaffListPage, first: number | null): ListRead {
  if (!page.total) return { kind: 'empty' };
  const listed = { ...page, first };
  return page.items.length ? { kind: 'ready', page: listed } : { kind: 'no-results', page: listed };
}

/** A later page with no rows while the list still has entries: its cursor went stale, so read the first page. */
export const staleLaterPage = (page: StaffListPage, cursor: string) => !!cursor && !page.items.length && page.total > 0;

/** The page shown for a read, if any. */
export function shownPage(read: ListRead): ListPage | null {
  return read.kind === 'ready' || read.kind === 'no-results'
    ? read.page
    : read.kind === 'loading'
      ? read.previous
      : null;
}

/** The size of the shown result when the read can tell it; search, area and format leave it unknown. */
export const resultTotal = (page: StaffListPage, narrowed: boolean): number | null => (narrowed ? null : page.total);

/** Honest position: "1–25 of 135" with a known total, "1–25" without, "25 shown" when the start is unknown. */
export function pagePosition(first: number | null, count: number, total: number | null) {
  if (first === null) return `${count} shown`;
  const range = count ? `${first}–${first + count - 1}` : '0';
  return total === null ? range : `${range} of ${total}`;
}

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Selling summary in Step 0 words: item type · price · For sale online N, or Not for sale. */
export function sellingSummary(selling: StaffListSelling | null) {
  if (!selling) return 'Not for sale';
  const price =
    selling.amountMinor === null
      ? null
      : new Intl.NumberFormat('en-GB', { style: 'currency', currency: selling.currencyCode || 'EUR' }).format(
          selling.amountMinor / 100,
        );
  const online = `For sale online ${selling.onlineQuantity ?? 'unknown'}`;
  return [selling.itemType, price, online].filter(Boolean).join(' · ');
}

/** Moves one entry to another position; the rest keep their order. */
export function movedOrder<T>(entries: readonly T[], from: number, to: number): T[] {
  const next = [...entries];
  const [moved] = next.splice(from, 1);
  if (moved === undefined || to < 0 || to > entries.length - 1) return [...entries];
  next.splice(to, 0, moved);
  return next;
}

export type ListSort = 'title' | 'updated';
/** Lists open on Recently edited; the URL carries `sort` only when it differs. */
export const defaultListSort: ListSort = 'updated';
export type ListConfig = {
  name: string;
  one: string;
  many: string;
  columns: readonly string[];
  /** Title A–Z and Recently edited; Shows read by date and links by position. */
  sorted: boolean;
  ordered: boolean;
  catalogFilters: boolean;
  selling: boolean;
};

const list = (
  name: string,
  one: string,
  many: string,
  columns: readonly string[],
  flags: Partial<Pick<ListConfig, 'ordered' | 'catalogFilters' | 'selling'>> & { sorted?: boolean } = {},
): ListConfig => ({
  name,
  one,
  many,
  columns,
  sorted: flags.sorted ?? !flags.ordered,
  ordered: !!flags.ordered,
  catalogFilters: !!flags.catalogFilters,
  selling: !!flags.selling,
});

export const listConfigs: Record<StaffListCollection, ListConfig> = {
  releases: list('Releases', 'release', 'releases', ['Title', 'Artist', 'Selling', 'Status'], { selling: true }),
  distro: list('Distro & merch', 'item', 'items', ['Title', 'Artist or label', 'Format', 'Selling', 'Status'], {
    selling: true,
    catalogFilters: true,
  }),
  artists: list('Artists', 'artist', 'artists', ['Name', 'Genre', 'Status']),
  news: list('News', 'news item', 'news items', ['Title', 'Date', 'Status']),
  shows: list('Shows', 'show', 'shows', ['Title', 'Date', 'Venue', 'Status'], { sorted: false }),
  navigation: list('Navigation', 'link', 'links', ['Link', 'Address', 'Status'], { ordered: true }),
  socials: list('Social links', 'social link', 'social links', ['Platform', 'Profile', 'Status'], { ordered: true }),
};

export const isListCollection = (value: string): value is StaffListCollection => Object.hasOwn(listConfigs, value);

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const day = (value: unknown, weekday: boolean) => {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  return new Intl.DateTimeFormat('en-GB', {
    ...(weekday ? { weekday: 'short' } : {}),
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(new Date(`${date}T00:00:00Z`))
    .replace(',', '');
};

/** Collection columns between the title and Selling/Status, in column order. */
export function rowCells(collection: StaffListCollection, item: StaffListItem, format: (value: string) => string) {
  const data = item.data;
  switch (collection) {
    case 'releases':
      return [item.artistTitle ?? ''];
    case 'distro':
      return [text(data.artist_or_label), format(text(data.group) || text(data.format))];
    case 'artists':
      return [
        data.is_active === false ? [text(data.genre), 'Not active'].filter(Boolean).join(' · ') : text(data.genre),
      ];
    case 'news':
      return [day(data.date, false)];
    case 'shows':
      return [day(data.date, true), text(data.venue)];
    case 'navigation':
      return [text(data.url)];
    case 'socials':
      return [
        [
          data.visible === false ? 'Hidden' : '',
          text(data.url).replace(/^https?:\/\/(www\.)?/, '') || 'no profile link',
        ]
          .filter(Boolean)
          .join(' · '),
      ];
    default:
      return collection satisfies never;
  }
}

export const rowTitle = (item: StaffListItem) => text(item.data.title) || text(item.data.label_name) || 'Untitled';
