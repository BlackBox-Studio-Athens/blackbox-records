import { isCmsCollection, type CmsCollection, type ContentSnapshot } from '@blackbox/content-model';
import { ContentRepository } from 'emdash';
import type { EmDashRuntime } from 'emdash/middleware';
import { z } from 'zod';
import { catalogOperationSafeReasonSchema } from '../infrastructure/persistence/prisma';
import {
  readRecentlyCompletedStaffItemPublications,
  readUnresolvedStaffItemPublications,
} from './item-publication-recovery';
import {
  readLinkedStaffPublicationReceipts,
  readRecentlyLiveStaffPublications,
  readStaffPublicationReceipts,
  staffReceiptLimit,
  type StaffPublicationReceipt,
} from './publication-journal';
import type { PublicationEnvironment } from './published-storage';

type Entry<C extends CmsCollection = CmsCollection> = { entryId: string; collection: C; title: string };
type RecentlyDoneItem =
  | { kind: 'website_publication'; finishedAt: string; entryCount: number; action: 'publish' | 'withdraw' }
  | {
      kind: 'check_resolved';
      finishedAt: string;
      entry: Entry;
      outcome: 'published' | 'verified' | 'published_again' | 'website_confirmed';
    }
  | {
      kind: 'orders_shipped';
      finishedAt: string;
      orderCount: number;
      shippingEmail: 'delivered' | 'partly_delivered' | 'not_delivered';
    };
type RecentlyShipped = Extract<RecentlyDoneItem, { kind: 'orders_shipped' }>;
type Check =
  | (Entry & { kind: 'website'; status: 'pending' | 'failed'; publicationId: string })
  | (Entry<'releases' | 'distro'> & {
      kind: 'item';
      status: 'pending' | 'failed' | 'needs_review';
      variantId: string;
      operationId?: string;
      reason?: z.infer<typeof catalogOperationSafeReasonSchema>;
    });
type Target = { collection: CmsCollection; recordId: string; revisionId: string; title?: string };
const identity = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const variantIdentity = z.string().regex(/^variant_[A-Za-z0-9_-]+$/);
const uuid = z.uuid();
const targetSchema = z.object({
  collection: z.custom<CmsCollection>((value) => typeof value === 'string' && isCmsCollection(value)),
  recordId: identity,
  revisionId: identity,
  title: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
});
const action = z.enum(['publish', 'withdraw']).default('publish');
const retainedIntent = z.union([
  z.object({ action, records: z.array(targetSchema).min(1).max(20) }),
  targetSchema.extend({ action }).transform(({ action, ...record }) => ({ action, records: [record] })),
]);
type Intent = z.infer<typeof retainedIntent>;
const entryKey = (collection: CmsCollection, id: string) => `${collection}:${id}`;
const titleText = (...values: unknown[]) =>
  values.find((value): value is string => typeof value === 'string' && value.trim().length > 0);

function parseRetainedIntent(requestJson: string | null): { intent?: Intent; readLegacyRevision?: true } {
  if (!requestJson) return { readLegacyRevision: true };
  try {
    const raw: unknown = JSON.parse(requestJson);
    const parsed = retainedIntent.safeParse(raw);
    if (parsed.success) return { intent: parsed.data };
    // The requested revision can identify one legacy entry, but cannot recover an invalid batch.
    return raw && typeof raw === 'object' && Object.hasOwn(raw, 'records') ? {} : { readLegacyRevision: true };
  } catch {
    return {};
  }
}

