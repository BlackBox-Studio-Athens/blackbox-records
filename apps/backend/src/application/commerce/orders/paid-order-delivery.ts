import {
  logNewsletterRegistrationOutcome,
  registerNewsletterContact,
  sendPaidOrderOpsEmail,
  sendPaidOrderShopperEmail,
  sendPaidOrderShippingEmail,
  type EmailOperationResult,
  type EmailProviderGateway,
  type EmailRuntimeConfig,
  type NewsletterRegistrationResult,
  type PaidOrderEmailInput,
} from '../../email';
import type {
  ClaimedPaidOrderDelivery,
  CurrentPaidCheckoutOrder,
  OrderDispatch,
  PaidOrderDeliverySafeReason,
  SavedShippingEmail,
} from '../../../domain/commerce/repositories/spi';
import { createCheckoutOrderReferenceToken, resolveTaxCollectionMode } from '../../../domain/commerce';

export type {
  ClaimedPaidOrderDelivery,
  PaidOrderDeliveryKind,
  PaidOrderDeliveryRepository,
  PaidOrderDeliverySafeReason,
  PaidOrderDeliverySummary,
} from '../../../domain/commerce/repositories/spi';

export type PaidOrderDeliveryAttemptResult =
  | { kind: 'delivered'; providerMessageId: string | null }
  | { kind: 'not_delivered'; retryable: boolean; safeReason: PaidOrderDeliverySafeReason };

export { createPaidOrderDeliveryId } from '../../../domain/commerce/repositories/spi';

export async function attemptPaidOrderDelivery(input: {
  config: EmailRuntimeConfig;
  delivery: ClaimedPaidOrderDelivery;
  logger?: Pick<Console, 'info' | 'warn'>;
  order: CurrentPaidCheckoutOrder;
  dispatch?: OrderDispatch | null;
  shippingEmail?: SavedShippingEmail | undefined;
  provider: EmailProviderGateway;
}): Promise<PaidOrderDeliveryAttemptResult> {
  const order = toPaidOrderEmailInput(input.order);
  order.lockerUsed = input.dispatch?.lockerUsed ?? null;
  order.parcelNumbers = input.dispatch?.parcelNumbers ?? [];

  switch (input.delivery.kind) {
    case 'shopper_shipping':
    case 'shopper_shipping_correction': {
      const saved = input.shippingEmail;
      return deliveryAttemptResult(
        await sendPaidOrderShippingEmail({
          config: input.config,
          logger: input.logger,
          order,
          provider: input.provider,
          saved: saved && {
            id: saved.id,
            correction: saved.kind === 'shopper_shipping_correction',
            recipient: saved.recipient,
            content: { subject: saved.subject, html: saved.html, text: saved.text },
          },
        }),
      );
    }
    case 'shopper_confirmation':
      return deliveryAttemptResult(
        await sendPaidOrderShopperEmail({
          config: input.config,
          logger: input.logger,
          order,
          provider: input.provider,
        }),
      );
    case 'ops_fulfillment':
      return deliveryAttemptResult(
        await sendPaidOrderOpsEmail({
          config: input.config,
          logger: input.logger,
          order,
          provider: input.provider,
        }),
      );
    case 'newsletter_registration': {
      if (!input.order.newsletterOptIn) {
        return { kind: 'not_delivered', retryable: false, safeReason: 'validation' };
      }

      const result = await registerNewsletterContact(input.provider, input.config, {
        consentCopyVersion: input.order.newsletterConsentCopyVersion,
        consentSource: 'checkout-opt-in',
        consentedAt: input.order.newsletterConsentAt,
        email: input.order.shopperEmail,
        properties: {
          checkoutSessionId: input.order.checkoutSessionId,
          orderReference: order.orderReference,
        },
      });
      logNewsletterRegistrationOutcome(input.logger ?? console, result, { source: 'checkout-opt-in' });

      return deliveryAttemptResult(result);
    }
  }
}

export function toPaidOrderEmailInput(order: CurrentPaidCheckoutOrder): PaidOrderEmailInput {
  return {
    amountTotalMinor: order.amountTotalMinor,
    taxCollectionMode: resolveTaxCollectionMode(order.monetaryPolicyReference),
    merchandiseGrossMinor: order.merchandiseGrossMinor,
    deliveryGrossMinor: order.deliveryGrossMinor,
    totalVatMinor: order.totalVatMinor,
    acceptedParcelTier: order.acceptedParcelTier,
    checkoutSessionId: order.checkoutSessionId,
    currencyCode: order.currencyCode,
    customerName: order.recipientName,
    lineItems: order.lines.map((line) => ({
      displayName: line.displayName,
      optionLabel: line.optionLabel,
      ...(line.preorder ? { preorder: { shipEstimate: line.preorder.shipEstimate } } : {}),
      productImage: null,
      quantity: line.quantity,
      storeItemSlug: line.storeItemSlug,
      variantId: line.variantId,
    })),
    orderReference: createCheckoutOrderReferenceToken({
      checkoutSessionId: order.checkoutSessionId,
      orderId: order.id,
      referenceDate: order.paidAt,
    }),
    paidAt: order.paidAt,
    shippingLocker: order.shippingLocker
      ? {
          lockerId: order.shippingLocker.locker_id,
          name: order.shippingLocker.locker_name_or_label,
          postalCode: order.shippingLocker.postal_code,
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

function deliveryAttemptResult(
  result: EmailOperationResult | NewsletterRegistrationResult,
): PaidOrderDeliveryAttemptResult {
  return result.status === 'sent' || result.status === 'registered'
    ? { kind: 'delivered', providerMessageId: null }
    : {
        kind: 'not_delivered',
        retryable: result.retryable,
        safeReason: result.providerSafeReason ?? 'unknown',
      };
}
