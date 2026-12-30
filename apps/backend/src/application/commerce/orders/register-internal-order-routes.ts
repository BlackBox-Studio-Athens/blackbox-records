import { createRoute, z } from '@hono/zod-openapi';
import { resolveTaxCollectionMode } from '../../../domain/commerce';

import {
  readPaidCheckoutFulfillment,
  type CurrentPaidCheckoutOrder,
  type OrderStatus,
} from '../../../domain/commerce/repositories/spi';
import type { AppOpenApi } from '../../../platform/env';
import {
  addLinkHeader,
  apiLink,
  jsonError,
  jsonNoStore,
  linkResponseHeaders,
  operatorAccessErrorResponses,
  problemContent,
} from '../../../platform/interfaces/http/responses';
import { createInternalOrderServices, type InternalOrderRead } from './internal-order-services';

const preorderShipEstimateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('month'), month: z.string(), part: z.enum(['early', 'mid', 'late']).nullable() }),
  z.object({ kind: z.literal('date'), date: z.string() }),
]);

const orderStatusSchema = z
  .enum(['pending_payment', 'paid', 'not_paid', 'needs_review'])
  .openapi('InternalOrderStatus');

const orderListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    status: orderStatusSchema.optional(),
  })
  .openapi('InternalOrderListQuery');

const checkoutSessionParamsSchema = z
  .object({
    checkoutSessionId: z.string().min(1),
  })
  .openapi('InternalCheckoutSessionParams');

const paidOrderDeliverySchema = z.object({
  attemptCount: z.number().int().min(0).max(5),
  createdAt: z.string().datetime(),
  deliveredAt: z.string().datetime().nullable(),
  kind: z.enum([
    'shopper_confirmation',
    'ops_fulfillment',
    'newsletter_registration',
    'shopper_shipping',
    'shopper_shipping_correction',
  ]),
  needsReviewAt: z.string().datetime().nullable(),
  nextAttemptAt: z.string().datetime().nullable(),
  safeReason: z.string().nullable(),
  status: z.enum(['pending', 'delivered', 'needs_review']),
  updatedAt: z.string().datetime(),
});

const paidOrderFulfillmentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unavailable') }),
  z.object({
    kind: z.literal('incomplete'),
    reason: z.literal('incomplete_paid_fulfillment'),
  }),
  z.object({
    amountTotalMinor: z.number().int().positive(),
    merchandiseGrossMinor: z.number().int().positive().nullable(),
    deliveryGrossMinor: z.number().int().positive().nullable(),
    deliveryVatMinor: z.number().int().nonnegative().nullable(),
    totalVatMinor: z.number().int().nonnegative().nullable(),
    currencyCode: z.literal('EUR'),
    kind: z.literal('current'),
    lines: z.array(
      z.object({
        preorder: z
          .object({
            startedAt: z.string().datetime(),
            shipEstimate: preorderShipEstimateSchema.nullable(),
          })
          .nullable(),
        displayName: z.string().min(1),
        lineAmountMinor: z.number().int().positive(),
        lineVatMinor: z.number().int().nonnegative().nullable(),
        taxRatePercent: z.number().positive().nullable(),
        optionLabel: z.string().nullable(),
        quantity: z.number().int().positive(),
        storeItemSlug: z.string().min(1),
        unitAmountMinor: z.number().int().positive(),
        variantId: z.string().min(1),
      }),
    ),
    newsletterConsent: z.discriminatedUnion('optedIn', [
      z.object({ optedIn: z.literal(false) }),
      z.object({
        consentedAt: z.string().datetime(),
        copyVersion: z.string().min(1),
        optedIn: z.literal(true),
      }),
    ]),
    paidAt: z.string().datetime(),
    recipientName: z.string().min(1),
    shippingLocker: z
      .object({
        lockerId: z.string(),
        name: z.string(),
        addressLine: z.string().nullable(),
        postalCode: z.string().nullable(),
        countryCode: z.literal('GR'),
      })
      .nullable(),
    shippingAddress: z.object({
      city: z.string().min(1),
      country: z.literal('GR'),
      line1: z.string().min(1),
      line2: z.string().nullable(),
      postalCode: z.string().min(1),
      state: z.string().nullable(),
    }),
    shopperContact: z.object({
      email: z.string().email(),
      phone: z.string().nullable(),
    }),
  }),
]);

