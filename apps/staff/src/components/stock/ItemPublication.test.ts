import { expect, it } from 'vitest';
import type { CatalogItemPublishDetail } from '../../lib/backend/internal-stock-api';
import { itemPublicationState } from './ItemPublication';

const detail = (overrides: Partial<CatalogItemPublishDetail>) =>
  ({
    expectedRevision: 1,
    cmsRevision: 'rev-1',
    requiresLiveConfirmation: false,
    title: 'Lotus',
    collection: 'releases',
    cmsSourceId: 'release-1',
    availability: 'withheld',
    pending: null,
    operationStatus: null,
    publicationStatus: null,
    startedAt: null,
    ...overrides,
  }) as CatalogItemPublishDetail;

it('maps the retained shop publication to one closed status', () => {
  expect(itemPublicationState(detail({}))).toEqual({ kind: 'not-published' });
  expect(itemPublicationState(detail({ availability: 'published', operationStatus: 'completed' }))).toEqual({
    kind: 'live',
  });
  expect(
    itemPublicationState(
      detail({
        operationStatus: 'pending',
        publicationStatus: 'pending',
        startedAt: 1000,
      } as Partial<CatalogItemPublishDetail>),
    ),
  ).toEqual({ kind: 'running', startedAt: 1000 });
  expect(
    itemPublicationState(
      detail({
        operationStatus: 'completed',
        publicationStatus: 'failed',
        startedAt: 1000,
        failedAt: 2000,
      } as Partial<CatalogItemPublishDetail>),
    ),
  ).toEqual({ kind: 'failed', failedAt: 2000 });
  expect(itemPublicationState(detail({ operationStatus: 'needs_review' }))).toEqual({ kind: 'needs-review' });
});

it('treats an interrupted request without a website publication as failed, so Retry can resume it', () => {
  expect(itemPublicationState(detail({ operationStatus: 'pending' }))).toEqual({ kind: 'failed', failedAt: null });
});
