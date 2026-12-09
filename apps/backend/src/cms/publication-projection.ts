import { z } from 'zod';
import { ContentRepository } from 'emdash';
import type { EmDashRuntime } from 'emdash/middleware';
import { normalizeEditorialBody, type ContentSnapshot } from '@blackbox/content-model';

type RevisionContent = { collection: string; entryId: string; data: Record<string, unknown> };
const releaseArtistReference = z.object({ artist: z.array(z.string().min(1)).max(1).optional() }).strict();
function artistReference(revision: RevisionContent) {
  return releaseArtistReference.parse(revision.data._references).artist;
}

/** Resolve the selected revision's native relation snapshot, never a newer draft's selection. */
export async function readRevisionContent(
  runtime: EmDashRuntime,
  revision: RevisionContent,
  batchArtist?: (group: string | undefined) => string | undefined,
) {
  if (Object.hasOwn(revision.data, 'body'))
    revision = { ...revision, data: { ...revision.data, body: normalizeEditorialBody(revision.data.body) } };
  if (!['releases', 'news'].includes(revision.collection) || !Object.hasOwn(revision.data, '_references'))
    return revision.data;
  const { _references, _referencesBaseline, ...data } = revision.data;
  const reference = artistReference(revision);
  if (!reference) return data;
  if (batchArtist) {
    const artist = batchArtist(reference[0]);
    if (reference.length && !artist) throw new Error('The selected Artist is unavailable.');
    return { ...data, artist: artist ?? '' };
  }
  const repository = new ContentRepository(runtime.db);
  const entry = await repository.findById(revision.collection, revision.entryId);
  if (!entry) throw new Error('The selected content is unavailable.');
  const artists = reference[0] ? await repository.findTranslations('artists', reference[0]) : [];
  const artist = artists.find((item) => item.locale === entry.locale);
  if (reference.length && !artist) throw new Error('The selected Artist is unavailable.');
  return { ...data, artist: artist?.id ?? '' };
}

export async function readStaffRevisions(
  db: D1Database,
  targets: ReadonlyMap<string, { collection: string; entryId: string }>,
) {
  const ids = [...targets.keys()];
  if (!ids.length) return new Map<string, RevisionContent & { id: string }>();
  const source =
    ids.length === 1
      ? 'FROM revisions r WHERE r.id = ?'
      : 'FROM json_each(?) keys CROSS JOIN revisions r ON r.id = keys.value';
  const { results } = await db
    .prepare(`SELECT r.id, r.collection, r.entry_id AS entryId, r.data ${source}`)
    .bind(ids.length === 1 ? ids[0] : JSON.stringify(ids))
    .all<{ id: string; collection: string; entryId: string; data: string }>();
  const dataSchema = z.record(z.string(), z.unknown());
  return new Map(
    results.map((row) => {
      const target = targets.get(row.id);
      if (!target || target.entryId !== row.entryId || target.collection !== row.collection)
        throw new Error('Saved changes could not be loaded.');
      return [row.id, { ...row, data: dataSchema.parse(JSON.parse(row.data)) }];
    }),
  );
}

export async function readStaffReviewRevisions(
  runtime: EmDashRuntime,
  db: D1Database,
  targets: ReadonlyMap<string, { collection: string; entryId: string; locale: string | null }>,
) {
  const translations = new Set<string>();
  const translationKey = (group: string, locale: string | null) => JSON.stringify([group, locale]);
  const revisions = await readStaffRevisions(db, targets);
  for (const [id, revision] of revisions) {
    if (['releases', 'news'].includes(revision.collection) && Object.hasOwn(revision.data, '_references')) {
      const group = artistReference(revision)?.[0];
      if (group) translations.add(translationKey(group, targets.get(id)!.locale));
    }
  }
  const artists = new Map<string, string>();
  if (translations.size) {
    const { results } = await db
      .prepare(
        `SELECT keys.value AS key, (
        SELECT id FROM ec_artists WHERE deleted_at IS NULL AND translation_group = json_extract(keys.value, '$[0]')
        AND locale IS json_extract(keys.value, '$[1]') LIMIT 1
      ) AS id FROM json_each(?) keys`,
      )
      .bind(JSON.stringify([...translations]))
      .all<{ key: string; id: string | null }>();
    for (const { key, id } of results) if (id) artists.set(key, id);
  }
  const projected = await Promise.all(
    [...revisions].map(async ([id, revision]) => {
      const { locale } = targets.get(id)!;
      const data = await readRevisionContent(runtime, revision, (group) =>
        group === undefined ? undefined : artists.get(translationKey(group, locale)),
      );
      return [revision.id, { ...revision, data }] as const;
    }),
  );
  return new Map(projected);
}

