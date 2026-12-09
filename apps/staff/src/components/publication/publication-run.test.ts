import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ContentPublicationError } from '../../lib/backend/content-publication-api';
import {
  dropUnpublishedSellingRuns,
  readSellingRuns,
  splitKeptSellingRuns,
  runItemSteps,
  saveSellingRuns,
  type ItemRun,
  type ItemRunDeps,
} from './publication-run';
import { barAnnouncement, barState } from './review-changes-parts';
import { reviewPhase, type ReviewPhase, type RowRuns } from './review-phase';
import { itemRunDeps } from './use-content-publication';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

const run: ItemRun = {
  title: 'Barren Point',
  commerce: {
    variantId: 'variant_1',
    shop: 'on_sale',
    requiresLiveConfirmation: false,
    livePrice: null,
    priceDraft: null,
  },
  records: [{ collection: 'releases', recordId: 'barren-point', expectedRevision: 'reviewed-revision' }],
  steps: [
    { step: 'content', status: 'waiting' },
    { step: 'item', status: 'waiting' },
  ],
  contentRequest: null,
};
const request = { id: '00000000-0000-4000-8000-000000000000', records: [] };
const runs: RowRuns = {
  'news/a': { kind: 'content', title: 'A', status: 'waiting' },
  'releases/barren-point': { kind: 'selling', title: 'Barren Point', steps: run.steps },
};

it('sends the website step on the baseline a fresh review reads now, at the reviewed revision', async () => {
  const posted: { baseline?: string; records: { expectedRevision: string }[] }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/publication-review')) return Response.json({ baseline: 'baseline-after-the-batch' });
      if (url.endsWith('/content-publications')) {
        posted.push(JSON.parse(String(init?.body)));
        return Response.json({ id: request.id, status: 'live', requestedAt: 1 });
      }
      throw new Error(`Unexpected request ${url}`);
    }),
  );
  const finished = await runItemSteps(
    { ...run, steps: [run.steps[0]!] },
    itemRunDeps('', () => true),
    () => {},
  );
  expect(posted).toMatchObject([
    { baseline: 'baseline-after-the-batch', records: [{ expectedRevision: 'reviewed-revision' }] },
  ]);
  expect(finished.steps[0]).toMatchObject({ status: 'done' });
});

it('maps a refused website step to its one action and starts no shop step', async () => {
  const deps = {
    base: '',
    readBaseline: async () => 'baseline',
    publish: async () => {
      throw new ContentPublicationError(409, 'website_changed', 'The website changed. Review again.');
    },
  } as unknown as ItemRunDeps;
  const finished = await runItemSteps(run, deps, () => {});
  expect(finished.steps).toEqual([
    { step: 'content', status: 'failed', message: 'The website changed. Review again.', action: 'review-again' },
    { step: 'item', status: 'waiting' },
  ]);
  expect(finished.contentRequest).toBeNull();
});

it('shows a refused batch as not published, never as published or running shop steps', () => {
  let phase: ReviewPhase = reviewPhase({ kind: 'reviewing', stale: false }, { type: 'submitted', request, runs });
  phase = reviewPhase(phase, { type: 'refused', refusal: { reason: 'Unavailable.', action: 'retry' }, request });
  expect(barState(phase, false)).toEqual({ kind: 'refused', kept: true });
  expect(barAnnouncement(barState(phase, false), 0)).toBe('Not published');
});

it('drops kept selling steps when the batch fails, so a reload runs none of them', () => {
  saveSellingRuns('', { 'releases/barren-point': run });
  let phase: ReviewPhase = reviewPhase({ kind: 'reviewing', stale: false }, { type: 'submitted', request, runs });
  expect(dropUnpublishedSellingRuns('', phase)).toBe(false);
  phase = reviewPhase(phase, { type: 'status', operation: { id: request.id, status: 'failed', requestedAt: 1 } });
  expect(dropUnpublishedSellingRuns('', phase)).toBe(true);
  expect(readSellingRuns('')).toEqual({});
});

it('keeps a failed run from an earlier publish with its own item, never in the kept batch outcome', () => {
  const earlier: ItemRun = {
    ...run,
    steps: [{ step: 'item', status: 'failed', message: 'The website update failed.' }],
  };
  const kept = { 'releases/barren-point': run, 'releases/earlier': earlier };
  // With a kept batch, the failed run stays visible on its own row and the batch resumes its waiting items.
  expect(splitKeptSellingRuns(kept, true)).toEqual({
    waiting: { 'releases/barren-point': run },
    earlier: { 'releases/earlier': earlier },
  });
  // The batch outcome counts only its own rows, so the earlier failure is not reported as the batch's retry.
  let phase: ReviewPhase = reviewPhase(
    { kind: 'reviewing', stale: false },
    { type: 'submitted', request, runs: { 'news/a': { kind: 'content', title: 'A', status: 'updating' } } },
  );
  phase = reviewPhase(phase, { type: 'status', operation: { id: request.id, status: 'live', requestedAt: 1 } });
  expect(barState(phase, false)).toEqual({ kind: 'settled', live: 1, failed: 0 });
  // Without a kept batch, every kept run resumes as its own run, the failed one included.
  expect(splitKeptSellingRuns(kept, false)).toEqual({ waiting: kept, earlier: {} });
});
