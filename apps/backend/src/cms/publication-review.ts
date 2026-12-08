import { z } from 'zod';
import type { EmDashRuntime } from 'emdash/middleware';
import {
  contentMediaIds,
  releaseCatalogNumberClashes,
  removePublishedDistro,
  isCmsCollection,
  validateCmsRevisionContent,
  getPublicationProductConditionIssues,
  publicationReviewSchema,
  type PublicationReview,
  type PublicationReviewInput,
  type PublicationRejectionCode,
  type ContentSnapshot,
} from '@blackbox/content-model';
import { readPublicationPointer, readPublicationBaseline, type PublicationEnvironment } from './published-storage';
import { projectPublicationStoreItems, readPublicationMedia, readRevisionContent } from './publication-projection';
import { readPublicationCatalog } from './item-publication-recovery';

export class InvalidPublication extends Error {
  constructor(
    message: string,
    readonly code: PublicationRejectionCode = 'publication_conflict',
  ) {
    super(message);
  }
}
export class PublicationReviewConflict extends InvalidPublication {}
type Dependencies = {
  runtime: EmDashRuntime;
  bucket: R2Bucket;
  environment: PublicationEnvironment;
  commerce: D1Database;
};
export function publicationPublicUrl(environment: PublicationEnvironment) {
  return environment === 'local'
    ? 'http://127.0.0.1:4321/blackbox-records/'
    : `https://blackbox-records-web${environment === 'uat' ? '-uat' : ''}.pages.dev/`;
}

