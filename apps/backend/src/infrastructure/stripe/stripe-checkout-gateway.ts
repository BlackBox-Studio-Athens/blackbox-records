import Stripe from 'stripe';

import {
  SHOWCASE_PROMOTION_COUPON_ID,
  type CheckoutGateway,
  type HostedCheckoutSession,
  type HostedCheckoutSessionRequest,
  type StripeCheckoutSessionState,
} from '../../application/commerce/checkout/spi';
import {
  CheckoutConfigurationError,
  CheckoutCreationError,
  NEWSLETTER_CONSENT_COPY_VERSION,
} from '../../application/commerce/checkout';
import {
  createCartQuantity,
  isAcceptedDeliveryCategory,
  parseCheckoutSessionId,
  parseStripePriceId,
  resolveTaxCollectionMode,
  type CheckoutSessionId,
} from '../../domain/commerce';
import type { AppBindings } from '../../platform/env';
import { readPreparedShowcaseCheckout, toStripeCheckoutSessionState } from './stripe-checkout-session-state';

const STRIPE_API_VERSION = '2026-09-30.endive';
const DEFAULT_STRIPE_PROTOCOL = 'https';
type StripeClientOptions = NonNullable<ConstructorParameters<typeof Stripe>[1]>;
type StripeProtocol = NonNullable<StripeClientOptions['protocol']>;

export class StripeCheckoutGateway implements CheckoutGateway {
  public constructor(
    private readonly stripe: Stripe,
    private readonly paymentMethodConfigurationId: string,
  ) {}

  public async createHostedCheckoutSession(request: HostedCheckoutSessionRequest): Promise<HostedCheckoutSession> {
    const policy = request.monetaryPolicy;
    const taxCollectionMode = resolveTaxCollectionMode(policy?.monetaryPolicyReference);
    if (
      !policy ||
      !taxCollectionMode ||
      !Number.isSafeInteger(policy.acceptedDeliveryAmountMinor) ||
      policy.acceptedDeliveryAmountMinor <= 0 ||
      !isAcceptedDeliveryCategory(policy.monetaryPolicyReference, policy.acceptedParcelTier) ||
      !policy.monetaryPolicyReference.trim()
    ) {
      throw new CheckoutConfigurationError('Checkout monetary policy is not configured.');
    }
    const resolvedLineItems =
      request.lineItems ??
      (request.storeItemSlug && request.stripePriceId && request.variantId
        ? [
            {
              quantity: createCartQuantity(1),
              storeItemSlug: request.storeItemSlug,
              stripePriceId: request.stripePriceId,
              variantId: request.variantId,
            },
          ]
        : []);
    const metadataLineItem = resolvedLineItems[0];
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.checkout.sessions.create(
        {
          expires_at: Math.floor(request.checkoutExpiresAt.getTime() / 1000),
          automatic_tax: { enabled: taxCollectionMode === 'STRIPE_AUTOMATIC_TAX' },
          adaptive_pricing: { enabled: false },
          ...(request.showcasePromotion
            ? { discounts: [{ coupon: SHOWCASE_PROMOTION_COUPON_ID }] }
            : { allow_promotion_codes: false }),
          tax_id_collection: { enabled: false },
          shipping_options: [
            {
              shipping_rate_data: {
                display_name:
                  policy.acceptedParcelTier === 'manual'
                    ? 'BOX NOW locker delivery'
                    : `BOX NOW ${policy.acceptedParcelTier === 'small' ? 'Small' : 'Medium'} locker delivery`,
                type: 'fixed_amount',
                fixed_amount: { amount: policy.acceptedDeliveryAmountMinor, currency: 'eur' },
                tax_behavior: 'inclusive',
                tax_code: 'txcd_92010001',
              },
            },
          ],
          line_items: resolvedLineItems.map((lineItem) => ({
            price: lineItem.stripePriceId,
            quantity: lineItem.quantity,
          })),
          cancel_url: request.cancelUrl,
          metadata: metadataLineItem
            ? {
                ...(request.newsletterOptIn ? { newsletterOptIn: 'true' } : {}),
                ...(request.newsletterOptIn ? { newsletterConsentCopyVersion: NEWSLETTER_CONSENT_COPY_VERSION } : {}),
                orderId: request.orderId,
                parcelTier: policy.acceptedParcelTier,
                monetaryPolicyReference: policy.monetaryPolicyReference,
                storeItemSlug: metadataLineItem.storeItemSlug,
                variantId: metadataLineItem.variantId,
              }
            : undefined,
          locale: 'en',
          mode: 'payment',
          payment_method_configuration: this.paymentMethodConfigurationId,
          phone_number_collection: {
            enabled: true,
          },
          shipping_address_collection: {
            allowed_countries: ['GR'],
          },
          success_url: request.successUrl,
        },
        { idempotencyKey: `checkout-order:${request.orderId}` },
      );
    } catch (error) {
      // Only a parameter rejection proves this request did not create a Session.
      const definitiveNonCreation =
        error instanceof Stripe.errors.StripeInvalidRequestError && error.statusCode === 400;
      throw new CheckoutCreationError(definitiveNonCreation);
    }

