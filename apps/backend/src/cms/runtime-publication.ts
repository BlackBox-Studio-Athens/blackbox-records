import { z } from 'zod';
import { changedPublicationFields, publicationValueKey } from '@blackbox/content-model';
import type { EmDashRuntime } from 'emdash/middleware';
import {
  contentMediaIds,
  isCmsCollection,
  validateCmsRevisionContent,
  getPublicationProductConditionIssues,
  requiresProductCondition,
  replacePublishedRecord,
  removePublishedDistro,
  type ContentSnapshot,
  publicationRecordSchema,
  publicationReviewSchema,
} from '@blackbox/content-model';
import {
  activatePublication,
  publicationPointerSchema,
  readPublicationPointer,
  readPublishedSnapshot,
  type PublicationEnvironment,
} from './published-storage';
import { storeSnapshotMedia } from './snapshot-storage';
import { validateImage } from './media-upload';
import { guardItemLifecycle, readPublicationCatalog } from './item-publication-recovery';
import { storeClearedDistroGroup } from './distro-legacy-group';
import { publicationSummary, readPublication, runtimePublicationCiRunFilter } from './publication-journal';
import { InvalidPublication, reviewPublication } from './publication-review';
import { projectPublicationStoreItems, readPublicationMedia, readRevisionContent } from './publication-projection';
import { publicInvalidationPath } from './public-publication-cache';

const identifier = publicationRecordSchema.shape.recordId;
const selectedRecordSchema = publicationRecordSchema;
const baselineSchema = publicationReviewSchema.shape.baseline;
const batchSchema = z
  .object({
    id: z.uuid(),
    records: z.array(selectedRecordSchema).min(1).max(20),
    baseline: baselineSchema,
    action: z.enum(['publish', 'withdraw']).optional(),
  })
  .strict();
export const selectedPublicationSchema = z
  .union([
    batchSchema,
    selectedRecordSchema
      .extend({ id: z.uuid(), action: z.enum(['publish', 'withdraw']).optional() })
      .transform(({ id, action, ...record }) => ({ id, action, records: [record] })),
  ])
  .refine(
    ({ records }) =>
      new Set(records.map((record) => `${record.collection}/${record.recordId}`)).size === records.length,
    'Select each record once.',
  )
  .refine(
    (input) =>
      input.action !== 'withdraw' ||
      ('baseline' in input && !!input.baseline && input.records.every((record) => record.collection === 'distro')),
    'Distro withdrawal requires a reviewed baseline.',
  );
const retainedRecordSchema = selectedRecordSchema.extend({
  revisionId: identifier,
  title: z.string().optional(),
  nativeVersion: z.number().int().optional(),
  draftRevisionId: z.string().nullable().optional(),
  withdrawnRevision: z.string().optional(),
  checkoutPaused: z.boolean().optional(),
});
const intentSchema = z.union([
  z.object({
    id: z.uuid(),
    action: z.enum(['publish', 'withdraw']).optional(),
    baseline: baselineSchema,
    records: z.array(retainedRecordSchema).min(1).max(20),
  }),
  retainedRecordSchema
    .extend({ id: z.uuid(), action: z.enum(['publish', 'withdraw']).optional() })
    .transform(({ id, action, ...record }) => ({ id, action, records: [record] })),
]);
type Dependencies = {
  db: D1Database;
  bucket: R2Bucket;
  commerce: D1Database;
  environment: PublicationEnvironment;
  renderer: Fetcher;
  runtime: EmDashRuntime;
  publicOrigin: string;
};
function successful<T>(result: { success: true; data: T } | { success: false; error: unknown }): T {
  if (!result.success)
    throw new InvalidPublication('Saved content is unavailable or has changed.', 'publication_selection_unavailable');
  return result.data;
}

