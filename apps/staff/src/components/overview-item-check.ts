import type { Check, Todo } from '../lib/backend/editorial-api';
import {
  createInternalStockApi,
  InternalStockApiError,
  type CatalogItemPublicationVerifyResult as VerifyResult,
} from '../lib/backend/internal-stock-api';
import type { ItemPublicationStatus } from '../lib/item-commerce';
import { freshData, freshOnly, readStaffQuery, screenData, writeFromFresh, type FreshData } from '../lib/staff-query';
import { canReadStaffWorkspace } from '../lib/staff-todo-query';

// Everything a To do check does after a click: Check again, its follow-up reads, verifying a stopped shop update
// and Publish again. The Overview loads it on first click because its bundle has almost no room left.

export type PublicationDifference = Extract<VerifyResult, { outcome: 'needs_review' }>['difference'];
export type StaffPublicationCheckStatus = ItemPublicationStatus | 'unconfirmed';

/** A stopped shop update that Check again can verify and Publish again can replace. */
export type StoppedItemCheck = Extract<Check, { kind: 'item' }> & { operationId: string };

/**
 * What a check's To do row says. `busy` keeps its button waiting; `again` turns it into Publish again,
 * which writes only from this fresh verify result.
 */
export type ItemCheckRun = { kind: 'said'; text: string; busy?: true; again?: FreshData<StoppedItemCheck> };

const said = (text: string): ItemCheckRun => ({ kind: 'said', text });

/** The row sentence for a publication check that Check again read. */
export function statusText(status: StaffPublicationCheckStatus): string {
  switch (status) {
    case 'live':
      return 'On the website now.';
    case 'pending':
      return 'Updating website…';
    case 'failed':
      return 'The publish did not finish. Open the entry to publish again.';
    case 'needs_review':
      return 'The shop update needs a look in the item.';
    case 'unconfirmed':
      return 'Still not confirmed. Check again later.';
    default:
      return status satisfies never;
  }
}

/** One short sentence in members' words for each difference the Worker reports. */
export function differenceText(difference: PublicationDifference): string {
  switch (difference) {
    case 'website_not_live':
      return 'The website does not show this item yet.';
    case 'revision_differs':
      return 'The website shows a different version.';
    case 'catalog_withheld':
      return 'The item is paused in the shop.';
    case 'catalog_differs':
      return 'The shop does not match the item.';
    case 'stripe_differs':
      return 'Stripe does not match the item.';
    case 'stripe_unreachable':
      return 'Stripe could not be reached. Try again later.';
    case 'operation_changed':
      return 'The shop update changed. Check again.';
    default:
      return difference satisfies never;
  }
}

/** The row after a verify. Publish again cannot help while Stripe is unreachable or the update changed. */
export function afterVerify(result: VerifyResult, check: StoppedItemCheck): ItemCheckRun {
  if (result.outcome === 'verified') return said('The shop and website match.');
  const text = differenceText(result.difference);
  return result.difference === 'stripe_unreachable' || result.difference === 'operation_changed'
    ? said(text)
    : { kind: 'said', text, again: freshData(check) };
}

function refused(error: unknown, conflict = false): ItemCheckRun {
  // Worker refusals and publish conflicts carry a safe member sentence; other failures do not.
  const known = error instanceof Error && (conflict || error instanceof InternalStockApiError);
  return said(known ? error.message : 'The check could not finish. Check again.');
}

const announceChange = () => window.dispatchEvent(new Event('staff:editorial-change'));

export async function readStaffPublicationCheck(base: string, check: Check): Promise<StaffPublicationCheckStatus> {
  const id = check.kind === 'website' ? check.publicationId : check.variantId;
  return readStaffQuery(
    ['staff-publication-check', base, check.kind, id, check.kind === 'item' ? check.entryId : null],
    async () => {
      let status: StaffPublicationCheckStatus = 'unconfirmed';
      try {
        if (check.kind === 'website') {
          const { readPublicationStatus } = await import('../lib/backend/content-publication-api');
          const receipt = await readPublicationStatus(base, check.publicationId);
          if (receipt?.id === id && ['live', 'pending', 'failed'].includes(receipt.status)) status = receipt.status;
        } else {
          const { itemPublicationStatus } = await import('../lib/item-commerce');
          const detail = await createInternalStockApi({ backendBaseUrl: base }).readPublication(check.variantId);
          const operation = detail?.operationStatus ?? null;
          if (
            detail?.cmsSourceId === check.entryId &&
            detail.collection === check.collection &&
            (operation === 'needs_review' ||
              ['live', 'pending', 'failed'].includes(detail.publicationStatus ?? '') ||
              (operation === null && detail.availability === 'published'))
          ) {
            status = itemPublicationStatus(detail);
          }
        }
      } catch {
        return 'unconfirmed';
      }
      if (status !== 'pending' && status !== 'unconfirmed' && typeof window !== 'undefined') announceChange();
      return status;
    },
  );
}

