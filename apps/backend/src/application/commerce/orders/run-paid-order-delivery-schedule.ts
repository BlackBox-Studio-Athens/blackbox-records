import {
  drainDueAvailabilityAlerts,
  drainDuePaidOrderDeliveries,
  drainDuePreorderEstimateNotices,
  drainWithdrawalDeliveries,
  SCHEDULED_DELIVERY_LIMIT,
  type ProcessPaidOrderDeliveryResult,
  type StoreItemNameReader,
} from './';
import { createFeatureFlagReader, parseBooleanOverride } from '../checkout/feature-flags';
import type { AppBindings } from '../../../platform/env';
import { createBindingLogger, normalizeUnknownError } from '../../../platform/observability';
import { D1AvailabilityAlertRepository } from '../../../infrastructure/persistence/d1-availability-alert-repository';
import { D1EmailConsentRepository } from '../../../infrastructure/persistence/d1-email-consent-repository';
import { D1PaidOrderDeliveryRepository } from '../../../infrastructure/persistence/d1-paid-order-delivery-repository';
import { D1OrderDispatchRepository } from '../../../infrastructure/persistence/d1-order-dispatch-repository';
import { D1OrderWithdrawalRepository } from '../../../infrastructure/persistence/d1-order-withdrawal-repository';
import { D1PreorderEstimateDeliveryRepository } from '../../../infrastructure/persistence/d1-preorder-estimate-delivery-repository';
import { createPrismaClient, PrismaOrderStateRepository } from '../../../infrastructure/persistence/prisma';
import { createEmailRuntimeServices } from '../../../infrastructure/resend';

type ScheduledDeliveryEvent =
  | 'paid_order_delivery_schedule_outcome'
  | 'preorder_estimate_notice_schedule_outcome'
  | 'withdrawal_delivery_schedule_outcome'
  | 'availability_alert_schedule_outcome';

export async function runPaidOrderDeliverySchedule(
  bindings: AppBindings,
  scheduledAt: Date,
  options: { itemNames?: StoreItemNameReader } = {},
): Promise<ProcessPaidOrderDeliveryResult[]> {
  const logger = createBindingLogger(bindings);
  const prisma = createPrismaClient(bindings);
  let event: ScheduledDeliveryEvent = 'paid_order_delivery_schedule_outcome';

  try {
    // Cleanup must still run when provider credentials are unavailable.
    await new D1EmailConsentRepository(bindings.COMMERCE_DB).prune(scheduledAt);
    const emailRuntime = createEmailRuntimeServices(bindings);
    const orders = new PrismaOrderStateRepository(prisma);
    const results = await drainDuePaidOrderDeliveries({
      attemptedAt: scheduledAt,
      config: emailRuntime.config,
      dispatches: new D1OrderDispatchRepository(bindings.COMMERCE_DB),
      logger,
      orders,
      provider: emailRuntime.provider,
      repository: new D1PaidOrderDeliveryRepository(bindings.COMMERCE_DB),
    });

    if (results.length > 0) {
      logger.info({
        deliveredCount: countResults(results, 'delivered'),
        event,
        leaseLostCount: countResults(results, 'lease_lost'),
        needsReviewCount: countResults(results, 'needs_review'),
        processedCount: results.length,
        rescheduledCount: countResults(results, 'rescheduled'),
        status: 'completed',
      });
    }

    event = 'preorder_estimate_notice_schedule_outcome';
    const notices = await drainDuePreorderEstimateNotices({
      attemptedAt: scheduledAt,
      config: emailRuntime.config,
      limit: SCHEDULED_DELIVERY_LIMIT - results.length,
      orders,
      provider: emailRuntime.provider,
      repository: new D1PreorderEstimateDeliveryRepository(bindings.COMMERCE_DB),
    });
    if (notices.length > 0) {
      logger.info({
        deliveredCount: countResults(notices, 'delivered'),
        event,
        leaseLostCount: countResults(notices, 'lease_lost'),
        needsReviewCount: countResults(notices, 'needs_review'),
        processedCount: notices.length,
        rescheduledCount: countResults(notices, 'rescheduled'),
        status: 'completed',
      });
    }

    event = 'withdrawal_delivery_schedule_outcome';
    const withdrawals = await drainWithdrawalDeliveries({
      ...emailRuntime,
      repository: new D1OrderWithdrawalRepository(bindings.COMMERCE_DB),
      now: scheduledAt,
      limit: Math.max(0, SCHEDULED_DELIVERY_LIMIT - results.length - notices.length),
      logger,
    });
    if (withdrawals > 0) logger.info({ event, processedCount: withdrawals, status: 'completed' });

    // Alerts run last and only in the rows order email left, so they never delay it.
    event = 'availability_alert_schedule_outcome';
    const availabilityAlertsEnabled =
      emailRuntime.config.productEnvironmentProfile.productEnvironment !== 'PRD' ||
      (parseBooleanOverride(bindings.PRD_AVAILABILITY_ALERTS_APPROVED) === true &&
        (await createFeatureFlagReader(bindings, logger).isNativeCheckoutEnabled()));
    const alerts = await drainDueAvailabilityAlerts({
      attemptedAt: scheduledAt,
      config: emailRuntime.config,
      ...(options.itemNames ? { itemNames: options.itemNames } : {}),
      // A zero limit still expires old requests without claiming alerts or consuming send budget.
      limit: availabilityAlertsEnabled ? SCHEDULED_DELIVERY_LIMIT - results.length - notices.length - withdrawals : 0,
      logger,
      provider: emailRuntime.provider,
      repository: new D1AvailabilityAlertRepository(bindings.COMMERCE_DB),
    });
    const { budgetExhausted, ...alertCounts } = alerts;
    if (budgetExhausted || Object.values(alertCounts).some((count) => count > 0)) {
      logger.info({ ...alerts, event, status: 'completed' });
    }

    return results;
  } catch (error) {
    logger.error({
      ...normalizeUnknownError(error),
      event,
      status: 'failed',
    });
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

function countResults(results: ProcessPaidOrderDeliveryResult[], kind: ProcessPaidOrderDeliveryResult['kind']): number {
  return results.filter((result) => result.kind === kind).length;
}
