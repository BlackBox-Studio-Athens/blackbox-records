import { z } from 'zod';
import { ContentRepository } from 'emdash';
import {
  changedPublicationFields,
  cmsContentSchemas,
  contentMediaIds,
  DISTRO_GROUP_VALUES,
  isCmsCollection,
  sourceCollectionNames,
  type CmsCollection,
  type ContentSnapshot,
} from '@blackbox/content-model';
import type { EmDashRuntime } from 'emdash/middleware';
import { readPublicationPointer, readPublicationBaseline, type PublicationEnvironment } from './published-storage';
import { createCmsNestedProblemBody, problemResponse } from '../platform/interfaces/http/responses';
import { readRevisionContent, readStaffReviewRevisions } from './publication-projection';
import {
  priceDraftKey,
  readStaffListPriceDrafts,
  readStaffPriceDraftKeys,
  type PriceDraftRecord,
  type PriceDraftTarget,
} from './price-drafts';
import { readStaffPublicationChecks, readStaffRecentlyDone } from './staff-publication-checks';
import { linkOrderRevision } from './staff-link-order';
import {
  publicationTargetsSql,
  readRecentRecordPublication,
  runtimePublicationCiRunFilter,
} from './publication-journal';
import { readReleaseCatalogNumbers } from './release-catalog-numbers';

const listCollections = z.enum(['releases', 'distro', 'artists', 'news', 'shows', 'navigation', 'socials']);

const reviewPositionSchema = z
  .object({
    section: z.number().int().min(0).max(Object.keys(sourceCollectionNames).length),
    cursor: z.string().max(2048).optional(),
  })
  .strict();
const querySchema = z
  .object({
    view: z.enum(['changes', 'overview', 'record']).optional(),
    scope: z.enum(['all', 'website', 'catalog']).default('all'),
    variantId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,128}$/)
      .optional(),
    collection: z.string().refine(isCmsCollection).optional(),
    id: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,128}$/)
      .optional(),
    cursor: z.string().max(2048).optional(),
    q: z.string().max(200).optional(),
    area: z.enum(['all', 'distro', 'merch']).default('all'),
    format: z.enum(DISTRO_GROUP_VALUES).optional(),
    sort: z.enum(['title', 'updated', 'date']).default('title'),
    limit: z.coerce.number().int().min(1).max(50).default(25),
  })
  .strict();
const entryChangesQuery = z.strictObject({
  view: z.literal('entry-changes'),
  collection: z.enum(['releases', 'distro']),
  id: querySchema.shape.id.unwrap(),
});
const recordQuery = entryChangesQuery.extend({ view: z.literal('record') });
const pickerQuery = z.strictObject({
  view: z.literal('picker'),
  collection: listCollections,
  q: querySchema.shape.q,
  cursor: querySchema.shape.id,
  limit: querySchema.shape.limit,
});
const listPosition = z.tuple([z.union([z.string(), z.number()]), querySchema.shape.id.unwrap()]);

export type StaffSnapshotCache = {
  current?: {
    bucket: R2Bucket;
    environment: PublicationEnvironment;
    sha256: string;
    snapshot: Awaited<ReturnType<typeof readPublicationBaseline>>['storedSnapshot'];
  };
};

type StaffWorkspaceDeps<OrderSummary = unknown> = {
  runtime: EmDashRuntime;
  db: D1Database;
  commerce: D1Database;
  bucket: R2Bucket;
  environment: PublicationEnvironment;
  snapshotCache?: StaffSnapshotCache;
  readOpenPreorders: () => Promise<readonly { storeItemSlug: string }[]>;
  readPriceDrafts?: () => Promise<PriceDraftRecord[]>;
  readOrderSummary?: () => Promise<OrderSummary>;
  readRecentlyShipped?: Parameters<typeof readStaffRecentlyDone>[0]['readRecentlyShipped'];
  readSellingDetail?: (variantId: string) => Promise<Read<unknown>>;
  readRecordCommerce?: (variantId: string) => Promise<{
    stock: Read<unknown>;
    selling: Read<unknown>;
    publication: Read<unknown>;
  }>;
};

type Count = { total: true; count: number } | { total: false; atLeast: number };
type Read<T> = { kind: 'ready'; value: T } | { kind: 'unavailable' };
type Entry = { entryId: string; collection: CmsCollection; title: string };
const reviewScanLimit = 100;
const firstEntryLimit = 5;
type ReviewCandidate = {
  id: string;
  slug: string | null;
  draftRevisionId?: string | null;
  liveRevisionId?: string | null;
  data: Record<string, unknown>;
};

type ListQuery = z.infer<typeof querySchema> & { collection: z.infer<typeof listCollections> };
type ListPosition = z.infer<typeof listPosition>;
type ListPageRow = StaffNativeRow & { positionValue: ListPosition[0] };
type WebsiteState = 'draft' | 'changes' | 'pending' | 'checkNeeded' | 'checkUnknown' | 'published';

function listSearchPattern(text: string) {
  const escape = { '[': '[[]', '*': '[*]', '?': '[?]' };
  return `*${Array.from(text, (letter) => {
    if (letter === 'σ' || letter === 'ς') return '[σςΣ]';
    const upper = letter.toUpperCase();
    return upper !== letter && [...upper].length === 1
      ? `[${letter}${upper}]`
      : (escape[letter as keyof typeof escape] ?? letter);
  }).join('')}*`;
}