const checkoutOrderSchema = z
  .object({
    orderReference: z.string().optional(),
    awaitingStock: z.boolean(),
    checkoutExpiresAt: z.string().datetime(),
    checkoutSessionId: z.string().nullable(),
    createdAt: z.string().datetime(),
    deliveries: z.array(paidOrderDeliverySchema),
    dispatch: z.object({
      lockerUsed: z.object({ lockerId: z.string(), name: z.string() }).nullable(),
      parcelNumbers: z.array(z.string()),
      shippingEmailSuppressed: z.boolean(),
      shippedAt: z.string().datetime().nullable(),
      updatedAt: z.string().datetime().nullable(),
      updatedBy: z.string().nullable(),
    }),
    fulfillment: paidOrderFulfillmentSchema,
    monetaryPolicyReference: z.string().nullable(),
    taxCollectionMode: z.enum(['STRIPE_AUTOMATIC_TAX', 'NO_TAX_COLLECTED']).nullable().optional(),
    acceptedDeliveryAmountMinor: z.number().int().positive().nullable(),
    acceptedParcelTier: z.enum(['small', 'medium', 'manual']).nullable(),
    needsReviewReason: z.string().nullable(),
    needsReviewAt: z.string().datetime().nullable(),
    notPaidAt: z.string().datetime().nullable(),
    paidAt: z.string().datetime().nullable(),
    shippingLocker: z
      .object({
        address_line: z.string().nullable(),
        country_code: z.literal('GR'),
        locker_id: z.string(),
        locker_name_or_label: z.string(),
        postal_code: z.string().nullable(),
      })
      .nullable(),
    status: orderStatusSchema,
    statusUpdatedAt: z.string().datetime(),
    storeItemSlug: z.string(),
    stripePaymentIntentId: z.string().nullable(),
    updatedAt: z.string().datetime(),
    variantId: z.string(),
  })
  .openapi('InternalCheckoutOrder');

const listOrdersRoute = createRoute({
  method: 'get',
  path: '/api/internal/orders',
  operationId: 'listInternalOrders',
  request: {
    query: orderListQuerySchema,
  },
  responses: {
    200: {
      headers: linkResponseHeaders,
      content: {
        'application/json': {
          schema: z.array(checkoutOrderSchema),
        },
      },
      description: 'Recent checkout orders for protected operator reconciliation.',
    },
    ...operatorAccessErrorResponses,
  },
  tags: ['Internal Orders'],
});

const getOrderByCheckoutSessionRoute = createRoute({
  method: 'get',
  path: '/api/internal/orders/checkout-sessions/{checkoutSessionId}',
  operationId: 'getInternalOrderByCheckoutSession',
  request: {
    params: checkoutSessionParamsSchema,
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: checkoutOrderSchema,
        },
      },
      description: 'Checkout order state for one checkout session.',
    },
    ...operatorAccessErrorResponses,
    404: {
      content: problemContent,
      description: 'Checkout order not found.',
    },
  },
  tags: ['Internal Orders'],
});

const searchOrdersRoute = createRoute({
  method: 'get',
  path: '/api/internal/orders/search',
  operationId: 'searchInternalOrders',
  request: {
    query: orderListQuerySchema.extend({
      q: z.string().trim().max(200).optional(),
      notification: z.enum(['pending', 'needs_review']).optional(),
      awaitingStock: z.literal('true').optional(),
      dispatch: z.literal('not_shipped').optional(),
      cursor: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z~[A-Za-z0-9_-]{1,128}$/)
        .optional(),
    }),
  },
  responses: {
    400: {
      content: problemContent,
      description: 'Invalid search cursor.',
    },
    200: {
      content: {
        'application/json': {
          schema: z.object({ items: z.array(checkoutOrderSchema), nextCursor: z.string().nullable() }),
        },
      },
      description: 'Search all protected orders with stable pagination.',
    },
    ...operatorAccessErrorResponses,
  },
  tags: ['Internal Orders'],
});