export async function readStaffRecentlyDone(deps: {
  db: D1Database;
  commerce: D1Database;
  environment: PublicationEnvironment;
  readRecentlyShipped?: (limit: number) => Promise<RecentlyShipped[]>;
}): Promise<RecentlyDoneItem[]> {
  if (!deps.readRecentlyShipped) throw new Error('Shipment history unavailable.');
  const limit = 5;
  const [publications, completedChecks, shipped] = await Promise.all([
    readRecentlyLiveStaffPublications(deps.db, deps.environment, limit),
    readRecentlyCompletedStaffItemPublications(deps.commerce, limit),
    deps.readRecentlyShipped(limit),
  ]);
  const receipts = await readLinkedStaffPublicationReceipts(deps.db, deps.environment, [
    ...new Set(completedChecks.flatMap(({ publicationId }) => (publicationId ? [publicationId] : []))),
  ]);
  const intents = new Map(
    receipts
      .filter(({ status }) => status === 'live')
      .map(({ id, requestJson }) => [id, parseRetainedIntent(requestJson).intent]),
  );
  const recent: RecentlyDoneItem[] = [...shipped];
  for (const { completedAt, action, entryCount, retriedIntent } of publications) {
    if (completedAt === null || entryCount < 1) continue;
    const finishedAt = new Date(completedAt).toISOString();
    recent.push({ kind: 'website_publication', finishedAt, action, entryCount });
    for (const { collection, recordId: entryId, title } of parseRetainedIntent(retriedIntent).intent?.records ?? []) {
      if (title?.trim()) {
        recent.push({
          kind: 'check_resolved',
          finishedAt,
          entry: { collection, entryId, title },
          outcome: 'website_confirmed',
        });
      }
    }
  }
  for (const check of completedChecks) {
    const { entryId } = check;
    if (!entryId || !identity.safeParse(entryId).success) continue;
    const target =
      check.publicationId &&
      intents
        .get(check.publicationId)
        ?.records.find(({ recordId, revisionId }) => recordId === entryId && revisionId === check.publishedRevisionId);
    const collection = target ? target.collection : check.sourceKind === 'release' ? 'releases' : check.sourceKind;
    const title = titleText(target ? target.title : undefined, check.title);
    if (!title || (collection !== 'releases' && collection !== 'distro')) continue;
    recent.push({
      kind: 'check_resolved',
      finishedAt: new Date(check.finishedAt).toISOString(),
      entry: { entryId, collection, title },
      outcome: check.outcome,
    });
  }
  return recent.sort((left, right) => right.finishedAt.localeCompare(left.finishedAt)).slice(0, limit);
}

