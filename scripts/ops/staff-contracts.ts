import { z } from 'zod';
import { cmsIdPattern, variantIdPattern } from './arguments';

export const cmsIdSchema = z.string().regex(cmsIdPattern);
export const variantIdSchema = z.string().max(256).regex(variantIdPattern);
export const revisionToken = z.string().min(1).max(256);
export const quantity = z.int().nonnegative();

const link = z.strictObject({
  href: z.string().min(1),
  rel: z.string().regex(/^[a-z][a-z0-9.-]*$/),
  type: z.string().min(1).optional(),
});
const actionValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const hypermedia = {
  links: z.array(link).min(1).optional(),
  actions: z
    .array(
      link.extend({
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
        operationRef: z.string().min(1),
        parameters: z
          .strictObject({
            body: z.record(z.string(), z.json()).optional(),
            path: z.record(z.string(), actionValue).optional(),
            query: z.record(z.string(), actionValue).optional(),
          })
          .optional(),
      }),
    )
    .min(1)
    .optional(),
};

const variantSummary = z.strictObject({
  variantId: variantIdSchema,
  displayName: z.string().optional(),
  itemType: z.string().nullish(),
  sourceId: z.string(),
  sourceKind: z.enum(['release', 'distro']),
  storeItemSlug: z.string(),
  quantity: quantity.nullish(),
  onlineQuantity: quantity.nullish(),
  ...hypermedia,
});
export const inventoryPageSchema = z.strictObject({
  items: z
    .array(
      variantSummary.extend({
        cmsSourceId: cmsIdSchema.nullable(),
        websiteListing: z.enum(['listed', 'not_listed', 'unknown']),
        availabilityState: z.enum(['stocked', 'coming_soon', 'repressing', 'sold_out', 'unavailable']),
      }),
    )
    .max(25),
  nextCursor: z.string().optional(),
  before: z.iso.datetime(),
  ...hypermedia,
});

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const shipEstimate = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('month'), month, part: z.enum(['early', 'mid', 'late']).nullable() }),
  z.strictObject({ kind: z.literal('date'), date: z.iso.date() }),
]);
const stock = z.strictObject({
  revision: quantity.nullable(),
  onlineQuantity: quantity,
  quantity,
  zeroStockState: z.enum(['coming_soon', 'repressing', 'sold_out']),
  expectedMonth: z.string().nullable(),
  showLowStock: z.boolean(),
  preorder: z.strictObject({ shipEstimate, startedAt: z.iso.datetime(), open: z.boolean() }).nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export const stockDetailSchema = variantSummary.extend({
  availableOnlineQuantity: quantity.optional(),
  heldQuantity: quantity.optional(),
  owedQuantity: quantity,
  availabilityAlertCount: quantity,
  stock,
});
const historyEntry = z.strictObject({
  id: z.string(),
  variantId: variantIdSchema,
  // Staff entries carry an operator email; paid checkouts carry a system actor such as `stripe-webhook`.
  actorEmail: z
    .string()
    .min(1)
    .max(320)
    .regex(/^[^\p{Cc}\p{Bidi_Control}\s]+$/u),
  recordedAt: z.iso.datetime(),
  notes: z.string().nullable(),
});
export const stockHistorySchema = z.strictObject({
  variantId: variantIdSchema,
  entries: z
    .array(
      z.discriminatedUnion('type', [
        historyEntry.extend({ type: z.literal('change'), quantityDelta: z.int(), reason: z.string() }),
        historyEntry.extend({
          type: z.literal('count'),
          countedQuantity: quantity,
          onlineQuantity: quantity,
          owedQuantity: quantity.nullable(),
        }),
      ]),
    )
    .max(25),
  ...hypermedia,
});

const catalogRevision = z.int().positive();
const euroAmount = z.int().min(1).max(99_999_999);
const price = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('fixed'), currencyCode: z.literal('EUR'), amountMinor: euroAmount }),
    z.strictObject({
      kind: z.literal('pay_what_you_want'),
      currencyCode: z.literal('EUR'),
      minimumAmountMinor: euroAmount,
      presetAmountMinor: euroAmount,
      maximumAmountMinor: euroAmount,
    }),
  ])
  .refine(
    (value) =>
      value.kind === 'fixed' ||
      (value.minimumAmountMinor <= value.presetAmountMinor && value.presetAmountMinor <= value.maximumAmountMinor),
  );
export const priceDetailSchema = z.strictObject({
  variantId: variantIdSchema,
  expectedRevision: catalogRevision,
  requiresLiveConfirmation: z.boolean(),
  price,
  ...hypermedia,
});
const priceInitialize = z.strictObject({
  operationId: z.uuid(),
  expectedRevision: quantity,
  cmsRevision: z.string().min(1).max(512),
  itemType: z.string().min(1),
  confirmLiveSetup: z.boolean(),
  price,
});
export const sellingSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('ready'), detail: priceDetailSchema, ...hypermedia }),
  z.strictObject({
    state: z.literal('setup_required'),
    variantId: variantIdSchema,
    expectedRevision: quantity,
    cmsRevision: z.string(),
    cmsSourceId: cmsIdSchema,
    itemType: z.string().nullable(),
    priceKind: z.enum(['fixed', 'pay_what_you_want']),
    requiresLiveConfirmation: z.boolean(),
    ...hypermedia,
  }),
  z.strictObject({
    state: z.literal('blocked'),
    reason: z.string(),
    action: z.enum(['details', 'resume', 'administrator', 'price_change', 'publication']),
    operationId: z.uuid().optional(),
    pending: priceInitialize.nullable(),
    ...hypermedia,
  }),
]);

const journalStatus = z.enum(['pending', 'completed', 'needs_review']);
const websiteStatus = z.enum(['pending', 'live', 'failed']);
const cmsRevision = z.string().min(1).max(512);
const publicationDetail = z.strictObject({
  expectedRevision: catalogRevision,
  cmsRevision,
  requiresLiveConfirmation: z.boolean(),
  title: z.string(),
  collection: z.enum(['releases', 'distro']),
  cmsSourceId: cmsIdSchema,
  availability: z.enum(['published', 'withheld', 'retired']),
  pending: z
    .strictObject({
      operationId: z.uuid(),
      expectedRevision: catalogRevision,
      cmsRevision,
      confirmLivePublication: z.boolean(),
      retryPublication: z.boolean(),
      supersede: z.strictObject({ operationId: z.uuid() }).optional(),
    })
    .nullable(),
  operationStatus: journalStatus.nullish(),
  ...hypermedia,
});
export const itemPublicationSchema = z.discriminatedUnion('publicationStatus', [
  publicationDetail.extend({ publicationStatus: z.null(), startedAt: quantity.nullable() }),
  publicationDetail.extend({ publicationStatus: z.enum(['pending', 'live']), startedAt: quantity }),
  publicationDetail.extend({
    publicationStatus: z.literal('failed'),
    startedAt: quantity,
    failedAt: quantity.nullable(),
  }),
]);
export const priceResultSchema = z.strictObject({
  operationId: z.uuid(),
  variantId: variantIdSchema,
  status: journalStatus,
  ...hypermedia,
});
export const itemPublicationResultSchema = priceResultSchema.extend({
  publicationId: z.uuid().optional(),
  publicationStatus: websiteStatus.optional(),
});
export type ItemPublication = z.output<typeof itemPublicationSchema>;