export function projectArtistReference<T extends { data: Record<string, unknown>; references?: unknown }>(item: T): T {
  const references = item.references as { artist?: { children?: Array<{ id: string }> } } | undefined;
  const children = references?.artist?.children;
  if (!children) return item;
  if (children.length > 1) throw new Error('Select at most one Artist.');
  return { ...item, data: { ...item.data, artist: children[0]?.id ?? '' } };
}

export async function showLineupReferenceIssues(runtime: EmDashRuntime, lineup: unknown[]) {
  const issues: string[] = [];
  for (const [index, value] of lineup.entries()) {
    if (!value || typeof value !== 'object') continue;
    const row = value as { artist?: string; release?: string };
    if (row.artist && !(await runtime.handleContentGet('artists', row.artist)).success)
      issues.push(`lineup.${index}.artist: Select an existing Artist.`);
    if (!row.release) continue;
    const release = await runtime.handleContentGet('releases', row.release);
    if (!release.success) {
      issues.push(`lineup.${index}.release: Select an existing Release.`);
      continue;
    }
    const item = release.data.item;
    const revisionId = item.draftRevisionId ?? item.liveRevisionId;
    const revision = revisionId ? await runtime.handleRevisionGet(revisionId) : null;
    if (
      revisionId &&
      (!revision?.success || revision.data.item.collection !== 'releases' || revision.data.item.entryId !== item.id)
    ) {
      issues.push(`lineup.${index}.release: The saved Release is unavailable. Reload and retry.`);
      continue;
    }
    const content = revision?.success
      ? await readRevisionContent(runtime, revision.data.item)
      : projectArtistReference(item).data;
    if (content.artist !== row.artist) issues.push(`lineup.${index}.release: Select a Release by this Artist.`);
  }
  return issues;
}

/** The same selected source replaces its accepted catalog identity in review and publication. */
export function projectPublicationStoreItems(
  previous: ContentSnapshot['storeItems'],
  record: { collection: string; slug: string },
  catalog: NonNullable<ContentSnapshot['storeItems']>,
): ContentSnapshot['storeItems'] {
  if (!['releases', 'distro'].includes(record.collection)) return previous;
  const kind = record.collection === 'releases' ? 'release' : 'distro';
  const selected = catalog.filter((item) => item.sourceKind === kind && item.sourceId === record.slug);
  return [
    ...(previous ?? []).filter((item) => item.sourceKind !== kind || item.sourceId !== record.slug),
    ...selected,
    ...(kind === 'distro' && !selected.length
      ? [
          {
            sourceKind: 'distro' as const,
            sourceId: record.slug,
            storeItemSlug: record.slug,
            variantId: `variant_${record.slug}_standard`,
          },
        ]
      : []),
  ];
}

/** Reads native metadata only; accepted media never passes through this path. */
export async function readPublicationMedia(runtime: EmDashRuntime, id: string) {
  const result = await runtime.handleMediaGet(id);
  if (!result.success) throw new Error('A selected image is unavailable. Choose another image.');
  const media = z
    .object({
      storageKey: z.string().regex(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:png|jpe?g|webp)$/i),
      filename: z.string().min(1).max(200),
      size: z
        .number()
        .int()
        .positive()
        .max(20 * 1024 * 1024),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    })
    .parse(result.data.item);
  if (/^(snapshots|backups|drafts)\//.test(media.storageKey))
    throw new Error('A selected image is unavailable. Choose another image.');
  return media;
}