export function watchStaffPublicationCheck(
  base: string,
  check: Check,
  report: (status: StaffPublicationCheckStatus) => void,
): () => void {
  const startedAt = Date.now();
  const deadline = startedAt + 30 * 60_000;
  let pending = check.status === 'pending';
  let stopped = false;
  let reading = false;
  let nextCheckAt = startedAt;
  let timer: number | undefined;

  function stop() {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('online', refresh);
  }

  function refresh() {
    void poll();
  }

  async function poll() {
    if (stopped || reading) return;
    const now = Date.now();
    if (now >= deadline) return stop();
    window.clearTimeout(timer);
    const available = canReadStaffWorkspace();
    if (!available || now < nextCheckAt) {
      timer = window.setTimeout(refresh, (available ? nextCheckAt : deadline) - now);
      return;
    }
    reading = true;
    const status = await readStaffPublicationCheck(base, check);
    reading = false;
    if (stopped) return;
    report(status);
    if (status === 'pending') pending = true;
    if (status !== 'pending' && (status !== 'unconfirmed' || !pending)) return stop();
    nextCheckAt = Math.min(now + (now - startedAt < 60_000 ? 2_000 : 30_000), deadline);
    timer = window.setTimeout(refresh, Math.max(0, nextCheckAt - Date.now()));
  }

  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  if (!canReadStaffWorkspace()) report('unconfirmed');
  refresh();
  return stop;
}

/**
 * Check again on a stopped shop update. Verifying can close it, so it runs only from the latest To do read:
 * `fresh` is false while To do is reading or when this row came from an older read.
 */
export async function verifyItemCheck(base: string, check: StoppedItemCheck, fresh: boolean): Promise<ItemCheckRun> {
  const stopped = freshOnly(screenData(check, Date.now(), !fresh));
  if (!stopped) return said('Wait for the latest read before checking again.');
  try {
    const result = await writeFromFresh(stopped, ({ variantId, operationId }) =>
      createInternalStockApi({ backendBaseUrl: base }).verifyPublication(variantId, operationId),
    );
    // A verified update leaves To do and shows in Recently done; a changed update needs the new one named.
    if (result.outcome === 'verified' || result.difference === 'operation_changed') announceChange();
    return afterVerify(result, stopped.value);
  } catch (error) {
    return refused(error);
  }
}

/** Publish again after confirmation: the existing item publication, replacing the stopped update. */
export async function publishItemAgain(
  base: string,
  target: FreshData<StoppedItemCheck>,
): Promise<ItemPublicationStatus | ItemCheckRun> {
  try {
    const { PriceConflictError, startItemPublication } = await import('../lib/item-commerce');
    try {
      return await writeFromFresh(target, ({ variantId, operationId }) =>
        startItemPublication(base, createInternalStockApi({ backendBaseUrl: base }), variantId, { operationId }),
      );
    } catch (error) {
      return refused(error, error instanceof PriceConflictError);
    } finally {
      // Refused or not, To do reads again so the row names the current update.
      announceChange();
    }
  } catch (error) {
    return refused(error);
  }
}

/** What the To do read says right now, to tell whether a row came from the latest read. */
type TodoRead = { data?: Todo | undefined; isFetching: boolean };

/**
 * The Overview's one entry here: Check again on any check row, or Publish again when `again` is set.
 * `report` receives each row state; `follow` keeps the stop function of a running read.
 */
export async function runItemCheck(
  base: string,
  check: Check,
  todo: TodoRead,
  again: FreshData<StoppedItemCheck> | undefined,
  report: (run: ItemCheckRun) => void,
  follow: (stop: () => void) => void,
): Promise<void> {
  const watch = (watched: Check) =>
    follow(watchStaffPublicationCheck(base, watched, (status) => report(said(statusText(status)))));
  if (check.kind !== 'item' || !check.operationId) return watch(check);
  if (!again) {
    const fresh =
      !todo.isFetching && todo.data?.checks.kind === 'ready' && todo.data.checks.value.entries.includes(check);
    return report(await verifyItemCheck(base, { ...check, operationId: check.operationId }, fresh));
  }
  const { confirmPublishAgain } = await import('./OverviewPublishAgain');
  if (!(await confirmPublishAgain(again.value.title))) return;
  report({ kind: 'said', text: statusText('pending'), busy: true });
  const result = await publishItemAgain(base, again);
  if (typeof result !== 'string') return report(result);
  report(said(statusText(result)));
  // The replacement keeps going on the Worker; follow it like any other running publish.
  if (result === 'pending') watch({ ...check, status: 'pending' });
}
