import { createRoute, z } from '@hono/zod-openapi';
import { catalogOperationSafeReasonSchema } from '../../../domain/commerce/repositories/spi';

const collection = z.enum(['releases', 'distro']);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const fields = z.record(z.string(), z.unknown());
const item = z.looseObject({
  id: z.string(),
  slug: z.string().nullable(),
  data: fields,
  liveRevisionId: z.string().nullable(),
  draftRevisionId: z.string().nullable(),
});
const read = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('ready'), value }),
    z.strictObject({ kind: z.literal('unavailable') }),
  ]);
const count = z.discriminatedUnion('total', [
  z.strictObject({ total: z.literal(true), count: z.int().nonnegative() }),
  z.strictObject({ total: z.literal(false), atLeast: z.int().nonnegative() }),
]);
const entryChanges = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('draft'), priceDraft: z.boolean() }),
  z.strictObject({ kind: z.literal('published'), changedFields: z.array(z.string()), priceDraft: z.boolean() }),
]);
const existingSchema = (name: string) =>
  z.looseObject({}).openapi({ allOf: [{ $ref: `#/components/schemas/${name}` }] });
const catalogLink = z.looseObject({
  variantId: z.string(),
  storeItemSlug: z.string(),
  itemType: z.string().nullable(),
  quantity: z.number().nullable(),
  onlineQuantity: z.number().nullable(),
  preorderOpen: z.boolean(),
  amountMinor: z.number().nullable(),
  currencyCode: z.string().nullable(),
  catalogAvailability: z.string(),
  freshUntil: z.string().nullable(),
});
const sellingDetail = read(existingSchema('CatalogSellingDetail'));
const workspaceItem = item.extend({
  collection: z.string(),
  artistTitle: z.string().nullable(),
  publicationState: z.enum(['draft', 'pending', 'published', 'changes']),
  acceptedRevisionId: z.string().nullable(),
  selling: catalogLink.nullable(),
  priceDraft: fields.nullable().optional(),
});
const catalogNumbers = z.strictObject({
  items: z.array(
    z.strictObject({
      catalogNumber: z.string(),
      releaseId: z.string(),
      slug: z.string(),
      title: z.string(),
      status: z.enum(['draft', 'published']),
    }),
  ),
  nextFreeNumber: z.string(),
});
const coverMedia = z.strictObject({
  id: z.string(),
  filename: z.string(),
  storageKey: z.string(),
  alt: z.string().nullable(),
  width: z.int().optional(),
  height: z.int().optional(),
});
const publicationSummary = z.strictObject({
  id: z.uuid(),
  status: z.enum(['pending', 'live', 'failed']),
  requestedAt: z.int().nonnegative(),
  completedAt: z.int().nonnegative().optional(),
  stage: z.string().optional(),
  failureReason: z.string().optional(),
});
const record = z.strictObject({
  record: z.looseObject({ item, _rev: z.string() }),
  workspace: workspaceItem.extend({
    collection,
    acceptedData: fields.nullable(),
  }),
  entryChanges: read(entryChanges),
  reviewCount: read(count),
  publicationSummary: read(publicationSummary.nullable()),
  artistTitle: read(z.string().nullable()),
  catalogNumbers: read(catalogNumbers.nullable()),
  coverMedia: read(coverMedia.nullable()),
  priceDraftsUnavailable: z.literal(true).optional(),
  commerce: z
    .strictObject({
      variantId: z.string(),
      stock: read(existingSchema('InternalStockDetail')),
      selling: sellingDetail,
      publication: read(existingSchema('CatalogItemPublishDetail')),
    })
    .nullable(),
});
const reviewChanges = z.strictObject({
  items: z.array(
    workspaceItem.extend({ acceptedData: fields.nullable().optional(), sellingDetail: sellingDetail.optional() }),
  ),
  nextCursor: z.string().optional(),
  priceDraftsUnavailable: z.literal(true).optional(),
});
const recordResponse = z.strictObject({ success: z.literal(true), data: record }).openapi('StaffRecordResponse');
const reviewResponse = z
  .strictObject({ success: z.literal(true), data: reviewChanges })
  .openapi('StaffReviewChangesResponse');
const todoEntry = z.strictObject({ entryId: z.string(), collection: z.string(), title: z.string() });
const todoCheck = z
  .discriminatedUnion('kind', [
    todoEntry.extend({ kind: z.literal('website'), status: z.enum(['pending', 'failed']), publicationId: z.uuid() }),
    todoEntry.extend({
      kind: z.literal('item'),
      collection,
      status: z.enum(['pending', 'failed', 'needs_review']),
      variantId: z.string(),
      operationId: z.uuid().optional(),
      reason: catalogOperationSafeReasonSchema.optional(),
    }),
  ])
  .openapi('StaffTodoCheck');
const recentlyDone = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('website_publication'),
      finishedAt: z.iso.datetime(),
      entryCount: z.int().positive(),
      action: z.enum(['publish', 'withdraw']),
    }),
    z.strictObject({
      kind: z.literal('check_resolved'),
      finishedAt: z.iso.datetime(),
      entry: todoEntry,
      outcome: z.enum(['published', 'verified', 'published_again', 'website_confirmed']),
    }),
    z.strictObject({
      kind: z.literal('orders_shipped'),
      finishedAt: z.iso.datetime(),
      orderCount: z.int().positive(),
      shippingEmail: z.enum(['delivered', 'partly_delivered', 'not_delivered']),
    }),
  ])
  .openapi('StaffRecentlyDoneItem');
const orderSummary = z.strictObject({
  toShip: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('empty') }),
    z.strictObject({ kind: z.literal('unconfirmed') }),
    z.strictObject({
      kind: z.literal('ready'),
      count,
      oldest: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('known'), paidAt: z.iso.datetime() }),
        z.strictObject({ kind: z.literal('unknown') }),
      ]),
    }),
  ]),
  waitingForStock: count,
  needsReview: count,
});
const todoResponse = z
  .strictObject({
    changes: read(z.strictObject({ count, firstEntries: z.array(todoEntry) })),
    orders: read(orderSummary),
    checks: read(z.strictObject({ kind: z.enum(['complete', 'partial']), entries: z.array(todoCheck) })),
    recentlyDone: read(z.array(recentlyDone)),
  })
  .openapi('StaffTodoResponse');

export const staffWorkspaceRoute = createRoute({
  method: 'get',
  path: '/_emdash/api/blackbox/workspace',
  operationId: 'readStaffWorkspace',
  tags: ['Staff workspace'],
  description: 'Read a record, a page of saved changes, or the To do overview.',
  request: {
    query: z.object({
      view: z.enum(['record', 'changes', 'todo']),
      collection: z.string().optional().describe('Required for a record read. Use releases or distro.'),
      id: id.optional().describe('Required for a record read.'),
      scope: z.enum(['all', 'website', 'catalog']).optional(),
      q: z.string().max(200).optional(),
      cursor: z.string().max(2048).optional(),
      limit: z.int().min(1).max(50).optional().describe('Review changes returns at most 25 rows.'),
    }),
  },
  responses: {
    200: {
      description: 'Record detail, a page of Review changes, or the To do overview.',
      content: { 'application/json': { schema: z.union([recordResponse, reviewResponse, todoResponse]) } },
    },
    400: { description: 'Invalid record selection.' },
    403: { description: 'Staff access required.' },
    404: { description: 'Record unavailable.' },
    503: { description: 'Workspace unavailable.' },
  },
});