    const identity = {
      checkoutExpiresAt: new Date(session.expires_at * 1000),
      checkoutSessionId: parseCheckoutSessionId(session.id),
    };

    if (!session.url?.trim() || !Number.isFinite(identity.checkoutExpiresAt.getTime())) {
      throw new CheckoutCreationError(false, { ...identity, checkoutUrl: session.url ?? undefined });
    }

    const showcaseSummary = request.showcasePromotion ? readPreparedShowcaseCheckout(session) : undefined;
    return {
      ...identity,
      checkoutUrl: session.url,
      ...(showcaseSummary ? { showcaseSummary } : {}),
    };
  }

  public async expireHostedCheckoutSession(checkoutSessionId: CheckoutSessionId): Promise<StripeCheckoutSessionState> {
    return toStripeCheckoutSessionState(await this.stripe.checkout.sessions.expire(checkoutSessionId));
  }

  public async readCheckoutSession(checkoutSessionId: CheckoutSessionId): Promise<StripeCheckoutSessionState> {
    const session = await this.stripe.checkout.sessions.retrieve(checkoutSessionId, {
      expand: ['shipping_cost.taxes'],
    });

    return toStripeCheckoutSessionState(session);
  }

  public async readCheckoutSessionLineItems(checkoutSessionId: CheckoutSessionId) {
    const stripeLineItems: Stripe.LineItem[] = [];
    let startingAfter: string | undefined;
    do {
      const page = await this.stripe.checkout.sessions.listLineItems(checkoutSessionId, {
        limit: 100,
        expand: ['data.taxes'],
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      });
      stripeLineItems.push(...page.data);
      const next = page.has_more ? page.data.at(-1)?.id : undefined;
      if (next && next === startingAfter) throw new Error('Repeated Checkout line pagination.');
      startingAfter = next;
      if (page.has_more && !startingAfter) throw new Error('Incomplete Checkout line pagination.');
    } while (startingAfter);

    return stripeLineItems.map((lineItem) => {
      if (!lineItem.quantity || !lineItem.price?.id) {
        throw new Error('Incomplete Checkout line item.');
      }

      return {
        customAmountValid:
          !!lineItem.price.custom_unit_amount &&
          lineItem.quantity === 1 &&
          Number.isSafeInteger(lineItem.price.custom_unit_amount.minimum) &&
          Number.isSafeInteger(lineItem.price.custom_unit_amount.maximum) &&
          Number.isSafeInteger(lineItem.amount_total) &&
          lineItem.amount_total >= (lineItem.price.custom_unit_amount.minimum ?? 1) &&
          lineItem.amount_total <= (lineItem.price.custom_unit_amount.maximum ?? Number.MAX_SAFE_INTEGER),
        lineVatMinor: lineItem.amount_tax ?? null,
        appliedTaxCount: Array.isArray(lineItem.taxes) ? lineItem.taxes.length : null,
        taxRatePercent: lineItem.taxes?.length === 1 ? lineItem.taxes[0]!.rate.percentage : null,
        currencyCode: lineItem.currency?.toUpperCase() ?? null,
        taxInclusive: lineItem.price?.tax_behavior === 'inclusive',
        discountMinor: lineItem.amount_discount ?? null,
        lineAmountMinor:
          Number.isInteger(lineItem.amount_total) && lineItem.amount_total > 0 ? lineItem.amount_total : null,
        quantity: createCartQuantity(lineItem.quantity),
        stripePriceId: parseStripePriceId(lineItem.price.id),
      };
    });
  }
}

export function createStripeCheckoutGateway(
  bindings: Pick<AppBindings, 'STRIPE_API_BASE_URL' | 'STRIPE_PAYMENT_METHOD_CONFIGURATION_ID' | 'STRIPE_SECRET_KEY'>,
): CheckoutGateway {
  if (!bindings.STRIPE_SECRET_KEY) {
    throw new CheckoutConfigurationError('Stripe secret key is not configured.');
  }

  if (!bindings.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID?.trim()) {
    throw new CheckoutConfigurationError('Stripe Payment Method Configuration ID is not configured.');
  }

  return new StripeCheckoutGateway(
    new Stripe(bindings.STRIPE_SECRET_KEY, createStripeClientOptions(bindings.STRIPE_API_BASE_URL)),
    bindings.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID,
  );
}

export function createStripeClientOptions(stripeApiBaseUrl?: string): StripeClientOptions {
  const options: StripeClientOptions = {
    apiVersion: STRIPE_API_VERSION,
    httpClient: Stripe.createFetchHttpClient(),
  };

  if (!stripeApiBaseUrl?.trim()) {
    return options;
  }

  const baseUrl = new URL(stripeApiBaseUrl);

  return {
    ...options,
    host: baseUrl.hostname,
    port: Number(baseUrl.port || (baseUrl.protocol === 'https:' ? 443 : 80)),
    protocol: normalizeStripeProtocol(baseUrl.protocol),
  };
}

function normalizeStripeProtocol(protocol: string): StripeProtocol {
  return protocol === 'http:' ? 'http' : DEFAULT_STRIPE_PROTOCOL;
}
