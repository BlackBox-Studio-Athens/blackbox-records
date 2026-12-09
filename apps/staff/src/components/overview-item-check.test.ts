import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Check } from '../lib/backend/editorial-api';
import {
  afterVerify,
  differenceText,
  readStaffPublicationCheck,
  verifyItemCheck,
  watchStaffPublicationCheck,
  type PublicationDifference,
  type StoppedItemCheck,
} from './overview-item-check';

const check: StoppedItemCheck = {
  kind: 'item',
  status: 'needs_review',
  entryId: 'release-1',
  collection: 'releases',
  title: 'Resurrection',
  variantId: 'variant_release_1',
  operationId: '6f1c1d3e-9a51-4c43-9a51-7d4b0c2f8e11',
};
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
const differences: PublicationDifference[] = [
  'website_not_live',
  'revision_differs',
  'catalog_withheld',
  'catalog_differs',
  'stripe_differs',
  'stripe_unreachable',
  'operation_changed',
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('differenceText', () => {
  it('gives every difference its own short sentence without internal words', () => {
    const sentences = differences.map(differenceText);
    expect(new Set(sentences).size).toBe(differences.length);
    for (const sentence of sentences) {
      expect(sentence).toMatch(/^[A-Z].*\.$/);
      expect(sentence).not.toMatch(/revision|operation|catalog|—/i);
    }
    expect(differenceText('catalog_withheld')).toBe('The item is paused in the shop.');
    expect(differenceText('stripe_unreachable')).toBe('Stripe could not be reached. Try again later.');
  });
});

describe('afterVerify', () => {
  it('clears the row on verified and otherwise offers Publish again, or Check again when that cannot help', () => {
    expect(afterVerify({ outcome: 'verified' }, check)).toEqual({ kind: 'said', text: 'The shop and website match.' });
    const offers = differences.map((difference) => {
      const run = afterVerify({ outcome: 'needs_review', reason: 'provider_outcome_unknown', difference }, check);
      return run.kind === 'said' && run.again ? 'Publish again' : 'Check again';
    });
    expect(offers).toEqual([
      'Publish again',
      'Publish again',
      'Publish again',
      'Publish again',
      'Publish again',
      'Check again',
      'Check again',
    ]);
    expect(afterVerify({ outcome: 'needs_review', reason: null, difference: 'revision_differs' }, check)).toEqual({
      kind: 'said',
      text: 'The website shows a different version.',
      again: { kind: 'fresh', value: check, readAt: expect.any(Number) },
    });
  });

  it('verifies only from the latest To do read and refreshes To do once the update is verified', async () => {
    const fetch = vi.fn(async () => Response.json({ outcome: 'verified' }));
    const changed = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('window', { dispatchEvent: changed });
    await expect(verifyItemCheck('', check, false)).resolves.toEqual({
      kind: 'said',
      text: 'Wait for the latest read before checking again.',
    });
    expect(fetch).not.toHaveBeenCalled();
    await expect(verifyItemCheck('', check, true)).resolves.toEqual({
      kind: 'said',
      text: 'The shop and website match.',
    });
    expect(fetch).toHaveBeenCalledWith(
      '/api/internal/variants/variant_release_1/publication/verify',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ operationId: check.operationId }) }),
    );
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('keeps the row with a sentence when the Worker refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ detail: 'Staff access is required.' }, { status: 403 })),
    );
    await expect(verifyItemCheck('', check, true)).resolves.toMatchObject({ kind: 'said' });
  });
});

// Check again on a pending or failed check, moved here from the To do read with the rest of the click-only work.
describe('watchStaffPublicationCheck', () => {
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
});