function selectStaffListPage(db: D1Database, query: ListQuery, position: ListPosition | undefined) {
  const { collection, limit, area, format, sort } = query;
  const search = query.q?.trim();
  const searchArtist = collection === 'releases' && !!search;
  const links = collection === 'navigation' || collection === 'socials';
  const descending = sort === 'updated' || sort === 'date';
  const distroFilters = collection === 'distro' && (area !== 'all' || !!format);
  const joinDraft = !!search || distroFilters;
  const saved = (field: string) => {
    const value = `CASE WHEN json_type(r.data, '$.${field}') IS NOT NULL
      THEN json_extract(r.data, '$.${field}') ELSE e."${field}" END`;
    return joinDraft
      ? value
      : `CASE WHEN e.draft_revision_id IS NOT NULL THEN (
      SELECT ${value} FROM revisions r
      WHERE r.id = e.draft_revision_id AND r.collection = '${collection}' AND r.entry_id = e.id
    ) ELSE e."${field}" END`;
  };
  const positionValue =
    sort === 'updated'
      ? 'e.updated_at'
      : sort === 'date'
        ? `COALESCE(${saved('date')}, '')`
        : links
          ? `CAST(COALESCE(${saved('order')}, 0) AS REAL)`
          : `COALESCE(${saved('title')}, '') COLLATE NOCASE`;
  const predicates = ['e.deleted_at IS NULL'];
  const values: (string | number)[] = [];
  if (distroFilters) {
    const formats = DISTRO_GROUP_VALUES.map((value) => `'${value}'`).join(', ');
    const group = `CASE WHEN ${saved('format_override')} IS NOT NULL AND ${saved('format')} IN (${formats})
      THEN ${saved('format')} ELSE COALESCE(NULLIF(${saved('group')}, ''), ${saved('format')}) END`;
    if (format) {
      predicates.push(`(${group}) = ?`);
      values.push(format);
    }
    if (area !== 'all')
      predicates.push(
        area === 'merch' ? `(${group}) = 'Clothes'` : `(${group}) IN (${formats}) AND (${group}) <> 'Clothes'`,
      );
  }
  if (search) {
    const extra = searchArtist
      ? `, CASE WHEN json_type(r.data, '$._references.artist') IS NOT NULL THEN
        json_extract((SELECT byGroup FROM artistNames), '$.' || json_quote(json_extract(r.data, '$._references.artist[0]') || ':' || COALESCE(e.locale, '')))
        ELSE json_extract((SELECT byId FROM artistNames), '$.' || json_quote(json_extract(r.data, '$.artist'))) END`
      : collection === 'distro'
        ? `, ${saved('artist_or_label')}`
        : '';
    const fields = `concat_ws(' ', ${saved('title')}, e.slug${extra})`;
    const terms = [...new Set([search.normalize('NFC'), search.normalize('NFD')])];
    const alternatives: string[] = [];
    for (const term of terms) {
      const folded = term.toLowerCase();
      const pattern = listSearchPattern(folded);
      const unicode = /\P{ASCII}/u.test(term);
      if (unicode && new TextEncoder().encode(pattern).length <= 50) {
        alternatives.push(`${fields} GLOB ?`);
        values.push(pattern);
      } else {
        alternatives.push(`instr(lower(${fields}), ?) > 0`);
        values.push(folded);
        if (unicode) {
          // Keep long Unicode terms searchable past Workerd's GLOB pattern limit.
          alternatives.push(`instr(${fields}, ?) > 0`);
          values.push(term);
        }
      }
    }
    predicates.push(`(${alternatives.join(' OR ')})`);
  }
  if (position) {
    predicates.push(`(${positionValue} ${descending ? '<' : '>'} ? OR (${positionValue} = ? AND e.id > ?))`);
    values.push(position[0], position[0], position[1]);
  }
  const revision = searchArtist ? 'COALESCE(e.draft_revision_id, e.live_revision_id)' : 'e.draft_revision_id';
  return db
    .prepare(
      `${
        searchArtist
          ? `WITH artistNames AS MATERIALIZED (
      SELECT jsonb_group_object(id, title) AS byId,
        jsonb_group_object(translation_group || ':' || COALESCE(locale, ''), title) AS byGroup
      FROM (
        SELECT a.id, a.locale, a.translation_group, COALESCE(json_extract(ar.data, '$.title'), a.title) AS title
        FROM ec_artists a
        LEFT JOIN revisions ar ON ar.id = a.draft_revision_id AND ar.collection = 'artists' AND ar.entry_id = a.id
        WHERE a.deleted_at IS NULL
      )
    )`
          : ''
      }
    SELECT e.*, ${positionValue} AS positionValue FROM ec_${collection} e
    ${joinDraft ? `LEFT JOIN revisions r ON r.id = ${revision} AND r.collection = '${collection}' AND r.entry_id = e.id` : ''}
    WHERE ${predicates.join(' AND ')} ORDER BY positionValue ${descending ? 'DESC' : 'ASC'}, e.id ASC LIMIT ?`,
    )
    .bind(...values, limit + 1);
}

async function readStaffList(
  query: ListQuery,
  position: ListPosition | undefined,
  deps: StaffWorkspaceDeps,
  snapshot: ContentSnapshot | null,
) {
  const { collection, limit } = query;
  const links = collection === 'navigation' || collection === 'socials';
  const catalog = collection === 'releases' || collection === 'distro';
  // Keep the page and its exact total in the same D1 snapshot.
  const [pageRead, countRead] = await deps.db.batch([
    selectStaffListPage(deps.db, query, position),
    deps.db.prepare(`SELECT count(*) AS total FROM ec_${collection} WHERE deleted_at IS NULL`),
  ]);
  const results = pageRead!.results as ListPageRow[];
  const [count] = countRead!.results as { total: number }[];
  const page = results.slice(0, limit);
  const items = readStaffNativeItems(collection, page);
  const baseline = new Map(
    snapshot?.records.filter((item) => item.collection === collection).map((item) => [item.id, item]),
  );
  const targets = new Map(
    items.flatMap((item) => {
      const saved = item.draftRevisionId ?? item.liveRevisionId;
      return saved && saved !== baseline.get(item.id)?.revisionId
        ? [[saved, { collection, entryId: item.id, locale: item.locale }] as const]
        : [];
    }),
  );
  const [revisions, priceDrafts, checks, selling] = await Promise.all([
    readStaffReviewRevisions(deps.runtime, deps.db, targets),
    catalog
      ? readStaffListPriceDrafts(
          deps.db,
          collection,
          items.map(({ id }) => id),
        )
      : new Map<string, PriceDraftRecord>(),
    items.length
      ? readSource(() => readStaffPublicationChecks({ ...deps, snapshot, collection, listRows: items }))
      : { kind: 'ready' as const, value: { kind: 'complete' as const, entries: [] } },
    catalog && items.length ? readStaffListSelling(deps, collection, items) : [],
  ]);
  const active = new Map<string, 'pending' | 'checkNeeded'>();
  const checkComplete = checks.kind === 'ready' && checks.value.kind === 'complete';
  if (checkComplete) {
    for (const check of checks.value.entries) {
      if (check.status !== 'pending') active.set(check.entryId, 'checkNeeded');
      else if (!active.has(check.entryId)) active.set(check.entryId, 'pending');
    }
  }
  const classified = await Promise.all(
    items.map(async (item) => {
      const accepted = baseline.get(item.id);
      const revisionId = item.draftRevisionId ?? item.liveRevisionId;
      const priceDraft = priceDrafts.get(priceDraftKey({ collection, recordId: item.id })) ?? null;
      const { data: saved, changedFields } = await readReviewEntryChange(
        collection,
        { ...item, data: accepted?.revisionId === revisionId ? (accepted?.data ?? {}) : item.data },
        accepted,
        async (id) => {
          const revision = revisions.get(id);
          if (!revision) throw new Error('Saved changes could not be loaded.');
          return revision.data;
        },
      );
      const publicationState: WebsiteState = !checkComplete
        ? 'checkUnknown'
        : (active.get(item.id) ??
          (!accepted ? 'draft' : changedFields?.length || priceDraft ? 'changes' : 'published'));
      return {
        id: item.id,
        slug: item.slug,
        updatedAt: item.updatedAt,
        liveRevisionId: item.liveRevisionId,
        draftRevisionId: item.draftRevisionId,
        data: { ...item.data, ...saved },
        collection,
        publicationState,
        acceptedRevisionId: accepted?.revisionId ?? null,
        selling:
          selling.find((option) => option.cmsSourceId === item.id) ??
          selling.find((option) => !option.cmsSourceId && option.sourceId === item.slug) ??
          null,
        priceDraft,
        orderRevision: links
          ? linkOrderRevision(item.version, item.updatedAt, item.draftRevisionId, item.liveRevisionId)
          : null,
      };
    }),
  );
  const artistNames =
    collection === 'releases'
      ? await readStaffListArtistNames(deps.db, [
          ...new Set(
            classified
              .map(({ data }) => data.artist)
              .filter((value): value is string => typeof value === 'string' && !!value),
          ),
        ])
      : new Map<string, string>();
  const last = page.at(-1);
  return {
    items: classified.map((item) => ({ ...item, artistTitle: artistNames.get(String(item.data.artist)) ?? null })),
    total: count!.total,
    nextCursor: last && results.length > limit ? JSON.stringify([last.positionValue, last.id]) : undefined,
  };
}