export async function acceptSelectedPublication(
  input: z.input<typeof selectedPublicationSchema>,
  actorEmail: string,
  deps: Pick<Dependencies, 'runtime' | 'db' | 'environment' | 'commerce'> & { bucket?: R2Bucket },
) {
  const selected = selectedPublicationSchema.parse(input);
  const existing = await deps.db
    .prepare('SELECT actor_email, request_json, environment FROM _blackbox_publications WHERE id = ?')
    .bind(selected.id)
    .first<{ actor_email: string; request_json: string | null; environment: string }>();
  if (existing) {
    if (existing.environment !== deps.environment || !existing.request_json)
      throw new InvalidPublication(
        'Publication request conflicts with an existing request.',
        'publication_request_conflict',
      );
    const retained = intentSchema.parse(JSON.parse(existing.request_json ?? 'null'));
    if (
      existing.actor_email !== actorEmail ||
      (selected.action ?? 'publish') !== (retained.action ?? 'publish') ||
      ('baseline' in selected ? selected.baseline : undefined) !==
        ('baseline' in retained ? retained.baseline : undefined) ||
      JSON.stringify(selected.records) !==
        JSON.stringify(
          retained.records.map(({ collection, recordId, expectedRevision }) => ({
            collection,
            recordId,
            expectedRevision,
          })),
        )
    )
      throw new InvalidPublication(
        'Publication request conflicts with an existing request.',
        'publication_request_conflict',
      );
    return publicationSummary((await readPublication(deps.db, deps.environment, selected.id))!);
  }
  const reviewedBaseline = 'baseline' in selected ? selected.baseline : undefined;
  if (reviewedBaseline) {
    if (!deps.bucket) throw new InvalidPublication('Publication review is unavailable.', 'publication_unavailable');
    try {
      const { review } = await reviewPublication(
        { records: selected.records, baseline: reviewedBaseline, action: selected.action },
        { ...deps, bucket: deps.bucket },
      );
      if (review.entries.some((entry) => entry.issues.length))
        throw new InvalidPublication('Resolve the highlighted issues before publishing.', 'incomplete_drafts');
      if (review.dependencies.length)
        throw new InvalidPublication(
          'Include the required drafts before publishing.',
          'publication_dependency_required',
        );
      if (!review.entries.some((entry) => changedPublicationFields(entry).length > 0))
        throw new InvalidPublication('No publishable differences remain.', 'no_publishable_changes');
    } catch (error) {
      if (error instanceof InvalidPublication) throw error;
      throw new InvalidPublication('Publication review is unavailable. Try again.', 'publication_unavailable');
    }
  }
  const records = [];
  let publicationCatalog: Awaited<ReturnType<typeof readPublicationCatalog>> | undefined;
  for (const record of selected.records) {
    const current = successful(await deps.runtime.handleContentGet(record.collection, record.recordId));
    if (current._rev !== record.expectedRevision)
      throw new InvalidPublication(
        'A selected draft changed. Review its latest saved version.',
        'selected_draft_changed',
      );
    const revisionId = current.item.draftRevisionId ?? current.item.liveRevisionId;
    if (!revisionId) throw new InvalidPublication('Save the selected entry before publishing.', 'incomplete_drafts');
    const revision = successful(await deps.runtime.handleRevisionGet(revisionId)).item;
    const { _slug, ...content } = await readRevisionContent(deps.runtime, revision);
    let hasPhysicalStoreBinding = false;
    if (
      selected.action !== 'withdraw' &&
      record.collection === 'releases' &&
      !['new', 'used'].includes(String(content.product_condition ?? '')) &&
      !requiresProductCondition(record.collection, content)
    ) {
      publicationCatalog ??= await readPublicationCatalog(deps.commerce);
      hasPhysicalStoreBinding = publicationCatalog.some(
        (item) => item.sourceKind === 'release' && item.sourceId === String(_slug ?? current.item.slug),
      );
    }
    if (
      !isCmsCollection(record.collection) ||
      (selected.action !== 'withdraw' &&
        (validateCmsRevisionContent(record.collection, content).length ||
          getPublicationProductConditionIssues(record.collection, content, hasPhysicalStoreBinding).length))
    )
      throw new InvalidPublication('Complete the highlighted fields before publishing.', 'incomplete_drafts');
    records.push({
      ...record,
      revisionId,
      title: String(content.title ?? content.label_name ?? current.item.slug),
      ...(selected.action === 'withdraw'
        ? {
            nativeVersion: current.item.version,
            draftRevisionId: current.item.draftRevisionId ?? null,
          }
        : {}),
    });
  }
  const intent = {
    id: selected.id,
    records,
    ...(selected.action ? { action: selected.action } : {}),
    ...(reviewedBaseline ? { baseline: reviewedBaseline } : {}),
  };
  const inserted = await deps.db
    .prepare(
      `INSERT INTO _blackbox_publications
      (id, environment, actor_email, requested_revision, requested_at, request_json, stage, ci_run_id)
      SELECT ?, ?, ?, ?, ?, ?, 'queued', 'runtime'
      WHERE NOT EXISTS (SELECT 1 FROM _blackbox_publications p
        WHERE p.environment = ? AND p.status = 'pending' AND ${runtimePublicationCiRunFilter} AND p.request_json IS NOT NULL
        AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_type(p.request_json, '$.records') = 'array'
          THEN json_extract(p.request_json, '$.records') ELSE json_array(json(p.request_json)) END) r
          JOIN json_each(?) selected ON json_extract(selected.value, '$.collection') = json_extract(r.value, '$.collection')
          AND json_extract(selected.value, '$.recordId') = json_extract(r.value, '$.recordId')))
      ON CONFLICT(id) DO NOTHING`,
    )
    .bind(
      selected.id,
      deps.environment,
      actorEmail,
      records[0].revisionId,
      Date.now(),
      JSON.stringify(intent),
      deps.environment,
      JSON.stringify(selected.records),
    )
    .run();
  if (!inserted.meta.changes && !(await readPublication(deps.db, deps.environment, selected.id)))
    throw new InvalidPublication(
      'These changes are already updating the website. Check status.',
      'entry_already_updating',
    );
  // Re-read the winning row, including when simultaneous callers used the same id.
  return acceptSelectedPublication(selected, actorEmail, deps);
}