const carrierFacts = {
  lockerUsed: z
    .object({ lockerId: z.string().trim().min(1).max(32), name: z.string().trim().min(1).max(200) })
    .strict()
    .optional(),
  parcelNumbers: z
    .array(z.string().regex(/^\d{10}$/))
    .max(5)
    .refine((numbers) => new Set(numbers).size === numbers.length)
    .optional(),
};
const shippingEmailFacts = {
  ...carrierFacts,
  lockerChangeReason: z.enum(['locker_full', 'other']).optional(),
  note: z.string().trim().max(500).optional(),
};
const sameOriginHeaders = z.object({
  origin: z.string().optional(),
  'x-blackbox-request': z.string().optional(),
});
const sameOriginDescription =
  'Requires verified operator Access, an Origin matching this API origin, and X-Blackbox-Request: 1.';

const previewShippingEmailRoute = createRoute({
  method: 'post',
  path: '/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-email/preview',
  operationId: 'previewInternalOrderShippingEmail',
  description: `Renders the message without saving or sending it. ${sameOriginDescription}`,
  request: {
    params: checkoutSessionParamsSchema,
    headers: sameOriginHeaders,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z
            .object({ correction: z.boolean(), ...shippingEmailFacts })
            .strict()
            .openapi('InternalShippingEmailPreviewRequest'),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z
            .object({ recipient: z.string(), subject: z.string(), html: z.string() })
            .openapi('InternalShippingEmailPreview'),
        },
      },
      description: 'The exact message the shopper would get.',
    },
    ...operatorAccessErrorResponses,
    403: { content: problemContent, description: 'Same-origin operator request required.' },
    404: { content: problemContent, description: 'Checkout order not found.' },
    409: { content: problemContent, description: 'The order has no shipping email to prepare or correct.' },
  },
  tags: ['Internal Orders'],
});

const listShippingEmailsRoute = createRoute({
  method: 'get',
  path: '/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-emails',
  operationId: 'listInternalOrderShippingEmails',
  request: { params: checkoutSessionParamsSchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.array(
            z
              .object({
                id: z.string(),
                kind: z.enum(['shopper_shipping', 'shopper_shipping_correction']),
                recipient: z.string(),
                subject: z.string(),
                html: z.string(),
                createdAt: z.string().datetime(),
                createdBy: z.string(),
                sentAt: z.string().datetime().nullable(),
                status: z.enum(['sent', 'pending', 'needs_review']),
              })
              .openapi('InternalShippingEmail'),
          ),
        },
      },
      description: 'Saved copies of the shipping email and its corrections, oldest first.',
    },
    ...operatorAccessErrorResponses,
    404: { content: problemContent, description: 'Checkout order not found.' },
  },
  tags: ['Internal Orders'],
});

const correctShippingRoute = createRoute({
  method: 'post',
  path: '/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-email/corrections',
  operationId: 'correctInternalOrderShipping',
  description: `Saves corrected carrier facts and emails the shopper once. ${sameOriginDescription}`,
  request: {
    params: checkoutSessionParamsSchema,
    headers: sameOriginHeaders,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z
            .object({ expectedUpdatedAt: z.string().datetime(), ...shippingEmailFacts })
            .strict()
            .openapi('InternalShippingCorrection'),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: checkoutOrderSchema } },
      description: 'The order with its corrected dispatch record.',
    },
    ...operatorAccessErrorResponses,
    400: { content: problemContent, description: 'The correction changes nothing.' },
    403: { content: problemContent, description: 'Same-origin operator request required.' },
    404: { content: problemContent, description: 'Checkout order not found.' },
    409: {
      content: problemContent,
      description: 'No sent shipping email to correct, or the dispatch record changed.',
    },
  },
  tags: ['Internal Orders'],
});