type StaffNativeRow = Record<string, unknown> & {
  id: string;
  slug: string | null;
  locale: string | null;
  deleted_at: string | null;
  version: number;
  updated_at: string;
  draft_revision_id: string | null;
  live_revision_id: string | null;
};

function readStaffNativeItems(collection: ListQuery['collection'], rows: StaffNativeRow[]) {
  const fields = Object.keys(cmsContentSchemas[collection].shape);
  if (collection === 'distro') fields.push('group');
  return rows.map((row) => {
    const data: Record<string, unknown> = {};
    for (const field of fields) {
      const value = row[field];
      if (value === undefined || value === null) continue;
      if (typeof value === 'string' && (value.startsWith('{') || value.startsWith('['))) {
        try {
          data[field] = JSON.parse(value);
          continue;
        } catch {
          // EmDash also leaves plain text that starts with a bracket unchanged.
        }
      }
      data[field] = value;
    }
    return {
      id: row.id,
      slug: row.slug,
      locale: row.locale,
      version: row.version,
      updatedAt: row.updated_at,
      draftRevisionId: row.draft_revision_id,
      liveRevisionId: row.live_revision_id,
      data,
    };
  });
}

async function readStaffListArtistNames(db: D1Database, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const { results } = await db
    .prepare(
      `SELECT a.id, COALESCE(json_extract(r.data, '$.title'), a.title) AS title
      FROM json_each(?) keys CROSS JOIN ec_artists a ON a.id = keys.value
      LEFT JOIN revisions r ON r.id = a.draft_revision_id AND r.collection = 'artists' AND r.entry_id = a.id
      WHERE a.deleted_at IS NULL`,
    )
    .bind(JSON.stringify(ids))
    .all<{ id: string; title: string | null }>();
  return new Map(results.map(({ id, title }) => [id, title ?? '']));
}

async function readStaffPicker(query: z.infer<typeof pickerQuery>, { db, runtime }: StaffWorkspaceDeps) {
  const { collection, cursor, limit } = query;
  const search = query.q?.trim().normalize('NFC').toLowerCase();
  const scanSize = search ? 50 : limit;
  // Page by ID before filtering so a search or a run of trashed entries has a fixed read budget.
  const { results } = await db
    .prepare(`SELECT * FROM ec_${collection} WHERE id > ? ORDER BY id LIMIT ?`)
    .bind(cursor ?? '', scanSize + 1)
    .all<StaffNativeRow>();
  const page = results.slice(0, scanSize);
  const native = readStaffNativeItems(
    collection,
    page.filter((row) => row.deleted_at === null),
  );
  const targets = new Map(
    native.flatMap((item) => {
      const revision = item.draftRevisionId ?? item.liveRevisionId;
      return revision ? [[revision, { collection, entryId: item.id, locale: item.locale }] as const] : [];
    }),
  );
  const revisions = await readStaffReviewRevisions(runtime, db, targets);
  const saved = native.map((item) => {
    const revision = item.draftRevisionId ?? item.liveRevisionId;
    return {
      id: item.id,
      slug: item.slug ?? item.id,
      data: { ...item.data, ...(revision ? revisions.get(revision)?.data : undefined) },
    };
  });
  const artistNames =
    collection === 'releases'
      ? await readStaffListArtistNames(db, [
          ...new Set(saved.map(({ data }) => data.artist).filter((id): id is string => typeof id === 'string' && !!id)),
        ])
      : new Map<string, string>();
  const matches = saved
    .map((item) => ({ ...item, artistTitle: artistNames.get(String(item.data.artist)) ?? null }))
    .filter(
      ({ data, slug, artistTitle }) =>
        !search ||
        [data.title, slug, data.artist_or_label, artistTitle].join(' ').normalize('NFC').toLowerCase().includes(search),
    );
  const items = matches.slice(0, limit);
  const nextCursor =
    matches.length > limit ? items.at(-1)?.id : results.length > scanSize ? page.at(-1)?.id : undefined;
  return { items, nextCursor };
}

async function readStaffListSelling(
  deps: Pick<StaffWorkspaceDeps, 'commerce' | 'readOpenPreorders'>,
  collection: 'releases' | 'distro',
  rows: { id: string; slug: string | null }[],
) {
  const sourceKind = collection === 'releases' ? 'release' : 'distro';
  const { results } = await deps.commerce
    .prepare(
      `WITH options AS MATERIALIZED (
        SELECT c.* FROM json_each(?) keys CROSS JOIN StoreItemOption c ON c.sourceKind = ? AND c.cmsSourceId = keys.value
        UNION
        SELECT c.* FROM json_each(?) keys CROSS JOIN StoreItemOption c ON c.sourceKind = ? AND c.sourceId = keys.value
      )
      SELECT c.cmsSourceId, c.sourceId, c.sourceKind, c.variantId, c.storeItemSlug, c.itemType, c.catalogAvailability,
        c.catalogRevision, s.quantity, s.onlineQuantity, s.revision AS stockRevision, p.amountMinor, p.currencyCode, p.freshUntil
      FROM options c LEFT JOIN Stock s ON s.variantId = c.variantId
      LEFT JOIN VariantStripeMapping m ON m.variantId = c.variantId
      LEFT JOIN StoreOfferSnapshot p ON p.variantId = c.variantId AND p.stripePriceId = m.stripePriceId`,
    )
    .bind(
      JSON.stringify(rows.map(({ id }) => id)),
      sourceKind,
      JSON.stringify(rows.map(({ slug }) => slug)),
      sourceKind,
    )
    .all<{ cmsSourceId: string | null; sourceId: string; storeItemSlug: string }>();
  const open = new Set(
    results.length ? (await deps.readOpenPreorders()).map(({ storeItemSlug }) => storeItemSlug) : [],
  );
  return results.map((item) => ({ ...item, preorderOpen: open.has(item.storeItemSlug) }));
}