async function baseline(deps: Dependencies) {
  const current = await readPublicationPointer(deps.bucket, deps.environment);
  if (current)
    return {
      ...current,
      snapshot: await readPublishedSnapshot(deps.bucket, deps.environment, current.pointer.snapshotSha256),
    };
  const prior = await deps.db
    .prepare(
      "SELECT id, snapshot_sha256 AS sha256, rowid AS generation FROM _blackbox_publications WHERE environment = ? AND status = 'live' ORDER BY rowid DESC LIMIT 1",
    )
    .bind(deps.environment)
    .first<{ id: string; sha256: string; generation: number }>();
  if (!prior) throw new InvalidPublication('Initialize published content before publishing.');
  return {
    pointer: { id: prior.id, snapshotSha256: prior.sha256, generation: prior.generation },
    etag: undefined,
    snapshot: await readPublishedSnapshot(deps.bucket, deps.environment, prior.sha256),
  };
}

export async function readNextRuntimePublication(db: D1Database, environment: PublicationEnvironment) {
  return db
    .prepare(
      `SELECT id, requested_revision AS revisionId, request_json AS requestJson, rowid AS generation, attempts, snapshot_sha256 AS snapshotSha256, code_sha AS codeSha
    FROM _blackbox_publications WHERE environment = ? AND status = 'pending' AND ${runtimePublicationCiRunFilter}
    ORDER BY rowid LIMIT 1`,
    )
    .bind(environment)
    .first<{
      id: string;
      revisionId: string;
      requestJson: string | null;
      generation: number;
      attempts: number;
      snapshotSha256: string | null;
      codeSha: string | null;
    }>();
}

type PublicationDrainAttempt = {
  job: NonNullable<Awaited<ReturnType<typeof readNextRuntimePublication>>>;
  heavy: boolean;
};

