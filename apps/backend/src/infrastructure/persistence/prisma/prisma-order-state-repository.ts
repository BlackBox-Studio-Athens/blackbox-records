import type {
  CheckoutOrderLineRecord,
  CheckoutOrderRecord,
  CheckoutOrderTransitionInput,
  CreatePendingCheckoutOrderInput,
  ListRecentCheckoutOrdersInput,
  OrderStateRepository,
  OrderStatus,
} from '../../../domain/commerce/repositories/spi';
import {
  createCartQuantity,
  parseCheckoutSessionId,
  parsePaymentIntentId,
  parseStoreItemSlug,
  parseStripePriceId,
  parsePreorderShipEstimate,
  parseVariantId,
} from '../../../domain/commerce';
import type { PrismaClient } from '../../../generated/prisma/client';
import { PrismaStockRepository } from './prisma-stock-repository';
import { readStoreReportData } from './store-report';

type PrismaOrderStateClient = Pick<PrismaClient, 'checkoutOrder' | 'stock' | '$executeRawUnsafe' | '$queryRawUnsafe'>;

const STAFF_ORDER_LIMIT = 50;
const STAFF_ORDER_LINE_LIMIT = 100;

export async function readStaffOrderSummaryRows(db: Pick<D1Database, 'prepare' | 'batch'>, today: string) {
  const [paid, needsReview] = await db.batch<{
    bucket: 'ready' | 'waiting' | 'unclassified';
    paidAt: string | null;
  }>([
    db
      .prepare(
        `SELECT candidate."paidAt",
          (
            SELECT CASE
              WHEN MAX(CASE WHEN line."preorderStartedAt" IS NOT NULL THEN EXISTS (
                SELECT 1 FROM "Stock" AS stock
                WHERE stock."variantId" = line."variantId"
                  AND stock."preorderStartedAt" = line."preorderStartedAt"
                  AND (stock."preorderShipDate" IS NULL OR stock."preorderShipDate" > ?)
              ) ELSE 0 END) = 1 THEN 'waiting'
              WHEN COUNT(*) > ? THEN 'unclassified'
              ELSE 'ready'
            END
            FROM (
              SELECT "variantId", "preorderStartedAt" FROM "CheckoutOrderLine"
              WHERE "orderId" = candidate."id" LIMIT ?
            ) AS line
          ) AS bucket
        FROM "CheckoutOrder" AS candidate INDEXED BY "CheckoutOrder_staff_todo_idx"
        WHERE candidate."status" = 'paid' AND candidate."dispatchShipped" = 0
        ORDER BY candidate."paidAt", candidate."id" LIMIT ?`,
      )
      .bind(today, STAFF_ORDER_LINE_LIMIT, STAFF_ORDER_LINE_LIMIT + 1, STAFF_ORDER_LIMIT + 1),
    db
      .prepare('SELECT "id" FROM "CheckoutOrder" WHERE "status" = \'needs_review\' LIMIT ?')
      .bind(STAFF_ORDER_LIMIT + 1),
  ]);
  const candidates = paid!.results;
  return {
    candidates: candidates.slice(0, STAFF_ORDER_LIMIT),
    morePaid: candidates.length > STAFF_ORDER_LIMIT,
    needsReview: Math.min(needsReview!.results.length, STAFF_ORDER_LIMIT),
    moreNeedsReview: needsReview!.results.length > STAFF_ORDER_LIMIT,
  };
}

