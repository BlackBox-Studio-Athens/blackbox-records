import { LOCKER_LIMITS } from '@coding-tree-io/boxnow-widget';
import { createRoute, z } from '@hono/zod-openapi';

import { AVAILABILITY_ALERT_CONSENT_COPY, LOW_STOCK_THRESHOLD } from '../../../domain/commerce';
import { SERVICES_INQUIRY_FIELD_LIMITS, SERVICES_INQUIRY_SERVICES } from '../../../application/email';
import {
  hypermediaLinkSchema,
  hypermediaMetadataShape,
  linkResponseHeaders,
  problemContent,
} from '../../../platform/interfaces/http/responses';

const publicApiDiscoverySchema = z
  .object({ links: z.array(hypermediaLinkSchema).min(1) })
  .strict()
  .openapi('PublicApiDiscovery');

const publicApiDescriptionSchema = z.record(z.string(), z.unknown()).openapi('PublicApiDescription');

export const getPublicApiDiscoveryRoute = createRoute({
  method: 'get',
  path: '/api/store/',
  operationId: 'getPublicApiDiscovery',
  responses: {
    200: {
      content: { 'application/json': { schema: publicApiDiscoverySchema } },
      description: 'Public API navigation and description links.',
    },
  },
  tags: ['Discovery'],
});

export const getPublicApiDescriptionRoute = createRoute({
  method: 'get',
  path: '/api/store/openapi.json',
  operationId: 'getPublicApiDescription',
  responses: {
    200: {
      content: { 'application/json': { schema: publicApiDescriptionSchema } },
      description: 'Public OpenAPI 3.1 description.',
    },
  },
  tags: ['Discovery'],
});

const storeItemParamsSchema = z
  .object({
    storeItemSlug: z.string().trim().min(1),
  })
  .openapi('PublicStoreItemParams');

const checkoutSessionParamsSchema = z
  .object({
    checkoutSessionId: z.string().trim().min(1),
  })
  .openapi('PublicCheckoutSessionParams');

const fixedOfferPriceSchema = z.object({
  amountMinor: z.number().int().nonnegative(),
  currencyCode: z.string().trim().length(3),
  display: z.string(),
  kind: z.literal('fixed'),
});

const payWhatYouWantOfferPriceSchema = z.object({
  currencyCode: z.string().trim().length(3),
  display: z.string(),
  kind: z.literal('pay_what_you_want'),
  maximumAmountMinor: z.number().int().positive(),
  minimumAmountMinor: z.number().int().positive(),
  presetAmountMinor: z.number().int().positive(),
});

const offerPriceSchema = z
  .discriminatedUnion('kind', [fixedOfferPriceSchema, payWhatYouWantOfferPriceSchema])
  .openapi('PublicStoreOfferPrice');

const lowStockQuantitySchema = z
  .number()
  .int()
  .min(1)
  .max(LOW_STOCK_THRESHOLD)
  .describe('Copies left, present only when staff enabled the notice and few copies remain.');

const availabilityStateSchema = z.enum(['stocked', 'coming_soon', 'repressing', 'sold_out', 'unavailable']);

const expectedMonthSchema = z
  .string()
  .describe(
    '`YYYY-MM` month, present only for Coming Soon or Repressing until that month has passed in Europe/Athens.',
  );

const storeOfferIdentitySchema = z.object({
  storeItemSlug: z.string(),
  variantId: z.string(),
});

const publicShipEstimateSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('month'),
      month: z.string(),
      part: z.enum(['early', 'mid', 'late']).nullable(),
    }),
    z.object({ kind: z.literal('date'), date: z.string() }),
  ])
  .openapi('PublicShipEstimate');

const publicStorePreorderSchema = z
  .object({ shipEstimate: publicShipEstimateSchema.nullable() })
  .nullable()
  .openapi('PublicStorePreorder');

const storeOfferSchema = z
  .discriminatedUnion('catalogStatus', [
    storeOfferIdentitySchema.extend({
      availability: z.object({ label: z.string(), status: z.literal('available') }),
      canCheckout: z.literal(true),
      catalogStatus: z.literal('ready'),
      lowStockQuantity: lowStockQuantitySchema.optional(),
      preorder: publicStorePreorderSchema,
      price: offerPriceSchema,
      ...hypermediaMetadataShape,
    }),
    storeOfferIdentitySchema.extend({
      availability: z.object({
        label: z.string(),
        state: z.enum(['coming_soon', 'repressing', 'sold_out', 'unavailable']),
        status: z.literal('sold_out'),
      }),
      canCheckout: z.literal(false),
      catalogStatus: z.literal('sold_out'),
      expectedMonth: expectedMonthSchema.optional(),
      price: z.null(),
      ...hypermediaMetadataShape,
    }),
    storeOfferIdentitySchema.extend({
      availability: z.object({ label: z.string(), status: z.literal('unavailable') }),
      canCheckout: z.literal(false),
      catalogStatus: z.literal('catalog_drift'),
      price: z.null(),
      ...hypermediaMetadataShape,
    }),
  ])
  .openapi('PublicStoreOffer');

