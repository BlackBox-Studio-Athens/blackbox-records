import { readCheckoutOrder, isAwaitingStock } from './read-checkout-order';
import { readRecentCheckoutOrders, type ReadRecentCheckoutOrdersQuery } from './read-recent-checkout-orders';
import { createPaidOrderDeliveryId, type PaidOrderDeliverySummary } from './paid-order-delivery';
import { processPaidOrderDelivery } from './paid-order-delivery-processing';
import { athensToday } from '../../../domain/commerce';
import {
  readPaidCheckoutFulfillment,
  type CheckoutOrderRecord,
  type OrderDispatch,
} from '../../../domain/commerce/repositories/spi';
import type { AppBindings } from '../../../platform/env';
import { D1OrderDispatchRepository } from '../../../infrastructure/persistence/d1-order-dispatch-repository';
import { D1PaidOrderDeliveryRepository } from '../../../infrastructure/persistence/d1-paid-order-delivery-repository';
import { createEmailRuntimeServices } from '../../../infrastructure/resend';
import { createBindingLogger, normalizeUnknownError } from '../../../platform/observability';
import {
  createPrismaClient,
  PrismaOrderStateRepository,
  PrismaStockRepository,
  readStaffOrderSummaryRows,
} from '../../../infrastructure/persistence/prisma';

export type InternalOrderRead = {
  awaitingStock: boolean;
  deliveries: PaidOrderDeliverySummary[];
  dispatch: OrderDispatch | null;
  order: CheckoutOrderRecord;
};

export type SetOrderDispatchResult =
  { kind: 'updated'; read: InternalOrderRead } | { kind: 'not_found' | 'not_ready' | 'conflict' };

type StaffOrderCount = { total: true; count: number } | { total: false; atLeast: number };

export type StaffOrderSummary = {
  toShip:
    | { kind: 'empty' }
    | { kind: 'unconfirmed' }
    | { kind: 'ready'; count: StaffOrderCount; oldest: { kind: 'known'; paidAt: string } | { kind: 'unknown' } };
  waitingForStock: StaffOrderCount;
  needsReview: StaffOrderCount;
};

function staffOrderCount(count: number, incomplete: boolean): StaffOrderCount {
  return incomplete ? { total: false, atLeast: count } : { total: true, count };
}

export async function readStaffOrderSummary(bindings: AppBindings, now: Date): Promise<StaffOrderSummary> {
  const { candidates, morePaid, needsReview, moreNeedsReview } = await readStaffOrderSummaryRows(
    bindings.COMMERCE_DB,
    athensToday(now),
  );
  const ready = candidates.filter(({ bucket }) => bucket === 'ready');
  const waiting = candidates.filter(({ bucket }) => bucket === 'waiting');
  const incomplete = morePaid || ready.length + waiting.length < candidates.length;
  const firstPossibleReady = candidates.find(({ bucket }) => bucket !== 'waiting');
  const paidAt = firstPossibleReady?.bucket === 'ready' && firstPossibleReady.paidAt;
  const oldest = paidAt ? new Date(paidAt) : null;
  let toShip: StaffOrderSummary['toShip'] = { kind: incomplete ? 'unconfirmed' : 'empty' };
  if (ready.length) {
    toShip = {
      kind: 'ready',
      count: staffOrderCount(ready.length, incomplete),
      oldest:
        oldest && Number.isFinite(oldest.getTime())
          ? { kind: 'known', paidAt: oldest.toISOString() }
          : { kind: 'unknown' },
    };
  }
  return {
    toShip,
    waitingForStock: staffOrderCount(waiting.length, incomplete),
    needsReview: staffOrderCount(needsReview, moreNeedsReview),
  };
}

export type StaffRecentlyShipped = {
  kind: 'orders_shipped';
  finishedAt: string;
  orderCount: number;
  shippingEmail: 'delivered' | 'partly_delivered' | 'not_delivered';
};

export async function readStaffRecentlyShipped(bindings: AppBindings, limit: number): Promise<StaffRecentlyShipped[]> {
  const dispatchLimit = 50;
  const repository = new D1OrderDispatchRepository(bindings.COMMERCE_DB);
  const dispatches = await repository.listRecentlyShipped(dispatchLimit + 1);
  const groups = new Map<string, { shippedAt: string; orderCount: number; delivered: number }>();
  // Dispatch has no batch ID. Only merge marks made by the same operator at the same instant.
  for (const [index, dispatch] of dispatches.entries()) {
    const key = JSON.stringify([dispatch.shippedAt, dispatch.updatedBy]);
    const group = groups.get(key);
    if (!group && groups.size === limit) break;
    // shortcut: exact counts cover up to 50 dispatch rows, add a durable batch summary if bulk dispatch needs more.
    if (index === dispatchLimit) throw new Error('Shipment group exceeds the read limit.');
    if (group) {
      group.orderCount++;
      group.delivered += dispatch.emailDelivered;
    } else {
      groups.set(key, { shippedAt: dispatch.shippedAt, orderCount: 1, delivered: dispatch.emailDelivered });
    }
  }
  return [...groups.values()].map(({ shippedAt, orderCount, delivered }) => ({
    kind: 'orders_shipped',
    finishedAt: new Date(shippedAt).toISOString(),
    orderCount,
    shippingEmail: delivered === orderCount ? 'delivered' : delivered === 0 ? 'not_delivered' : 'partly_delivered',
  }));
}