function mapCheckoutOrder(record: {
  acceptedDeliveryAmountMinor?: number | null;
  acceptedParcelTier?: string | null;
  monetaryPolicyReference?: string | null;
  merchandiseGrossMinor?: number | null;
  deliveryGrossMinor?: number | null;
  deliveryVatMinor?: number | null;
  totalVatMinor?: number | null;
  amountTotalMinor: number | null;
  checkoutSessionId: string | null;
  checkoutUrl?: string | null;
  checkoutCancelUrl?: string | null;
  checkoutSuccessUrl?: string | null;
  idempotencyKeyDigest?: string | null;
  idempotencyFingerprint?: string | null;
  idempotencyEnvironment?: string | null;
  checkoutProviderClaimToken?: string | null;
  checkoutProviderLeaseUntil?: string | null;
  checkoutExpiresAt: Date;
  createdAt: Date;
  currencyCode: string | null;
  id: string;
  needsReviewAt: Date | null;
  needsReviewReason: string | null;
  newsletterConsentAt: Date | null;
  newsletterConsentCopyVersion: string | null;
  newsletterOptIn: boolean | null;
  notPaidAt: Date | null;
  paidAt: Date | null;
  recipientName: string | null;
  shopperEmail: string | null;
  shopperPhone: string | null;
  shippingAddressCity: string | null;
  shippingAddressCountryCode: string | null;
  shippingAddressLine1: string | null;
  shippingAddressLine2: string | null;
  shippingAddressPostalCode: string | null;
  shippingAddressState: string | null;
  shippingLockerCountryCode: string | null;
  shippingLockerId: string | null;
  shippingLockerNameOrLabel: string | null;
  shippingLockerAddressLine: string | null;
  shippingLockerPostalCode: string | null;
  status: OrderStatus;
  statusUpdatedAt: Date;
  storeItemSlug: string;
  stripePaymentIntentId: string | null;
  updatedAt: Date;
  variantId: string;
  lines?: CheckoutOrderLineRecord[];
}): CheckoutOrderRecord {
  return {
    amountTotalMinor: record.amountTotalMinor,
    acceptedDeliveryAmountMinor: record.acceptedDeliveryAmountMinor ?? null,
    acceptedParcelTier:
      record.acceptedParcelTier === 'small' ||
      record.acceptedParcelTier === 'medium' ||
      record.acceptedParcelTier === 'manual'
        ? record.acceptedParcelTier
        : null,
    monetaryPolicyReference: record.monetaryPolicyReference ?? null,
    merchandiseGrossMinor: record.merchandiseGrossMinor ?? null,
    deliveryGrossMinor: record.deliveryGrossMinor ?? null,
    deliveryVatMinor: record.deliveryVatMinor ?? null,
    totalVatMinor: record.totalVatMinor ?? null,
    checkoutSessionId: record.checkoutSessionId ? parseCheckoutSessionId(record.checkoutSessionId) : null,
    checkoutUrl: record.checkoutUrl ?? null,
    checkoutCancelUrl: record.checkoutCancelUrl ?? null,
    checkoutSuccessUrl: record.checkoutSuccessUrl ?? null,
    idempotencyKeyDigest: record.idempotencyKeyDigest ?? null,
    idempotencyFingerprint: record.idempotencyFingerprint ?? null,
    idempotencyEnvironment: record.idempotencyEnvironment ?? null,
    checkoutProviderClaimToken: record.checkoutProviderClaimToken ?? null,
    checkoutProviderLeaseUntil: record.checkoutProviderLeaseUntil ? new Date(record.checkoutProviderLeaseUntil) : null,
    checkoutExpiresAt: record.checkoutExpiresAt,
    createdAt: record.createdAt,
    currencyCode: record.currencyCode,
    id: record.id,
    needsReviewAt: record.needsReviewAt,
    needsReviewReason: record.needsReviewReason,
    newsletterConsentAt: record.newsletterConsentAt,
    newsletterConsentCopyVersion: record.newsletterConsentCopyVersion,
    newsletterOptIn: record.newsletterOptIn,
    notPaidAt: record.notPaidAt,
    paidAt: record.paidAt,
    recipientName: record.recipientName,
    shopperEmail: record.shopperEmail,
    shopperPhone: record.shopperPhone,
    shippingAddressCity: record.shippingAddressCity,
    shippingAddressCountryCode: record.shippingAddressCountryCode,
    shippingAddressLine1: record.shippingAddressLine1,
    shippingAddressLine2: record.shippingAddressLine2,
    shippingAddressPostalCode: record.shippingAddressPostalCode,
    shippingAddressState: record.shippingAddressState,
    shippingLocker:
      record.shippingLockerId && record.shippingLockerCountryCode === 'GR' && record.shippingLockerNameOrLabel
        ? {
            address_line: record.shippingLockerAddressLine,
            country_code: record.shippingLockerCountryCode,
            locker_id: record.shippingLockerId,
            locker_name_or_label: record.shippingLockerNameOrLabel,
            postal_code: record.shippingLockerPostalCode,
          }
        : null,
    status: record.status,
    statusUpdatedAt: record.statusUpdatedAt,
    storeItemSlug: parseStoreItemSlug(record.storeItemSlug),
    stripePaymentIntentId: record.stripePaymentIntentId ? parsePaymentIntentId(record.stripePaymentIntentId) : null,
    updatedAt: record.updatedAt,
    variantId: parseVariantId(record.variantId),
    lines: record.lines ?? [],
  };
}

