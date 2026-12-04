import { areCommerceIdempotencyKeysRequired, isShowcasePromotionActive, type AppOpenApi } from '../../../platform/env';
import {
  getCheckoutStateRoute,
  getPublicApiDescriptionRoute,
  getPublicApiDiscoveryRoute,
  getStoreCapabilitiesRoute,
  getStoreListingPricesRoute,
  getStoreItemRoute,
  getStoreItemVariantsRoute,
  postAvailabilityAlertRoute,
  postCheckoutSessionRoute,
  postDeliveryQuoteRoute,
} from '../contracts/public-contracts';
import {
  acceptsAvailabilityAlerts,
  createStartCheckoutLineCommand,
  ShowcaseCodeUnavailableError,
  type StoreOffer,
} from '../../../application/commerce/checkout';
import {
  requestLogger,
  safeCheckoutSessionId,
  traceContextFromHono,
  runWithTraceSpan,
} from '../../../platform/observability';
import {
  addHypermedia,
  addLinkHeader,
  apiAction,
  apiLink,
  apiPath,
  jsonError,
  jsonNoStore,
} from '../../../platform/interfaces/http/responses';
import { createPublicCheckoutCancelUrl, createPublicCheckoutReturnUrl } from './public-checkout-return-url';
import { readShowcaseVolumes } from './public-checkout-showcase';
import { createPublicCommerceServices, readPublicStoreCapabilities } from './public-commerce-services';

const publicDiscoveryLinks = [
  apiLink({ href: '/api/store/', rel: 'self' }),
  apiLink({ href: '/api/store/openapi.json', rel: 'service-desc' }),
  apiLink({ href: '/api/store/capabilities', rel: 'capabilities' }),
  apiLink({ href: '/api/store/listing-prices', rel: 'listing' }),
];

