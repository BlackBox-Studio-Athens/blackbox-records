import { createProviderSafeTag } from './idempotency';
import {
  buildPaidOrderOpsEmail,
  buildPaidOrderShopperEmail,
  buildPaidOrderShippingEmail,
  type ShopperNotificationStatus,
} from './paid-order-templates';
import { routeTransactionalEmailRecipient } from './routing';
import { sendTransactionalEmail } from './transactional-email';
import type { EmailPresentation } from './config';
import type { EmailProviderGateway } from './spi';
import type {
  EmailMessageContent,
  EmailOperationResult,
  EmailRuntimeConfig,
  PaidOrderEmailInput,
  PaidOrderEmailNotificationResult,
} from './types';

type EmailOutcomeLogger = Pick<Console, 'info' | 'warn'>;

type PaidOrderEmailSendInput = {
  config: EmailRuntimeConfig;
  logger?: EmailOutcomeLogger;
  order: PaidOrderEmailInput;
  provider: EmailProviderGateway;
};

const PAID_ORDER_SHOPPER_PURPOSE = 'paid-order-shopper';
const PAID_ORDER_OPS_PURPOSE = 'paid-order-ops';
const PAID_ORDER_SHIPPING_PURPOSE = 'paid-order-shipping';
const PAID_ORDER_SHIPPING_CORRECTION_PURPOSE = 'paid-order-shipping-correction';

export async function sendPaidOrderEmailNotifications(
  input: PaidOrderEmailSendInput,
): Promise<PaidOrderEmailNotificationResult> {
  const shopper = await sendPaidOrderShopperEmail(input);
  const ops = await sendPaidOrderOpsEmail({
    ...input,
    shopperNotification: toShopperNotificationStatus(shopper),
  });

  return {
    ops,
    shopper,
  };
}

export async function sendPaidOrderOpsEmail(
  input: PaidOrderEmailSendInput & { shopperNotification?: ShopperNotificationStatus },
): Promise<EmailOperationResult> {
  const result = await sendTransactionalEmail(input.provider, input.config, {
    content: buildPaidOrderOpsEmail({
      brand: {
        homeUrl: input.config.emailBrandHomeUrl,
        logoUrl: input.config.emailBrandLogoUrl,
      },
      order: input.order,
      recipient: routeTransactionalEmailRecipient(input.config, input.config.opsToEmail),
      shopperNotification: input.shopperNotification,
    }),
    idempotencyEntityId: input.order.checkoutSessionId,
    purpose: PAID_ORDER_OPS_PURPOSE,
    tags: createPaidOrderTags(input.order, 'ops'),
    to: input.config.opsToEmail,
  });
  logPaidOrderEmailOutcome(input.logger ?? console, input.order, PAID_ORDER_OPS_PURPOSE, result);

  return result;
}

export async function sendPaidOrderShopperEmail(input: PaidOrderEmailSendInput): Promise<EmailOperationResult> {
  const result = await sendTransactionalEmail(input.provider, input.config, {
    content: buildPaidOrderShopperEmail({
      brand: {
        homeUrl: input.config.emailBrandHomeUrl,
        logoUrl: input.config.emailBrandLogoUrl,
      },
      order: input.order,
      recipient: routeTransactionalEmailRecipient(input.config, input.order.shopperContact.email),
      replyToEmail: input.config.replyToEmail,
    }),
    idempotencyEntityId: input.order.checkoutSessionId,
    purpose: PAID_ORDER_SHOPPER_PURPOSE,
    tags: createPaidOrderTags(input.order, 'shopper'),
    to: input.order.shopperContact.email,
  });
  logPaidOrderEmailOutcome(input.logger ?? console, input.order, PAID_ORDER_SHOPPER_PURPOSE, result);

  return result;
}

/** The shipping message as the shopper will get it, for Staff to check and for the copy saved with the order. */
export function composePaidOrderShippingEmail(
  config: EmailPresentation,
  order: PaidOrderEmailInput,
): EmailMessageContent {
  return buildPaidOrderShippingEmail({
    brand: { homeUrl: config.emailBrandHomeUrl, logoUrl: config.emailBrandLogoUrl },
    order,
    replyToEmail: config.replyToEmail,
  });
}

/** Sends the saved copy; an email queued before copies were kept is rendered from the order. */
export async function sendPaidOrderShippingEmail(
  input: PaidOrderEmailSendInput & {
    saved?: { id: string; correction: boolean; recipient: string; content: EmailMessageContent } | undefined;
  },
): Promise<EmailOperationResult> {
  const { saved } = input;
  // A correction needs its own identity, or the provider would drop it as a repeat of the first email.
  const purpose = saved?.correction ? PAID_ORDER_SHIPPING_CORRECTION_PURPOSE : PAID_ORDER_SHIPPING_PURPOSE;
  const result = await sendTransactionalEmail(input.provider, input.config, {
    content: saved?.content ?? composePaidOrderShippingEmail(input.config, input.order),
    idempotencyEntityId: saved?.correction ? saved.id : input.order.checkoutSessionId,
    purpose,
    tags: createPaidOrderTags(input.order, 'shopper'),
    to: saved?.recipient ?? input.order.shopperContact.email,
  });
  logPaidOrderEmailOutcome(input.logger ?? console, input.order, purpose, result);

  return result;
}

function createPaidOrderTags(order: PaidOrderEmailInput, audience: 'ops' | 'shopper') {
  return [
    createProviderSafeTag({ name: 'category', value: 'paid-order' }),
    createProviderSafeTag({ name: 'audience', value: audience }),
    createProviderSafeTag({ name: 'order_reference', value: order.orderReference }),
  ];
}

function toShopperNotificationStatus(result: EmailOperationResult): ShopperNotificationStatus {
  if (result.status === 'sent') {
    return {
      status: 'sent',
    };
  }

  return {
    reason: result.providerSafeReason ?? 'unknown',
    status: 'failed',
  };
}

function logPaidOrderEmailOutcome(
  logger: EmailOutcomeLogger,
  order: PaidOrderEmailInput,
  purpose: string,
  result: EmailOperationResult,
): void {
  const outcome = {
    event: 'paid_order_email_outcome',
    idempotencyKey: result.idempotencyKey,
    orderReference: order.orderReference,
    purpose,
    safeReason: result.status === 'failed' ? (result.providerSafeReason ?? 'unknown') : undefined,
    status: result.status,
  };

  if (result.status === 'sent') {
    logger.info(outcome);
  } else {
    logger.warn(outcome);
  }
}