async function readSource<T>(load: () => Promise<T>): Promise<Read<T>> {
  try {
    return { kind: 'ready', value: await load() };
  } catch {
    return { kind: 'unavailable' };
  }
}

async function readReviewEntryChange(
  section: string,
  item: ReviewCandidate,
  accepted: ContentSnapshot['records'][number] | undefined,
  readRevision: (id: string) => Promise<Record<string, unknown>>,
) {
  const revisionId = item.draftRevisionId ?? item.liveRevisionId;
  if (accepted && accepted.revisionId === revisionId) return { data: item.data, changedFields: [] };
  if (!revisionId && !accepted) return { data: item.data, changedFields: null };
  if (!revisionId) throw new Error('Saved changes could not be loaded.');
  const projected = await readRevision(revisionId);
  if (!accepted) return { data: projected, changedFields: null };

  const { _slug, ...after } = projected;
  if (section === 'navigation')
    for (const key of ['show_in_header', 'show_in_footer'])
      if (after[key] === 0 || after[key] === 1) after[key] = after[key] === 1;
  return {
    data: projected,
    changedFields: changedPublicationFields({
      before: { ...accepted.data, slug: accepted.slug },
      after: { ...after, slug: String(_slug ?? item.slug) },
    }),
  };
}

async function changedReviewEntry<T extends ReviewCandidate>(
  section: string,
  item: T,
  accepted: ContentSnapshot['records'][number] | undefined,
  readRevision: (id: string) => Promise<Record<string, unknown>>,
  hasPriceDraft: boolean,
): Promise<T | null> {
  const { data, changedFields } = await readReviewEntryChange(section, item, accepted, readRevision);
  return !changedFields || changedFields.length || hasPriceDraft ? { ...item, data } : null;
}

async function readSavedCandidates(db: D1Database) {
  const entries: { section: CmsCollection; item: ReviewCandidate & { locale: string | null } }[] = [];
  for (const section of Object.keys(sourceCollectionNames).filter(isCmsCollection)) {
    const remaining = reviewScanLimit - entries.length;
    // Keep EmDash's createdAt/id cursor order and lookahead without its unbounded COUNT query.
    const { results: candidates } = await db
      .prepare(
        `SELECT id, slug, locale, draft_revision_id AS draftRevisionId, live_revision_id AS liveRevisionId
        FROM ec_${section} WHERE deleted_at IS NULL ORDER BY created_at, id LIMIT ?`,
      )
      .bind(remaining + 1)
      .all<Omit<ReviewCandidate, 'data'> & { locale: string | null }>();
    for (const item of candidates.slice(0, remaining)) entries.push({ section, item: { ...item, data: {} } });
    if (candidates.length > remaining) return { entries, complete: false };
  }
  return { entries, complete: true };
}

async function readSavedChanges(
  runtime: EmDashRuntime,
  db: D1Database,
  snapshotRead: Promise<ContentSnapshot | null>,
  includeFirstEntries: boolean,
) {
  const [snapshot, { entries, complete }] = await Promise.all([snapshotRead, readSavedCandidates(db)]);
  const accepted = new Map(snapshot?.records.map((item) => [`${item.collection}:${item.id}`, item]));
  const revisionTargets = entries.flatMap(({ section, item }) => {
    const revision = item.draftRevisionId ?? item.liveRevisionId;
    return revision && revision !== accepted.get(`${section}:${item.id}`)?.revisionId
      ? [[revision, { collection: section, entryId: item.id, locale: item.locale }] as const]
      : [];
  });
  const revisions = await readStaffReviewRevisions(runtime, db, new Map(revisionTargets));
  const classified = await Promise.all(
    entries.map(async ({ section, item }) => {
      const baseline = accepted.get(`${section}:${item.id}`);
      const changed = await changedReviewEntry(
        section,
        item,
        baseline,
        async (id) => {
          const revision = revisions.get(id);
          if (!revision || revision.entryId !== item.id || revision.collection !== section)
            throw new Error('Saved changes could not be loaded.');
          return revision.data;
        },
        false,
      );
      const priceTarget: PriceDraftTarget | undefined =
        !changed && (section === 'releases' || section === 'distro')
          ? { collection: section, recordId: item.id }
          : undefined;
      return { section, item, changed, priceTarget };
    }),
  );
  const priceDrafts = await readStaffPriceDraftKeys(
    runtime,
    classified.flatMap(({ priceTarget }) => (priceTarget ? [priceTarget] : [])),
  );
  const saved = classified.filter(
    ({ changed, priceTarget }) => changed || (priceTarget && priceDrafts.has(priceDraftKey(priceTarget))),
  );
  const count: Count = complete ? { total: true, count: saved.length } : { total: false, atLeast: saved.length };
  if (!includeFirstEntries) return { count, firstEntries: [] };
  const repository = new ContentRepository(runtime.db);
  const first = saved.slice(0, firstEntryLimit);
  const names = new Map<string, unknown>();
  const unnamed = first.filter(({ changed }) => !changed?.data.title);
  await Promise.all(
    [...new Set(unnamed.map(({ section }) => section))].map(async (section) => {
      const ids = unnamed.filter((entry) => entry.section === section).map(({ item }) => item.id);
      for (const [id, item] of await repository.findManyByIds(section, ids, { includeTrashed: true }))
        names.set(`${section}:${id}`, item.data.title);
    }),
  );
  const firstEntries: Entry[] = first.map(({ section, item, changed }) => ({
    entryId: item.id,
    collection: section,
    title: String(changed?.data.title || names.get(`${section}:${item.id}`) || item.slug || item.id),
  }));
  return { count, firstEntries };
}

