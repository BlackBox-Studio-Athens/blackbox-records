import {
  ContentPublicationError,
  publishSavedContent,
  readContentPublications,
  type ContentPublication,
} from '../../lib/backend/content-publication-api';
import { EditorialApiError } from '../../lib/backend/editorial-api';
import type { createInternalStockApi } from '../../lib/backend/internal-stock-api';
import {
  applyPriceDraft,
  describePrice,
  readItemPublication,
  startItemPublication,
  type ItemCommerceState,
  type ItemPublicationStatus,
  type PriceDraft,
} from '../../lib/item-commerce';
import type { ItemStepState, StepStatus } from './ItemChanges';
import { publicationPollDelay } from './PublicationStatus';
import { publicationRefusal } from './publication-refusal';
import { pendingPublicationKey } from './publication-selection';
import type { RetainedPublication, ReviewPhase } from './review-phase';

/**
 * Sends a content publication and keeps it in this browser until it settles, so a resend reuses its ID.
 * A 400 or 409 means the server will never run it, so the kept request is cleared.
 */
export async function submitPublication(base: string, request: RetainedPublication): Promise<ContentPublication> {
  localStorage.setItem(pendingPublicationKey(base), JSON.stringify(request));
  try {
    return await publishSavedContent(base, request);
  } catch (error) {
    if (error instanceof EditorialApiError && [400, 409].includes(error.status)) forgetPublication(base);
    throw error;
  }
}

export const forgetPublication = (base: string) => localStorage.removeItem(pendingPublicationKey(base));

/** Every job passes through `queued`; it only waits when another publication is still pending. */
export async function queuedBehindAnother(base: string, id: string): Promise<boolean> {
  try {
    const { items } = await readContentPublications(base);
    return items.some((item) => item.id !== id && item.status === 'pending');
  } catch {
    return false;
  }
}

/** Reads at the publication cadence until `settled` says so, for up to 30 minutes, while visible and online. */
export async function waitUntil(settled: () => Promise<boolean>, alive: () => boolean = () => true) {
  const started = Date.now();
  while (alive() && Date.now() - started < 30 * 60_000) {
    await new Promise((resolve) => setTimeout(resolve, publicationPollDelay(Date.now() - started)));
    if (document.visibilityState === 'visible' && navigator.onLine && (await settled())) return true;
  }
  return false;
}

type StockApi = ReturnType<typeof createInternalStockApi>;

export async function runPriceStep(base: string, api: StockApi, commerce: ItemCommerceState): Promise<StepStatus> {
  const result = await applyPriceDraft(base, api, commerce.variantId, commerce.priceDraft!);
  if (result === 'completed')
    return { status: 'done', message: `${describePrice(commerce.priceDraft!.price)} is live in the shop.` };
  return result === 'needs_review'
    ? { status: 'review', message: 'Ask a label administrator to review this price change.' }
    : { status: 'failed', message: 'Price change not confirmed yet. Retry sends the same change.' };
}

/** The shop checkout step after a start or a status read. */
export function shopStepStatus(result: ItemPublicationStatus): StepStatus {
  if (result === 'live') return { status: 'done', message: 'The website and shop checkout are live.' };
  if (result === 'pending') return { status: 'running', message: 'Updating the website and shop checkout…' };
  return result === 'needs_review'
    ? { status: 'review', message: 'Ask a label administrator to review this shop update.' }
    : { status: 'failed', message: 'The website update failed. Retry uses the same saved content.' };
}

/** One selling item's price, website and shop plan. Each step keeps its identity, so Retry resumes unfinished work. */
export type ItemRun = {
  title: string;
  commerce: ItemCommerceState;
  /** What the website step publishes, at its reviewed revisions. */
  records: RetainedPublication['records'];
  steps: ItemStepState[];
  /** The website step's request, kept until it settles so a resend reuses its ID. */
  contentRequest: RetainedPublication | null;
};

export type ItemRunDeps = {
  base: string;
  api: StockApi;
  /** The current website baseline for these records: earlier publications in the same run move it. */
  readBaseline(records: ItemRun['records']): Promise<string>;
  /** The stored price draft now: a resumed run must not apply the copy it kept. */
  readPriceDraft(record: ItemRun['records'][number]): Promise<PriceDraft | null>;
  publish(request: RetainedPublication): Promise<ContentPublication>;
  readStatus(id: string): Promise<ContentPublication | null>;
  wait(settled: () => Promise<boolean>): Promise<boolean>;
};

const unconfirmed: StepStatus = {
  status: 'failed',
  message: 'Update not confirmed. Check status reads it again.',
  action: 'check-status',
};

async function websiteStep(run: ItemRun, deps: ItemRunDeps, save: (run: ItemRun) => void): Promise<StepStatus> {
  const request = run.contentRequest ?? {
    id: crypto.randomUUID(),
    baseline: await deps.readBaseline(run.records),
    records: run.records,
  };
  save({ ...run, contentRequest: request });
  let outcome = await deps.publish(request);
  if (outcome.status === 'pending')
    await deps.wait(async () => {
      outcome = (await deps.readStatus(request.id)) ?? outcome;
      return outcome.status !== 'pending';
    });
  if (outcome.status === 'pending') return unconfirmed;
  save({ ...run, contentRequest: null });
  return outcome.status === 'live'
    ? { status: 'done', message: 'The website shows the saved details.' }
    : {
        status: 'failed',
        message: outcome.failureReason ?? 'The website update failed. Review again reads the latest website.',
        action: 'review-again',
      };
}

