import { setTimeout as delay } from 'node:timers/promises';
import { publicationRecordSchema, publicationReviewSchema, type PublicationRecord } from '@blackbox/content-model';
import { z } from 'zod';
import type { StaffClient } from './access';
import { OpsError } from './arguments';
import { readResult } from './staff-operations';

const blackboxPath = '/_emdash/api/blackbox';
const fields = z.record(z.string(), z.json());
const reviewSchema = z.strictObject({
  baseline: publicationReviewSchema.shape.baseline.unwrap(),
  environment: z.enum(['local', 'uat', 'prd']).optional(),
  publicUrl: z.url().optional(),
  entries: z
    .array(
      publicationRecordSchema.extend({
        action: z.literal('publish').optional(),
        title: z.string().optional(),
        slug: z.string().optional(),
        before: fields.nullable(),
        after: fields,
        issues: z.array(z.string()),
      }),
    )
    .length(1),
  dependencies: z.array(
    z.strictObject({
      collection: z.string(),
      recordId: z.string(),
      title: z.string(),
      requiredBy: z.string(),
      available: z.boolean(),
    }),
  ),
  destinations: z
    .array(
      z.strictObject({
        collection: z.string(),
        recordId: z.string(),
        title: z.string(),
        slug: z.string(),
      }),
    )
    .optional(),
  media: z
    .record(
      z.string(),
      z.strictObject({
        src: z.string(),
        width: z.number(),
        height: z.number(),
        format: z.string(),
      }),
    )
    .optional(),
  referenceTitles: z.record(z.string(), z.string()).optional(),
  baselineReferenceTitles: z.record(z.string(), z.string()).optional(),
});

export async function reviewSavedContent(client: StaffClient, record: PublicationRecord, label: string) {
  const review = readResult(
    reviewSchema,
    await client.request(`${blackboxPath}/publication-review`, { body: { records: [record] } }),
    `${label} publication review`,
  );
  const entry = review.entries[0]!;
  if (
    entry.collection !== record.collection ||
    entry.recordId !== record.recordId ||
    entry.expectedRevision !== record.expectedRevision
  ) {
    throw new OpsError(`Publication review returned a different ${label} or revision.`);
  }
  if (entry.issues.length || review.dependencies.length) {
    throw new OpsError(
      `${label} ${record.recordId} has publication issues or required dependencies. Review it in Staff.`,
    );
  }
  return { entry, baseline: review.baseline };
}

export async function publishSavedContent(
  client: StaffClient,
  record: PublicationRecord,
  baseline: string,
  operationId: string,
  label: string,
  report: (message: string) => void,
) {
  const publication = z.strictObject({
    id: z.literal(operationId),
    status: z.enum(['pending', 'live', 'failed']),
    requestedAt: z.int().nonnegative().optional(),
    completedAt: z.int().nonnegative().nullish(),
    action: z.literal('publish').optional(),
    failureReason: z.string().nullish(),
    stage: z.string().optional(),
    actorEmail: z.email().optional(),
    environment: z.enum(['local', 'uat', 'prd']).optional(),
    entries: z
      .array(
        z.strictObject({
          collection: z.string(),
          recordId: z.string(),
          title: z.string(),
          editorAvailable: z.boolean().optional(),
        }),
      )
      .optional(),
  });
  report(`${label} publication operationId ${operationId}.`);
  let result = readResult(
    publication,
    await client.request(`${blackboxPath}/content-publications`, {
      body: { id: operationId, baseline, records: [record] },
    }),
    `${label} publication`,
  );
  const deadline = Date.now() + 60_000;
  while (result.status === 'pending' && Date.now() < deadline) {
    await delay(2_000);
    result = readResult(
      publication,
      await client.request(`${blackboxPath}/publications/${operationId}`),
      `${label} publication status`,
    );
  }
  report(`${label} publication operationId ${operationId} status ${result.status}.`);
  return result.status === 'live';
}
