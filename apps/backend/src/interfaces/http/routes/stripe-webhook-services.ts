import {
  applyNonPaidCheckoutReconciliation,
  applyPaidCheckoutReconciliation,
  processPaidOrderDeliveriesForOrder,
  type ApplyNonPaidCheckoutReconciliationResult,
  type ApplyPaidCheckoutReconciliationResult,
  type CheckoutOrderPaid,
} from '../../../application/commerce/orders';
import {
  CatalogReconciler,
  createRuntimeCatalogProductProjectionReader,
} from '../../../application/commerce/catalog-sync';
import { reconcileCheckoutSession, type CheckoutReconciliation } from '../../../application/commerce/checkout';
import { EmailConfigurationError } from '../../../application/email';
import { readPaidCheckoutFulfillment, type StoreItemOptionRecord } from '../../../domain/commerce/repositories/spi';
import { parseCheckoutSessionId } from '../../../domain/commerce';
import { productEnvironmentProfileFromBindings, type AppBindings } from '../../../platform/env';
import type { AppLogger } from '../../../platform/observability';
import { createBindingLogger } from '../../../platform/observability';
import { createStripeCatalogGateway, createStripeCheckoutGateway } from '../../../infrastructure/stripe';
import {
  createPrismaClient,
  PrismaOrderStateRepository,
  PrismaStoreItemOptionRepository,
  PrismaStoreOfferSnapshotRepository,
  PrismaVariantStripeMappingRepository,
  PrismaStripeCatalogWebhookEventRepository,
} from '../../../infrastructure/persistence/prisma';
import { D1PaidCheckoutFinalizationRepository } from './d1-paid-checkout-finalization-repository';
import { D1CheckoutStockHoldRepository } from '../../../infrastructure/persistence/d1-checkout-stock-hold-repository';
import { D1PaidOrderDeliveryRepository } from '../../../infrastructure/persistence/d1-paid-order-delivery-repository';
import { createEmailRuntimeServices } from '../../../infrastructure/resend';

export function createStripeWebhookServices(bindings: AppBindings, logger: AppLogger = createBindingLogger(bindings)) {
  const productEnvironmentProfile = productEnvironmentProfileFromBindings(bindings);
  const prisma = createPrismaClient(bindings);
  const orders = new PrismaOrderStateRepository(prisma);
  const paidCheckoutFinalizer = new D1PaidCheckoutFinalizationRepository(bindings.COMMERCE_DB);
  const paidOrderDeliveries = new D1PaidOrderDeliveryRepository(bindings.COMMERCE_DB);
  const checkoutHolds = new D1CheckoutStockHoldRepository(bindings.COMMERCE_DB);
  const storeItems = new PrismaStoreItemOptionRepository(prisma);
  const storeOfferSnapshots = new PrismaStoreOfferSnapshotRepository(prisma);
  const variantStripeMappings = new PrismaVariantStripeMappingRepository(prisma);
  const catalogWebhookEvents = new PrismaStripeCatalogWebhookEventRepository(prisma);
  const productProjections = createRuntimeCatalogProductProjectionReader(
    storeItems,
    productEnvironmentProfile.workerDeploymentTarget,
  );
  const checkoutGateway = createStripeCheckoutGateway(bindings);
  const catalogReconciler = new CatalogReconciler({
    environment: productEnvironmentProfile.workerDeploymentTarget,
    storeItems,
    storeOfferSnapshots,
    stripeCatalog: createStripeCatalogGateway(bindings),
    variantStripeMappings,
  });

  return {
    applyNonPaidCheckoutReconciliation: (
      reconciliation: CheckoutReconciliation,
    ): Promise<ApplyNonPaidCheckoutReconciliationResult> => applyNonPaidCheckoutReconciliation(orders, reconciliation),
    applyPaidCheckoutReconciliation: (
      reconciliation: CheckoutReconciliation,
    ): Promise<ApplyPaidCheckoutReconciliationResult> =>
      Promise.all([
        checkoutGateway.readCheckoutSession(reconciliation.source.checkoutSessionId),
        checkoutGateway.readCheckoutSessionLineItems(reconciliation.source.checkoutSessionId),
      ]).then(async ([session, lineItems]) => {
        if (session.monetary && session.orderId) {
          const reserved = await checkoutHolds.hasShowcaseReservation(session.orderId);
          if (reserved !== (session.monetary.showcasePromotionVerified === true)) {
            session.monetary.showcasePromotionVerified = false;
          }
        }
        const providerReconciliation = reconcileCheckoutSession(session);
        if (
          session.checkoutSessionId !== reconciliation.source.checkoutSessionId ||
          providerReconciliation.recommendedOrderStatus !== 'paid'
        ) {
          throw new Error('Paid Checkout Session evidence is unavailable.');
        }
        return applyPaidCheckoutReconciliation(
          orders,
          paidCheckoutFinalizer,
          providerReconciliation,
          new Date(),
          lineItems,
        );
      }),
    disconnect: async () => prisma.$disconnect(),
    logger,
    findStoreItemByStripeProductId: async (productId: string) => {
      const mapping = await variantStripeMappings.findByStripeProductId(productId);
      return mapping ? storeItems.findByVariantId(mapping.variantId) : null;
    },
    markCatalogEventFailed: catalogWebhookEvents.markCatalogEventFailed.bind(catalogWebhookEvents),
    markCatalogEventSucceeded: catalogWebhookEvents.markCatalogEventSucceeded.bind(catalogWebhookEvents),
    publishCheckoutOrderPaid: async (event: CheckoutOrderPaid): Promise<void> => {
      const persistedOrder = await orders.findById(event.orderId);
      const paidFulfillment = persistedOrder ? readPaidCheckoutFulfillment(persistedOrder) : null;

      if (paidFulfillment?.kind !== 'current') {
        logger.warn({
          event: 'paid_order_delivery_outcome',
          orderReference: event.orderReference,
          safeReason: 'incomplete_paid_fulfillment',
          status: 'needs_review',
        });

        return;
      }

      try {
        const emailRuntime = createEmailRuntimeServices(bindings);

        await processPaidOrderDeliveriesForOrder({
          config: emailRuntime.config,
          logger,
          order: paidFulfillment.order,
          provider: emailRuntime.provider,
          repository: paidOrderDeliveries,
        });
      } catch (error) {
        logger.warn({
          event: 'paid_order_delivery_outcome',
          orderReference: event.orderReference,
          safeReason: error instanceof EmailConfigurationError ? error.safeReason : 'unknown',
          status: 'pending',
        });
      }
    },
    recoverCheckoutOrderSession: (orderId: string, checkoutSessionId: string, checkoutExpiresAt?: Date) =>
      checkoutHolds.recoverCheckoutSession(
        orderId,
        parseCheckoutSessionId(checkoutSessionId),
        new Date(),
        checkoutExpiresAt,
      ),
    recordCatalogWebhookEvent: catalogWebhookEvents.recordCatalogEvent.bind(catalogWebhookEvents),
    reconcileCatalogVariant: async (storeItem: StoreItemOptionRecord) =>
      catalogReconciler.reconcileVariant(storeItem, {
        apply: true,
        applyProductProjection: false,
        productProjection: await productProjections.findByStoreItem(storeItem),
      }),
  };
}
