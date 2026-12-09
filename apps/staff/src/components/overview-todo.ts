import type { Check, Count, Entry, RecentlyDoneItem, Ship, Todo } from '../lib/backend/editorial-api';
import { paidAge } from './orders/order-todos';

/** One To do row. Rows are listed in urgency order: checks, orders to ship, review, waiting, changes. */
export type TodoRow =
  | { kind: 'check'; check: Check }
  | { kind: 'ship'; count: Count; oldest: Extract<Ship, { kind: 'ready' }>['oldest'] }
  | { kind: 'needs-review'; count: Count }
  | { kind: 'waiting'; count: Count }
  | { kind: 'changes'; count: Count; firstEntries: Entry[] };

/** A source of the To do read. */
export type TodoSource = keyof Todo;

/** What the Overview shows, derived from the To do read and never stored. */
export type OverviewMode = 'loading' | 'busy' | 'quiet' | 'unconfirmed';

export type OverviewTodo = {
  mode: OverviewMode;
  rows: TodoRow[];
  /** Readable sources that could not confirm a count, such as a lower bound of zero. */
  unconfirmed: TodoSource[];
  /** Sources whose latest read failed. */
  failed: TodoSource[];
};

const sources: TodoSource[] = ['checks', 'orders', 'changes', 'recentlyDone'];
const hasSome = (count: Count) => (count.total ? count.count > 0 : count.atLeast > 0);
const isUnconfirmed = (count: Count) => !count.total && count.atLeast === 0;

/**
 * Builds the To do rows from the last readable value of each source.
 * The quiet state needs every source to confirm that nothing is pending.
 */
export function overviewTodo(shown: Todo | undefined, latest: Todo | undefined, readFailed: boolean): OverviewTodo {
  const failed = new Set(sources.filter((source) => readFailed || latest?.[source].kind === 'unavailable'));
  if (!shown) return { mode: failed.size ? 'unconfirmed' : 'loading', rows: [], unconfirmed: [], failed: [...failed] };
  const rows: TodoRow[] = [];
  const unconfirmed = new Set<TodoSource>();
  const { checks, orders, changes } = shown;
  if (checks.kind === 'ready') {
    rows.push(...checks.value.entries.map((check) => ({ kind: 'check' as const, check })));
    if (checks.value.kind === 'partial') unconfirmed.add('checks');
  }
  if (orders.kind === 'ready') {
    const { toShip, needsReview, waitingForStock } = orders.value;
    if (toShip.kind === 'ready') rows.push({ kind: 'ship', count: toShip.count, oldest: toShip.oldest });
    if (hasSome(needsReview)) rows.push({ kind: 'needs-review', count: needsReview });
    if (hasSome(waitingForStock)) rows.push({ kind: 'waiting', count: waitingForStock });
    if (toShip.kind === 'unconfirmed' || isUnconfirmed(needsReview) || isUnconfirmed(waitingForStock))
      unconfirmed.add('orders');
  }
  if (changes.kind === 'ready') {
    if (hasSome(changes.value.count))
      rows.push({ kind: 'changes', count: changes.value.count, firstEntries: changes.value.firstEntries });
    if (isUnconfirmed(changes.value.count)) unconfirmed.add('changes');
  }
  for (const source of sources) if (shown[source].kind === 'unavailable') failed.add(source);
  const blocksQuiet = unconfirmed.size > 0 || [...failed].some((source) => source !== 'recentlyDone');
  return {
    mode: rows.length ? 'busy' : blocksQuiet ? 'unconfirmed' : 'quiet',
    rows,
    unconfirmed: [...unconfirmed],
    failed: [...failed],
  };
}

const countText = (count: Count) => (count.total ? String(count.count) : `${count.atLeast}+`);
const isOne = (count: Count) => count.total && count.count === 1;

export const sourceNames: Record<TodoSource, string> = {
  checks: 'publication checks',
  orders: 'orders',
  changes: 'unpublished changes',
  recentlyDone: 'recently done',
};

/** A list of names in a sentence: "orders", "orders and checks", "a, b and c". */
export function listSentence(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}

const collectionNames: Partial<Record<string, string>> = {
  releases: 'Releases',
  distro: 'Distro & merch',
  artists: 'Artists',
};