const storeCapabilitiesSchema = z
  .object({
    pricing: z
      .object({
        vatDisclosure: z.string(),
        taxCollectionMode: z.enum(['STRIPE_AUTOMATIC_TAX', 'NO_TAX_COLLECTED']).optional(),
        deliveryQuantityBands: z.array(
          z.object({ maxUnits: z.number().int().positive().nullable(), amountMinor: z.number().int().positive() }),
        ),
        currencyCode: z.literal('EUR'),
      })
      .optional(),
    nativeCheckout: z.object({
      enabled: z.boolean(),
      unavailableReason: z.union([z.string(), z.null()]),
    }),
    promotionCodesEnabled: z.literal(true).optional(),
    showcaseRevealEnabled: z.literal(true).optional(),
  })
  .openapi('StoreCapabilities');

const storeListingPriceSchema = z
  .discriminatedUnion('presentationState', [
    z.object({
      displayPrice: z.string().trim().min(1),
      availabilityState: availabilityStateSchema,
      expectedMonth: expectedMonthSchema.optional(),
      lowStockQuantity: lowStockQuantitySchema.optional(),
      preorder: publicStorePreorderSchema,
      presentationState: z.literal('ready'),
      storeItemSlug: z.string().trim().min(1),
    }),
    z.object({
      presentationState: z.literal('unavailable'),
      preorder: publicStorePreorderSchema,
      availabilityState: availabilityStateSchema,
      expectedMonth: expectedMonthSchema.optional(),
      storeItemSlug: z.string().trim().min(1),
    }),
  ])
  .openapi('PublicStoreListingPrice');

const checkoutStateShippingLockerSchema = z
  .object({
    address_line: z.string().nullable(),
    country_code: z.enum(['GR']),
    locker_id: z.string().trim().min(1),
    locker_name_or_label: z.string().trim().min(1),
    postal_code: z.string().nullable(),
  })
  .openapi('CheckoutStateShippingLocker');

const startCheckoutLineSchema = z
  .object({
    quantity: z.number().int().min(1).max(9),
    storeItemSlug: z.string().trim().min(1),
    variantId: z.string().trim().min(1),
  })
  .strict()
  .openapi('StartCheckoutLine');

