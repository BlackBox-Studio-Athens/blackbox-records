import { D1CatalogOperationRepository } from '../infrastructure/persistence/prisma';
import { readPublication } from './publication-journal';
import { z } from 'zod';
import { snapshotStoreItemSchema } from '@blackbox/content-model';
import { cmsNestedProblemResponse } from '../platform/interfaces/http/responses';
import { readPublicationPointer, readPublishedSnapshot, type PublicationEnvironment } from './published-storage';

export const staffItemOperationLimit = 20;

export async function readRecentlyCompletedStaffItemPublications(db: D1Database, limit: number) {
  const { results } = await db
    .prepare(
      `WITH recent AS MATERIALIZED (
        SELECT id, results, variantId, updatedAt FROM CatalogOperation INDEXED BY CatalogOperation_staff_recent_item_checks_idx
        WHERE kind = 'item_publish' AND status = 'completed' AND json_extract(results, '$.outcome') IS NOT 'superseded'
        ORDER BY updatedAt DESC, id DESC LIMIT ?
      )
      SELECT recent.updatedAt AS finishedAt, option.sourceKind,
        json_extract(recent.results, '$.publicationId') AS publicationId,
        json_extract(recent.results, '$.publishedRevisionId') AS publishedRevisionId,
        json_extract(recent.results, '$.cmsSourceId') AS entryId,
        json_extract(recent.results, '$.productProjection.name') AS title,
        CASE
          WHEN json_extract(recent.results, '$.outcome') = 'verified' THEN 'verified'
          WHEN json_extract(recent.results, '$.supersedesOperationId') IS NOT NULL THEN 'published_again'
          ELSE 'published'
        END AS outcome
      FROM recent LEFT JOIN StoreItemOption option ON recent.variantId = option.variantId
      ORDER BY recent.updatedAt DESC, recent.id DESC`,
    )
    .bind(limit)
    .all<{
      finishedAt: string;
      sourceKind: 'release' | 'distro' | null;
      publicationId: string | null;
      publishedRevisionId: string | null;
      entryId: string | null;
      title: string | null;
      outcome: 'published' | 'verified' | 'published_again';
    }>();
  return results;
}

export async function readUnresolvedStaffItemPublications(db: D1Database) {
  const { results } = await db
    .prepare(
      `WITH candidates AS MATERIALIZED (
        SELECT id, kind, status, variantId, results, safeReason FROM CatalogOperation
        WHERE status <> 'completed' ORDER BY variantId LIMIT ?
      )
      SELECT candidates.id, candidates.kind, candidates.status, candidates.variantId, candidates.safeReason,
        json_extract(candidates.results, '$.publicationId') AS publicationId,
        json_extract(candidates.results, '$.publishedRevisionId') AS publishedRevisionId,
        option.cmsSourceId, option.sourceId, option.sourceKind
      FROM candidates LEFT JOIN StoreItemOption option
        ON candidates.kind = 'item_publish' AND candidates.variantId = option.variantId
      ORDER BY candidates.variantId`,
    )
    .bind(staffItemOperationLimit + 1)
    .all<{
      id: string;
      kind: string;
      status: 'pending' | 'needs_review';
      variantId: string;
      safeReason: string | null;
      publicationId: string | null;
      publishedRevisionId: string | null;
      cmsSourceId: string | null;
      sourceId: string | null;
      sourceKind: 'release' | 'distro' | null;
    }>();
  return {
    partial: results.length > staffItemOperationLimit,
    items: results.slice(0, staffItemOperationLimit).filter((row) => row.kind === 'item_publish'),
  };
}

export async function readPublicationCatalog(db: D1Database) {
  const rows = await db
    .prepare('SELECT sourceKind, sourceId, storeItemSlug, variantId FROM StoreItemOption ORDER BY variantId LIMIT 1001')
    .all();
  return z.array(snapshotStoreItemSchema).max(1000).parse(rows.results);
}