type CheckoutOrderLineRow = {
  preorderStartedAt: string | Date | null;
  preorderShipMonth: string | null;
  preorderShipPart: string | null;
  preorderShipDate: string | null;
  lineVatMinor?: number | null;
  taxRatePercent?: number | null;
  displayName: string | null;
  id: string;
  lineAmountMinor: number | null;
  optionLabel: string | null;
  orderId: string;
  stripePriceId: string | null;
  storeItemSlug: string;
  variantId: string;
  quantity: number;
  unitAmountMinor: number | null;
  createdAt: Date | string;
};

function mapCheckoutOrderLine(row: CheckoutOrderLineRow): CheckoutOrderLineRecord {
  return {
    ...(row.preorderStartedAt
      ? {
          preorder: {
            startedAt:
              row.preorderStartedAt instanceof Date ? row.preorderStartedAt.toISOString() : row.preorderStartedAt,
            shipEstimate:
              row.preorderShipDate || row.preorderShipMonth
                ? parsePreorderShipEstimate(
                    row.preorderShipDate
                      ? { kind: 'date', date: row.preorderShipDate }
                      : { kind: 'month', month: row.preorderShipMonth, part: row.preorderShipPart },
                  )
                : null,
          },
        }
      : {}),
    createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
    displayName: row.displayName,
    id: row.id,
    lineAmountMinor: row.lineAmountMinor,
    lineVatMinor: row.lineVatMinor ?? null,
    taxRatePercent: row.taxRatePercent ?? null,
    optionLabel: row.optionLabel,
    orderId: row.orderId,
    quantity: createCartQuantity(row.quantity),
    stripePriceId: row.stripePriceId ? parseStripePriceId(row.stripePriceId) : null,
    storeItemSlug: parseStoreItemSlug(row.storeItemSlug),
    unitAmountMinor: row.unitAmountMinor,
    variantId: parseVariantId(row.variantId),
  };
}

export class PrismaOrderStateRepository implements OrderStateRepository {
  public constructor(private readonly prisma: PrismaOrderStateClient) {}

  public readStatsReport(
    start: Date,
    end: Date,
    filters: { item?: string | undefined; format?: string | undefined },
    details = true,
  ) {
    return readStoreReportData(this.prisma, start, end, filters, details);
  }

  public async readStoreFigures(start: Date, end: Date) {
    const [figures] = await this.prisma.$queryRawUnsafe<
      Array<{
        checkoutsStarted: number;
        paidOrders: number;
        itemsSold: number;
        paidTotalMinor: number;
        deliveryMinor: number;
      }>
    >(
      `SELECT
        (SELECT COUNT(*) FROM "CheckoutOrder"
          WHERE "createdAt" >= ? AND "createdAt" < ? AND "checkoutSessionId" IS NOT NULL) AS "checkoutsStarted",
        COUNT(*) AS "paidOrders",
        COALESCE(SUM((SELECT SUM("quantity") FROM "CheckoutOrderLine" WHERE "orderId" = paid."id")), 0) AS "itemsSold",
        COALESCE(SUM("amountTotalMinor"), 0) AS "paidTotalMinor",
        COALESCE(SUM("acceptedDeliveryAmountMinor"), 0) AS "deliveryMinor"
      FROM "CheckoutOrder" AS paid WHERE "paidAt" >= ? AND "paidAt" < ?`,
      start,
      end,
      start,
      end,
    );
    if (!figures) throw new Error('Order aggregate returned no row.');
    return figures;
  }