export function registerPublicCommerceRoutes(app: AppOpenApi, getPublicOpenApiDocument: () => object): void {
  app.openapi(getPublicApiDiscoveryRoute, (context) => jsonNoStore(context.json({ links: publicDiscoveryLinks }, 200)));
  app.openapi(getPublicApiDescriptionRoute, (context) =>
    jsonNoStore(context.json(getPublicOpenApiDocument() as Record<string, unknown>, 200)),
  );

  app.openapi(postDeliveryQuoteRoute, async (context) => {
    const services = createPublicCommerceServices(context.env);
    try {
      return jsonNoStore(context.json({ quote: await services.quoteDelivery(context.req.valid('json').lines) }, 200));
    } catch {
      return jsonError(context, {
        code: 'service_unavailable',
        message: 'Delivery quote is temporarily unavailable.',
        status: 503,
      });
    } finally {
      await services.disconnect();
    }
  });
  app.openapi(getStoreCapabilitiesRoute, async (context) => {
    const logger = requestLogger(context);
    const capabilities = await readPublicStoreCapabilities(context.env, logger);
    const nativeCheckoutEnabled = capabilities.nativeCheckout.enabled;
    const showcaseRevealEnabled =
      capabilities.promotionCodesEnabled &&
      !!readShowcaseVolumes(
        context.env.SHOWCASE_PROMOTION_SHOWS,
        context.env.SHOWCASE_PROMOTION_CODES?.split(',') ?? [],
      );

    logger.info({
      event: 'checkout_capability_evaluated',
      outcome: nativeCheckoutEnabled ? 'allowed' : 'disabled',
      safeReason: nativeCheckoutEnabled ? undefined : 'native_checkout_disabled',
    });

    return jsonNoStore(
      context.json(
        { ...capabilities, ...(showcaseRevealEnabled ? { showcaseRevealEnabled: true as const } : {}) },
        200,
      ),
    );
  });

  app.openapi(getStoreListingPricesRoute, async (context) => {
    const services = createPublicCommerceServices(context.env);

    try {
      const { scope } = context.req.valid('query');
      const response = jsonNoStore(context.json(await services.readStoreListingPrices(scope), 200));
      return addLinkHeader(response, [
        apiLink({
          href: scope ? '/api/store/listing-prices?scope=preorders' : '/api/store/listing-prices',
          rel: 'self',
        }),
        apiLink({ href: '/api/store/openapi.json', rel: 'service-desc' }),
      ]);
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(getStoreItemRoute, async (context) => {
    const services = createPublicCommerceServices(context.env);

    try {
      const { storeItemSlug } = context.req.valid('param');
      const offer = await services.readStoreOffer(storeItemSlug);

      if (!offer) {
        return jsonError(context, {
          code: 'not_found',
          message: 'Store item not found.',
          status: 404,
        });
      }

      const checkoutEnabled =
        offer.canCheckout &&
        offer.catalogStatus === 'ready' &&
        (await readPublicStoreCapabilities(context.env, requestLogger(context))).nativeCheckout.enabled;

      return jsonNoStore(context.json(toStoreOfferResponse(offer, checkoutEnabled), 200));
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(getStoreItemVariantsRoute, async (context) => {
    const services = createPublicCommerceServices(context.env);

    try {
      const { storeItemSlug } = context.req.valid('param');
      const variants = await services.listVariantOffersForStoreItem(storeItemSlug);

      if (!variants) {
        return jsonError(context, {
          code: 'not_found',
          message: 'Store item not found.',
          status: 404,
        });
      }

      const checkoutEnabled = variants.some((offer) => offer.canCheckout && offer.catalogStatus === 'ready')
        ? (await readPublicStoreCapabilities(context.env, requestLogger(context))).nativeCheckout.enabled
        : false;
      const response = jsonNoStore(
        context.json(
          variants.map((offer) => toStoreOfferResponse(offer, checkoutEnabled)),
          200,
        ),
      );
      return addLinkHeader(response, [
        apiLink({
          href: apiPath('api', 'store', 'items', storeItemSlug, 'variants'),
          rel: 'self',
        }),
        apiLink({
          href: apiPath('api', 'store', 'items', storeItemSlug),
          rel: 'up',
        }),
        apiLink({ href: '/api/store/openapi.json', rel: 'service-desc' }),
      ]);
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(postAvailabilityAlertRoute, async (context) => {
    const logger = requestLogger(context);
    const services = createPublicCommerceServices(context.env, logger);
    const { storeItemSlug } = context.req.valid('param');
    const outcome = (result: string, status: 'info' | 'warn' = 'info') =>
      logger[status]({ event: 'availability_alert_request_outcome', outcome: result, storeItemSlug });

    try {
      await services.requestAvailabilityAlert(storeItemSlug, context.req.valid('json').email);
      outcome('requested');
      return jsonNoStore(context.json({ status: 'requested' as const }, 200));
    } catch (error) {
      if (error instanceof services.errors.StoreItemNotFoundError) {
        outcome('not_found');
        return jsonError(context, { code: 'not_found', message: 'Store item not found.', status: 404 });
      }
      if (error instanceof services.errors.AvailabilityAlertIneligibleError) {
        outcome('ineligible');
        return jsonError(context, {
          code: 'availability_alert_unavailable',
          message: 'This item cannot take availability alerts.',
          status: 400,
        });
      }
      if (error instanceof services.errors.AvailabilityAlertCapReachedError) {
        outcome('cap_reached', 'warn');
        return jsonError(context, {
          code: 'availability_alert_busy',
          message: 'Alerts for this item are temporarily unavailable. Try again later.',
          status: 503,
        });
      }
      throw error;
    } finally {
      await services.disconnect();
    }
  });

  app.openapi(
    postCheckoutSessionRoute,
    async (context) => {
      const logger = requestLogger(context);
      const services = createPublicCommerceServices(context.env, logger);

      try {
        const body = context.req.valid('json');
        const showcaseCode = body.promotionCode?.toUpperCase();
        let volume: 'vol-i' | 'vol-ii' | undefined;
        if (showcaseCode) {
          const ip =
            context.req.header('CF-Connecting-IP') ?? (context.env.PRODUCT_ENVIRONMENT === 'LOCAL' ? 'local' : null);
          const limiter = context.env.SHOWCASE_PROMOTION_RATE_LIMITER;
          if (!ip || !limiter || !isShowcasePromotionActive(context.env)) throw new ShowcaseCodeUnavailableError();
          if (!(await limiter.limit({ key: ip })).success) {
            return jsonError(context, {
              code: 'promotion_rate_limited',
              message: 'Too many promo code attempts. Try again in a minute or continue without a code.',
              status: 429,
            });
          }
          const allowedCodes = context.env.SHOWCASE_PROMOTION_CODES?.split(',') ?? [];
          if (!allowedCodes.includes(showcaseCode)) {
            throw new ShowcaseCodeUnavailableError();
          }
          const volumes = readShowcaseVolumes(context.env.SHOWCASE_PROMOTION_SHOWS, allowedCodes);
          if (volumes) volume = volumes['vol-i'].includes(showcaseCode) ? 'vol-i' : 'vol-ii';
        }
        const idempotencyKey = context.req.valid('header')['idempotency-key'];
        if (areCommerceIdempotencyKeysRequired(context.env) && !idempotencyKey) {
          return jsonError(context, {
            code: 'idempotency_key_required',
            message: 'Refresh this page before starting checkout.',
            status: 409,
          });
        }
        const lines =
          body.lines ??
          (body.storeItemSlug && body.variantId
            ? [
                {
                  quantity: 1,
                  storeItemSlug: body.storeItemSlug,
                  variantId: body.variantId,
                },
              ]
            : []);
        const primaryLine = lines[0];

        if (!primaryLine) {
          logger.warn({
            event: 'checkout_start_outcome',
            outcome: 'validation_failed',
            safeReason: 'missing_cart_line',
          });

          return jsonError(context, {
            code: 'invalid_request',
            message: 'Checkout requires at least one cart line.',
            status: 400,
          });
        }

        const checkoutLines = lines.map(createStartCheckoutLineCommand);
        const primaryCheckoutLine = checkoutLines[0]!;

        const checkoutSession = await runWithTraceSpan(
          traceContextFromHono(context),
          'checkout.start',
          {
            operation: 'checkout_start',
            productEnvironment: context.env.PRODUCT_ENVIRONMENT,
            storeItemSlug: primaryCheckoutLine.storeItemSlug,
            variantId: primaryCheckoutLine.variantId,
          },
          () =>
            services.startCheckout({
              cancelUrl: createPublicCheckoutCancelUrl(
                context.req.raw.headers,
                context.req.url,
                primaryCheckoutLine.storeItemSlug,
                context.env.CHECKOUT_RETURN_ORIGINS,
              ),
              ...(body.lines ? { lines: checkoutLines } : {}),
              idempotencyKey,
              newsletterOptIn: body.newsletterOptIn === true,
              shippingLocker: body.shippingLocker,
              lockerFallback: body.lockerFallback,
              ...(showcaseCode ? { showcaseCode } : {}),
              successUrl: createPublicCheckoutReturnUrl(
                context.req.raw.headers,
                context.req.url,
                primaryCheckoutLine.storeItemSlug,
                context.env.CHECKOUT_RETURN_ORIGINS,
              ),
              storeItemSlug: primaryCheckoutLine.storeItemSlug,
              variantId: primaryCheckoutLine.variantId,
            }),
        );

        logger.info({
          checkoutSessionIdHash: safeCheckoutSessionId(checkoutSession.checkoutSessionId),
          event: 'checkout_start_outcome',
          outcome: 'allowed',
          storeItemSlug: primaryCheckoutLine.storeItemSlug,
          variantId: primaryCheckoutLine.variantId,
        });

        const summary = checkoutSession.showcaseSummary;
        const showcase =
          volume && summary
            ? {
                volume,
                amountDiscountMinor: summary.amountDiscountMinor,
                amountTotalMinor: summary.amountTotalMinor,
                currencyCode: summary.currencyCode,
                expiresAt: summary.expiresAt,
              }
            : undefined;
        return jsonNoStore(
          context.json({ checkoutUrl: checkoutSession.checkoutUrl, ...(showcase ? { showcase } : {}) }, 200),
        );
      } catch (error) {
        if (error instanceof ShowcaseCodeUnavailableError) {
          return jsonError(context, { code: 'promotion_unavailable', message: error.message, status: 409 });
        }
        if (error instanceof services.errors.CheckoutIdempotencyConflictError) {
          return jsonError(context, {
            code: 'checkout_idempotency_conflict',
            message: error.message,
            status: 409,
          });
        }
        if (error instanceof services.errors.CheckoutRetryableError) {
          return jsonError(context, {
            code: 'checkout_retryable',
            message: error.message,
            status: 409,
          });
        }
        if (error instanceof services.errors.CheckoutAttemptTerminalError) {
          return jsonError(context, {
            code: 'checkout_attempt_terminal',
            message: error.message,
            status: 409,
          });
        }
        if (error instanceof services.errors.StoreItemNotFoundError) {
          logger.warn({
            event: 'checkout_start_outcome',
            outcome: 'validation_failed',
            safeReason: 'store_item_not_found',
          });

          return jsonError(context, {
            code: 'not_found',
            message: 'Store item not found.',
            status: 404,
          });
        }

        if (error instanceof services.errors.VariantMismatchError) {
          logger.warn({
            event: 'checkout_start_outcome',
            outcome: 'validation_failed',
            safeReason: 'variant_mismatch',
          });

          return jsonError(context, {
            code: 'invalid_request',
            message: error.message,
            status: 400,
          });
        }

        if (error instanceof services.errors.NativeCheckoutDisabledError) {
          logger.warn({
            event: 'checkout_start_outcome',
            outcome: 'disabled',
            safeReason: 'native_checkout_disabled',
          });

          return jsonError(context, {
            code: 'checkout_unavailable',
            message: error.message,
            status: 503,
          });
        }

        if (error instanceof services.errors.CheckoutUnavailableError) {
          logger.warn({
            event: 'checkout_start_outcome',
            outcome: 'stock_unavailable',
            safeReason: 'checkout_unavailable',
          });

          return jsonError(context, {
            code: 'checkout_unavailable',
            message: error.message,
            status: 409,
          });
        }

        if (error instanceof services.errors.CatalogDriftError) {
          logger.warn({
            event: 'checkout_start_outcome',
            outcome: 'catalog_drift',
            safeReason: 'catalog_drift',
          });

          return jsonError(context, {
            code: 'catalog_drift',
            message: error.message,
            status: 409,
          });
        }

        if (error instanceof services.errors.CheckoutConfigurationError) {
          logger.error({
            event: 'checkout_start_outcome',
            outcome: 'provider_failed',
            safeReason: 'checkout_configuration',
          });

          return jsonError(context, {
            code: 'checkout_unavailable',
            message: error.message,
            status: 409,
          });
        }

        throw error;
      } finally {
        await services.disconnect();
      }
    },
    (result, context) => {
      if (
        !result.success &&
        result.error.issues.some((issue) => issue.path[0] === 'shippingLocker' || issue.path[0] === 'lockerFallback')
      ) {
        return jsonError(context, {
          code: 'checkout_unavailable',
          message: 'This item is not available for checkout.',
          status: 409,
        });
      }
      if (!result.success)
        return jsonError(context, { code: 'invalid_request', message: 'Invalid request.', status: 400 });
    },
  );

  app.openapi(getCheckoutStateRoute, async (context) => {
    const services = createPublicCommerceServices(context.env);

    try {
      const { checkoutSessionId } = context.req.valid('param');
      const checkoutState = await services.readCheckoutState(checkoutSessionId);

      return jsonNoStore(context.json(checkoutState, 200));
    } catch (error) {
      if (error instanceof services.errors.CheckoutConfigurationError) {
        return jsonError(context, {
          code: 'checkout_unavailable',
          message: error.message,
          status: 409,
        });
      }

      throw error;
    } finally {
      await services.disconnect();
    }
  });
}

function toStoreOfferResponse<TOffer extends StoreOffer>(offer: TOffer, checkoutEnabled: boolean) {
  const actions =
    offer.canCheckout && offer.catalogStatus === 'ready' && checkoutEnabled
      ? [
          apiAction({
            href: '/api/checkout/sessions',
            method: 'POST',
            operationRef: 'createCheckoutSession',
            parameters: {
              body: {
                storeItemSlug: offer.storeItemSlug,
                variantId: offer.variantId,
              },
            },
            rel: 'checkout',
          }),
        ]
      : undefined;

  return addHypermedia(
    offer,
    [
      apiLink({
        href: apiPath('api', 'store', 'items', offer.storeItemSlug),
        rel: 'self',
      }),
      apiLink({
        href: apiPath('api', 'store', 'items', offer.storeItemSlug, 'variants'),
        rel: 'variants',
      }),
      ...(acceptsAvailabilityAlerts(offer)
        ? [
            apiLink({
              href: apiPath('api', 'store', 'items', offer.storeItemSlug, 'availability-alerts'),
              rel: 'availability-alert',
            }),
          ]
        : []),
    ],
    actions,
  );
}