const startCheckoutBodySchema = z
  .object({
    lines: z.array(startCheckoutLineSchema).min(1).optional(),
    newsletterOptIn: z.boolean().optional(),
    promotionCode: z
      .string()
      .trim()
      .regex(/^BBR-[A-Z0-9]{3}$/i)
      .optional(),
    shippingLocker: z
      .object({
        lockerId: z.string().trim().min(1).max(LOCKER_LIMITS.lockerId),
        name: z.string().trim().min(1).max(LOCKER_LIMITS.name),
        addressLine: z.string().trim().max(LOCKER_LIMITS.addressLine).optional(),
        postalCode: z.string().trim().max(LOCKER_LIMITS.postalCode).optional(),
        countryCode: z
          .string()
          .trim()
          .pipe(z.literal('GR'))
          .openapi({ type: 'string', enum: ['GR'] }),
      })
      .strict()
      .optional(),
    lockerFallback: z.literal(true).optional(),
    storeItemSlug: z.string().trim().min(1).optional(),
    variantId: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine((body) => !(body.shippingLocker && body.lockerFallback), { path: ['shippingLocker'] })
  .openapi('StartCheckoutBody');

export const postDeliveryQuoteRoute = createRoute({
  method: 'post',
  path: '/api/store/delivery-quote',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z
            .object({
              lines: z.array(startCheckoutLineSchema).min(1).max(100),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    400: {
      description: 'The delivery quote request is invalid.',
      content: problemContent,
    },
    503: {
      description: 'The delivery quote service is temporarily unavailable.',
      content: problemContent,
    },
    200: {
      description: 'Current complete-cart delivery quote, or unavailable.',
      content: {
        'application/json': {
          schema: z
            .object({
              quote: z
                .object({
                  tier: z.enum(['small', 'medium', 'manual']),
                  amountMinor: z.number().int().positive(),
                  currencyCode: z.literal('EUR'),
                  merchandiseGrossMinor: z.number().int().positive().nullable(),
                  taxCollectionMode: z.enum(['STRIPE_AUTOMATIC_TAX', 'NO_TAX_COLLECTED']).optional(),
                  totalAmountMinor: z.number().int().positive().nullable(),
                })
                .nullable(),
            })
            .openapi('DeliveryQuoteResponse'),
        },
      },
    },
  },
  tags: ['Store'],
});

const startCheckoutResponseSchema = z
  .object({
    checkoutUrl: z.url(),
    showcase: z
      .object({
        volume: z.enum(['vol-i', 'vol-ii']),
        amountDiscountMinor: z.int().positive(),
        amountTotalMinor: z.int().positive(),
        currencyCode: z.literal('EUR'),
        expiresAt: z.iso.datetime(),
      })
      .optional(),
  })
  .openapi('StartCheckoutResponse');

const checkoutStateSchema = z
  .object({
    checkoutSessionId: z.string(),
    orderSnapshot: z
      .object({
        reference: z.string().trim().min(1),
        lines: z.array(
          z.object({
            displayName: z.string().trim().min(1),
            optionLabel: z.string().nullable(),
            quantity: z.number().int().positive(),
            storeItemSlug: z.string().trim().min(1),
            preorder: publicStorePreorderSchema,
          }),
        ),
      })
      .optional(),
    orderStatus: z.enum(['pending_payment', 'paid', 'not_paid', 'needs_review']).nullable(),
    paymentStatus: z.enum(['paid', 'unpaid', 'no_payment_required']),
    preorder: publicStorePreorderSchema,
    shippingLocker: z.union([checkoutStateShippingLockerSchema, z.null()]),
    state: z.enum(['open', 'paid', 'processing', 'expired', 'unknown']),
    status: z.enum(['open', 'complete', 'expired']).nullable(),
  })
  .openapi('CheckoutState');

const newsletterRegistrationBodySchema = z
  .object({
    consentAccepted: z.literal(true),
    email: z.string().trim().email(),
    source: z
      .enum(['site-form', 'availability-alert-form'])
      .optional()
      .describe('Form that collected the consent; defaults to site-form.'),
  })
  .strict()
  .openapi('NewsletterRegistrationBody');

const newsletterRegistrationResponseSchema = z
  .object({
    status: z.literal('registered'),
    confirmationRequired: z
      .literal(true)
      .optional()
      .describe('Always returned by the current Worker; optional for older typed clients.'),
  })
  .openapi('NewsletterRegistrationResponse');

const emailConsentTokenSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const emailConsentLinkSchema = z.object({ email: z.string().trim().max(320).email() }).strict();

export const postNewsletterConfirmationRoute = createRoute({
  method: 'post',
  path: '/api/newsletter/confirmations',
  operationId: 'confirmNewsletter',
  request: { body: { required: true, content: { 'application/json': { schema: emailConsentTokenSchema } } } },
  responses: {
    200: {
      description: 'Mailbox confirmed and request processed; global unsubscribe preferences are preserved.',
      content: { 'application/json': { schema: z.object({ status: z.literal('confirmed') }) } },
    },
    400: { description: 'Invalid, expired or already used confirmation. Request a new link.', content: problemContent },
    503: {
      description: 'Activation failed. Request a new confirmation; this token cannot be replayed.',
      content: problemContent,
    },
  },
  tags: ['Newsletter'],
});

export const postAvailabilityWithdrawalLinkRoute = createRoute({
  method: 'post',
  path: '/api/availability-alerts/withdrawal-links',
  operationId: 'requestAvailabilityWithdrawalLink',
  request: { body: { required: true, content: { 'application/json': { schema: emailConsentLinkSchema } } } },
  responses: {
    200: {
      description: 'Generic response independent of whether any alerts exist.',
      content: { 'application/json': { schema: z.object({ status: z.literal('requested') }) } },
    },
    400: { description: 'Invalid email.', content: problemContent },
    503: { description: 'Link delivery temporarily unavailable.', content: problemContent },
  },
  tags: ['Store'],
});

export const postAvailabilityWithdrawalRoute = createRoute({
  method: 'post',
  path: '/api/availability-alerts/withdrawals',
  operationId: 'withdrawAvailabilityAlerts',
  request: { body: { required: true, content: { 'application/json': { schema: emailConsentTokenSchema } } } },
  responses: {
    200: {
      description:
        'All pending alerts for a valid capability removed. Unknown, expired and used tokens return the same response.',
      content: { 'application/json': { schema: z.object({ status: z.literal('withdrawn') }) } },
    },
    400: { description: 'Invalid token shape.', content: problemContent },
  },
  tags: ['Store'],
});

export const servicesInquiryBodySchema = z
  .object({
    bandOrProject: z.string().trim().max(SERVICES_INQUIRY_FIELD_LIMITS.bandOrProject).optional(),
    email: z.string().trim().max(SERVICES_INQUIRY_FIELD_LIMITS.email).email(),
    message: z.string().trim().min(1).max(SERVICES_INQUIRY_FIELD_LIMITS.message),
    name: z.string().trim().min(1).max(SERVICES_INQUIRY_FIELD_LIMITS.name),
    service: z.preprocess(
      (value) => (value === 'Vinyl Printing' ? 'Vinyl Pressing' : value),
      z.enum(SERVICES_INQUIRY_SERVICES),
    ),
    serviceDetails: z.string().trim().max(SERVICES_INQUIRY_FIELD_LIMITS.serviceDetails).optional(),
  })
  .strict()
  .openapi('ServicesInquiryBody');

export const servicesInquiryResponseSchema = z
  .object({
    status: z.literal('submitted'),
  })
  .strict()
  .openapi('ServicesInquiryResponse');

export const getStoreItemRoute = createRoute({
  method: 'get',
  path: '/api/store/items/{storeItemSlug}',
  operationId: 'getStoreItem',
  request: {
    params: storeItemParamsSchema,
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: storeOfferSchema,
        },
      },
      description: 'Backend-known checkout eligibility for one store item.',
    },
    404: {
      content: problemContent,
      description: 'Store item not found.',
    },
  },
  tags: ['Store'],
});