export async function reviewPublication(input: PublicationReviewInput, deps: Dependencies) {
  let reads = 0;
  const selected = publicationReviewSchema.parse(input);
  const current = await readPublicationPointer(deps.bucket, deps.environment);
  if (!current)
    throw new PublicationReviewConflict(
      'A label administrator must set up the website before you can publish.',
      'publication_baseline_missing',
    );
  const baseline = current.pointer.snapshotSha256;
  if (selected.baseline && selected.baseline !== baseline)
    throw new PublicationReviewConflict(
      'The website changed. Review the latest comparison before publishing.',
      'website_changed',
    );
  const { snapshot, storedSnapshot } = await readPublicationBaseline(deps.bucket, deps.environment, baseline);
  const review: PublicationReview = {
    baseline,
    environment: deps.environment,
    publicUrl: publicationPublicUrl(deps.environment),
    entries: [],
    destinations: [],
    dependencies: [],
    media: {},
    referenceTitles: {},
    baselineReferenceTitles: Object.fromEntries(
      snapshot.records
        .filter((record) => record.collection === 'artists')
        .map((record) => [record.id, String(record.data.title ?? record.slug)]),
    ),
  };
  let candidate: ContentSnapshot = { ...snapshot, records: [...snapshot.records] };
  let catalog: Awaited<ReturnType<typeof readPublicationCatalog>> | undefined;
  for (const record of selected.records) {
    if (!isCmsCollection(record.collection))
      throw new PublicationReviewConflict('This collection cannot be published.', 'invalid_publication_request');
    reads++;
    const result = await deps.runtime.handleContentGet(record.collection, record.recordId);
    if (!result.success)
      throw new PublicationReviewConflict(
        'A selected entry is unavailable. Return to selection.',
        'publication_selection_unavailable',
      );
    const { item, _rev } = result.data;
    if (!_rev)
      throw new PublicationReviewConflict(
        'The saved version is unavailable. Reload the entry.',
        'publication_selection_unavailable',
      );
    if (record.expectedRevision && record.expectedRevision !== _rev)
      throw new PublicationReviewConflict(
        'A selected draft changed. Review its latest saved version.',
        'selected_draft_changed',
      );
    const revisionId = item.draftRevisionId ?? item.liveRevisionId;
    if (!revisionId)
      throw new PublicationReviewConflict('Save the selected entry before reviewing.', 'incomplete_drafts');
    reads++;
    const revision = await deps.runtime.handleRevisionGet(revisionId);
    if (
      !revision.success ||
      revision.data.item.entryId !== item.id ||
      revision.data.item.collection !== record.collection
    )
      throw new PublicationReviewConflict(
        'The saved version is unavailable. Review again.',
        'publication_selection_unavailable',
      );
    const { _slug, ...after } = await readRevisionContent(deps.runtime, revision.data.item);
    if (record.collection === 'navigation')
      for (const key of ['show_in_header', 'show_in_footer'])
        if (after[key] === 0 || after[key] === 1) after[key] = after[key] === 1;
    const slug = String(_slug ?? item.slug);
    const before = storedSnapshot.records.find((r) => r.collection === record.collection && r.id === record.recordId);
    if (selected.action === 'withdraw') {
      if (!before)
        throw new PublicationReviewConflict(
          'The selected entry is not on the website.',
          'publication_selection_unavailable',
        );
      review.entries.push({
        action: 'withdraw',
        collection: record.collection,
        recordId: item.id,
        expectedRevision: _rev,
        slug: before.slug,
        title: String(before.data.title ?? before.slug),
        before: { ...before.data, slug: before.slug },
        after: {},
        issues: [],
      });
      candidate = removePublishedDistro(candidate, item.id);
      continue;
    }
    if (['releases', 'distro'].includes(record.collection)) catalog ??= await readPublicationCatalog(deps.commerce);
    review.entries.push({
      collection: record.collection,
      recordId: item.id,
      expectedRevision: _rev,
      slug,
      title: String(after.title ?? after.label_name ?? slug),
      before: before ? { ...before.data, slug: before.slug } : null,
      after: { ...after, slug },
      issues: [
        ...validateCmsRevisionContent(record.collection, after),
        ...getPublicationProductConditionIssues(
          record.collection,
          after,
          catalog?.some((item) => item.sourceKind === 'release' && item.sourceId === slug),
        ),
      ],
    });
    candidate.records = candidate.records.filter((r) => r.collection !== record.collection || r.id !== item.id);
    candidate.records.push({
      collection: record.collection,
      id: item.id,
      revisionId,
      slug,
      data: z.record(z.string(), z.json()).parse(after),
    });
    if (['releases', 'distro'].includes(record.collection)) {
      catalog ??= await readPublicationCatalog(deps.commerce);
      candidate.storeItems = projectPublicationStoreItems(
        candidate.storeItems,
        { collection: record.collection, slug },
        catalog,
      );
    }
  }
  for (const clash of releaseCatalogNumberClashes(candidate.records)) {
    for (const entry of review.entries)
      if (entry.collection === 'releases' && clash.recordIds.includes(entry.recordId)) entry.issues.push(clash.message);
  }
  review.destinations = review.entries.map(({ collection, recordId, slug, title }) => ({
    collection,
    recordId,
    slug,
    title,
  }));
  const globalChange = review.entries.some((entry) =>
    ['navigation', 'socials', 'settings', 'newsletter'].includes(entry.collection),
  );
  for (const entry of candidate.records.filter(
    (record) => record.collection === 'home' || (globalChange && ['about', 'services'].includes(record.collection)),
  )) {
    if (
      !review.destinations.some(
        (destination) => destination.collection === entry.collection && destination.recordId === entry.id,
      )
    )
      review.destinations.push({
        collection: entry.collection,
        recordId: entry.id,
        slug: entry.slug,
        title:
          entry.collection === 'home'
            ? 'Homepage'
            : `${entry.collection[0]!.toUpperCase()}${entry.collection.slice(1)} page`,
      });
  }
  for (const entry of candidate.records.filter((r) => r.collection === 'artists'))
    review.referenceTitles[entry.id] = String(entry.data.title ?? entry.slug);
  for (const entry of review.entries) {
    if (
      !['releases', 'news'].includes(entry.collection) ||
      !entry.after.artist ||
      typeof entry.after.artist !== 'string'
    )
      continue;
    if (candidate.records.some((r) => r.collection === 'artists' && r.id === entry.after.artist)) continue;
    reads++;
    const artist = await deps.runtime.handleContentGet('artists', entry.after.artist);
    const title = artist.success ? String(artist.data.item.data.title ?? artist.data.item.slug) : 'Unavailable artist';
    review.dependencies.push({
      collection: 'artists',
      recordId: entry.after.artist,
      title,
      requiredBy: entry.title,
      available: artist.success,
    });
    review.referenceTitles[entry.after.artist] = title;
  }
  for (const entry of review.entries.filter((item) => item.collection === 'shows')) {
    if (!Array.isArray(entry.after.lineup)) continue;
    for (const row of entry.after.lineup) {
      if (!row || typeof row !== 'object') continue;
      for (const [collection, id] of [
        ['artists', row.artist],
        ['releases', row.release],
      ] as const) {
        if (typeof id !== 'string' || !id) continue;
        const existing = candidate.records.find((record) => record.collection === collection && record.id === id);
        if (existing) {
          if (collection === 'releases' && existing.data.artist !== row.artist)
            entry.issues.push('lineup: The linked Release belongs to another Artist.');
          continue;
        }
        reads++;
        const result = await deps.runtime.handleContentGet(collection, id);
        const title = result.success
          ? String(result.data.item.data.title ?? result.data.item.slug)
          : `Unavailable ${collection === 'artists' ? 'Artist' : 'Release'}`;
        review.dependencies.push({
          collection,
          recordId: id,
          title,
          requiredBy: entry.title,
          available: result.success,
        });
        review.referenceTitles[id] = title;
      }
    }
  }
  // One read per distinct selected image; never scan the media library or unrelated drafts.
  const ids = [...new Set(review.entries.flatMap((entry) => contentMediaIds(entry.after)))];
  if (ids.length > 100)
    throw new PublicationReviewConflict(
      'Select fewer image-heavy entries (maximum 100 images).',
      'publication_selection_too_large',
    );
  for (const id of ids) {
    const accepted = snapshot.media.find((m) => m.id === id);
    if (accepted) continue;
    reads++;
    const media = await readPublicationMedia(deps.runtime, id).catch(() => null);
    if (!media) {
      for (const entry of review.entries.filter((e) => contentMediaIds(e.after).includes(id)))
        entry.issues.push('A selected image is unavailable. Choose another image.');
      continue;
    }
    review.media[id] = {
      src: `/_emdash/api/media/file/${media.storageKey}`,
      width: media.width,
      height: media.height,
      format: media.mimeType === 'image/jpeg' ? 'jpg' : media.mimeType.slice(6),
    };
  }
  for (const media of snapshot.media)
    review.media[media.id] = {
      src: `/_emdash/api/blackbox/review-media/${baseline}/${media.sha256}`,
      width: media.width,
      height: media.height,
      format: media.mimeType === 'image/jpeg' ? 'jpg' : media.mimeType.slice(6),
    };
  return { review, candidate, reads };
}