async function shopStep(run: ItemRun, deps: ItemRunDeps): Promise<StepStatus> {
  let result = shopStepStatus(await startItemPublication(deps.base, deps.api, run.commerce.variantId));
  if (result.status === 'running')
    await deps.wait(async () => {
      result = shopStepStatus(await readItemPublication(deps.base, deps.api, run.commerce.variantId));
      return result.status !== 'running';
    });
  return result.status === 'running' ? unconfirmed : result;
}

async function priceStep(run: ItemRun, deps: ItemRunDeps, save: (run: ItemRun) => void): Promise<StepStatus> {
  const draft = await deps.readPriceDraft(run.records[0]!);
  // A cleared draft means an earlier attempt already applied it.
  if (!draft) return { status: 'done', message: 'The new price is live in the shop.' };
  const commerce = { ...run.commerce, priceDraft: draft };
  save({ ...run, commerce });
  return runPriceStep(deps.base, deps.api, commerce);
}

export async function runItemSteps(
  start: ItemRun,
  deps: ItemRunDeps,
  onUpdate: (run: ItemRun) => void,
): Promise<ItemRun> {
  let run: ItemRun = {
    ...start,
    steps: start.steps.map((state) => (state.status === 'done' ? state : { step: state.step, status: 'waiting' })),
  };
  const save = (next: ItemRun) => {
    run = next;
    onUpdate(run);
  };
  for (const { step } of run.steps.filter((state) => state.status !== 'done')) {
    const update = (status: StepStatus) =>
      save({ ...run, steps: run.steps.map((state) => (state.step === step ? { step, ...status } : state)) });
    update({ status: 'running' });
    let result: StepStatus;
    try {
      result =
        step === 'price'
          ? await priceStep(run, deps, save)
          : step === 'content'
            ? await websiteStep(run, deps, save)
            : await shopStep(run, deps);
    } catch (error) {
      if (error instanceof EditorialApiError && [400, 409].includes(error.status))
        save({ ...run, contentRequest: null });
      const refusal = publicationRefusal(error);
      result =
        error instanceof ContentPublicationError || step === 'content'
          ? { status: 'failed', message: refusal.reason, action: refusal.action }
          : {
              status: 'failed',
              message: error instanceof Error ? error.message : 'Update not confirmed. Retry sends the same change.',
            };
    }
    update(result);
    if (result.status !== 'done') break;
  }
  return run;
}

/** Review changes and the editor's review keep their runs apart, so neither resumes the other's. */
export type SellingRunScope = 'review' | 'editor';
const sellingRunKey = (base: string, scope: SellingRunScope) =>
  scope === 'review' ? `blackbox-selling-run:${base}` : `blackbox-selling-run-editor:${base}`;

/** Selling steps run in this browser; they are kept so a reload resumes them instead of claiming success. */
export function saveSellingRuns(
  base: string,
  runs: Readonly<Record<string, ItemRun>>,
  scope: SellingRunScope = 'review',
) {
  try {
    if (Object.keys(runs).length) localStorage.setItem(sellingRunKey(base, scope), JSON.stringify(runs));
    else localStorage.removeItem(sellingRunKey(base, scope));
  } catch {
    // Without storage a reload shows the rows as not started; the server keeps each step's identity.
  }
}

export function readSellingRuns(base: string, scope: SellingRunScope = 'review'): Record<string, ItemRun> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(sellingRunKey(base, scope)) ?? '{}');
    if (!stored || typeof stored !== 'object') return {};
    return Object.fromEntries(
      Object.entries(stored).filter(
        ([, run]) =>
          typeof run?.title === 'string' &&
          typeof run?.commerce?.variantId === 'string' &&
          Array.isArray(run?.steps) &&
          Array.isArray(run?.records),
      ),
    ) as Record<string, ItemRun>;
  } catch {
    return {};
  }
}

/**
 * Splits kept selling runs on a reload. A kept batch holds back only selling items that have not settled, since its
 * request is forgotten before they start; a settled run belongs to an earlier publish and stays with its own item.
 */
export function splitKeptSellingRuns(runs: Readonly<Record<string, ItemRun>>, batchKept: boolean) {
  const waiting: Record<string, ItemRun> = {};
  const earlier: Record<string, ItemRun> = {};
  for (const [rowKey, run] of Object.entries(runs)) {
    const settled =
      run.steps.every((step) => step.status === 'done') ||
      run.steps.some((step) => step.status === 'failed' || step.status === 'review');
    if (batchKept && settled) earlier[rowKey] = run;
    else waiting[rowKey] = run;
  }
  return { waiting, earlier };
}

/**
 * Selling steps follow the content publication. When it fails, or is refused with nothing kept, they must never
 * run: not now, and not after a reload. Returns whether the saved runs were dropped.
 */
export function dropUnpublishedSellingRuns(base: string, phase: ReviewPhase): boolean {
  if (phase.kind !== 'failed' && !(phase.kind === 'refused' && !phase.request)) return false;
  saveSellingRuns(base, {});
  return true;
}