  public async createPending(input: CreatePendingCheckoutOrderInput): Promise<CheckoutOrderRecord> {
    const createdAt = input.createdAt ?? new Date();
    const record = await this.prisma.checkoutOrder.create({
      data: {
        checkoutSessionId: input.checkoutSessionId,
        checkoutExpiresAt: input.checkoutExpiresAt ?? new Date(createdAt.getTime() + 30 * 60 * 1000),
        createdAt,
        shippingLockerCountryCode: input.shippingLocker?.country_code ?? null,
        shippingLockerId: input.shippingLocker?.locker_id ?? null,
        shippingLockerNameOrLabel: input.shippingLocker?.locker_name_or_label ?? null,
        shippingLockerAddressLine: input.shippingLocker?.address_line ?? null,
        shippingLockerPostalCode: input.shippingLocker?.postal_code ?? null,
        status: 'pending_payment',
        statusUpdatedAt: createdAt,
        storeItemSlug: input.storeItemSlug,
        stripePaymentIntentId: input.stripePaymentIntentId ?? null,
        variantId: input.variantId,
      },
    });

    const lines = await this.createCheckoutOrderLines(
      record.id,
      input.lines ?? [
        {
          displayName: null,
          lineAmountMinor: null,
          optionLabel: null,
          quantity: createCartQuantity(1),
          storeItemSlug: input.storeItemSlug,
          unitAmountMinor: null,
          variantId: input.variantId,
        },
      ],
      createdAt,
    );

    return mapCheckoutOrder({ ...record, lines });
  }

  public async findByCheckoutSessionId(checkoutSessionId: string): Promise<CheckoutOrderRecord | null> {
    const record = await this.prisma.checkoutOrder.findUnique({
      where: { checkoutSessionId },
    });

    if (!record) return null;

    return mapCheckoutOrder({ ...record, lines: await this.readCheckoutOrderLines(record.id) });
  }

  public async findById(orderId: string): Promise<CheckoutOrderRecord | null> {
    const record = await this.prisma.checkoutOrder.findUnique({ where: { id: orderId } });

    if (!record) return null;

    return mapCheckoutOrder({ ...record, lines: await this.readCheckoutOrderLines(record.id) });
  }