export async function processRuntimePublication(deps: Dependencies, attempt?: PublicationDrainAttempt) {
  const job = attempt?.job ?? (await readNextRuntimePublication(deps.db, deps.environment));
  if (!job) return false;
  const updateStage = (stage: string) =>
    deps.db
      .prepare(
        "UPDATE _blackbox_publications SET stage = ?, ci_run_id = 'runtime' WHERE id = ? AND environment = ? AND status = 'pending'",
      )
      .bind(stage, job.id, deps.environment)
      .run();
  try {
    const current = await baseline(deps);
    let pointer = current.pointer;
    let codeSha = job.codeSha;
    if (pointer.id !== job.id) {
      if (pointer.generation >= job.generation) throw new InvalidPublication('A newer publication is already active.');
      await updateStage('preparing');
      const retained = job.requestJson ? intentSchema.parse(JSON.parse(job.requestJson)) : undefined;
      const reviewedBaseline = retained && 'baseline' in retained ? retained.baseline : undefined;
      const withdrawing = retained?.action === 'withdraw';
      if (reviewedBaseline && reviewedBaseline !== current.pointer.snapshotSha256)
        throw new InvalidPublication('The website changed. Review the latest comparison before publishing.');
      const selections = [...(retained?.records ?? [])].sort(
        (a, b) => Number(b.collection === 'artists') - Number(a.collection === 'artists'),
      );
      if (attempt && (withdrawing || selections.length > 1)) attempt.heavy = true;
      let newMedia = 0;
      // Check the whole batch before any native transition. Public activation remains atomic.
      const preparedRevisions = new Map<string, string>();
      const preparedSlugs = new Map<string, string>();
      for (const intent of selections) {
        const record = successful(await deps.runtime.handleContentGet(intent.collection, intent.recordId));
        if (!record._rev) throw new InvalidPublication('The saved version is unavailable. Reload the entry.');
        preparedRevisions.set(intent.recordId, record._rev);
        if (record.item.slug) preparedSlugs.set(intent.recordId, record.item.slug);
        if (withdrawing) {
          if (record._rev === (intent.withdrawnRevision ?? intent.expectedRevision)) continue;
          // A native response can be lost before its receipt is journalled. Exactly one version
          // increment and an unchanged private draft prove that transition, never a later edit.
          if (
            !intent.withdrawnRevision &&
            intent.nativeVersion !== undefined &&
            record.item.version === intent.nativeVersion + 1 &&
            record.item.status === 'draft' &&
            !record.item.liveRevisionId &&
            record.item.draftRevisionId
          ) {
            const draft = successful(await deps.runtime.handleRevisionGet(record.item.draftRevisionId)).item;
            const selected = successful(await deps.runtime.handleRevisionGet(intent.revisionId)).item;
            if (
              intent.draftRevisionId
                ? record.item.draftRevisionId === intent.draftRevisionId
                : publicationValueKey(draft.data) === publicationValueKey(selected.data)
            )
              continue;
          }
          throw new InvalidPublication('A selected saved version changed. Review the batch before withdrawing.');
        }
        if (record.item.liveRevisionId !== intent.revisionId && record._rev !== intent.expectedRevision)
          throw new InvalidPublication('A selected saved version changed. Review the batch before publishing.');
      }
      let candidate = current.snapshot;
      const changedRecords: { collection: string; slug: string; withdrawnStoreItemSlugs?: string[] }[] = [];
      let publicationCatalog: Awaited<ReturnType<typeof readPublicationCatalog>> | undefined;
      for (const intent of selections.length ? selections : [{ revisionId: job.revisionId }]) {
        if (withdrawing && 'collection' in intent) {
          const before = candidate.records.find(
            (record) => record.collection === intent.collection && record.id === intent.recordId,
          );
          if (!before) throw new InvalidPublication('The selected entry is not on the website.');
          let record = successful(await deps.runtime.handleContentGet(intent.collection, intent.recordId));
          if (record._rev !== preparedRevisions.get(intent.recordId))
            throw new InvalidPublication('A selected draft changed. Review again before withdrawing.');
          if (!intent.withdrawnRevision) {
            if (!intent.checkoutPaused) {
              const lifecycle = await guardItemLifecycle(
                new Request(`http://localhost/_emdash/api/content/distro/${intent.recordId}/unpublish`, {
                  method: 'POST',
                  body: JSON.stringify({ _rev: record._rev }),
                }),
                deps.commerce,
                async () => Response.json({ data: { _rev: record._rev } }),
              );
              if (lifecycle) throw new InvalidPublication('Checkout could not be paused.');
              intent.checkoutPaused = true;
              await deps.db
                .prepare("UPDATE _blackbox_publications SET request_json = ? WHERE id = ? AND status = 'pending'")
                .bind(JSON.stringify(retained), job.id)
                .run();
            }
            if (record.item.status === 'published' || record.item.liveRevisionId) {
              record = successful(
                await deps.runtime.handleContentUnpublish(intent.collection, intent.recordId, { _rev: record._rev }),
              );
            }
            intent.withdrawnRevision = record._rev;
            await deps.db
              .prepare("UPDATE _blackbox_publications SET request_json = ? WHERE id = ? AND status = 'pending'")
              .bind(JSON.stringify(retained), job.id)
              .run();
          }
          if (record.item.status !== 'draft' || record.item.liveRevisionId)
            throw new InvalidPublication('The selected entry is still published.');
          const removed =
            candidate.storeItems?.filter((item) => item.sourceKind === 'distro' && item.sourceId === before.slug) ?? [];
          candidate = removePublishedDistro(candidate, intent.recordId);
          changedRecords.push({
            collection: before.collection,
            slug: before.slug,
            withdrawnStoreItemSlugs: [...new Set([before.slug, ...removed.map((item) => item.storeItemSlug)])],
          });
          continue;
        }
        const revision = successful(await deps.runtime.handleRevisionGet(intent.revisionId)).item;
        if (!isCmsCollection(revision.collection)) throw new InvalidPublication('Unsupported collection.');
        const { _slug: _validationSlug, ...publicationData } = await readRevisionContent(deps.runtime, revision);
        if (['releases', 'distro'].includes(revision.collection))
          publicationCatalog ??= await readPublicationCatalog(deps.commerce);
        const selectedSlug =
          revision.collection === 'releases'
            ? String(
                _validationSlug ??
                  preparedSlugs.get(revision.entryId) ??
                  successful(await deps.runtime.handleContentGet(revision.collection, revision.entryId)).item.slug,
              )
            : '';
        if (
          validateCmsRevisionContent(revision.collection, publicationData).length ||
          getPublicationProductConditionIssues(
            revision.collection,
            publicationData,
            publicationCatalog?.some((item) => item.sourceKind === 'release' && item.sourceId === selectedSlug),
          ).length
        )
          throw new InvalidPublication('Incomplete drafts cannot be published.');
        if ('collection' in intent) {
          const record = successful(await deps.runtime.handleContentGet(intent.collection, intent.recordId));
          if (record.item.liveRevisionId !== intent.revisionId) {
            if (intent.collection === 'distro')
              await storeClearedDistroGroup(deps.db, { revisionId: intent.revisionId });
            successful(
              await deps.runtime.handleContentPublish(intent.collection, intent.recordId, {
                _rev: intent.expectedRevision,
              }),
            );
          }
        }
        const recordState = successful(await deps.runtime.handleContentGet(revision.collection, revision.entryId));
        if (recordState.item.liveRevisionId !== revision.id || recordState.item.status !== 'published')
          throw new InvalidPublication('Selected revision is not published.');
        const { _slug, ...data } = await readRevisionContent(deps.runtime, revision);
        if (revision.collection === 'navigation')
          for (const key of ['show_in_header', 'show_in_footer'])
            if (data[key] === 0 || data[key] === 1) data[key] = data[key] === 1;
        const record: ContentSnapshot['records'][number] = {
          collection: revision.collection,
          id: revision.entryId,
          revisionId: revision.id,
          slug: String(_slug ?? recordState.item.slug),
          data: z.record(z.string(), z.json()).parse(data),
        };
        const addedMedia: ContentSnapshot['media'] = [];
        for (const id of contentMediaIds(data)) {
          if (candidate.media.some((item) => item.id === id)) continue;
          newMedia++;
          if (attempt && newMedia > 2) attempt.heavy = true;
          const media = await readPublicationMedia(deps.runtime, id);
          const object = await deps.bucket.get(media.storageKey);
          if (!object || object.size > 20 * 1024 * 1024 || object.size !== media.size) {
            await object?.body.cancel();
            throw new InvalidPublication('Selected image is unavailable.');
          }
          const bytes = new Uint8Array(await object.arrayBuffer());
          const dimensions = await validateImage(new File([bytes], media.filename, { type: media.mimeType }));
          const stored = await storeSnapshotMedia(deps.bucket, deps.environment, bytes);
          addedMedia.push({
            id,
            filename: media.filename,
            sha256: stored.sha256,
            size: stored.size,
            mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).parse(media.mimeType),
            width: dimensions.width!,
            height: dimensions.height!,
          });
        }
        let identities = candidate.storeItems;
        if (['releases', 'distro'].includes(record.collection)) {
          publicationCatalog ??= await readPublicationCatalog(deps.commerce);
          identities = projectPublicationStoreItems(identities, record, publicationCatalog);
        }
        candidate = replacePublishedRecord(candidate, record, addedMedia, identities);
        changedRecords.push({ collection: record.collection, slug: record.slug });
      }
      const json = JSON.stringify(candidate);
      const bytes = new TextEncoder().encode(json);
      const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (value) =>
        value.toString(16).padStart(2, '0'),
      ).join('');
      await deps.bucket.put(`snapshots/${deps.environment}/manifest/${sha256}`, bytes, {
        sha256,
        onlyIf: { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' },
      });
      pointer = { id: job.id, generation: job.generation, snapshotSha256: sha256 };
      await updateStage('verifying');
      const validationStartedAt = Date.now();
      const validation = await deps.renderer.fetch(
        new Request(new URL('/__publication/validate', deps.publicOrigin), {
          method: 'POST',
          body: JSON.stringify({ ...pointer, records: changedRecords }),
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(30000),
        }),
      );
      if (!validation.ok) {
        await validation.body?.cancel();
        throw new Error('Renderer unavailable.');
      }
      const validationBody: unknown = await validation.json();
      if (attempt && Date.now() - validationStartedAt >= 2000) attempt.heavy = true;
      const proof = z
        .object({ sha: z.string().regex(/^[a-f0-9]{40}$/), snapshotSha256: z.literal(sha256) })
        .parse(validationBody);
      codeSha = proof.sha;
      await deps.db
        .prepare(
          "UPDATE _blackbox_publications SET snapshot_sha256 = ?, code_sha = ?, before_snapshot_sha256 = ? WHERE id = ? AND environment = ? AND status = 'pending'",
        )
        .bind(sha256, codeSha, current.pointer.snapshotSha256, job.id, deps.environment)
        .run();
      // Keep media from already-open pages available after the first runtime cutover.
      await deps.bucket.put(
        `snapshots/${deps.environment}/accepted/${current.pointer.snapshotSha256}`,
        current.pointer.id,
        { onlyIf: { etagDoesNotMatch: '*' } },
      );
      // Recheck the reviewed versions after rendering, before exposing the candidate.
      for (const intent of selections) {
        const fresh = successful(await deps.runtime.handleContentGet(intent.collection, intent.recordId));
        if (withdrawing) {
          if (fresh._rev !== intent.withdrawnRevision || fresh.item.status !== 'draft' || fresh.item.liveRevisionId)
            throw new InvalidPublication('A selected draft changed. Review again before withdrawing.');
          continue;
        }
        if (
          fresh.item.liveRevisionId !== intent.revisionId ||
          (fresh.item.draftRevisionId && fresh.item.draftRevisionId !== intent.revisionId)
        )
          throw new InvalidPublication('A selected draft changed. Review again before publishing.');
      }
      if (!(await activatePublication(deps.bucket, deps.environment, pointer, current.etag))) {
        if (reviewedBaseline) throw new InvalidPublication('The website changed. Review again before publishing.');
        throw new Error('Publication activation must be retried.');
      }
    }
    await updateStage('confirming');
    await deps.bucket.put(`snapshots/${deps.environment}/accepted/${pointer.snapshotSha256}`, job.id, {
      onlyIf: { etagDoesNotMatch: '*' },
    });
    const invalidation = await deps.renderer.fetch(
      new Request(new URL(publicInvalidationPath, deps.publicOrigin), {
        method: 'POST',
        body: JSON.stringify(pointer),
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
      }),
    );
    if (!invalidation.ok) {
      await invalidation.body?.cancel();
      throw new Error('Publication cache invalidation unavailable.');
    }
    publicationPointerSchema
      .extend({
        id: z.literal(job.id),
        snapshotSha256: z.literal(pointer.snapshotSha256),
        generation: z.literal(pointer.generation),
      })
      .parse(await invalidation.json());
    const confirmation = new Request(new URL('/content-version.json', deps.publicOrigin), {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    // UAT's public origin is behind Access; only PRD confirms through anonymous public HTTP.
    const response = await (deps.environment === 'prd' ? fetch(confirmation) : deps.renderer.fetch(confirmation));
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Public confirmation unavailable.');
    }
    const live = z
      .object({
        sha: z.string().regex(/^[a-f0-9]{40}$/),
        content: z.object({ publicationId: z.literal(job.id), snapshotSha256: z.literal(pointer.snapshotSha256) }),
      })
      .parse(await response.json());
    const active = await readPublicationPointer(deps.bucket, deps.environment);
    if (
      active?.pointer.id !== job.id ||
      active.pointer.snapshotSha256 !== pointer.snapshotSha256 ||
      active.pointer.generation !== pointer.generation
    )
      throw new InvalidPublication('A newer publication is already active.');
    await deps.db
      .prepare(
        `UPDATE _blackbox_publications SET status = 'live', stage = 'live', completed_at = COALESCE(completed_at, ?), snapshot_sha256 = ?, code_sha = ?, ci_run_id = 'runtime', deployment_id = ?, failure_code = NULL WHERE id = ? AND environment = ? AND status = 'pending'`,
      )
      .bind(Date.now(), pointer.snapshotSha256, codeSha ?? live.sha, job.id, job.id, deps.environment)
      .run();
  } catch (error) {
    const current = await readPublicationPointer(deps.bucket, deps.environment).catch(() => undefined);
    const activated = current?.pointer.id === job.id;
    // Bound confirmation too: a bad public identity must not hold every later publication indefinitely.
    const failed =
      job.attempts >= 5 ||
      (current !== undefined && !activated && (error instanceof InvalidPublication || error instanceof z.ZodError));
    await deps.db
      .prepare(
        `UPDATE _blackbox_publications SET attempts = attempts + 1, status = ?, stage = ?, failure_code = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ? AND environment = ? AND status = 'pending'`,
      )
      .bind(
        failed ? 'failed' : 'pending',
        failed ? 'failed' : activated ? 'confirming' : 'retrying',
        failed && activated
          ? 'Content was accepted, but public confirmation could not finish. The accepted website has been kept. Review the current website before publishing again.'
          : error instanceof InvalidPublication
            ? error.message
            : 'Publication could not finish. Retry or ask an administrator to check service availability.',
        failed ? Date.now() : null,
        job.id,
        deps.environment,
      )
      .run();
    return failed ? true : Math.min(300000, 1000 * 2 ** Math.min(job.attempts + 1, 9));
  }
  return true;
}