export function createInternalOrderServices(bindings: AppBindings) {
  const prisma = createPrismaClient(bindings);
  const orders = new PrismaOrderStateRepository(prisma);
  const stock = new PrismaStockRepository(prisma);
  const deliveries = new D1PaidOrderDeliveryRepository(bindings.COMMERCE_DB);
  const dispatches = new D1OrderDispatchRepository(bindings.COMMERCE_DB);

  const readCheckoutOrderWithFacts = async (checkoutSessionId: string): Promise<InternalOrderRead | null> => {
    const order = await readCheckoutOrder(orders, checkoutSessionId);
    if (!order) return null;

    return {
      awaitingStock: isAwaitingStock(order, await stock.listOpenPreorders()),
      deliveries: await deliveries.listSummaries([order.id]),
      dispatch: (await dispatches.listByOrderIds([order.id]))[0] ?? null,
      order,
    };
  };

  return {
    disconnect: async () => prisma.$disconnect(),
    readStoreFigures: (start: Date, end: Date) => orders.readStoreFigures(start, end),
    readCheckoutOrder: readCheckoutOrderWithFacts,
    setDispatch: async (
      checkoutSessionId: string,
      input: {
        shipped: boolean;
        expectedShipped: boolean;
        sendShippingEmail?: boolean;
        lockerUsed?: { lockerId: string; name: string };
        parcelNumbers?: string[];
        operatorEmail: string;
        at: Date;
      },
    ): Promise<SetOrderDispatchResult> => {
      const current = await readCheckoutOrderWithFacts(checkoutSessionId);
      if (!current) return { kind: 'not_found' };
      // Only complete paid orders can be dispatched; undo stays available for the same orders.
      if (readPaidCheckoutFulfillment(current.order).kind !== 'current') return { kind: 'not_ready' };
      if ((await dispatches.set({ ...input, orderId: current.order.id })) === 'conflict') return { kind: 'conflict' };
      const savedDispatch = (await dispatches.listByOrderIds([current.order.id]))[0];
      if (input.shipped && !savedDispatch?.shippingEmailSuppressed) {
        const logger = createBindingLogger(bindings);
        try {
          const emailRuntime = createEmailRuntimeServices(bindings);
          await processPaidOrderDelivery({
            ...emailRuntime,
            attemptedAt: input.at,
            deliveryId: createPaidOrderDeliveryId(current.order.id, 'shopper_shipping'),
            dispatches,
            logger,
            orders,
            repository: deliveries,
          });
        } catch (error) {
          // The committed shipment stays successful; its durable email is recoverable by the schedule.
          logger.error({ ...normalizeUnknownError(error), event: 'order_shipping_email_delivery', status: 'failed' });
        }
      }
      const read = await readCheckoutOrderWithFacts(checkoutSessionId);
      return read ? { kind: 'updated', read } : { kind: 'not_found' };
    },
    readRecentCheckoutOrders: async (query: ReadRecentCheckoutOrdersQuery): Promise<InternalOrderRead[]> => {
      const recentOrders = await readRecentCheckoutOrders(orders, query);
      const deliverySummaries = await deliveries.listSummaries(recentOrders.map(({ id }) => id));
      const dispatchRecords = await dispatches.listByOrderIds(recentOrders.map(({ id }) => id));
      const openPreorders = recentOrders.length ? await stock.listOpenPreorders() : [];

      return recentOrders.map((order) => ({
        awaitingStock: isAwaitingStock(order, openPreorders),
        deliveries: deliverySummaries.filter((delivery) => delivery.orderId === order.id),
        dispatch: dispatchRecords.find((dispatch) => dispatch.orderId === order.id) ?? null,
        order,
      }));
    },
  };
}

export async function readStoreStats(bindings: AppBindings, range: '7d' | '30d', now: Date) {
  const days = range === '7d' ? 7 : 30;
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const previousStart = new Date(start);
  previousStart.setUTCDate(previousStart.getUTCDate() - days);
  const services = createInternalOrderServices(bindings);
  try {
    const current = await services.readStoreFigures(start, now);
    const previous = await services.readStoreFigures(previousStart, start);
    return { range, generatedAt: now.toISOString(), currencyCode: 'EUR' as const, current, previous };
  } finally {
    await services.disconnect();
  }
}

export async function readStoreReportData(
  bindings: AppBindings,
  start: Date,
  end: Date,
  filters: { item?: string | undefined; format?: string | undefined },
  details = true,
) {
  const prisma = createPrismaClient(bindings);
  try {
    return await new PrismaOrderStateRepository(prisma).readStatsReport(start, end, filters, details);
  } finally {
    await prisma.$disconnect();
  }
}
