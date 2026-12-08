import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicationReview } from '@blackbox/content-model';
import PublicationReviewFlow, { directPublicationSelection } from './PublicationReviewFlow';
import { publicationPreviewDestination } from './review-phase';

const review: PublicationReview = {
  baseline: 'a'.repeat(64),
  environment: 'local',
  publicUrl: 'http://localhost',
  entries: [
    {
      collection: 'releases',
      recordId: 'release',
      expectedRevision: 'release-revision',
      title: 'Release',
      slug: 'release',
      before: {},
      after: {},
      issues: [],
    },
    {
      collection: 'navigation',
      recordId: 'navigation',
      expectedRevision: 'navigation-revision',
      title: 'Navigation',
      slug: 'navigation',
      before: {},
      after: {},
      issues: [],
    },
  ],
  destinations: [
    { collection: 'releases', recordId: 'release', slug: 'release', title: 'Release' },
    { collection: 'navigation', recordId: 'navigation', slug: 'navigation', title: 'Navigation' },
    { collection: 'home', recordId: 'home', slug: '', title: 'Homepage' },
  ],
  dependencies: [],
  media: {},
  referenceTitles: {},
  baselineReferenceTitles: {},
};

it('follows the active entry and sends shared website changes to the homepage', () => {
  expect(publicationPreviewDestination(review, 'releases/release')).toMatchObject({ title: 'Release' });
  expect(publicationPreviewDestination(review, 'navigation/navigation')).toMatchObject({ title: 'Homepage' });
  expect(publicationPreviewDestination(review, 'missing/missing')).toMatchObject({ title: 'Release' });
});

it('allows direct publication only for changed, issue-free records with saved revisions', () => {
  const changed = {
    ...review,
    entries: review.entries.map((entry) => ({ ...entry, before: { title: 'Old' }, after: { title: 'New' } })),
  };
  expect(directPublicationSelection(changed)).toEqual({
    baseline: review.baseline,
    records: review.entries.map(({ collection, recordId, expectedRevision }) => ({
      collection,
      recordId,
      expectedRevision,
    })),
  });
  expect(directPublicationSelection(review)).toBeNull();
  expect(
    directPublicationSelection({
      ...changed,
      dependencies: [
        { collection: 'releases', recordId: 'release-1', requiredBy: 'Release', available: true, title: 'Release' },
      ],
    }),
  ).toBeNull();
  expect(
    directPublicationSelection({
      ...changed,
      entries: changed.entries.map((entry, index) => (index ? entry : { ...entry, issues: ['Missing reference'] })),
    }),
  ).toBeNull();
  expect(
    directPublicationSelection({
      ...changed,
      entries: changed.entries.map((entry, index) => (index ? entry : { ...entry, expectedRevision: '' })),
    }),
  ).toBeNull();
});

afterEach(() => vi.unstubAllGlobals());

it('mounts for a ready entry, with and without item steps kept from an earlier visit', () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
  const mount = () =>
    renderToStaticMarkup(
      <PublicationReviewFlow
        base=""
        intent="publish"
        records={[{ collection: 'artists', recordId: 'artist', expectedRevision: 'revision' }]}
        onBack={() => {}}
      />,
    );
  expect(mount()).toContain('Publishing this item');
  kept.set(
    'blackbox-selling-run-editor:',
    JSON.stringify({
      'artists/artist': {
        title: '',
        commerce: { variantId: 'variant_1' },
        records: [],
        steps: [{ step: 'content', status: 'failed', message: 'The website update was not accepted.' }],
        contentRequest: null,
      },
    }),
  );
  expect(mount()).toContain('The website update was not accepted.');
});
