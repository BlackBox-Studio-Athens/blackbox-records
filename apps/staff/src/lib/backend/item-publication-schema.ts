import { z } from 'zod';

const publicationTime = z.int().nonnegative();
const link = z.strictObject({
  href: z.string().min(1),
  rel: z.string().regex(/^[a-z][a-z0-9.-]*$/),
  type: z.string().min(1).optional(),
});
const actionParameter = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const publicationDetail = z.strictObject({
  expectedRevision: z.int().positive(),
  cmsRevision: z.string(),
  requiresLiveConfirmation: z.boolean(),
  title: z.string(),
  collection: z.enum(['releases', 'distro']),
  cmsSourceId: z.string(),
  availability: z.enum(['published', 'withheld', 'retired']),
  pending: z
    .strictObject({
      operationId: z.uuid(),
      expectedRevision: z.int().positive(),
      cmsRevision: z.string().min(1).max(512),
      confirmLivePublication: z.boolean(),
      retryPublication: z.boolean(),
      // Exact, so a retained replacement resends as the generated publish command without an undefined field.
      supersede: z.strictObject({ operationId: z.uuid() }).exactOptional(),
    })
    .nullable(),
  operationStatus: z.enum(['pending', 'completed', 'needs_review']).nullable().optional(),
  links: z.array(link).min(1).optional(),
  actions: z
    .array(
      link.extend({
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
        operationRef: z.string().min(1),
        parameters: z
          .strictObject({
            body: z.record(z.string(), z.unknown()).optional(),
            path: z.record(z.string(), actionParameter).optional(),
            query: z.record(z.string(), actionParameter).optional(),
          })
          .optional(),
      }),
    )
    .min(1)
    .optional(),
});
const publicationDetailSchema = z.discriminatedUnion('publicationStatus', [
  publicationDetail.extend({ publicationStatus: z.null(), startedAt: publicationTime.nullable() }),
  publicationDetail.extend({ publicationStatus: z.enum(['pending', 'live']), startedAt: publicationTime }),
  publicationDetail.extend({
    publicationStatus: z.literal('failed'),
    startedAt: publicationTime,
    failedAt: publicationTime.nullable(),
  }),
]);

export function parsePublicationDetail(body: unknown) {
  const result = publicationDetailSchema.safeParse(body);
  if (!result.success) throw new Error('We could not read the publication status. Try again.');
  return result.data;
}
