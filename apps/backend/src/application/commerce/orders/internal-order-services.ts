import { readCheckoutOrder, isAwaitingStock } from './read-checkout-order';
import { readRecentCheckoutOrders, type ReadRecentCheckoutOrdersQuery } from './read-recent-checkout-orders';
import { composePaidOrderShippingEmail, readEmailPresentation, type EmailPresentation } from '../../email';
import { createPaidOrderDeliveryId, toPaidOrderEmailInput, type PaidOrderDeliverySummary } from './paid-order-delivery';
import { CORRECTION_WINDOW_MS, processPaidOrderDelivery } from './paid-order-delivery-processing';
import { athensToday } from '../../../domain/commerce';
import {
  readPaidCheckoutFulfillment,
  type CheckoutOrderRecord,
  type CurrentPaidCheckoutOrder,
  type OrderDispatch,
  type SavedShippingEmail,
  type ShippingEmailCopy,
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

/** What Staff enter for the shipping email or a correction. */
export type ShippingEmailFacts = {
  lockerUsed?: { lockerId: string; name: string } | undefined;
  parcelNumbers?: string[] | undefined;
  lockerChangeReason?: 'locker_full' | 'other' | undefined;
  note?: string | undefined;
};

export type ShippingEmailStatus = 'sent' | 'pending' | 'needs_review';
export type StaffShippingEmail = SavedShippingEmail & { status: ShippingEmailStatus };

export type CorrectShippingResult =
  { kind: 'updated'; read: InternalOrderRead } | { kind: 'not_found' | 'not_ready' | 'unchanged' | 'conflict' };

function composeShippingEmail(
  presentation: EmailPresentation,
  order: CurrentPaidCheckoutOrder,
  facts: ShippingEmailFacts,
  correction?: { locker: boolean; parcels: boolean },
): ShippingEmailCopy {
  const { subject, html, text } = composePaidOrderShippingEmail(presentation, {
    ...toPaidOrderEmailInput(order),
    lockerUsed: facts.lockerUsed ?? null,
    parcelNumbers: facts.parcelNumbers ?? [],
    lockerChangeReason: facts.lockerChangeReason,
    staffNote: facts.note,
    correction,
  });
  return { recipient: order.shopperEmail, subject, html, text };
}

/** What a correction changes, or null when the order has no sent shipping email to correct. */
function shippingCorrection({ deliveries, dispatch }: InternalOrderRead, facts: ShippingEmailFacts) {
  const sent = deliveries.some(({ kind, status }) => kind === 'shopper_shipping' && status === 'delivered');
  if (!sent || !dispatch?.shippedAt) return null;
  return {
    locker: (dispatch.lockerUsed?.lockerId ?? null) !== (facts.lockerUsed?.lockerId ?? null),
    parcels: JSON.stringify(dispatch.parcelNumbers) !== JSON.stringify(facts.parcelNumbers ?? []),
  };
}

/**
 * What staff may do with the latest correction: `retry_only` while the provider may have sent it and still
 * recognizes a repeat, `retry` when it certainly did not go out, `wait` while it is queued.
 */
function correctionState(
  { deliveries, dispatch }: InternalOrderRead,
  at: Date,
): 'free' | 'wait' | 'retry' | 'retry_only' {
  const correction = deliveries.find(({ kind }) => kind === 'shopper_shipping_correction');
  if (correction?.status === 'pending') return 'wait';
  if (correction?.status !== 'needs_review' || !correction.needsReviewAt || !dispatch) return 'free';
  // A later undo or re-mark replaced what this correction says.
  if (correction.safeReason === 'dispatch_undone' || correction.needsReviewAt < new Date(dispatch.updatedAt))
    return 'free';
  const uncertain =
    correction.safeReason === 'provider_outcome_unknown' ||
    // The expiring claim itself counts as one attempt and never reaches the provider.
    (correction.safeReason === 'delivery_window_expired' && correction.attemptCount > 1);
  if (!uncertain) return 'retry';
  return at.getTime() - correction.createdAt.getTime() < CORRECTION_WINDOW_MS ? 'retry_only' : 'free';
}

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

  const presentation = readEmailPresentation(bindings);

  /** The committed dispatch record stays saved; its durable email is recoverable by the schedule. */
  const deliverNow = async (orderId: string, kind: 'shopper_shipping' | 'shopper_shipping_correction', at: Date) => {
    const logger = createBindingLogger(bindings);
    try {
      await processPaidOrderDelivery({
        ...createEmailRuntimeServices(bindings),
        attemptedAt: at,
        deliveryId: createPaidOrderDeliveryId(orderId, kind),
        dispatches,
        logger,
        orders,
        repository: deliveries,
      });
    } catch (error) {
      logger.error({ ...normalizeUnknownError(error), event: 'order_shipping_email_delivery', status: 'failed' });
    }
  };

  return {
    disconnect: async () => prisma.$disconnect(),
    /** The exact message Staff would send now. Reads only. */
    previewShippingEmail: async (
      checkoutSessionId: string,
      { correction, ...facts }: ShippingEmailFacts & { correction: boolean },
    ): Promise<{ kind: 'ready'; email: ShippingEmailCopy } | { kind: 'not_found' | 'not_ready' }> => {
      const current = await readCheckoutOrderWithFacts(checkoutSessionId);
      if (!current) return { kind: 'not_found' };
      const fulfillment = readPaidCheckoutFulfillment(current.order);
      const changes = correction ? shippingCorrection(current, facts) : undefined;
      if (fulfillment.kind !== 'current' || changes === null) return { kind: 'not_ready' };
      return { kind: 'ready', email: composeShippingEmail(presentation, fulfillment.order, facts, changes) };
    },
    listShippingEmails: async (checkoutSessionId: string): Promise<StaffShippingEmail[] | null> => {
      const current = await readCheckoutOrderWithFacts(checkoutSessionId);
      if (!current) return null;
      const emails = await dispatches.listShippingEmails(current.order.id);
      return emails.map((email) => {
        const latest = emails.findLast(({ kind }) => kind === email.kind) === email;
        const pending = current.deliveries.some(({ kind, status }) => kind === email.kind && status === 'pending');
        return { ...email, status: email.sentAt ? 'sent' : latest && pending ? 'pending' : 'needs_review' };
      });
    },
    correctShipping: async (
      checkoutSessionId: string,
      {
        expectedUpdatedAt,
        operatorEmail,
        at,
        ...facts
      }: ShippingEmailFacts & { expectedUpdatedAt: string; operatorEmail: string; at: Date },
    ): Promise<CorrectShippingResult> => {
      const current = await readCheckoutOrderWithFacts(checkoutSessionId);
      if (!current) return { kind: 'not_found' };
      const fulfillment = readPaidCheckoutFulfillment(current.order);
      const changes = shippingCorrection(current, facts);
      if (fulfillment.kind !== 'current' || !changes) return { kind: 'not_ready' };
      if (current.dispatch?.updatedAt !== expectedUpdatedAt) return { kind: 'conflict' };
      const orderId = current.order.id;
      const state = correctionState(current, at);
      if (state === 'wait') return { kind: 'conflict' };
      const expectedCorrectionAt =
        current.deliveries.find(({ kind }) => kind === 'shopper_shipping_correction')?.updatedAt.toISOString() ?? null;
      if (!changes.locker && !changes.parcels && !facts.note) {
        if (state === 'free' || !expectedCorrectionAt) return { kind: 'unchanged' };
        const queued = await dispatches.retryCorrection({
          orderId,
          expectedUpdatedAt,
          expectedCorrectionAt,
          uncertain: state === 'retry_only',
          at,
        });
        if (queued === 'conflict') return { kind: 'conflict' };
        await deliverNow(orderId, 'shopper_shipping_correction', at);
        const read = await readCheckoutOrderWithFacts(checkoutSessionId);
        return read ? { kind: 'updated', read } : { kind: 'not_found' };
      }
      if (state === 'retry_only') return { kind: 'conflict' };
      const saved = await dispatches.correct({
        orderId,
        lockerUsed: facts.lockerUsed ?? null,
        parcelNumbers: facts.parcelNumbers ?? [],
        expectedUpdatedAt,
        expectedCorrectionAt,
        email: composeShippingEmail(presentation, fulfillment.order, facts, changes),
        operatorEmail,
        at,
      });
      if (saved === 'conflict') return { kind: 'conflict' };
      await deliverNow(orderId, 'shopper_shipping_correction', at);
      const read = await readCheckoutOrderWithFacts(checkoutSessionId);
      return read ? { kind: 'updated', read } : { kind: 'not_found' };
    },
    readStoreFigures: (start: Date, end: Date) => orders.readStoreFigures(start, end),
    readCheckoutOrder: readCheckoutOrderWithFacts,
    setDispatch: async (
      checkoutSessionId: string,
      input: {
        shipped: boolean;
        expectedShipped: boolean;
        sendShippingEmail?: boolean;
        operatorEmail: string;
        at: Date;
      } & ShippingEmailFacts,
    ): Promise<SetOrderDispatchResult> => {
      const current = await readCheckoutOrderWithFacts(checkoutSessionId);
      if (!current) return { kind: 'not_found' };
      // Only complete paid orders can be dispatched; undo stays available for the same orders.
      const fulfillment = readPaidCheckoutFulfillment(current.order);
      if (fulfillment.kind !== 'current') return { kind: 'not_ready' };
      const { lockerChangeReason: _reason, note: _note, lockerUsed, parcelNumbers, ...mark } = input;
      const shippingEmail =
        input.shipped && input.sendShippingEmail !== false
          ? composeShippingEmail(presentation, fulfillment.order, input)
          : undefined;
      const saved = await dispatches.set({
        ...mark,
        ...(lockerUsed ? { lockerUsed } : {}),
        ...(parcelNumbers ? { parcelNumbers } : {}),
        ...(shippingEmail ? { shippingEmail } : {}),
        orderId: current.order.id,
      });
      if (saved === 'conflict') return { kind: 'conflict' };
      const savedDispatch = (await dispatches.listByOrderIds([current.order.id]))[0];
      if (input.shipped && !savedDispatch?.shippingEmailSuppressed) {
        await deliverNow(current.order.id, 'shopper_shipping', input.at);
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