export async function guardItemLifecycle(
  request: Request,
  db: D1Database,
  readSource: (path: string) => Promise<Response>,
) {
  const url = new URL(request.url);
  const match = /^\/_emdash\/api\/content\/(releases|distro)\/([^/]+)\/(publish|unpublish)$/.exec(
    url.pathname.replace(/\/+$/, ''),
  );
  if (request.method !== 'POST' || !match) return null;
  const [, collection, encodedId, action] = match;
  let id;
  try {
    id = z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,128}$/)
      .parse(decodeURIComponent(encodedId));
  } catch {
    return cmsNestedProblemResponse(400, { code: 'INVALID_IDENTITY' });
  }
  const item = await db
    .prepare(
      `SELECT variantId FROM StoreItemOption WHERE sourceKind = ? AND (cmsSourceId = ? OR sourceId = ?) AND (catalogRevision > 0 OR ? = 'unpublish')`,
    )
    .bind(collection === 'releases' ? 'release' : 'distro', id, id, action)
    .first<{ variantId: string }>();
  if (!item) return null;
  const body = z
    .object({ _rev: z.string().min(1), overrideLock: z.boolean().optional() })
    .strict()
    .safeParse(
      await request
        .clone()
        .json()
        .catch(() => null),
    );
  if (!body.success) return cmsNestedProblemResponse(400, { code: 'REVISION_REQUIRED' });
  if (action === 'publish') {
    const operation = await db
      .prepare(
        `SELECT id FROM CatalogOperation WHERE variantId = ? AND kind = 'item_publish'
      AND status = 'pending' AND step = 'product_projected' AND leaseUntil > ? AND json_extract(results, '$.cmsRevision') = ?`,
      )
      .bind(item.variantId, new Date().toISOString(), body.data._rev)
      .first();
    return operation ? null : cmsNestedProblemResponse(409, { code: 'USE_ITEM_PUBLICATION' });
  }
  const response = await readSource(`/_emdash/api/content/${collection}/${id}`);
  const current = response.ok
    ? z.object({ data: z.object({ _rev: z.literal(body.data._rev) }) }).safeParse(await response.json())
    : null;
  if (!current?.success) {
    if (!response.bodyUsed) await response.body?.cancel();
    return cmsNestedProblemResponse(409, { code: 'REVISION_CHANGED' });
  }
  // Pause before the native unpublish. An interrupted CMS response must never leave checkout enabled.
  await db.batch([
    db
      .prepare(
        `UPDATE StoreItemOption SET catalogAvailability = 'withheld', catalogRevision = catalogRevision + 1, updatedAt = ? WHERE variantId = ? AND catalogAvailability <> 'retired'`,
      )
      .bind(new Date().toISOString(), item.variantId),
    db
      .prepare(`UPDATE ItemAvailability SET canBuy = 0, updatedAt = ? WHERE variantId = ?`)
      .bind(new Date().toISOString(), item.variantId),
  ]);
  return null;
}

export async function readItemPublicationWebsite(
  cms: D1Database,
  bucket: R2Bucket,
  environment: PublicationEnvironment,
  record: { cmsSourceId: string | null; sourceKind: string; sourceId: string },
  {
    publicationId,
    publishedRevisionId,
    actorEmail,
  }: { publicationId: string; publishedRevisionId: string; actorEmail: string },
): Promise<{ snapshotSha256: string } | { difference: 'website_not_live' | 'revision_differs' }> {
  const receipt = await readPublication(cms, environment, publicationId);
  if (receipt?.status !== 'live' || !receipt.snapshotSha256) return { difference: 'website_not_live' };
  if (receipt.requestedRevision !== publishedRevisionId || receipt.actorEmail !== actorEmail)
    return { difference: 'revision_differs' };
  const accepted = await readPublicationPointer(bucket, environment).catch(() => null);
  if (!accepted) return { difference: 'website_not_live' };
  const { snapshotSha256 } = accepted.pointer;
  const snapshot = await readPublishedSnapshot(bucket, environment, snapshotSha256).catch(() => null);
  const collection = record.sourceKind === 'release' ? 'releases' : 'distro';
  const entry = snapshot?.records.find(({ id, collection: name }) => id === record.cmsSourceId && name === collection);
  if (!entry) return { difference: 'website_not_live' };
  if (entry.revisionId !== publishedRevisionId || entry.slug !== record.sourceId)
    return { difference: 'revision_differs' };
  return { snapshotSha256 };
}

// Uses the existing CMS Live receipt; no CMS reads enter shopper requests.
export async function reconcileItemPublications(
  commerce: D1Database,
  cms: D1Database,
  environment: PublicationEnvironment,
  verifyParked?: (variantId: string, operationId: string) => Promise<unknown>,
) {
  const journal = new D1CatalogOperationRepository(commerce);
  const pending = await commerce
    .prepare(
      `SELECT id FROM CatalogOperation
    WHERE kind = 'item_publish' AND status = 'pending' AND step = 'publication_requested'
    ORDER BY updatedAt LIMIT 20`,
    )
    .all<{ id: string }>();
  for (const { id } of pending.results) {
    const retained = await journal.find(id);
    if (!retained?.results.publicationId) continue;
    const receipt = await readPublication(cms, environment, retained.results.publicationId);
    if (
      receipt?.status !== 'live' ||
      receipt.requestedRevision !== retained.results.publishedRevisionId ||
      receipt.actorEmail !== retained.actorEmail
    )
      continue;
    const operation = await journal.claim(id);
    if (!operation) continue;
    if (!(await journal.completeItemPublication(operation)))
      await journal.markNeedsReview(operation, 'revision_conflict');
  }
  if (!verifyParked) return;
  const parked = await commerce
    .prepare(
      `SELECT id, variantId FROM CatalogOperation
    WHERE status <> 'completed' AND kind = 'item_publish' AND status = 'needs_review' AND step = 'publication_requested'
    AND safeReason = 'revision_conflict' ORDER BY updatedAt, id LIMIT 5`,
    )
    .all<{ id: string; variantId: string }>();
  for (const { id, variantId } of parked.results) await verifyParked(variantId, id);
}
