import type Stripe from 'stripe';

import type {
  StripeCheckoutAddressSnapshot,
  StripeCheckoutPaymentStatus,
  StripeCheckoutSessionState,
  StripeCheckoutSessionStatus,
} from '../../application/commerce/checkout/spi';
import { SHOWCASE_PROMOTION_COUPON_ID } from '../../application/commerce/checkout/spi';
import { parseCheckoutSessionId, parsePaymentIntentId, type PaymentIntentId } from '../../domain/commerce';

export function toStripeCheckoutSessionState(session: Stripe.Checkout.Session): StripeCheckoutSessionState {
  const discount = session.discounts?.length === 1 ? session.discounts[0] : null;
  const couponId = typeof discount?.coupon === 'string' ? discount.coupon : discount?.coupon?.id;
  return {
    amountTotalMinor: readAmountTotalMinor(session.amount_total),
    monetary: {
      automaticTaxEnabled: typeof session.automatic_tax?.enabled === 'boolean' ? session.automatic_tax.enabled : null,
      automaticTaxStatus: session.automatic_tax?.enabled ? session.automatic_tax.status : null,
      deliveryAppliedTaxCount: Array.isArray(session.shipping_cost?.taxes) ? session.shipping_cost.taxes.length : null,
      deliveryGrossMinor: session.shipping_cost?.amount_total ?? null,
      deliveryVatMinor: session.shipping_cost?.amount_tax ?? null,
      totalVatMinor: session.total_details?.amount_tax ?? null,
      discountMinor: session.total_details?.amount_discount ?? null,
      ...(couponId === SHOWCASE_PROMOTION_COUPON_ID ? { showcasePromotionVerified: true } : {}),
      parcelTier: session.metadata?.parcelTier ?? null,
      policyReference: session.metadata?.monetaryPolicyReference ?? null,
    },
    checkoutSessionId: parseCheckoutSessionId(session.id),
    checkoutUrl: readOptionalString(session.url),
    currencyCode: readOptionalString(session.currency)?.toUpperCase() ?? null,
    customer: {
      email: readOptionalString(session.customer_details?.email) ?? readOptionalString(session.customer_email),
      name: readOptionalString(session.customer_details?.name),
      phone: readOptionalString(session.customer_details?.phone),
    },
    newsletterConsentCopyVersion: readOptionalString(session.metadata?.newsletterConsentCopyVersion),
    newsletterOptIn: session.metadata?.newsletterOptIn === 'true',
    orderId: readOptionalString(session.metadata?.orderId),
    paymentStatus: session.payment_status as StripeCheckoutPaymentStatus,
    shippingAddress: readAddressSnapshot(session.collected_information?.shipping_details?.address ?? null),
    shippingRecipientName: readOptionalString(session.collected_information?.shipping_details?.name),
    status: session.status as StripeCheckoutSessionStatus,
    stripePaymentIntentId: readStripePaymentIntentId(session.payment_intent),
  };
}

function readStripePaymentIntentId(paymentIntent: Stripe.Checkout.Session['payment_intent']): PaymentIntentId | null {
  if (!paymentIntent) {
    return null;
  }

  return parsePaymentIntentId(typeof paymentIntent === 'string' ? paymentIntent : paymentIntent.id);
}

function readAmountTotalMinor(amountTotal: Stripe.Checkout.Session['amount_total']): number | null {
  return typeof amountTotal === 'number' && Number.isInteger(amountTotal) ? amountTotal : null;
}

function readAddressSnapshot(
  address: NonNullable<Stripe.Checkout.Session['customer_details']>['address'],
): StripeCheckoutAddressSnapshot | null {
  if (!address) {
    return null;
  }

  return {
    city: readOptionalString(address.city),
    country: readOptionalString(address.country),
    line1: readOptionalString(address.line1),
    line2: readOptionalString(address.line2),
    postalCode: readOptionalString(address.postal_code),
    state: readOptionalString(address.state),
  };
}

function readOptionalString(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null;
}