const availabilityAlertBodySchema = z
  .object({
    email: z.string().trim().max(320).email(),
    consent: z.literal(true).describe(`The shopper ticked: "${AVAILABILITY_ALERT_CONSENT_COPY}"`),
  })
  .strict()
  .openapi('AvailabilityAlertRequestBody');

const availabilityAlertResponseSchema = z
  .object({ status: z.literal('requested') })
  .describe('The same response for a new request and for an address already waiting.')
  .openapi('AvailabilityAlertRequestResponse');

export const postAvailabilityAlertRoute = createRoute({
  method: 'post',
  path: '/api/store/items/{storeItemSlug}/availability-alerts',
  operationId: 'requestAvailabilityAlert',
  request: {
    params: storeItemParamsSchema,
    body: { required: true, content: { 'application/json': { schema: availabilityAlertBodySchema } } },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: availabilityAlertResponseSchema } },
      description: 'One email will be sent when the item can be bought or pre-ordered.',
    },
    400: {
      content: problemContent,
      description: 'Invalid email or consent, or the item is not Coming Soon or Repressing.',
    },
    404: {
      content: problemContent,
      description: 'Store item not found.',
    },
    503: {
      content: problemContent,
      description: 'Alerts for this item are temporarily unavailable. Retry later.',
    },
  },
  tags: ['Store'],
});

export const getStoreCapabilitiesRoute = createRoute({
  method: 'get',
  path: '/api/store/capabilities',
  operationId: 'getStoreCapabilities',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: storeCapabilitiesSchema,
        },
      },
      description: 'Browser-safe public store capability state.',
    },
  },
  tags: ['Store'],
});

export const getStoreListingPricesRoute = createRoute({
  method: 'get',
  path: '/api/store/listing-prices',
  operationId: 'listStoreListingPrices',
  request: { query: z.object({ scope: z.literal('preorders').optional() }) },
  responses: {
    200: {
      headers: linkResponseHeaders,
      content: {
        'application/json': {
          schema: z.array(storeListingPriceSchema),
        },
      },
      description: 'Browser-safe current Store listing-price presentation.',
    },
  },
  tags: ['Store'],
});

export const getStoreItemVariantsRoute = createRoute({
  method: 'get',
  path: '/api/store/items/{storeItemSlug}/variants',
  operationId: 'listStoreItemVariants',
  request: {
    params: storeItemParamsSchema,
  },
  responses: {
    200: {
      headers: linkResponseHeaders,
      content: {
        'application/json': {
          schema: z.array(storeOfferSchema),
        },
      },
      description: 'Checkout-eligible variants for one store item.',
    },
    404: {
      content: problemContent,
      description: 'Store item not found.',
    },
  },
  tags: ['Store'],
});