const setOrderDispatchRoute = createRoute({
  method: 'put',
  path: '/api/internal/orders/checkout-sessions/{checkoutSessionId}/dispatch',
  operationId: 'setInternalOrderDispatch',
  description: sameOriginDescription,
  request: {
    params: checkoutSessionParamsSchema,
    headers: sameOriginHeaders,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z
            .object({
              shipped: z.boolean(),
              expectedShipped: z.boolean(),
              sendShippingEmail: z.boolean().default(true),
              ...shippingEmailFacts,
            })
            .refine((body) => body.shipped !== body.expectedShipped, 'Dispatch must change.')
            .openapi('InternalOrderDispatchChange'),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: checkoutOrderSchema } },
      description: 'The order with its recorded dispatch mark.',
    },
    ...operatorAccessErrorResponses,
    403: { content: problemContent, description: 'Same-origin operator request required.' },
    404: { content: problemContent, description: 'Checkout order not found.' },
    409: {
      content: problemContent,
      description: 'The order is not a complete paid order, or another operator changed its dispatch mark.',
    },
  },
  tags: ['Internal Orders'],
});

export function registerInternalOrderRoutes(app: AppOpenApi): void {
  app.openapi(setOrderDispatchRoute, async (context) => {
    if (!isSameOriginRequest(context.req))
      return jsonError(context, { code: 'forbidden', message: 'Same-origin operator request required.', status: 403 });
    const services = createInternalOrderServices(context.env);
    try {
      const result = await services.setDispatch(context.req.valid('param').checkoutSessionId, {
        ...context.req.valid('json'),
        operatorEmail: context.get('operatorIdentity').email,
        at: new Date(),
      });
      if (result.kind === 'updated') return jsonNoStore(context.json(toCheckoutOrderResponse(result.read), 200));
      if (result.kind === 'not_found')
        return jsonError(context, { code: 'not_found', message: 'Checkout order not found.', status: 404 });
      return jsonError(context, {
        code: result.kind === 'conflict' ? 'dispatch_conflict' : 'dispatch_not_ready',
        message:
          result.kind === 'conflict'
            ? 'Another operator changed this order. Refresh and check again.'
            : 'Only paid orders with complete shipping details can be marked shipped.',
        status: 409,
      });
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(previewShippingEmailRoute, async (context) => {
    if (!isSameOriginRequest(context.req))
      return jsonError(context, { code: 'forbidden', message: 'Same-origin operator request required.', status: 403 });
    const services = createInternalOrderServices(context.env);
    try {
      const result = await services.previewShippingEmail(
        context.req.valid('param').checkoutSessionId,
        context.req.valid('json'),
      );
      if (result.kind === 'ready') {
        const { recipient, subject, html } = result.email;
        return jsonNoStore(context.json({ recipient, subject, html }, 200));
      }
      if (result.kind === 'not_found')
        return jsonError(context, { code: 'not_found', message: 'Checkout order not found.', status: 404 });
      return jsonError(context, {
        code: 'dispatch_not_ready',
        message: 'This order has no shipping email to prepare or correct.',
        status: 409,
      });
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(listShippingEmailsRoute, async (context) => {
    const services = createInternalOrderServices(context.env);
    try {
      const emails = await services.listShippingEmails(context.req.valid('param').checkoutSessionId);
      if (!emails) return jsonError(context, { code: 'not_found', message: 'Checkout order not found.', status: 404 });
      return jsonNoStore(
        context.json(
          emails.map(({ text: _text, ...email }) => email),
          200,
        ),
      );
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(correctShippingRoute, async (context) => {
    if (!isSameOriginRequest(context.req))
      return jsonError(context, { code: 'forbidden', message: 'Same-origin operator request required.', status: 403 });
    const services = createInternalOrderServices(context.env);
    try {
      const result = await services.correctShipping(context.req.valid('param').checkoutSessionId, {
        ...context.req.valid('json'),
        operatorEmail: context.get('operatorIdentity').email,
        at: new Date(),
      });
      switch (result.kind) {
        case 'updated':
          return jsonNoStore(context.json(toCheckoutOrderResponse(result.read), 200));
        case 'not_found':
          return jsonError(context, { code: 'not_found', message: 'Checkout order not found.', status: 404 });
        case 'unchanged':
          return jsonError(context, {
            code: 'invalid_request',
            message: 'Change the locker or parcel number, or add a note.',
            status: 400,
          });
        case 'conflict':
          return jsonError(context, {
            code: 'dispatch_conflict',
            message: 'Another operator changed this order. Refresh and check again.',
            status: 409,
          });
        case 'not_ready':
          return jsonError(context, {
            code: 'dispatch_not_ready',
            message: 'This order has no sent shipping email to correct.',
            status: 409,
          });
      }
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(searchOrdersRoute, async (context) => {
    const services = createInternalOrderServices(context.env);
    try {
      const query = context.req.valid('query');
      const limit = Math.min(query.limit ?? 25, 50);
      const [createdAt, id] = query.cursor?.split('~') ?? [];
      if (createdAt && !Number.isFinite(Date.parse(createdAt)))
        return jsonError(context, { code: 'invalid_request', message: 'Invalid cursor.', status: 400 });
      const results = await services.readRecentCheckoutOrders({
        limit: limit + 1,
        status: query.status ?? null,
        ...(query.q ? { q: query.q } : {}),
        ...(query.notification ? { notification: query.notification } : {}),
        ...(query.awaitingStock ? { awaitingStock: true } : {}),
        ...(query.dispatch ? { notShipped: true } : {}),
        ...(createdAt && id ? { cursor: { createdAt: new Date(createdAt), id } } : {}),
      });
      const page = results.slice(0, limit);
      const last = page.at(-1)?.order;
      return jsonNoStore(
        context.json(
          {
            items: page.map(toCheckoutOrderResponse),
            nextCursor: results.length > limit && last ? `${last.createdAt.toISOString()}~${last.id}` : null,
          },
          200,
        ),
      );
    } finally {
      await services.disconnect();
    }
  });
  app.openapi(listOrdersRoute, async (context) => {
    const services = createInternalOrderServices(context.env);

    try {
      const query = context.req.valid('query');
      const orders = await services.readRecentCheckoutOrders({
        limit: query.limit ?? 20,
        status: (query.status as OrderStatus | undefined) ?? null,
      });

      const response = jsonNoStore(context.json(orders.map(toCheckoutOrderResponse), 200));
      return addLinkHeader(response, [
        apiLink({ href: '/api/internal/orders', rel: 'self' }),
        apiLink({ href: '/api/internal/openapi.json', rel: 'service-desc' }),
      ]);
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(getOrderByCheckoutSessionRoute, async (context) => {
    const services = createInternalOrderServices(context.env);

    try {
      const { checkoutSessionId } = context.req.valid('param');
      const order = await services.readCheckoutOrder(checkoutSessionId);

      if (!order) {
        return jsonError(context, {
          code: 'not_found',
          message: 'Checkout order not found.',
          status: 404,
        });
      }

      return jsonNoStore(context.json(toCheckoutOrderResponse(order), 200));
    } finally {
      await services.disconnect();
    }
  });
}

function isSameOriginRequest(request: { url: string; header(name: string): string | undefined }): boolean {
  return request.header('origin') === new URL(request.url).origin && request.header('x-blackbox-request') === '1';
}

function toCheckoutOrderResponse(read: InternalOrderRead) {
  const { deliveries, order } = read;

  return {
    awaitingStock: read.awaitingStock,
    orderReference: order.id,
    checkoutExpiresAt: order.checkoutExpiresAt.toISOString(),
    checkoutSessionId: order.checkoutSessionId,
    createdAt: order.createdAt.toISOString(),
    deliveries: deliveries.map((delivery) => ({
      attemptCount: delivery.attemptCount,
      createdAt: delivery.createdAt.toISOString(),
      deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
      kind: delivery.kind,
      needsReviewAt: delivery.needsReviewAt?.toISOString() ?? null,
      nextAttemptAt: delivery.nextAttemptAt?.toISOString() ?? null,
      safeReason: delivery.safeReason,
      status: delivery.status,
      updatedAt: delivery.updatedAt.toISOString(),
    })),
    dispatch: {
      lockerUsed: read.dispatch?.lockerUsed ?? null,
      parcelNumbers: read.dispatch?.parcelNumbers ?? [],
      shippingEmailSuppressed: read.dispatch?.shippingEmailSuppressed ?? false,
      shippedAt: read.dispatch?.shippedAt ?? null,
      updatedAt: read.dispatch?.updatedAt ?? null,
      updatedBy: read.dispatch?.updatedBy ?? null,
    },
    fulfillment: toPaidFulfillmentResponse(order),
    monetaryPolicyReference: order.monetaryPolicyReference ?? null,
    taxCollectionMode: resolveTaxCollectionMode(order.monetaryPolicyReference),
    acceptedDeliveryAmountMinor: order.acceptedDeliveryAmountMinor ?? null,
    acceptedParcelTier: order.acceptedParcelTier ?? null,
    needsReviewReason: order.needsReviewReason,
    needsReviewAt: order.needsReviewAt?.toISOString() ?? null,
    notPaidAt: order.notPaidAt?.toISOString() ?? null,
    paidAt: order.paidAt?.toISOString() ?? null,
    shippingLocker: order.shippingLocker,
    status: order.status,
    statusUpdatedAt: order.statusUpdatedAt.toISOString(),
    storeItemSlug: order.storeItemSlug,
    stripePaymentIntentId: order.stripePaymentIntentId,
    updatedAt: order.updatedAt.toISOString(),
    variantId: order.variantId,
  };
}

function toPaidFulfillmentResponse(order: InternalOrderRead['order']) {
  const fulfillment = readPaidCheckoutFulfillment(order);

  if (fulfillment.kind === 'not_paid') return { kind: 'unavailable' as const };
  if (fulfillment.kind === 'incomplete') {
    return { kind: 'incomplete' as const, reason: fulfillment.reason };
  }

  return toCurrentPaidFulfillmentResponse(fulfillment.order);
}

function toCurrentPaidFulfillmentResponse(order: CurrentPaidCheckoutOrder) {
  return {
    amountTotalMinor: order.amountTotalMinor,
    merchandiseGrossMinor: order.merchandiseGrossMinor ?? null,
    deliveryGrossMinor: order.deliveryGrossMinor ?? null,
    deliveryVatMinor: order.deliveryVatMinor ?? null,
    totalVatMinor: order.totalVatMinor ?? null,
    currencyCode: order.currencyCode,
    kind: 'current' as const,
    lines: order.lines.map((line) => ({
      preorder: line.preorder ?? null,
      displayName: line.displayName,
      lineAmountMinor: line.lineAmountMinor,
      lineVatMinor: line.lineVatMinor ?? null,
      taxRatePercent: line.taxRatePercent ?? null,
      optionLabel: line.optionLabel,
      quantity: line.quantity,
      storeItemSlug: line.storeItemSlug,
      unitAmountMinor: line.unitAmountMinor,
      variantId: line.variantId,
    })),
    newsletterConsent: order.newsletterOptIn
      ? {
          consentedAt: order.newsletterConsentAt.toISOString(),
          copyVersion: order.newsletterConsentCopyVersion,
          optedIn: true as const,
        }
      : { optedIn: false as const },
    paidAt: order.paidAt.toISOString(),
    recipientName: order.recipientName,
    shippingLocker: order.shippingLocker
      ? {
          lockerId: order.shippingLocker.locker_id,
          name: order.shippingLocker.locker_name_or_label,
          addressLine: order.shippingLocker.address_line,
          postalCode: order.shippingLocker.postal_code,
          countryCode: order.shippingLocker.country_code,
        }
      : null,
    shippingAddress: {
      city: order.shippingAddressCity,
      country: order.shippingAddressCountryCode,
      line1: order.shippingAddressLine1,
      line2: order.shippingAddressLine2,
      postalCode: order.shippingAddressPostalCode,
      state: order.shippingAddressState,
    },
    shopperContact: {
      email: order.shopperEmail,
      phone: order.shopperPhone,
    },
  };
}
