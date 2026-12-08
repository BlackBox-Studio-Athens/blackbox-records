import { expect, it } from 'vitest';
import { ContentPublicationError } from '../../lib/backend/content-publication-api';
import { fallbackRefusal, publicationRefusal, refusalActionLabel } from './publication-refusal';

it('shows each code with its reason and exactly one action', () => {
  const refusal = (code: ConstructorParameters<typeof ContentPublicationError>[1], detail = 'Server reason.') =>
    publicationRefusal(new ContentPublicationError(409, code, detail));
  expect(refusal('website_changed')).toEqual({ reason: 'Server reason.', action: 'review-again' });
  expect(refusal('publication_dependency_required').action).toBe('include-dependency');
  expect(refusal('incomplete_drafts').action).toBe('open-entry');
  expect(refusal('entry_already_updating').action).toBe('check-status');
  expect(refusal('publication_unavailable').action).toBe('retry');
  expect(refusal('publication_forbidden').action).toBe('sign-in');
  expect(refusal('publication_baseline_missing').action).toBeNull();
  expect(refusal('publication_conflict')).toEqual({ reason: fallbackRefusal, action: 'review-again' });
  expect(publicationRefusal(new TypeError('Failed to fetch')).action).toBe('retry');
  expect(Object.values(refusalActionLabel)).toEqual([
    'Review again',
    'Include the dependency',
    'Open entry to fix',
    'Check status',
    'Retry',
    'Sign in again',
  ]);
});