  public async listRecent(input: ListRecentCheckoutOrdersInput): Promise<CheckoutOrderRecord[]> {
    const openPreorders = input.awaitingStock ? await new PrismaStockRepository(this.prisma).listOpenPreorders() : [];
    if (input.awaitingStock && (openPreorders.length === 0 || (input.status && input.status !== 'paid'))) return [];
    if (input.notShipped && input.status && input.status !== 'paid') return [];
    // shortcut: D1 caps bound parameters near 100, so a backlog above that needs a SQL join instead.
    const notShippedIds = input.notShipped
      ? (
          await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
            `SELECT "id" FROM "CheckoutOrder" AS o WHERE "status" = 'paid' AND NOT EXISTS
              (SELECT 1 FROM "OrderDispatch" WHERE "orderId" = o."id" AND "shippedAt" IS NOT NULL)`,
          )
        ).map(({ id }) => id)
      : [];
    // ponytail: D1's 100 parameters fit about 40 open cycles; use a SQL join if that ceiling matters.
    const records = await this.prisma.checkoutOrder.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: input.limit,
      include: { lines: true },
      where: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.notification ? { deliveries: { some: { status: input.notification } } } : {}),
        AND: [
          ...(input.notShipped ? [{ status: 'paid' as const, id: { in: notShippedIds } }] : []),
          ...(input.awaitingStock
            ? [
                {
                  status: 'paid' as const,
                  lines: {
                    some: {
                      OR: openPreorders.map((stock) => ({
                        variantId: stock.variantId,
                        preorderStartedAt: stock.preorder!.startedAt,
                      })),
                    },
                  },
                },
              ]
            : []),
          ...(input.cursor
            ? [
                {
                  OR: [
                    { createdAt: { lt: input.cursor.createdAt } },
                    { createdAt: input.cursor.createdAt, id: { lt: input.cursor.id } },
                  ],
                },
              ]
            : []),
          ...(input.q
            ? [
                {
                  OR: [
                    { id: { contains: input.q } },
                    { recipientName: { contains: input.q } },
                    { shopperEmail: { contains: input.q } },
                    { checkoutSessionId: { contains: input.q } },
                    { stripePaymentIntentId: { contains: input.q } },
                  ],
                },
              ]
            : []),
        ],
      },
    });

    return records.map((record) => mapCheckoutOrder({ ...record, lines: record.lines.map(mapCheckoutOrderLine) }));
  }

  public async saveTransition(
    checkoutSessionId: string,
    transition: CheckoutOrderTransitionInput,
  ): Promise<CheckoutOrderRecord | null> {
    const current = await this.prisma.checkoutOrder.findUnique({
      where: { checkoutSessionId },
    });

    if (!current) {
      return null;
    }

    await this.prisma.checkoutOrder.updateMany({
      data: {
        needsReviewAt: transition.status === 'needs_review' ? transition.statusUpdatedAt : current.needsReviewAt,
        needsReviewReason:
          transition.status === 'needs_review' ? (transition.needsReviewReason ?? null) : current.needsReviewReason,
        notPaidAt: transition.status === 'not_paid' ? transition.statusUpdatedAt : current.notPaidAt,
        paidAt: transition.status === 'paid' ? transition.statusUpdatedAt : current.paidAt,
        status: transition.status,
        statusUpdatedAt: transition.statusUpdatedAt,
        stripePaymentIntentId: transition.stripePaymentIntentId ?? current.stripePaymentIntentId,
      },
      where: { checkoutSessionId, status: transition.expectedStatus ?? current.status },
    });

    return this.findByCheckoutSessionId(parseCheckoutSessionId(checkoutSessionId));
  }

  private async createCheckoutOrderLines(
    orderId: string,
    lines: NonNullable<CreatePendingCheckoutOrderInput['lines']>,
    createdAt: Date,
  ): Promise<CheckoutOrderLineRecord[]> {
    const createdLines: CheckoutOrderLineRecord[] = [];

    for (const line of lines) {
      const id = crypto.randomUUID();

      await this.prisma.$executeRawUnsafe(
        'INSERT INTO "CheckoutOrderLine" ("id", "orderId", "storeItemSlug", "variantId", "stripePriceId", "displayName", "optionLabel", "quantity", "unitAmountMinor", "lineAmountMinor", "createdAt", "preorderStartedAt", "preorderShipMonth", "preorderShipPart", "preorderShipDate") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        orderId,
        line.storeItemSlug,
        line.variantId,
        line.stripePriceId ?? null,
        line.displayName,
        line.optionLabel,
        line.quantity,
        line.unitAmountMinor,
        line.lineAmountMinor,
        createdAt,
        line.preorder?.startedAt ?? null,
        line.preorder?.shipEstimate?.kind === 'month' ? line.preorder.shipEstimate.month : null,
        line.preorder?.shipEstimate?.kind === 'month' ? line.preorder.shipEstimate.part : null,
        line.preorder?.shipEstimate?.kind === 'date' ? line.preorder.shipEstimate.date : null,
      );

      createdLines.push({
        ...(line.preorder ? { preorder: line.preorder } : {}),
        createdAt,
        displayName: line.displayName,
        id,
        lineAmountMinor: line.lineAmountMinor,
        optionLabel: line.optionLabel,
        orderId,
        quantity: line.quantity,
        stripePriceId: line.stripePriceId ?? null,
        storeItemSlug: line.storeItemSlug,
        unitAmountMinor: line.unitAmountMinor,
        variantId: line.variantId,
      });
    }

    return createdLines;
  }

  private async readCheckoutOrderLines(orderId: string): Promise<CheckoutOrderLineRecord[]> {
    const rows = await this.prisma.$queryRawUnsafe<CheckoutOrderLineRow[]>(
      'SELECT "id", "orderId", "storeItemSlug", "variantId", "stripePriceId", "displayName", "optionLabel", "quantity", "unitAmountMinor", "lineAmountMinor", "lineVatMinor", "taxRatePercent", "createdAt", "preorderStartedAt", "preorderShipMonth", "preorderShipPart", "preorderShipDate" FROM "CheckoutOrderLine" WHERE "orderId" = ? ORDER BY "createdAt" ASC, "id" ASC',
      orderId,
    );

    return rows.map(mapCheckoutOrderLine);
  }
}