export const collectionName = (collection: string) => collectionNames[collection] ?? 'Website';
export const entryHref = ({ collection, entryId }: Pick<Entry, 'collection' | 'entryId'>) =>
  `/content/?${new URLSearchParams({ collection, id: entryId })}`;

export function rowTitle(row: TodoRow): string {
  switch (row.kind) {
    case 'check':
      return `Check needed: ${row.check.title}`;
    case 'ship':
      return `${countText(row.count)} paid ${isOne(row.count) ? 'order' : 'orders'} to ship`;
    case 'needs-review':
      return `${countText(row.count)} ${isOne(row.count) ? 'order needs' : 'orders need'} review`;
    case 'waiting':
      return `${countText(row.count)} ${isOne(row.count) ? 'order' : 'orders'} waiting for stock`;
    case 'changes':
      return `${countText(row.count)} unpublished ${isOne(row.count) ? 'change' : 'changes'}`;
    default:
      return row satisfies never;
  }
}

export function rowDetail(row: TodoRow, now = new Date()): string {
  switch (row.kind) {
    case 'check':
      return row.check.status === 'pending'
        ? 'The last publish was not confirmed.'
        : row.check.status === 'failed'
          ? 'The last publish did not finish.'
          : 'The shop update needs a look.';
    case 'ship':
      return row.oldest.kind === 'known'
        ? `Oldest paid ${paidAge(row.oldest.paidAt, now)}`
        : 'The oldest payment time is not known.';
    case 'needs-review':
      return 'Open each order to see what needs a look.';
    case 'waiting':
      return 'They ship when the copies arrive and you record them in Stock.';
    case 'changes': {
      const names = row.firstEntries.map((entry) => entry.title);
      const shown = row.count.total ? row.count.count : row.count.atLeast;
      const more = shown > names.length || !row.count.total;
      return names.length ? `${names.join(', ')}${more ? ', and more' : ''}` : 'Open Review changes to see them.';
    }
    default:
      return row satisfies never;
  }
}

/** Where a row opens: the entry for a check, the matching orders, or Review changes. */
export function rowHref(row: TodoRow): string {
  switch (row.kind) {
    case 'check':
      return entryHref(row.check);
    case 'ship':
      return '/orders/';
    case 'needs-review':
      return '/orders/?status=needs_review';
    case 'waiting':
      return '/orders/?status=paid&dispatch=not_shipped&awaitingStock=true';
    case 'changes':
      return '/review/';
    default:
      return row satisfies never;
  }
}

/** Item checks are per variant and website checks per publication, so one release can hold several rows. */
export const rowKey = (row: TodoRow) =>
  row.kind !== 'check'
    ? row.kind
    : row.check.kind === 'item'
      ? `check:item:${row.check.variantId}`
      : `check:website:${row.check.publicationId}`;

/** "Today 09:10", "Yesterday 17:20" or "3 Dec 17:20" in the member's time zone. */
export function doneWhen(finishedAt: string, now = new Date()): string {
  const finished = new Date(finishedAt);
  const day = (date: Date) => date.toLocaleDateString('en-CA');
  const time = finished.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(finished) === day(now)) return `Today ${time}`;
  if (day(finished) === day(yesterday)) return `Yesterday ${time}`;
  return `${finished.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

export function doneText(item: RecentlyDoneItem): string {
  switch (item.kind) {
    case 'website_publication':
      return item.action === 'publish'
        ? `${item.entryCount} ${item.entryCount === 1 ? 'change' : 'changes'} on the website`
        : `${item.entryCount} ${item.entryCount === 1 ? 'entry' : 'entries'} taken off the website`;
    case 'check_resolved':
      // Verified means the website and shop already matched; Publish again replaced a stopped update.
      return `${item.entry.title} ${item.outcome === 'published_again' ? 'published again' : 'checked'} · On the website`;
    case 'orders_shipped':
      return `${item.orderCount} ${item.orderCount === 1 ? 'order' : 'orders'} marked shipped · ${
        item.shippingEmail === 'delivered'
          ? 'emails delivered'
          : item.shippingEmail === 'partly_delivered'
            ? 'some emails not delivered yet'
            : 'emails not delivered yet'
      }`;
    default:
      return item satisfies never;
  }
}