export const postCheckoutSessionRoute = createRoute({
  method: 'post',
  path: '/api/checkout/sessions',
  operationId: 'createCheckoutSession',
  request: {
    headers: z
      .object({
        'idempotency-key': z.uuid({ version: 'v4' }).optional(),
      })
      .openapi('CheckoutIdempotencyHeaders'),
    body: {
      content: {
        'application/json': {
          schema: startCheckoutBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: startCheckoutResponseSchema,
        },
      },
      description: 'Created a hosted Stripe Checkout Session.',
    },
    400: {
      content: problemContent,
      description: 'Invalid checkout request.',
    },
    404: {
      content: problemContent,
      description: 'Store item not found.',
    },
    409: {
      content: problemContent,
      description: 'Checkout unavailable or not configured.',
    },
    429: {
      content: problemContent,
      description: 'Too many promotion code attempts.',
    },
    503: {
      content: problemContent,
      description: 'Native checkout is temporarily unavailable.',
    },
  },
  tags: ['Checkout'],
});

export const getCheckoutStateRoute = createRoute({
  method: 'get',
  path: '/api/checkout/sessions/{checkoutSessionId}/state',
  operationId: 'getCheckoutState',
  request: {
    params: checkoutSessionParamsSchema,
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: checkoutStateSchema,
        },
      },
      description: 'Sanitized Checkout Session state for shopper return UI.',
    },
    409: {
      content: problemContent,
      description: 'Checkout is not configured.',
    },
  },
  tags: ['Checkout'],
});

export const postNewsletterRegistrationRoute = createRoute({
  method: 'post',
  path: '/api/newsletter/registrations',
  operationId: 'registerNewsletter',
  request: {
    body: {
      content: {
        'application/json': {
          schema: newsletterRegistrationBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: newsletterRegistrationResponseSchema,
        },
      },
      description: 'Registered a public newsletter contact.',
    },
    400: {
      content: problemContent,
      description: 'Invalid newsletter signup request.',
    },
    503: {
      content: problemContent,
      description: 'Newsletter signup is temporarily unavailable.',
    },
  },
  tags: ['Newsletter'],
});

export const postServicesInquiryRoute = createRoute({
  method: 'post',
  path: '/api/services/inquiries',
  operationId: 'submitServicesInquiry',
  request: {
    body: {
      content: {
        'application/json': {
          schema: servicesInquiryBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: servicesInquiryResponseSchema,
        },
      },
      description: 'Submitted a Services inquiry for provider delivery.',
    },
    400: {
      content: problemContent,
      description: 'Invalid Services inquiry request.',
    },
    503: {
      content: problemContent,
      description: 'Services inquiry submission is temporarily unavailable.',
    },
  },
  tags: ['Services'],
});

export const postWithdrawalRoute = createRoute({
  method: 'post',
  path: '/api/store/withdrawals',
  operationId: 'submitWithdrawal',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z
            .object({
              submissionId: z.string().uuid(),
              name: z.string().trim().min(1).max(200),
              contract: z.string().trim().min(1).max(2000),
              email: z.string().trim().max(254).email(),
              confirmed: z.literal(true),
            })
            .strict()
            .openapi('WithdrawalDeclaration'),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Declaration durably recorded; acknowledgement delivery queued.',
      content: {
        'application/json': {
          schema: z
            .object({
              status: z.literal('received'),
              receiptId: z.string(),
              submittedAt: z.string().datetime(),
              receiptText: z.string(),
            })
            .strict()
            .openapi('WithdrawalReceipt'),
        },
      },
    },
    400: { description: 'Invalid declaration.', content: problemContent },
    409: { description: 'Submission identity already used for another declaration.', content: problemContent },
    429: { description: 'Too many submissions. Email withdrawal remains available.', content: problemContent },
    503: { description: 'Recording unavailable. Email withdrawal remains available.', content: problemContent },
  },
  tags: ['Store'],
});

const publicContractModules = [
  getPublicApiDiscoveryRoute,
  getPublicApiDescriptionRoute,
  postDeliveryQuoteRoute,
  getStoreCapabilitiesRoute,
  getStoreListingPricesRoute,
  getStoreItemRoute,
  getStoreItemVariantsRoute,
  postAvailabilityAlertRoute,
  postCheckoutSessionRoute,
  getCheckoutStateRoute,
  postNewsletterRegistrationRoute,
  postNewsletterConfirmationRoute,
  postAvailabilityWithdrawalLinkRoute,
  postAvailabilityWithdrawalRoute,
  postServicesInquiryRoute,
  postWithdrawalRoute,
] as const;

export const publicContractPaths = publicContractModules.map((route) => route.path);