export async function readStaffWorkspace<OrderSummary>(
  request: Request,
  deps: StaffWorkspaceDeps<OrderSummary>,
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const headers = { 'Cache-Control': 'private, no-store' };
  const problem = (status: number, message: string, code = 'invalid_request') =>
    problemResponse(
      {
        success: false,
        ...createCmsNestedProblemBody({ status, code, error: { message } }),
      },
      { status, headers },
    );
  const recordInput = params.getAll('view').includes('record')
    ? recordQuery.safeParse(Object.fromEntries(params))
    : null;
  if (recordInput && (!recordInput.success || params.size !== 3 || request.body))
    return problem(400, 'A record read requires one collection and one entry ID.');
  let snapshotRead: ReturnType<typeof loadSnapshot> | undefined;
  const readSnapshot = () => (snapshotRead ??= loadSnapshot());
  if (params.getAll('view').includes('picker')) {
    const query = pickerQuery.safeParse(Object.fromEntries(params));
    if (!query.success || new Set(params.keys()).size !== params.size || request.body)
      return problem(400, 'Invalid picker search.');
    return Response.json({ success: true, data: await readStaffPicker(query.data, deps) }, { headers });
  }
  async function entryChanges(collection: 'releases' | 'distro', id: string) {
    const entry = await readSource(async () => {
      const {
        results: [item],
      } = await deps.db
        .prepare(
          `SELECT id, slug, locale, draft_revision_id AS draftRevisionId, live_revision_id AS liveRevisionId
          FROM ec_${collection} WHERE id = ? AND deleted_at IS NULL`,
        )
        .bind(id)
        .all<Omit<ReviewCandidate, 'data'> & { locale: string | null }>();
      return item;
    });
    if (entry.kind === 'unavailable') return entry;
    if (!entry.value) return null;
    const item = entry.value;
    return readSource(async () => {
      const target = { collection, recordId: id };
      const [snapshot, drafts] = await Promise.all([readSnapshot(), readStaffPriceDraftKeys(deps.runtime, [target])]);
      const priceDraft = drafts.has(priceDraftKey(target));
      const accepted = snapshot?.records.find((record) => record.collection === collection && record.id === id);
      if (!accepted) return { kind: 'draft' as const, priceDraft };
      const { changedFields } = await readReviewEntryChange(collection, { ...item, data: {} }, accepted, async (id) => {
        const revisions = await readStaffReviewRevisions(
          deps.runtime,
          deps.db,
          new Map([[id, { collection, entryId: item.id, locale: item.locale }]]),
        );
        const revision = revisions.get(id);
        if (!revision) throw new Error('Saved changes could not be loaded.');
        return revision.data;
      });
      return {
        kind: 'published' as const,
        changedFields: (changedFields ?? []).filter((key) => Object.hasOwn(cmsContentSchemas[collection].shape, key)),
        priceDraft,
      };
    });
  }
  if (params.getAll('view').includes('entry-changes')) {
    const query = entryChangesQuery.safeParse(Object.fromEntries(params));
    if (!query.success || params.size !== 3 || request.body)
      return problem(400, 'Entry changes requires one collection and one entry ID.');
    const result = await entryChanges(query.data.collection, query.data.id);
    return result
      ? Response.json(result, { headers })
      : problem(404, 'This catalog entry is unavailable.', 'not_found');
  }
  const savedChanges = (includeFirstEntries: boolean) =>
    readSource(() => readSavedChanges(deps.runtime, deps.db, readSnapshot(), includeFirstEntries));
  const toReviewCount = (read: Awaited<ReturnType<typeof savedChanges>>): Read<Count> =>
    read.kind === 'ready' ? { kind: 'ready', value: read.value.count } : read;
  const summaryView = params.getAll('view').find((view) => view === 'todo' || view === 'review-count');
  if (summaryView) {
    if (params.size !== 1 || request.body)
      return problem(400, 'This workspace view accepts one view parameter and no body.');
    const snapshot = readSnapshot();
    if (summaryView === 'review-count') {
      return Response.json(toReviewCount(await savedChanges(false)), { headers });
    }
    const [saved, orders, checks, recentlyDone] = await Promise.all([
      savedChanges(true),
      readSource(deps.readOrderSummary ?? (() => Promise.reject(new Error('Orders could not be loaded.')))),
      readSource(async () => readStaffPublicationChecks({ ...deps, snapshot: await snapshot })),
      readSource(() => readStaffRecentlyDone(deps)),
    ]);
    return Response.json({ changes: saved, orders, checks, recentlyDone }, { headers });
  }
  const query = querySchema.safeParse(Object.fromEntries(params));
  if (!query.success) return problem(400, 'Invalid search.');
  const listCollection = listCollections.safeParse(query.data.collection);
  if (!query.data.view && !query.data.id && !query.data.variantId && listCollection.success) {
    const { cursor } = query.data;
    const collection = listCollection.data;
    const sort = !params.has('sort') && collection === 'shows' ? 'date' : query.data.sort;
    if (sort === 'date' && collection !== 'shows') return problem(400, 'Date sorting is only available for shows.');
    let position: z.infer<typeof listPosition> | undefined;
    if (cursor) {
      try {
        position = listPosition.parse(JSON.parse(cursor));
      } catch {
        return problem(400, 'Invalid search cursor.');
      }
    }
    const data = await readStaffList({ ...query.data, collection, sort }, position, deps, await readSnapshot());
    return Response.json({ success: true, data }, { headers });
  }
  if (query.data.sort === 'date') return problem(400, 'This filter requires a content list.');
  const overview = query.data.view === 'overview';
  if (overview && [...params.keys()].some((key) => key !== 'view'))
    return problem(400, 'Overview does not accept selection, paging or filters.');
  if (query.data.view === 'changes' && query.data.cursor) {
    try {
      reviewPositionSchema.parse(JSON.parse(query.data.cursor));
    } catch {
      return problem(400, 'Invalid review position.');
    }
  }
  let { collection, id } = query.data;
  const { cursor, q, variantId, area, format, sort } = query.data;
  const limit = query.data.view === 'changes' ? Math.min(query.data.limit, 25) : query.data.limit;
  let distroCursor: { cursor?: string; offset: number } = { cursor, offset: 0 };
  if (cursor?.startsWith('df:')) {
    try {
      distroCursor = z
        .object({ cursor: z.string().optional(), offset: z.number().int().min(0).max(50) })
        .strict()
        .parse(JSON.parse(atob(cursor.slice(3))));
    } catch {
      return problem(400, 'Invalid search cursor.');
    }
  }
  if (variantId) {
    const linked = await deps.commerce
      .prepare('SELECT cmsSourceId, sourceId, sourceKind FROM StoreItemOption WHERE variantId = ?')
      .bind(variantId)
      .first<{ cmsSourceId: string | null; sourceId: string; sourceKind: string }>();
    if (!linked) return problem(404, 'This catalog entry is unavailable.', 'not_found');
    collection = linked.sourceKind === 'release' ? 'releases' : 'distro';
    id = linked.cmsSourceId ?? linked.sourceId;
  }
  async function loadSnapshot() {
    const pointer = await readPublicationPointer(deps.bucket, deps.environment);
    const cached = deps.snapshotCache?.current;
    const snapshot = pointer
      ? cached?.bucket === deps.bucket &&
        cached.environment === deps.environment &&
        cached.sha256 === pointer.pointer.snapshotSha256
        ? cached.snapshot
        : (await readPublicationBaseline(deps.bucket, deps.environment, pointer.pointer.snapshotSha256)).storedSnapshot
      : null;
    if (deps.snapshotCache) {
      // One verified manifest (at most 4 MiB input); no request promises or mutable staff data.
      deps.snapshotCache.current =
        pointer && snapshot
          ? { bucket: deps.bucket, environment: deps.environment, sha256: pointer.pointer.snapshotSha256, snapshot }
          : undefined;
    }
    return snapshot;
  }
  async function readPending(
    pages: { section: string; items: Awaited<ReturnType<ContentRepository['findMany']>>['items'] }[],
  ) {
    const selectedEntries = JSON.stringify(
      pages.flatMap((page) =>
        page.items.map((item) => ({
          collection: page.section,
          recordId: item.id,
        })),
      ),
    );
    return deps.db
      .prepare(
        `WITH selected AS MATERIALIZED (
          SELECT json_extract(value, '$.collection') AS collection, json_extract(value, '$.recordId') AS recordId
          FROM json_each(?)
        )
        SELECT DISTINCT selected.collection, selected.recordId FROM _blackbox_publications p JOIN selected
        ON EXISTS (SELECT 1 FROM (${publicationTargetsSql}) target
          WHERE target.collection = selected.collection AND target.record_id = selected.recordId)
        WHERE p.environment = ? AND p.status = 'pending' AND ${runtimePublicationCiRunFilter} LIMIT 100`,
      )
      .bind(selectedEntries, deps.environment)
      .all<{ collection: string; recordId: string }>();
  }
  async function readOverview() {
    const repository = new ContentRepository(deps.runtime.db);
    const pages = await Promise.all(
      Object.keys(sourceCollectionNames).map(async (section) => ({
        section,
        ...(await repository.findMany(section, { limit: 5, orderBy: { field: 'updatedAt', direction: 'desc' } })),
      })),
    );
    const pending = await readPending(pages);
    return { pages, pending };
  }
  // Price drafts decorate the workspace; an unavailable draft store must not block editing or review.
  const recordSelection = recordInput?.success ? recordInput.data : undefined;
  const recordRead =
    recordSelection &&
    deps.runtime.handleContentGet(recordSelection.collection, recordSelection.id, undefined, { includeDrafts: true });
  const recordPublication =
    recordSelection &&
    readSource(() =>
      readRecentRecordPublication(deps.db, deps.environment, recordSelection.collection, recordSelection.id),
    );
  const recordDetails = recordRead?.then(
    async (result) => {
      if (!result.success || result.data.item.id !== recordSelection?.id) return;
      const release = recordSelection?.collection === 'releases';
      const [catalogNumbers, coverMedia] = await Promise.all([
        readSource(async () => (release ? readReleaseCatalogNumbers(deps.runtime, deps.db) : null)),
        readSource(async () => {
          const [mediaId] = contentMediaIds(result.data.item.data[release ? 'cover_image' : 'image']);
          if (!mediaId) return null;
          const media = await deps.runtime.handleMediaGet(mediaId);
          if (!media.success || media.data.item.id !== mediaId) throw new Error('The cover media is unavailable.');
          const { id, filename, storageKey, alt, width, height } = media.data.item;
          return {
            id,
            filename,
            storageKey,
            alt,
            ...(typeof width === 'number' ? { width } : {}),
            ...(typeof height === 'number' ? { height } : {}),
          };
        }),
      ]);
      return { catalogNumbers, coverMedia };
    },
    () => undefined,
  );
  const recordCount = recordSelection && savedChanges(false).then(toReviewCount);
  const [snapshot, overviewData, drafts, recordResult, recordChanges] = await Promise.all([
    readSnapshot(),
    overview ? readOverview() : undefined,
    recordSelection
      ? readStaffListPriceDrafts(deps.db, recordSelection.collection, [recordSelection.id])
          .then((drafts) => [...drafts.values()])
          .catch(() => null)
      : !overview && deps.readPriceDrafts
        ? deps.readPriceDrafts().catch(() => null)
        : [],
    recordRead,
    recordSelection && entryChanges(recordSelection.collection, recordSelection.id),
  ]);
  if (recordResult && (!recordResult.success || !recordChanges)) {
    if (recordResult.success || recordResult.error.code === 'NOT_FOUND')
      return problem(404, 'This catalog entry is unavailable.', 'not_found');
    throw new Error('Selected content is unavailable.');
  }
  const priceDraftsUnavailable = drafts === null;
  const priceDrafts = new Map((drafts ?? []).map((draft) => [`${draft.collection}:${draft.recordId}`, draft]));
  const review = query.data.view === 'changes';
  const sections = (collection ? [collection] : Object.keys(sourceCollectionNames)).filter(
    (section) =>
      !review ||
      query.data.scope === 'all' ||
      (query.data.scope === 'catalog') === ['artists', 'releases', 'distro'].includes(section),
  );
  let reviewCursor: string | undefined;
  async function reviewPages() {
    const position = cursor ? reviewPositionSchema.parse(JSON.parse(cursor)) : { section: 0, cursor: undefined };
    const acceptedByEntry = new Map(snapshot?.records.map((item) => [`${item.collection}:${item.id}`, item]));
    const pages = [];
    let found = 0;
    while (position.section < sections.length) {
      const section = sections[position.section];
      const readBatch = (size: number) =>
        deps.runtime.handleContentList(section, {
          limit: size,
          cursor: position.cursor,
          q,
          orderBy: 'createdAt',
          order: 'asc',
        });
      const result = await readBatch(100);
      if (!result.success) throw new Error('Changes could not be loaded.');
      const items: typeof result.data.items = [];
      pages.push({ section, items, nextCursor: undefined });
      let index = 0;
      scan: while (index < result.data.items.length) {
        const candidates = result.data.items.slice(index, index + limit + 1 - found);
        const revisions = await readStaffReviewRevisions(
          deps.runtime,
          deps.db,
          new Map(
            candidates.flatMap((item) => {
              const revision = item.draftRevisionId ?? item.liveRevisionId;
              return revision && revision !== acceptedByEntry.get(`${section}:${item.id}`)?.revisionId
                ? [[revision, { collection: section, entryId: item.id, locale: item.locale ?? null }] as const]
                : [];
            }),
          ),
        );
        for (const item of candidates) {
          const itemIndex = index++;
          const key = `${section}:${item.id}`;
          const changed = await changedReviewEntry(
            section,
            item,
            acceptedByEntry.get(key),
            async (id) => {
              const stored = revisions.get(id);
              if (stored?.entryId === item.id && stored.collection === section) return stored.data;
              const revision = await deps.runtime.handleRevisionGet(id);
              if (
                !revision.success ||
                revision.data.item.entryId !== item.id ||
                revision.data.item.collection !== section
              )
                throw new Error('Saved changes could not be loaded.');
              return readRevisionContent(deps.runtime, revision.data.item);
            },
            priceDrafts.has(key),
          );
          if (!changed) continue;
          if (found === limit) {
            // Use EmDash's keyset cursor to resume just before this confirmed change.
            if (itemIndex > 0) {
              const prefix = await readBatch(itemIndex);
              if (!prefix.success) throw new Error('Changes could not be loaded.');
              if (!prefix.data.nextCursor) break scan;
              position.cursor = prefix.data.nextCursor;
            }
            reviewCursor = JSON.stringify(position);
            return pages;
          }
          items.push(changed);
          found++;
        }
      }
      if (result.data.nextCursor) {
        if (result.data.nextCursor === position.cursor) throw new Error('Content cursor did not advance.');
        position.cursor = result.data.nextCursor;
      } else {
        position.section++;
        position.cursor = undefined;
      }
    }
    return pages;
  }
  const pages = overviewData
    ? overviewData.pages
    : review
      ? await reviewPages()
      : await Promise.all(
          sections.map(async (section) => {
            if (id) {
              const result = recordResult ?? (await deps.runtime.handleContentGet(section, id));
              if (!result.success) throw new Error('Selected content is unavailable.');
              return { section, items: [{ ...result.data.item }], nextCursor: undefined };
            }
            const groups = DISTRO_GROUP_VALUES.filter(
              (value) =>
                (!format || value === format) &&
                (area === 'all' || (area === 'merch' ? value === 'Clothes' : value !== 'Clothes')),
            );
            if (section === 'distro' && !groups.length) return { section, items: [], nextCursor: undefined };
            if (section === 'distro' && (format || area !== 'all')) {
              const items: Awaited<ReturnType<ContentRepository['findMany']>>['items'] = [];
              let position = distroCursor.cursor;
              let offset = distroCursor.offset;
              let nextCursor: string | undefined;
              const encode = (nativeCursor: string | undefined, index: number) =>
                `df:${btoa(JSON.stringify({ ...(nativeCursor ? { cursor: nativeCursor } : {}), offset: index }))}`;
              // shortcut: scan at most 1,000 legacy rows per page, remove after all records use the format index.
              for (let page = 0; page < 20; page++) {
                const result = await deps.runtime.handleContentList(section, {
                  limit: 50,
                  cursor: position,
                  q,
                  orderBy: collection && sort === 'title' ? 'title' : 'updatedAt',
                  order: sort === 'title' && collection ? 'asc' : 'desc',
                });
                if (!result.success) throw new Error('Content is unavailable.');
                for (let index = offset; index < result.data.items.length; index++) {
                  const item = result.data.items[index]!;
                  const data = item.data;
                  const group =
                    data.format_override !== undefined &&
                    data.format_override !== null &&
                    DISTRO_GROUP_VALUES.includes(data.format as (typeof DISTRO_GROUP_VALUES)[number])
                      ? data.format
                      : data.group || data.format;
                  if (!groups.includes(group as (typeof DISTRO_GROUP_VALUES)[number])) continue;
                  items.push(item);
                  if (items.length === limit) {
                    nextCursor =
                      index + 1 < result.data.items.length
                        ? encode(position, index + 1)
                        : result.data.nextCursor
                          ? encode(result.data.nextCursor, 0)
                          : undefined;
                    return { section, items, nextCursor };
                  }
                }
                const next = result.data.nextCursor;
                if (!next) return { section, items, nextCursor: undefined };
                if (next === position) throw new Error('Content cursor did not advance.');
                position = next;
                offset = 0;
                nextCursor = encode(position, 0);
              }
              return { section, items, nextCursor };
            }
            const result = await deps.runtime.handleContentList(section, {
              limit: collection ? limit : 5,
              cursor,
              q,
              orderBy:
                collection && ['artists', 'releases', 'distro', 'news'].includes(section) && sort === 'title'
                  ? 'title'
                  : 'updatedAt',
              order: sort === 'title' && collection ? 'asc' : 'desc',
            });
            if (!result.success) throw new Error('Content is unavailable.');
            return { section, ...result.data };
          }),
        );
  async function projectSavedContent() {
    if (overview || review) return;
    for (const page of pages)
      for (const item of page.items) {
        // Ordered links list their saved order, so Move up/down works from the draft, not the live order.
        const draftOrder =
          ['navigation', 'socials'].includes(page.section) &&
          !!item.draftRevisionId &&
          item.draftRevisionId !== item.liveRevisionId;
        if (page.section !== 'releases' && !draftOrder && (item.liveRevisionId || !item.draftRevisionId)) continue;
        const revisionId = item.draftRevisionId ?? item.liveRevisionId;
        if (!revisionId) continue;
        const revision = await deps.runtime.handleRevisionGet(revisionId);
        if (
          !revision.success ||
          revision.data.item.entryId !== item.id ||
          revision.data.item.collection !== page.section
        )
          throw new Error('Saved content is unavailable.');
        const data = await readRevisionContent(deps.runtime, revision.data.item);
        item.data = item.liveRevisionId && !draftOrder ? { ...item.data, artist: data.artist } : data;
      }
  }
  const artistNames = new Map(
    snapshot?.records
      .filter((entry) => entry.collection === 'artists')
      .map((entry) => [entry.id, String(entry.data.title ?? '')]),
  );
  async function readArtistTitle(): Promise<Read<string | null>> {
    await projectSavedContent();
    if (overview || review || !pages.some((page) => page.section === 'releases')) return { kind: 'ready', value: null };
    const artistIds = [
      ...new Set(
        pages.flatMap((page) =>
          page.items
            .map(({ data }) => data.artist)
            .filter((artist): artist is string => typeof artist === 'string' && artist.length > 0),
        ),
      ),
    ];
    async function readArtist(artistId: string) {
      const result = await deps.runtime.handleContentGet('artists', artistId, undefined, { includeDrafts: true });
      if (!result.success || result.data.item.id !== artistId) return null;
      const artist = result.data.item;
      let data = artist.liveData ?? artist.data;
      if (!artist.liveRevisionId && artist.draftRevisionId) {
        const revision = await deps.runtime.handleRevisionGet(artist.draftRevisionId);
        if (
          !revision.success ||
          revision.data.item.entryId !== artist.id ||
          revision.data.item.collection !== 'artists'
        )
          throw new Error('Saved Artist is unavailable.');
        data = await readRevisionContent(deps.runtime, revision.data.item);
      }
      artistNames.set(artist.id, String(data.title ?? ''));
      return String(artist.data.title ?? artist.slug ?? '');
    }
    const [selectedArtist] = artistIds;
    if (recordSelection && selectedArtist)
      return readSource(async () => {
        const title = await readArtist(selectedArtist);
        if (title === null) throw new Error('The linked Artist is unavailable.');
        return title;
      });
    await Promise.all(artistIds.map(readArtist));
    return { kind: 'ready', value: null };
  }
  const identities = pages.flatMap((page) =>
    page.items.flatMap((item) => [item.id, item.slug]).filter((value): value is string => typeof value === 'string'),
  );
  const catalogRead =
    !overview && identities.length
      ? deps.commerce
          .prepare(
            `SELECT c.cmsSourceId, c.sourceId, c.sourceKind, c.variantId, c.storeItemSlug, c.itemType, c.catalogAvailability, c.catalogRevision,
    s.quantity, s.onlineQuantity, s.revision AS stockRevision, p.amountMinor, p.currencyCode, p.freshUntil
    FROM StoreItemOption c LEFT JOIN Stock s ON s.variantId = c.variantId
    LEFT JOIN VariantStripeMapping m ON m.variantId = c.variantId
    LEFT JOIN StoreOfferSnapshot p ON p.variantId = c.variantId AND p.stripePriceId = m.stripePriceId
    WHERE c.cmsSourceId IN (SELECT value FROM json_each(?)) OR c.sourceId IN (SELECT value FROM json_each(?)) LIMIT 100`,
          )
          .bind(JSON.stringify(identities), JSON.stringify(identities))
          .all<Record<string, unknown> & { variantId: string }>()
      : Promise.resolve({ results: [] });
  function findSelling(
    catalog: Awaited<typeof catalogRead>,
    section: string,
    item: { id: string; slug: string | null },
  ) {
    const kind = section === 'releases' ? 'release' : section === 'distro' ? 'distro' : '';
    return catalog.results.find(
      (entry) => entry.sourceKind === kind && (entry.cmsSourceId === item.id || entry.sourceId === item.slug),
    );
  }
  const readRecordCommerce = deps.readRecordCommerce;
  const [pending, catalog, artistTitle, openPreorders, commerce] = await Promise.all([
    overviewData?.pending ?? readPending(pages),
    catalogRead,
    readArtistTitle(),
    catalogRead.then(
      async ({ results }) =>
        new Set(results.length ? (await deps.readOpenPreorders()).map((item) => item.storeItemSlug) : []),
    ),
    recordSelection && recordResult?.success && readRecordCommerce
      ? catalogRead.then(async (catalog) => {
          const variantId = findSelling(catalog, recordSelection.collection, recordResult.data.item)?.variantId;
          return typeof variantId === 'string' ? { variantId, ...(await readRecordCommerce(variantId)) } : null;
        })
      : null,
  ]);
  const items = pages.flatMap((page) =>
    page.items.map((item) => {
      const accepted = snapshot?.records.find((entry) => entry.collection === page.section && entry.id === item.id);
      const revisionId = item.draftRevisionId ?? item.liveRevisionId;
      const updating = pending.results.some(
        ({ collection, recordId }) => collection === page.section && recordId === item.id,
      );
      const publicationState = updating
        ? 'pending'
        : !accepted
          ? 'draft'
          : accepted.revisionId === revisionId
            ? 'published'
            : 'changes';
      const selling = findSelling(catalog, page.section, item);
      return {
        ...item,
        collection: page.section,
        artistTitle: page.section === 'releases' ? (artistNames.get(String(item.data.artist)) ?? null) : null,
        publicationState,
        acceptedRevisionId: accepted?.revisionId ?? null,
        ...(id ? { acceptedData: accepted ? { ...accepted.data, slug: accepted.slug } : null } : {}),
        selling: selling ? { ...selling, preorderOpen: openPreorders.has(String(selling.storeItemSlug)) } : null,
        ...(priceDraftsUnavailable ? {} : { priceDraft: priceDrafts.get(`${page.section}:${item.id}`) ?? null }),
      };
    }),
  );
  if (recordResult?.success && recordChanges && recordCount) {
    const workspace = items[0]!;
    const record = {
      ...recordResult.data,
      item:
        recordSelection?.collection === 'releases'
          ? { ...recordResult.data.item, data: { ...recordResult.data.item.data, artist: workspace.data.artist } }
          : recordResult.data.item,
    };
    const [details, count, publicationSummary] = await Promise.all([recordDetails, recordCount, recordPublication]);
    return Response.json(
      {
        success: true,
        data: {
          record,
          workspace,
          entryChanges: recordChanges,
          reviewCount: count,
          publicationSummary: publicationSummary ?? { kind: 'unavailable' },
          artistTitle,
          catalogNumbers: details?.catalogNumbers ?? { kind: 'unavailable' },
          coverMedia: details?.coverMedia ?? { kind: 'unavailable' },
          ...(priceDraftsUnavailable ? { priceDraftsUnavailable: true } : {}),
          commerce,
        },
      },
      { headers },
    );
  }
  const reviewItems = review
    ? await Promise.all(
        items.map(async (item) => {
          const variantId = item.selling?.variantId;
          if (typeof variantId !== 'string') return item;
          const sellingDetail = await deps.readSellingDetail?.(variantId).catch(() => undefined);
          return { ...item, sellingDetail: sellingDetail ?? { kind: 'unavailable' as const } };
        }),
      )
    : undefined;
  return Response.json(
    {
      success: true,
      data: {
        items:
          reviewItems ??
          (collection
            ? items
            : items
                .filter((item) => item.publicationState !== 'published')
                .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
                .slice(0, 20)),
        nextCursor: review ? reviewCursor : pages[0]?.nextCursor,
        ...(priceDraftsUnavailable ? { priceDraftsUnavailable: true } : {}),
      },
    },
    { headers },
  );
}