export async function readStaffPublicationChecks(deps: {
  runtime: EmDashRuntime;
  db: D1Database;
  commerce: D1Database;
  environment: PublicationEnvironment;
  snapshot: ContentSnapshot | null;
  collection?: CmsCollection;
  listRows?: readonly { id: string; slug: string | null }[];
}): Promise<{ kind: 'complete' | 'partial'; entries: Check[] }> {
  const [pages, catalog] = await Promise.all([
    readStaffPublicationReceipts(deps.db, deps.environment),
    !deps.collection || deps.collection === 'releases' || deps.collection === 'distro'
      ? readUnresolvedStaffItemPublications(deps.commerce)
      : { partial: false, items: [] },
  ]);
  const [pendingPage, failedPage, livePage] = pages;
  const liveLookahead = livePage?.results[staffReceiptLimit];
  let partial =
    catalog.partial || [pendingPage, failedPage].some((page) => (page?.results.length ?? 0) > staffReceiptLimit);
  const listIds = deps.listRows && new Set(deps.listRows.map((row) => row.id));
  const listSlugs = deps.listRows && new Set(deps.listRows.map((row) => row.slug));
  for (const record of deps.snapshot?.records ?? [])
    if (record.collection === deps.collection && listIds?.has(record.id)) listSlugs?.add(record.slug);
  const catalogItems =
    listIds && listSlugs
      ? catalog.items.filter((item) => {
          if (!item.sourceKind) return true;
          if (item.sourceKind !== (deps.collection === 'releases' ? 'release' : 'distro')) return false;
          return item.cmsSourceId ? listIds.has(item.cmsSourceId) : listSlugs.has(item.sourceId);
        })
      : catalog.items;
  let remainingLookups = 50;
  function bounded<T>(values: Iterable<T>) {
    const unique = [...new Set(values)];
    const selected = unique.slice(0, remainingLookups);
    if (unique.length > selected.length) partial = true;
    remainingLookups -= selected.length;
    return selected;
  }

  const recent = pages.flatMap(({ results }) => results.slice(0, staffReceiptLimit));
  const byId = new Map(recent.map((receipt) => [receipt.id, receipt]));
  const linked = await readLinkedStaffPublicationReceipts(
    deps.db,
    deps.environment,
    bounded(
      catalog.items.flatMap(({ publicationId }) => (publicationId && !byId.has(publicationId) ? [publicationId] : [])),
    ),
  );
  for (const receipt of linked) byId.set(receipt.id, receipt);
  const intents = new Map<string, Intent>();
  const legacyReceipts = [];
  for (const receipt of byId.values()) {
    const { intent, readLegacyRevision } = parseRetainedIntent(receipt.requestJson);
    if (intent) intents.set(receipt.id, intent);
    if (readLegacyRevision) legacyReceipts.push(receipt);
  }
  const legacyIds = bounded(legacyReceipts.map((receipt) => receipt.requestedRevision));
  if (legacyIds.length) {
    // Older receipts kept only the native revision ID. Resolve it by primary key in one read.
    const { results } = await deps.db
      .prepare(
        `SELECT id AS revisionId, collection, entry_id AS recordId, json_extract(data, '$.title') AS title
        FROM revisions WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .bind(JSON.stringify(legacyIds))
      .all();
    const legacy = new Map(
      results.flatMap((row) => {
        const parsed = targetSchema.safeParse(row);
        return parsed.success ? [[parsed.data.revisionId, parsed.data] as const] : [];
      }),
    );
    for (const receipt of legacyReceipts) {
      const target = legacy.get(receipt.requestedRevision);
      if (target) intents.set(receipt.id, { action: 'publish', records: [target] });
    }
  }

  const published = new Map(deps.snapshot?.records.map((item) => [`${item.collection}:${item.id}`, item]));
  const liveAttempts = new Map<string, number>();
  const active: { target: Target; receipt: StaffPublicationReceipt; status: 'pending' | 'failed' }[] = [];
  let latestUnknownLive = liveLookahead?.requestedAt ?? -1;
  const sorted = [...byId.values()].sort((a, b) => b.requestedAt - a.requestedAt);
  for (const receipt of sorted.filter(({ status }) => status === 'live')) {
    const intent = intents.get(receipt.id);
    if (!intent || !uuid.safeParse(receipt.id).success) {
      latestUnknownLive = Math.max(latestUnknownLive, receipt.requestedAt);
      continue;
    }
    for (const target of intent.records) {
      const key = entryKey(target.collection, target.recordId);
      if (!liveAttempts.has(key)) liveAttempts.set(key, receipt.requestedAt);
    }
  }
  for (const receipt of sorted) {
    if (receipt.status === 'live') continue;
    const intent = intents.get(receipt.id);
    if (!intent || !uuid.safeParse(receipt.id).success) {
      partial = true;
      continue;
    }
    for (const target of intent.records) {
      const key = entryKey(target.collection, target.recordId);
      if ((liveAttempts.get(key) ?? -1) > receipt.requestedAt) continue;
      const accepted = published.get(key);
      if (intent.action === 'publish' ? accepted?.revisionId === target.revisionId : deps.snapshot && !accepted)
        continue;
      if ((!deps.collection || target.collection === deps.collection) && (!listIds || listIds.has(target.recordId)))
        active.push({ target, receipt, status: receipt.status });
    }
  }

  const repository = new ContentRepository(deps.runtime.db);
  const candidates = catalogItems.flatMap((item) => {
    if (!item.sourceKind || !variantIdentity.safeParse(item.variantId).success) {
      partial = true;
      return [];
    }
    const collection: 'releases' | 'distro' = item.sourceKind === 'release' ? 'releases' : 'distro';
    if (deps.collection && collection !== deps.collection) return [];
    const receipt = item.publicationId ? byId.get(item.publicationId) : undefined;
    const matchesReceipt = receipt && receipt.requestedRevision === item.publishedRevisionId;
    const accepted = item.cmsSourceId
      ? published.get(entryKey(collection, item.cmsSourceId))
      : deps.snapshot?.records.find((record) => record.collection === collection && record.slug === item.sourceId);
    const record = matchesReceipt
      ? intents
          .get(receipt.id)
          ?.records.find(
            (target) => target.collection === collection && target.recordId === (item.cmsSourceId ?? accepted?.id),
          )
      : undefined;
    return [
      {
        item,
        collection,
        entryId: item.cmsSourceId ?? accepted?.id,
        title: titleText(record?.title, accepted?.data.title),
        failed: matchesReceipt && receipt?.status === 'failed',
      },
    ] as const;
  });

  // Batch native entry reads by collection, and share their budget with receipt and revision lookups.
  const nameLookups = new Map<CmsCollection, Set<string>>();
  function requestName(collection: CmsCollection, id: string) {
    const ids = nameLookups.get(collection) ?? new Set<string>();
    ids.add(id);
    nameLookups.set(collection, ids);
  }
  for (const { target } of active)
    if (!titleText(target.title, published.get(entryKey(target.collection, target.recordId))?.data.title))
      requestName(target.collection, target.recordId);
  for (const candidate of candidates)
    if (!candidate.title && candidate.entryId) requestName(candidate.collection, candidate.entryId);
  const names = new Map<string, string>();
  await Promise.all(
    [...nameLookups].map(async ([collection, ids]) => {
      for (const [id, item] of await repository.findManyByIds(collection, bounded(ids), { includeTrashed: true })) {
        const title = titleText(item.data.title, item.slug);
        if (title) names.set(entryKey(collection, id), title);
      }
    }),
  );
  const slugs = new Map<CmsCollection, Map<string, { id: string; title: string }>>();
  await Promise.all(
    (['releases', 'distro'] as const).map(async (collection) => {
      const selected = bounded(
        candidates.flatMap(({ item, collection: section, entryId }) =>
          section === collection && !entryId && item.sourceId ? [item.sourceId] : [],
        ),
      );
      const items = await repository.findManyBySlugsInLocale(collection, selected, 'en', { includeTrashed: true });
      slugs.set(
        collection,
        new Map(
          [...items].flatMap(([slug, item]) => {
            const title = titleText(item.data.title, item.slug);
            return title ? [[slug, { id: item.id, title }]] : [];
          }),
        ),
      );
    }),
  );

  const entries: Check[] = [];
  const coalesced = new Set<string>();
  for (const candidate of candidates) {
    const { item, collection } = candidate;
    const legacy = item.sourceId ? slugs.get(collection)?.get(item.sourceId) : undefined;
    const entryId = candidate.entryId ?? legacy?.id;
    const title = candidate.title ?? legacy?.title ?? (entryId && names.get(entryKey(collection, entryId)));
    if (!entryId || !identity.safeParse(entryId).success || !title) {
      partial = true;
      continue;
    }
    const needsReview = item.status === 'needs_review';
    const reason = needsReview ? catalogOperationSafeReasonSchema.safeParse(item.safeReason).data : undefined;
    const operationId = needsReview ? uuid.safeParse(item.id).data : undefined;
    entries.push({
      kind: 'item',
      status: needsReview ? 'needs_review' : candidate.failed ? 'failed' : 'pending',
      variantId: item.variantId,
      entryId,
      collection,
      title,
      ...(operationId ? { operationId } : {}),
      ...(reason ? { reason } : {}),
    });
    if (item.publicationId) coalesced.add(`${item.publicationId}:${entryKey(collection, entryId)}`);
  }
  for (const { target, receipt, status } of active) {
    const { collection, recordId: entryId } = target;
    const key = entryKey(collection, entryId);
    if (coalesced.has(`${receipt.id}:${key}`)) continue;
    const title = titleText(target.title, published.get(key)?.data.title, names.get(key));
    if (!title) {
      partial = true;
      continue;
    }
    if (latestUnknownLive > receipt.requestedAt) partial = true;
    entries.push({ kind: 'website', status, publicationId: receipt.id, entryId, collection, title });
  }
  return { kind: partial ? 'partial' : 'complete', entries };
}
