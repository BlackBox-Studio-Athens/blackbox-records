import { ContentRepository, ulid } from 'emdash';
import { readSocialValues } from '@blackbox/content-model';
import type { EmDashRuntime } from 'emdash/middleware';
import { z } from 'zod';
import { cmsStringProblemResponse } from '../platform/interfaces/http/responses';
import { readStaffReviewRevisions } from './publication-projection';
import { publicationTargetsSql, runtimePublicationCiRunFilter, staffReceiptLimit } from './publication-journal';
import type { PublicationEnvironment } from './published-storage';

const orderLimit = 100;
type OrderConflict = 'order_conflict' | 'publication_in_progress';
const orderInput = z.strictObject({
  collection: z.enum(['navigation', 'socials']),
  entries: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
        expectedRevision: z.string().min(1).max(512),
      }),
    )
    .min(1)
    .max(orderLimit),
});

export const linkOrderRevision = (version: number, updatedAt: string, draft?: string | null, live?: string | null) =>
  `${version}:${updatedAt}:${draft ?? ''}:${live ?? ''}`;

export async function writeStaffLinkOrder(
  input: unknown,
  {
    runtime,
    db,
    environment,
    email,
  }: {
    runtime: EmDashRuntime;
    db: D1Database;
    environment: PublicationEnvironment;
    email: string;
  },
) {
  const parsed = orderInput.safeParse(input);
  if (!parsed.success || new Set(parsed.data.entries.map(({ id }) => id)).size !== parsed.data.entries.length)
    return cmsStringProblemResponse(400, 'Send each link ID and its saved order revision once.', {
      code: 'invalid_order',
    });
  const { collection, entries } = parsed.data;
  const table = `ec_${collection}`;
  const conflict = (code: OrderConflict = 'order_conflict') => {
    const message =
      code === 'publication_in_progress'
        ? 'The website is updating. Try again when it finishes.'
        : 'Reload the links before saving their order.';
    return cmsStringProblemResponse(409, message, { code, detail: message });
  };
  const items = await new ContentRepository(runtime.db).findManyByIds(
    collection,
    entries.map(({ id }) => id),
  );
  const targets = new Map<string, { collection: typeof collection; entryId: string; locale: string | null }>();
  for (const { id, expectedRevision } of entries) {
    const item = items.get(id);
    if (
      !item ||
      linkOrderRevision(item.version, item.updatedAt, item.draftRevisionId, item.liveRevisionId) !== expectedRevision
    )
      return conflict();
    const revision = item.draftRevisionId ?? item.liveRevisionId;
    if (revision) targets.set(revision, { collection, entryId: id, locale: item.locale });
  }
  const drafts = await readStaffReviewRevisions(runtime, db, targets);
  const changes = entries.flatMap(({ id }, order) => {
    const item = items.get(id)!;
    const revision = item.draftRevisionId ?? item.liveRevisionId;
    const data = revision ? drafts.get(revision)?.data : item.data;
    if (!data) throw new Error('The saved link draft could not be loaded.');
    if (Number(data.order) === order) return [];
    const next: Record<string, unknown> = { ...data, order };
    if (!revision && collection === 'navigation') {
      for (const key of ['show_in_header', 'show_in_footer']) {
        const value = next[key];
        if (value === 1 || value === 0) next[key] = value === 1;
      }
    }
    return [
      {
        id,
        revision: ulid(),
        data: JSON.stringify(!revision && collection === 'socials' ? readSocialValues(next) : next),
      },
    ];
  });

  // Recheck the full ID set, revisions and publication guard inside the same D1 write transaction.
  const preconditions = `WITH expected AS MATERIALIZED (
    SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.expectedRevision') AS token FROM json_each(?)
  ), pending AS MATERIALIZED (
    SELECT requested_revision, request_json FROM _blackbox_publications
    WHERE environment = ? AND status = 'pending' AND ${runtimePublicationCiRunFilter}
    ORDER BY requested_at DESC, id DESC LIMIT ${staffReceiptLimit + 1}
  ), guard AS MATERIALIZED (
    SELECT CASE
      WHEN (SELECT COUNT(*) FROM (SELECT id FROM ${table} WHERE deleted_at IS NULL LIMIT ${orderLimit + 1})) <> (SELECT COUNT(*) FROM expected)
      OR (SELECT COUNT(*) FROM expected CROSS JOIN ${table} link ON link.id = expected.id
        WHERE link.deleted_at IS NULL AND expected.token = link.version || ':' || link.updated_at || ':' ||
          COALESCE(link.draft_revision_id, '') || ':' || COALESCE(link.live_revision_id, '')) <> (SELECT COUNT(*) FROM expected)
      THEN 'order_conflict'
      WHEN (SELECT COUNT(*) FROM pending) > ${staffReceiptLimit}
      OR EXISTS (
        SELECT 1 FROM pending p WHERE EXISTS (
          SELECT 1 FROM (${publicationTargetsSql}) target
          WHERE target.collection = ? AND target.record_id IN (SELECT id FROM expected)
        )
      ) THEN 'publication_in_progress'
    END AS code
  )`;
  const bindings = [JSON.stringify(entries), environment, collection];
  if (changes.length === 0) {
    const result = await db
      .prepare(`${preconditions} SELECT code FROM guard`)
      .bind(...bindings)
      .all<{ code: OrderConflict | null }>();
    const code = result.results[0]?.code;
    if (code) return conflict(code);
  } else {
    const changesJson = JSON.stringify(changes);
    const [inserted, updated, , rejected] = await db.batch<{ code?: OrderConflict | null }>([
      db
        .prepare(
          `${preconditions}
        INSERT INTO revisions (id, collection, entry_id, data, author_id)
        SELECT json_extract(change.value, '$.revision'), ?, json_extract(change.value, '$.id'),
          json_extract(change.value, '$.data'), (SELECT id FROM users WHERE email = ? LIMIT 1)
        FROM guard CROSS JOIN json_each(?) change WHERE guard.code IS NULL RETURNING id`,
        )
        .bind(...bindings, collection, email, changesJson),
      db
        .prepare(
          `WITH saved AS MATERIALIZED (
          SELECT r.entry_id, r.id FROM json_each(?) change CROSS JOIN revisions r ON r.id = json_extract(change.value, '$.revision')
        )
        UPDATE ${table} SET draft_revision_id = (SELECT id FROM saved WHERE entry_id = ${table}.id), version = version + 1
        WHERE id IN (SELECT entry_id FROM saved) RETURNING id`,
        )
        .bind(changesJson),
      db
        .prepare(
          `INSERT INTO _emdash_revision_prune_queue (collection, entry_id, revision_id)
        SELECT ?, r.entry_id, r.id FROM json_each(?) change CROSS JOIN revisions r ON r.id = json_extract(change.value, '$.revision')
        WHERE true ON CONFLICT (collection, entry_id) DO UPDATE SET revision_id = excluded.revision_id`,
        )
        .bind(collection, changesJson),
      // Resolve a rejected guard in the same transaction. A successful insert skips the guard recheck.
      db
        .prepare(
          `${preconditions} SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM revisions WHERE id = ?)
          THEN (SELECT code FROM guard) END AS code`,
        )
        .bind(...bindings, changes[0]!.revision),
    ]);
    const code = rejected.results[0]?.code;
    if (!inserted.results.length && code) return conflict(code);
    if (updated.results.length !== changes.length) throw new Error('The link order could not be saved.');
  }
  return Response.json(
    { success: true, data: { changedIds: changes.map(({ id }) => id) } },
    {
      headers: { 'Cache-Control': 'private, no-store' },
    },
  );
}
