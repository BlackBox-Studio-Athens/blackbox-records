import { beforeEach, describe, expect, it, vi } from 'vitest';
import { athensToday, isPreorderOpen } from '../../../domain/commerce';

import {
  CheckoutCreationError,
  CheckoutIdempotencyConflictError,
  CheckoutRetryableError,
  CustomPriceCartError,
  CheckoutUnavailableError,
  NativeCheckoutDisabledError,
  listVariantOffersForStoreItem,
  readCheckoutState,
  readStoreOffer,
  startCheckout as startCheckoutWithPolicy,
  createPackingPolicy,
  hostedMonetaryPolicyReference,
  quoteDelivery,
  StoreItemNotFoundError,
  VariantMismatchError,
} from './';
import { CatalogDriftError } from '../catalog-sync';
import { CatalogReconciler as RealCatalogReconciler } from '../catalog-sync';
import type { CheckoutGateway } from './spi';

function startCheckout(...args: Parameters<typeof startCheckoutWithPolicy>) {
  args[9] = {
    packingPolicy: { ...createPackingPolicy('local'), quantityBased: false },
    monetaryPolicyReference: 'synthetic-local-inclusive-v1',
    ...args[9],
  };
  return startCheckoutWithPolicy(...args);
}

import type {
  CheckoutSessionId,
  VariantId,
  StockPreorder,
  PreorderShipEstimate,
  ShopperPreorder,
} from '../../../domain/commerce';
import type {
  CatalogProductProjectionReader,
  CatalogReconciler,
  CatalogSyncIssue,
  CatalogSyncVariantResult,
  StripeCatalogPrice,
  StripeCatalogProductProjection,
} from '../catalog-sync';
import type { CheckoutRetryAttempt } from '../../../domain/commerce/repositories/spi';
import type {
  CheckoutOrderRecord,
  CheckoutOrderLineRecord,
  CheckoutOrderTransitionInput,
  CheckoutStockHoldRepository,
  CreateCheckoutStockHoldInput,
  CreateCheckoutStockHoldResult,
  CreatePendingCheckoutOrderInput,
  ExpiredSessionBoundCheckoutHold,
  ItemAvailabilityRecord,
  ItemAvailabilityRepository,
  OrderStateRepository,
  OrderStatus,
  StockRecord,
  StockRepository,
  SessionBoundPendingCheckoutOrder,
  SessionlessNotPaidCheckoutOrder,
  SessionlessPendingCheckoutOrder,
  StoreItemOptionRecord,
  StoreItemOptionRepository,
  StoreItemSourceRef,
} from '../../../domain/commerce/repositories/spi';
import type { RequestIdentity } from '../../../domain/commerce/repositories/request-identity';
import { EMPTY_PAID_CHECKOUT_ORDER_FIELDS } from '../../../domain/commerce/repositories/spi';
import {
  cartQuantity,
  checkoutSessionId,
  stockQuantity,
  storeItemSlug,
  stripePriceId,
  variantId as toVariantId,
} from '../../../../test/support/commerce-value-objects';

class InMemoryStoreItemOptionRepository implements StoreItemOptionRepository {
  public constructor(private readonly records: StoreItemOptionRecord[]) {}

  public async findBySource(source: StoreItemSourceRef): Promise<StoreItemOptionRecord | null> {
    return (
      this.records.find((record) => record.sourceKind === source.sourceKind && record.sourceId === source.sourceId) ??
      null
    );
  }

  public async findByStoreItemSlug(storeItemSlug: string): Promise<StoreItemOptionRecord | null> {
    return this.records.find((record) => record.storeItemSlug === storeItemSlug) ?? null;
  }

  public async findByVariantId(variantId: string): Promise<StoreItemOptionRecord | null> {
    return this.records.find((record) => record.variantId === variantId) ?? null;
  }

  public async search(query: string | null, limit: number): Promise<StoreItemOptionRecord[]> {
    return this.records.slice(0, limit);
  }
}

class InMemoryItemAvailabilityRepository implements ItemAvailabilityRepository {
  public readonly records = new Map<string, ItemAvailabilityRecord>();

  public async findByVariantId(variantId: string): Promise<ItemAvailabilityRecord | null> {
    return this.records.get(variantId) ?? null;
  }
}

class InMemoryStockRepository implements StockRepository {
  public readonly records = new Map<string, StockRecord>();

  public async findByVariantId(variantId: string): Promise<StockRecord | null> {
    return this.records.get(variantId) ?? null;
  }

  public async listOpenPreorders(): Promise<StockRecord[]> {
    const today = athensToday();
    return [...this.records.values()].filter((stock) => stock.preorder && isPreorderOpen(stock.preorder, today));
  }

  public async save(variantId: string, state: { onlineQuantity: number; quantity: number }): Promise<StockRecord> {
    const current = this.records.get(variantId);
    const record: StockRecord = {
      revision: (this.records.get(variantId)?.revision ?? -1) + 1,
      createdAt: new Date('2026-04-24T10:00:00.000Z'),
      onlineQuantity: stockQuantity(state.onlineQuantity),
      quantity: stockQuantity(state.quantity),
      zeroStockState: current?.zeroStockState ?? 'sold_out',
      expectedMonth: current?.expectedMonth ?? null,
      showLowStock: current?.showLowStock ?? false,
      preorder: current?.preorder ?? null,
      updatedAt: new Date('2026-04-24T10:00:00.000Z'),
      variantId: toVariantId(variantId),
    };

    this.records.set(variantId, record);

    return record;
  }
}

class InMemoryOrderStateRepository implements OrderStateRepository, CheckoutStockHoldRepository {
  public bindShouldFail = false;
  public createPendingHoldCalls = 0;
  public readonly records = new Map<string, CheckoutOrderRecord>();
  public readonly effectiveAvailability = new Map<string, number>();

  public async createPending(input: CreatePendingCheckoutOrderInput): Promise<CheckoutOrderRecord> {
    const createdAt = input.createdAt ?? new Date('2026-04-25T10:00:00.000Z');
    const record: CheckoutOrderRecord = {
      ...EMPTY_PAID_CHECKOUT_ORDER_FIELDS,
      checkoutSessionId: input.checkoutSessionId,
      checkoutExpiresAt: input.checkoutExpiresAt ?? new Date(createdAt.getTime() + 30 * 60 * 1000),
      createdAt,
      id: `order_${this.records.size + 1}`,
      needsReviewAt: null,
      notPaidAt: null,
      paidAt: null,
      shippingLocker: input.shippingLocker,
      status: 'pending_payment',
      statusUpdatedAt: createdAt,
      storeItemSlug: input.storeItemSlug,
      stripePaymentIntentId: input.stripePaymentIntentId ?? null,
      updatedAt: createdAt,
      variantId: input.variantId,
    };

    this.records.set(input.checkoutSessionId, record);

    return record;
  }

  public async findByCheckoutSessionId(checkoutSessionId: string): Promise<CheckoutOrderRecord | null> {
    return this.records.get(checkoutSessionId) ?? null;
  }

  public async createPendingHold(input: CreateCheckoutStockHoldInput): Promise<CreateCheckoutStockHoldResult> {
    this.createPendingHoldCalls += 1;

    if (input.requestIdentity) {
      const existing = await this.findByRequestIdentity(input.requestIdentity);
      if (existing) return { attempt: existing, kind: 'existing' };
    }

    for (const line of input.lines) {
      if ((await this.findEffectiveAvailability(line.variantId))! < line.quantity) return { kind: 'unavailable' };
    }

    const [primaryLine] = input.lines;
    const hold: SessionlessPendingCheckoutOrder = {
      ...EMPTY_PAID_CHECKOUT_ORDER_FIELDS,
      ...input.monetaryPolicy,
      ...(input.showcaseCode ? { showcasePromotion: true } : {}),
      checkoutCancelUrl: input.checkoutCancelUrl ?? null,
      checkoutExpiresAt: input.checkoutExpiresAt,
      checkoutSessionId: null,
      checkoutSuccessUrl: input.checkoutSuccessUrl ?? null,
      createdAt: input.createdAt,
      id: input.orderId,
      idempotencyEnvironment: input.requestIdentity?.productEnvironment ?? null,
      idempotencyFingerprint: input.requestIdentity?.requestFingerprint ?? null,
      idempotencyKeyDigest: input.requestIdentity?.keyDigest ?? null,
      lines: input.lines.map((line) => ({
        createdAt: input.createdAt,
        id: crypto.randomUUID(),
        orderId: input.orderId,
        ...line,
      })),
      needsReviewAt: null,
      notPaidAt: null,
      paidAt: null,
      newsletterOptIn: input.newsletterOptIn ?? false,
      shippingLocker: input.shippingLocker ?? null,
      status: 'pending_payment',
      statusUpdatedAt: input.createdAt,
      storeItemSlug: primaryLine.storeItemSlug,
      stripePaymentIntentId: null,
      updatedAt: input.createdAt,
      variantId: primaryLine.variantId,
    };

    this.records.set(hold.id, hold);
    return { hold, kind: 'created' };
  }

  public async bindCheckoutSession(
    hold: SessionlessPendingCheckoutOrder,
    checkoutSessionId: CheckoutSessionId,
    boundAt: Date,
    checkoutExpiresAt: Date = hold.checkoutExpiresAt,
    checkoutUrl?: string,
  ): Promise<SessionBoundPendingCheckoutOrder | null> {
    if (this.bindShouldFail) return null;
    if (this.records.get(hold.id)?.status !== 'pending_payment') return null;

    const bound: SessionBoundPendingCheckoutOrder = {
      ...hold,
      checkoutUrl: checkoutUrl ?? hold.checkoutUrl,
      checkoutExpiresAt,
      checkoutSessionId,
      statusUpdatedAt: boundAt,
      updatedAt: boundAt,
    };

    this.records.delete(hold.id);
    this.records.set(checkoutSessionId, bound);
    return bound;
  }

  public async claimCheckoutProvider(
    orderId: string,
    claimToken: string,
    claimedAt: Date,
    leaseUntil: Date,
  ): Promise<'claimed' | 'in_progress' | 'unavailable'> {
    const entry = [...this.records.entries()].find(([, record]) => record.id === orderId);
    const current = entry?.[1];
    if (!entry || !current || current.status !== 'pending_payment' || current.checkoutSessionId !== null) {
      return 'unavailable';
    }
    if (
      current.checkoutProviderClaimToken &&
      current.checkoutProviderLeaseUntil &&
      current.checkoutProviderLeaseUntil > claimedAt
    ) {
      return 'in_progress';
    }

    this.records.set(entry[0], {
      ...current,
      checkoutProviderClaimToken: claimToken,
      checkoutProviderLeaseUntil: leaseUntil,
    });
    return 'claimed';
  }

  public async findByRequestIdentity(identity: RequestIdentity): Promise<CheckoutRetryAttempt | null> {
    const record = [...this.records.values()].find(
      (candidate) =>
        candidate.idempotencyEnvironment === identity.productEnvironment &&
        candidate.idempotencyKeyDigest === identity.keyDigest,
    );
    if (!record) return null;

    return {
      acceptedDeliveryAmountMinor: record.acceptedDeliveryAmountMinor ?? null,
      acceptedParcelTier: record.acceptedParcelTier ?? null,
      checkoutCancelUrl: record.checkoutCancelUrl,
      checkoutExpiresAt: record.checkoutExpiresAt,
      checkoutSessionId: record.checkoutSessionId,
      checkoutSuccessUrl: record.checkoutSuccessUrl,
      checkoutUrl: record.checkoutUrl,
      id: record.id,
      idempotencyFingerprint: record.idempotencyFingerprint,
      lines: record.lines ?? [],
      monetaryPolicyReference: record.monetaryPolicyReference ?? null,
      newsletterOptIn: record.newsletterOptIn,
      ...('showcasePromotion' in record && record.showcasePromotion === true ? { showcasePromotion: true } : {}),
      status: record.status,
    };
  }

  public async releaseSessionlessHold(
    hold: SessionlessPendingCheckoutOrder,
    releasedAt: Date,
  ): Promise<SessionlessNotPaidCheckoutOrder | null> {
    if (this.records.get(hold.id)?.status !== 'pending_payment') return null;

    const released: SessionlessNotPaidCheckoutOrder = {
      ...hold,
      notPaidAt: releasedAt,
      status: 'not_paid',
      statusUpdatedAt: releasedAt,
      updatedAt: releasedAt,
    };

    this.records.set(hold.id, released);
    return released;
  }

  public async recoverCheckoutSession(
    orderId: string,
    recoveredCheckoutSessionId: CheckoutSessionId,
    recoveredAt: Date,
    checkoutExpiresAt?: Date,
    checkoutUrl?: string,
  ): Promise<boolean> {
    const current = this.records.get(orderId);
    if (!current || current.status !== 'pending_payment' || current.checkoutSessionId !== null) return false;

    this.records.delete(orderId);
    this.records.set(recoveredCheckoutSessionId, {
      ...current,
      checkoutUrl: checkoutUrl ?? current.checkoutUrl,
      checkoutExpiresAt: checkoutExpiresAt ?? current.checkoutExpiresAt,
      checkoutSessionId: recoveredCheckoutSessionId,
      statusUpdatedAt: recoveredAt,
      updatedAt: recoveredAt,
    });
    return true;
  }

  public async findEffectiveAvailability(variantId: string) {
    const heldQuantity = [...this.records.values()]
      .filter((order) => order.status === 'pending_payment')
      .flatMap((order) => order.lines ?? [])
      .filter((line) => line.variantId === variantId)
      .reduce((total, line) => total + line.quantity, 0);

    return stockQuantity(Math.max(0, (this.effectiveAvailability.get(variantId) ?? 99) - heldQuantity));
  }

  public async listOldestExpiredSessionBoundHolds(
    variantIds: [VariantId, ...VariantId[]],
    expiredAt: Date,
  ): Promise<ExpiredSessionBoundCheckoutHold[]> {
    const requestedVariantIds = new Set<string>(variantIds);

    return [...this.records.values()]
      .flatMap((order) =>
        order.status === 'pending_payment' &&
        order.checkoutSessionId !== null &&
        order.checkoutExpiresAt <= expiredAt &&
        order.lines?.some((line) => requestedVariantIds.has(line.variantId))
          ? [
              {
                checkoutExpiresAt: order.checkoutExpiresAt,
                checkoutSessionId: order.checkoutSessionId,
                id: order.id,
              },
            ]
          : [],
      )
      .sort(
        (left, right) =>
          left.checkoutExpiresAt.getTime() - right.checkoutExpiresAt.getTime() || left.id.localeCompare(right.id),
      )
      .slice(0, 5);
  }

  public async releaseSessionBoundHold(hold: ExpiredSessionBoundCheckoutHold, releasedAt: Date): Promise<boolean> {
    const current = this.records.get(hold.checkoutSessionId);

    if (!current || current.id !== hold.id || current.status !== 'pending_payment') {
      return false;
    }

    this.records.set(hold.checkoutSessionId, {
      ...current,
      notPaidAt: releasedAt,
      status: 'not_paid',
      statusUpdatedAt: releasedAt,
      updatedAt: releasedAt,
    });
    return true;
  }

  public async listRecent(input: { limit: number; status?: OrderStatus | null }): Promise<CheckoutOrderRecord[]> {
    return [...this.records.values()]
      .filter((record) => !input.status || record.status === input.status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, input.limit);
  }

  public async saveTransition(
    checkoutSessionId: string,
    transition: CheckoutOrderTransitionInput,
  ): Promise<CheckoutOrderRecord | null> {
    const current = this.records.get(checkoutSessionId);

    if (!current) {
      return null;
    }

    const next: CheckoutOrderRecord = {
      ...current,
      needsReviewAt: transition.status === 'needs_review' ? transition.statusUpdatedAt : current.needsReviewAt,
      notPaidAt: transition.status === 'not_paid' ? transition.statusUpdatedAt : current.notPaidAt,
      paidAt: transition.status === 'paid' ? transition.statusUpdatedAt : current.paidAt,
      status: transition.status,
      statusUpdatedAt: transition.statusUpdatedAt,
      stripePaymentIntentId: transition.stripePaymentIntentId ?? current.stripePaymentIntentId,
      updatedAt: transition.statusUpdatedAt,
    };

    this.records.set(checkoutSessionId, next);

    return next;
  }
}

class InMemoryCatalogReconciler implements Pick<CatalogReconciler, 'reconcileVariant'> {
  public readonly calls: Array<{
    options: {
      apply?: boolean;
      applyProductProjection?: boolean;
      productProjection?: StripeCatalogProductProjection | null;
    };
  }> = [];
  public readonly issues = new Map<string, CatalogSyncIssue[]>();
  public readonly prices = new Map<string, StripeCatalogPrice>();

  public async reconcileVariant(
    storeItem: StoreItemOptionRecord,
    options: {
      apply?: boolean;
      applyProductProjection?: boolean;
      productProjection?: StripeCatalogProductProjection | null;
    } = {},
  ): Promise<CatalogSyncVariantResult> {
    this.calls.push({ options });
    const resolvedPrice = this.prices.get(storeItem.variantId) ?? null;
    const issues =
      this.issues.get(storeItem.variantId) ??
      (resolvedPrice
        ? []
        : [
            {
              code: 'missing_price',
              detail: 'No active Stripe Price resolved for test variant.',
              driftCategory: 'price_authority',
              storeItemSlug: storeItem.storeItemSlug,
              variantId: storeItem.variantId,
            },
          ]);

    return {
      actions: [],
      issueCount: issues.length,
      issues,
      lookupKey: `blackbox:uat:${storeItem.storeItemSlug}:${storeItem.variantId}`,
      mapping: resolvedPrice
        ? {
            stripePriceId: resolvedPrice.priceId,
            variantId: storeItem.variantId,
          }
        : null,
      resolvedPrice,
      snapshot: null,
      storeItem,
    };
  }
}

class InMemoryCatalogProductProjectionReader implements CatalogProductProjectionReader {
  public readonly projections = new Map<string, StripeCatalogProductProjection>();

  public findByStoreItem(storeItem: StoreItemOptionRecord): StripeCatalogProductProjection | null {
    return this.projections.get(storeItem.variantId) ?? null;
  }
}

function createCatalogPrice(input: {
  amountMinor?: number;
  customUnitAmount?: StripeCatalogPrice['customUnitAmount'];
  currencyCode?: string;
  priceId?: string;
  priceKind?: StripeCatalogPrice['priceKind'];
  storeItem: StoreItemOptionRecord;
}): StripeCatalogPrice {
  return {
    active: true,
    amountMinor: input.priceKind === 'pay_what_you_want' ? null : (input.amountMinor ?? 2800),
    currencyCode: input.currencyCode ?? 'EUR',
    customUnitAmount: input.customUnitAmount ?? null,
    lookupKey: `blackbox:uat:${input.storeItem.storeItemSlug}:${input.storeItem.variantId}`,
    metadata: {
      appEnv: 'uat',
      sourceId: input.storeItem.sourceId,
      sourceKind: input.storeItem.sourceKind,
      storeItemSlug: input.storeItem.storeItemSlug,
      variantId: input.storeItem.variantId,
    },
    priceKind: input.priceKind ?? 'fixed',
    priceId: stripePriceId(input.priceId ?? 'price_test_barren_point'),
    productActive: true,
    taxBehavior: 'inclusive',
    productDescription: 'Disintegration by Afterwise.',
    productId: 'prod_test_barren_point',
    productImages: ['https://blackbox-records-web.pages.dev/assets/catalog/releases/disintegration.jpg'],
    productMetadata: {
      appEnv: 'uat',
      sourceId: input.storeItem.sourceId,
      sourceKind: input.storeItem.sourceKind,
      storeItemSlug: input.storeItem.storeItemSlug,
      variantId: input.storeItem.variantId,
    },
    productName: 'BlackBox Records - Disintegration - Black Vinyl LP',
    productTaxCode: 'txcd_99999999',
  };
}

describe('checkout use cases', () => {
  const storeItem: StoreItemOptionRecord = {
    sourceId: 'disintegration',
    sourceKind: 'release',
    storeItemSlug: storeItemSlug('disintegration-black-vinyl-lp'),
    variantId: toVariantId('variant_disintegration-black-vinyl-lp_standard'),
  };

  let storeItems: InMemoryStoreItemOptionRepository;
  let itemAvailability: InMemoryItemAvailabilityRepository;
  let stock: InMemoryStockRepository;
  let catalogReconciler: InMemoryCatalogReconciler;
  let productProjections: InMemoryCatalogProductProjectionReader;
  let orders: InMemoryOrderStateRepository;
  let checkoutGateway: CheckoutGateway;

  beforeEach(async () => {
    storeItems = new InMemoryStoreItemOptionRepository([storeItem]);
    itemAvailability = new InMemoryItemAvailabilityRepository();
    stock = new InMemoryStockRepository();
    catalogReconciler = new InMemoryCatalogReconciler();
    productProjections = new InMemoryCatalogProductProjectionReader();
    orders = new InMemoryOrderStateRepository();
    checkoutGateway = {
      createHostedCheckoutSession: vi.fn(async () => ({
        checkoutExpiresAt: new Date('2026-09-09T10:35:02.000Z'),
        checkoutSessionId: checkoutSessionId('cs_test_123'),
        checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
      })),
      expireHostedCheckoutSession: vi.fn(async () => ({
        amountTotalMinor: null,
        checkoutSessionId: checkoutSessionId('cs_test_123'),
        currencyCode: null,
        customer: { email: null, name: null, phone: null },
        newsletterConsentCopyVersion: null,
        newsletterOptIn: false,
        paymentStatus: 'unpaid' as const,
        shippingAddress: null,
        shippingRecipientName: null,
        status: 'expired' as const,
      })),
      readCheckoutSessionLineItems: vi.fn(async () => []),
      readCheckoutSession: vi.fn(async () => ({
        amountTotalMinor: null,
        checkoutSessionId: checkoutSessionId('cs_test_123'),
        currencyCode: null,
        customer: {
          email: null,
          name: null,
          phone: null,
        },
        newsletterConsentCopyVersion: null,
        newsletterOptIn: false,
        paymentStatus: 'paid' as const,
        shippingAddress: null,
        shippingRecipientName: null,
        status: 'complete' as const,
      })),
    };

    itemAvailability.records.set(storeItem.variantId, {
      canBuy: true,
      status: 'available',
      updatedAt: new Date('2026-04-24T10:00:00.000Z'),
      variantId: storeItem.variantId,
    });
    await stock.save(storeItem.variantId, {
      onlineQuantity: 2,
      quantity: 3,
    });
    productProjections.projections.set(storeItem.variantId, {
      description: 'Disintegration by Afterwise.',
      imageUrls: ['https://blackbox-records-web.pages.dev/assets/catalog/releases/disintegration.jpg'],
      metadata: {
        sourceId: storeItem.sourceId,
        sourceKind: storeItem.sourceKind,
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
      name: 'BlackBox Records - Disintegration - Black Vinyl LP',
      taxCode: null,
    });
    catalogReconciler.prices.set(storeItem.variantId, createCatalogPrice({ storeItem }));
  });

  it('carries a trimmed locker into the hold and refuses invalid data before a hold or session', async () => {
    const command = {
      cancelUrl: 'https://example.com/checkout',
      successUrl: 'https://example.com/return',
      storeItemSlug: storeItem.storeItemSlug,
      variantId: storeItem.variantId,
      shippingLocker: {
        lockerId: ' 4 ',
        name: ' Athens ',
        addressLine: ' Street ',
        postalCode: ' 12345 ',
        countryCode: 'GR' as const,
      },
    };
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        { ...command, shippingLocker: { ...command.shippingLocker, lockerId: ' ' } },
      ),
    ).rejects.toBeInstanceOf(CheckoutUnavailableError);
    expect(orders.createPendingHoldCalls).toBe(0);
    expect(checkoutGateway.createHostedCheckoutSession).not.toHaveBeenCalled();
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );
    expect([...orders.records.values()][0]?.shippingLocker).toEqual({
      locker_id: '4',
      locker_name_or_label: 'Athens',
      address_line: 'Street',
      postal_code: '12345',
      country_code: 'GR',
    });
  });

  it('accepts fallback and fingerprints locker changes', async () => {
    const command = {
      cancelUrl: 'https://example.com/checkout',
      successUrl: 'https://example.com/return',
      storeItemSlug: storeItem.storeItemSlug,
      variantId: storeItem.variantId,
      idempotencyKey: 'locker-key',
      lockerFallback: true as const,
    };
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );
    expect([...orders.records.values()][0]?.shippingLocker).toBeNull();
    const changed = {
      ...command,
      lockerFallback: undefined,
      shippingLocker: { lockerId: '5', name: 'Athens', countryCode: 'GR' as const },
    };
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        changed,
      ),
    ).rejects.toBeInstanceOf(CheckoutIdempotencyConflictError);
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      { ...changed, idempotencyKey: 'another-locker-key' },
    );
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['disintegration-black-vinyl-lp', 4, 'manual', 300],
    ['disintegration-black-vinyl-lp', 5, 'manual', 600],
    ['atopia-atopia-cd', 8, 'manual', 600],
    ['example-cassette', 9, 'manual', 1000],
  ] as const)(
    'retains the assumed PRD quote and policy for %s, quantity %i',
    async (slug, quantity, tier, amountMinor) => {
      const selectedItem = {
        ...storeItem,
        storeItemSlug: storeItemSlug(slug),
        variantId: toVariantId(`variant_${slug}_standard`),
      };
      storeItems = new InMemoryStoreItemOptionRepository([selectedItem]);
      itemAvailability.records.set(selectedItem.variantId, {
        ...itemAvailability.records.get(storeItem.variantId)!,
        variantId: selectedItem.variantId,
      });
      productProjections.projections.set(
        selectedItem.variantId,
        productProjections.projections.get(storeItem.variantId)!,
      );
      catalogReconciler.prices.set(selectedItem.variantId, createCatalogPrice({ storeItem: selectedItem }));
      await stock.save(selectedItem.variantId, { onlineQuantity: quantity, quantity });
      const packingPolicy = createPackingPolicy('prd');
      const lines = [
        {
          storeItemSlug: selectedItem.storeItemSlug,
          variantId: selectedItem.variantId,
          quantity: cartQuantity(quantity),
        },
      ];
      expect(quoteDelivery(lines, packingPolicy)).toEqual({ tier, amountMinor, currencyCode: 'EUR' });
      expect(hostedMonetaryPolicyReference).toBe('quantity-band-shipping-no-tax-collected-prd-2026-10-09-v1');

      await startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://blackbox-records-web.pages.dev/store/checkout/',
          successUrl: 'https://blackbox-records-web.pages.dev/store/checkout/return/',
          lines,
        },
        undefined,
        { packingPolicy, monetaryPolicyReference: hostedMonetaryPolicyReference, productEnvironment: 'PRD' },
      );

      const monetaryPolicy = {
        acceptedDeliveryAmountMinor: amountMinor,
        acceptedParcelTier: tier,
        monetaryPolicyReference: hostedMonetaryPolicyReference,
      };
      expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({ monetaryPolicy }),
      );
      expect(await orders.findByCheckoutSessionId('cs_test_123')).toMatchObject(monetaryPolicy);
    },
  );

  it.each([
    [
      'unassigned legacy packing',
      { ...createPackingPolicy('prd'), quantityBased: false, items: new Map() },
      'owner-assumed-universal-packing-no-tax-collected-prd-2026-10-09-v1',
    ],
    [
      'oversized item',
      {
        ...createPackingPolicy('prd'),
        quantityBased: false,
        items: { get: () => ({ ...createPackingPolicy('prd').items.get(storeItem.variantId)!, widthMm: 700 }) },
      },
      'owner-assumed-universal-packing-no-tax-collected-prd-2026-10-09-v1',
    ],
    [
      'overweight item',
      {
        ...createPackingPolicy('prd'),
        quantityBased: false,
        items: { get: () => ({ ...createPackingPolicy('prd').items.get(storeItem.variantId)!, weightGrams: 5000 }) },
      },
      'owner-assumed-universal-packing-no-tax-collected-prd-2026-10-09-v1',
    ],
    ['missing reference', createPackingPolicy('prd'), null],
    ['blank reference', createPackingPolicy('prd'), ' '],
    ['unknown reference', createPackingPolicy('prd'), 'invented-no-tax-collected'],
  ] as const)(
    'rejects %s before creating a hold or provider Session',
    async (_reason, packingPolicy, monetaryPolicyReference) => {
      await expect(
        startCheckout(
          storeItems,
          itemAvailability,
          stock,
          catalogReconciler,
          productProjections,
          checkoutGateway,
          orders,
          {
            cancelUrl: 'https://blackbox-records-web.pages.dev/store/checkout/',
            successUrl: 'https://blackbox-records-web.pages.dev/store/checkout/return/',
            storeItemSlug: storeItem.storeItemSlug,
            variantId: storeItem.variantId,
          },
          undefined,
          { packingPolicy, monetaryPolicyReference, productEnvironment: 'PRD' },
        ),
      ).rejects.toThrow(CheckoutUnavailableError);
      expect(orders.createPendingHoldCalls).toBe(0);
      expect(checkoutGateway.createHostedCheckoutSession).not.toHaveBeenCalled();
    },
  );

  it('accepts a mixed 20-unit cart including duplicate lines at the flat 9+ fee', async () => {
    const variants = ['vinyl', 'cd', 'cassette'].map((format) => ({
      ...storeItem,
      storeItemSlug: storeItemSlug(`mixed-${format}`),
      variantId: toVariantId(`variant_mixed_${format}`),
    }));
    const quantities = [9, 8, 3];
    storeItems = new InMemoryStoreItemOptionRepository(variants);
    for (const [index, item] of variants.entries()) {
      itemAvailability.records.set(item.variantId, {
        ...itemAvailability.records.get(storeItem.variantId)!,
        variantId: item.variantId,
      });
      productProjections.projections.set(item.variantId, productProjections.projections.get(storeItem.variantId)!);
      catalogReconciler.prices.set(item.variantId, createCatalogPrice({ storeItem: item }));
      await stock.save(item.variantId, { onlineQuantity: quantities[index]!, quantity: quantities[index]! });
    }
    const lines = variants.map((item, index) => ({
      storeItemSlug: item.storeItemSlug,
      variantId: item.variantId,
      quantity: cartQuantity(quantities[index]!),
    }));
    const first = lines.shift()!;
    lines.push({ ...first, quantity: cartQuantity(4) }, { ...first, quantity: cartQuantity(5) });
    const packingPolicy = createPackingPolicy('prd');
    expect(quoteDelivery(lines, packingPolicy)).toEqual({ tier: 'manual', amountMinor: 1000, currencyCode: 'EUR' });
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      { cancelUrl: 'https://example.com/cancel', successUrl: 'https://example.com/return', lines },
      undefined,
      { packingPolicy, monetaryPolicyReference: hostedMonetaryPolicyReference, productEnvironment: 'PRD' },
    );
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        monetaryPolicy: {
          acceptedDeliveryAmountMinor: 1000,
          acceptedParcelTier: 'manual',
          monetaryPolicyReference: hostedMonetaryPolicyReference,
        },
        lineItems: expect.arrayContaining([expect.objectContaining({ variantId: first.variantId, quantity: 9 })]),
      }),
    );
  });

  it('reads backend-known checkout eligibility for one store item', async () => {
    await expect(
      readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      ),
    ).resolves.toEqual({
      availability: {
        label: 'Available',
        status: 'available',
      },
      canCheckout: true,
      catalogStatus: 'ready',
      preorder: null,
      price: {
        amountMinor: 2800,
        currencyCode: 'EUR',
        display: '€28.00',
        kind: 'fixed',
      },
      storeItemSlug: 'disintegration-black-vinyl-lp',
      variantId: 'variant_disintegration-black-vinyl-lp_standard',
    });
    expect(catalogReconciler.calls[0]?.options.productProjection).toEqual(
      productProjections.projections.get(storeItem.variantId),
    );
    expect(catalogReconciler.calls[0]?.options.applyProductProjection).toBe(false);
    expect(catalogReconciler.calls[0]?.options.apply).toBe(false);
  });

  const currentMonthEstimate = { kind: 'month', month: '2026-10', part: 'mid' } as const;
  const futureDateEstimate = { kind: 'date', date: '2026-10-20' } as const;
  it.each([
    ['ordinary', null, null],
    ['current month', currentMonthEstimate, { shipEstimate: currentMonthEstimate }],
    ['withheld month', { kind: 'month', month: '2026-09', part: null }, { shipEstimate: null }],
    ['future exact date', futureDateEstimate, { shipEstimate: futureDateEstimate }],
    ['exact date reached in Athens', { kind: 'date', date: '2026-10-03' }, null],
    ['exact date passed', { kind: 'date', date: '2026-10-01' }, null],
  ] as const)(
    'reports %s on ready offers and variant offers beside copies left',
    async (_name, shipEstimate, expected) => {
      const saved = stock.records.get(storeItem.variantId)!;
      stock.records.set(storeItem.variantId, {
        ...saved,
        showLowStock: true,
        preorder: shipEstimate ? { startedAt: '2026-09-01T10:00:00.000Z', shipEstimate } : null,
      });
      const now = new Date('2026-10-02T21:01:00Z');
      const offer = await readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
        now,
      );
      expect(offer).toMatchObject({ catalogStatus: 'ready', lowStockQuantity: 2 });
      if (offer?.catalogStatus !== 'ready') throw new Error('Expected a ready offer');
      expect(offer.preorder).toEqual(expected);
      await expect(
        listVariantOffersForStoreItem(
          storeItems,
          itemAvailability,
          stock,
          catalogReconciler,
          productProjections,
          storeItem.storeItemSlug,
          now,
        ),
      ).resolves.toEqual([offer]);
    },
  );

  it.each([
    ['sold_out', 'Sold Out'],
    ['coming_soon', 'Coming Soon'],
    ['repressing', 'Repressing'],
  ] as const)('keeps a depleted pre-order non-ready (%s)', async (zeroStockState, label) => {
    const saved = await stock.save(storeItem.variantId, { onlineQuantity: 0, quantity: 0 });
    stock.records.set(storeItem.variantId, {
      ...saved,
      zeroStockState,
      preorder: { startedAt: '2026-09-01T10:00:00.000Z', shipEstimate: currentMonthEstimate },
    });
    const offer = await readStoreOffer(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      storeItem.storeItemSlug,
      new Date('2026-10-02T10:00:00Z'),
    );
    expect(offer).toMatchObject({
      catalogStatus: 'sold_out',
      canCheckout: false,
      price: null,
      availability: { label, state: zeroStockState },
    });
    expect(offer).not.toHaveProperty('preorder');
  });

  it('reads Store Offer price from a replacement Stripe Price without content changes', async () => {
    catalogReconciler.prices.set(
      storeItem.variantId,
      createCatalogPrice({
        amountMinor: 3200,
        priceId: 'price_test_replacement_black_vinyl',
        storeItem,
      }),
    );

    await expect(
      readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        price: {
          amountMinor: 3200,
          currencyCode: 'EUR',
          display: '€32.00',
          kind: 'fixed',
        },
      }),
    );
  });

  it('does not perform catalog writes when a public read discovers a replacement price', async () => {
    const saveMapping = vi.fn();
    const saveSnapshot = vi.fn();
    const createPrice = vi.fn();
    const updateProduct = vi.fn();
    const oldPrice = createCatalogPrice({ storeItem });
    const replacement = createCatalogPrice({ storeItem, priceId: 'price_replacement', amountMinor: 3200 });
    const reconciler = new RealCatalogReconciler({
      environment: 'uat',
      storeItems,
      variantStripeMappings: {
        findByVariantId: async () => ({
          variantId: storeItem.variantId,
          stripePriceId: oldPrice.priceId,
          stripeProductId: oldPrice.productId,
        }),
        findByStripeProductId: async () => null,
        save: saveMapping,
      },
      storeOfferSnapshots: {
        findByVariantId: async () => null,
        findByStoreItemSlug: async () => null,
        save: saveSnapshot,
      },
      stripeCatalog: {
        retrieveDefaultPrice: async () => replacement,
        retrievePrice: async () => oldPrice,
        createCatalogPrice: createPrice,
        updateProductProjection: updateProduct,
      },
    });
    await expect(
      readStoreOffer(storeItems, itemAvailability, stock, reconciler, productProjections, storeItem.storeItemSlug),
    ).resolves.toMatchObject({ canCheckout: true, price: { amountMinor: 3200 } });
    for (const write of [saveMapping, saveSnapshot, createPrice, updateProduct]) expect(write).not.toHaveBeenCalled();
  });

  it('reads pay-what-you-want Store Offers from Stripe custom prices', async () => {
    catalogReconciler.prices.set(
      storeItem.variantId,
      createCatalogPrice({
        customUnitAmount: {
          maximumAmountMinor: 10000,
          minimumAmountMinor: 100,
          presetAmountMinor: 500,
        },
        priceId: 'price_test_pay_what_you_want',
        priceKind: 'pay_what_you_want',
        storeItem,
      }),
    );

    await expect(
      readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        price: {
          currencyCode: 'EUR',
          display: 'Pay what you want',
          kind: 'pay_what_you_want',
          maximumAmountMinor: 10000,
          minimumAmountMinor: 100,
          presetAmountMinor: 500,
        },
      }),
    );
  });

  it('returns array-shaped variant offers for future multi-variant expansion', async () => {
    await expect(
      listVariantOffersForStoreItem(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        catalogStatus: 'ready',
        storeItemSlug: 'disintegration-black-vinyl-lp',
        variantId: 'variant_disintegration-black-vinyl-lp_standard',
      }),
    ]);
  });

  it('rejects disabled native checkout before Stripe or order writes', async () => {
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
        {
          isNativeCheckoutEnabled: async () => false,
        },
      ),
    ).rejects.toBeInstanceOf(NativeCheckoutDisabledError);

    expect(checkoutGateway.createHostedCheckoutSession).not.toHaveBeenCalled();
    expect(orders.records.size).toBe(0);
  });

  it('rejects unknown store items before starting checkout', async () => {
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItemSlug('unknown'),
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toBeInstanceOf(StoreItemNotFoundError);
  });

  it('rejects variants that do not belong to the requested store item', async () => {
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: toVariantId('variant_other'),
        },
      ),
    ).rejects.toBeInstanceOf(VariantMismatchError);
  });

  it('rejects unavailable or out-of-online-stock items', async () => {
    await stock.save(storeItem.variantId, {
      onlineQuantity: 0,
      quantity: 3,
    });

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toBeInstanceOf(CheckoutUnavailableError);
  });

  it('returns a non-500 catalog drift error when Stripe price authority is missing', async () => {
    catalogReconciler.prices.clear();

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toBeInstanceOf(CatalogDriftError);
  });

  it.each([
    {
      name: 'availability is missing',
      availability: null,
      onlineQuantity: 2,
      expectedLabel: 'Unavailable',
      expectedState: 'unavailable',
      stockReads: 0,
    },
    {
      name: 'stock is missing',
      availability: { canBuy: true, status: 'available' as const },
      onlineQuantity: null,
      expectedLabel: 'Sold Out',
      expectedState: 'sold_out',
      stockReads: 1,
    },
    {
      name: 'selling is paused at zero stock',
      availability: { canBuy: false, status: 'available' as const },
      onlineQuantity: 0,
      expectedLabel: 'Unavailable',
      expectedState: 'unavailable',
      stockReads: 0,
    },
    {
      name: 'selling is paused at positive stock',
      availability: { canBuy: false, status: 'available' as const },
      onlineQuantity: 2,
      expectedLabel: 'Unavailable',
      expectedState: 'unavailable',
      stockReads: 0,
    },
    {
      name: 'a non-buyable status has positive stock',
      availability: { canBuy: false, status: 'sold_out' as const },
      onlineQuantity: 2,
      expectedLabel: 'Unavailable',
      expectedState: 'unavailable',
      stockReads: 1,
    },
    {
      name: 'effective stock is depleted for a sold-out status',
      availability: { canBuy: false, status: 'sold_out' as const },
      onlineQuantity: 0,
      expectedLabel: 'Sold Out',
      expectedState: 'sold_out',
      stockReads: 1,
    },
    {
      name: 'effective stock is depleted for an available status',
      availability: { canBuy: true, status: 'available' as const },
      onlineQuantity: 0,
      expectedLabel: 'Sold Out',
      expectedState: 'sold_out',
      stockReads: 1,
    },
    {
      name: 'effective stock is depleted with Coming Soon chosen',
      availability: { canBuy: false, status: 'sold_out' as const },
      onlineQuantity: 0,
      zeroStockState: 'coming_soon' as const,
      expectedLabel: 'Coming Soon',
      expectedState: 'coming_soon',
      stockReads: 1,
    },
    {
      name: 'effective stock is depleted with Repressing chosen',
      availability: { canBuy: true, status: 'available' as const },
      onlineQuantity: 0,
      zeroStockState: 'repressing' as const,
      expectedLabel: 'Repressing',
      expectedState: 'repressing',
      stockReads: 1,
    },
    {
      name: 'availability is missing whatever zero-stock state is chosen',
      availability: null,
      onlineQuantity: 0,
      zeroStockState: 'coming_soon' as const,
      expectedLabel: 'Unavailable',
      expectedState: 'unavailable',
      stockReads: 0,
    },
  ])(
    'returns the correct Store Offer label when $name',
    async ({ availability, onlineQuantity, zeroStockState, expectedLabel, expectedState, stockReads }) => {
      if (availability) {
        itemAvailability.records.set(storeItem.variantId, {
          ...availability,
          updatedAt: new Date('2026-04-24T10:00:00.000Z'),
          variantId: storeItem.variantId,
        });
      } else {
        itemAvailability.records.delete(storeItem.variantId);
      }

      if (onlineQuantity === null) {
        stock.records.delete(storeItem.variantId);
      } else {
        await stock.save(storeItem.variantId, { onlineQuantity, quantity: 3 });
        if (zeroStockState) {
          const saved = stock.records.get(storeItem.variantId);
          if (saved) stock.records.set(storeItem.variantId, { ...saved, zeroStockState });
        }
      }

      const findStock = vi.spyOn(stock, 'findByVariantId');
      const offer = await readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      );

      expect(offer).toMatchObject({
        availability: { label: expectedLabel, state: expectedState, status: 'sold_out' },
        canCheckout: false,
        catalogStatus: 'sold_out',
        price: null,
      });
      expect(offer).not.toHaveProperty('expectedMonth');
      expect(findStock).toHaveBeenCalledTimes(stockReads);
    },
  );

  it.each([
    // 22:30 UTC on 31 October is already 1 November in Europe/Athens.
    ['coming_soon', '2026-11', '2026-11'],
    ['repressing', '2026-12', '2026-12'],
    ['repressing', '2026-10', undefined],
    ['sold_out', '2026-11', undefined],
  ] as const)('reports a %s expected month %s only while it has not passed', async (zeroStockState, month, shown) => {
    const saved = await stock.save(storeItem.variantId, { onlineQuantity: 0, quantity: 0 });
    stock.records.set(storeItem.variantId, { ...saved, zeroStockState, expectedMonth: month });

    const offer = await readStoreOffer(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      storeItem.storeItemSlug,
      new Date('2026-10-31T22:30:00Z'),
    );

    expect(offer).toMatchObject({ catalogStatus: 'sold_out', availability: { state: zeroStockState } });
    expect(offer && 'expectedMonth' in offer ? offer.expectedMonth : undefined).toBe(shown);
  });

  it('keeps positive-stock availability whatever zero-stock state is chosen', async () => {
    const saved = await stock.save(storeItem.variantId, { onlineQuantity: 2, quantity: 3 });
    stock.records.set(storeItem.variantId, { ...saved, zeroStockState: 'coming_soon', expectedMonth: '2099-01' });

    const offer = await readStoreOffer(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      storeItem.storeItemSlug,
    );

    expect(offer).toMatchObject({
      availability: { label: 'Available', status: 'available' },
      canCheckout: true,
      catalogStatus: 'ready',
    });
    expect(offer).not.toHaveProperty('expectedMonth');
    expect(offer?.price).not.toBeNull();
  });

  it.each([
    [false, 3, undefined],
    [true, 3, 3],
    [true, 6, undefined],
  ] as const)(
    'exposes copies left on a ready offer only when enabled and low (notice %s, %i online)',
    async (showLowStock, onlineQuantity, expected) => {
      const saved = await stock.save(storeItem.variantId, { onlineQuantity, quantity: onlineQuantity });
      stock.records.set(storeItem.variantId, { ...saved, showLowStock });

      const offer = await readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      );

      expect(offer).toMatchObject({ catalogStatus: 'ready' });
      if (expected === undefined) expect(offer).not.toHaveProperty('lowStockQuantity');
      else expect(offer).toMatchObject({ lowStockQuantity: expected });
    },
  );

  it('pauses Store Offer checkout when Product Projection cannot be confirmed', async () => {
    catalogReconciler.issues.set(storeItem.variantId, [
      {
        code: 'product_projection_mismatch',
        detail: 'Stripe Product projection differs: images.',
        driftCategory: 'product_projection',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
    ]);

    await expect(
      readStoreOffer(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        storeItem.storeItemSlug,
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        availability: {
          label: 'Checkout Paused',
          status: 'unavailable',
        },
        canCheckout: false,
        catalogStatus: 'catalog_drift',
        price: null,
      }),
    );
  });

  it('rejects checkout before Stripe writes when Product Projection is missing or drifted', async () => {
    productProjections.projections.clear();

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toBeInstanceOf(CatalogDriftError);

    expect(checkoutGateway.createHostedCheckoutSession).not.toHaveBeenCalled();
    expect(orders.records.size).toBe(0);
  });

  it('starts hosted Checkout with the mapped Stripe price', async () => {
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).resolves.toEqual({
      checkoutSessionId: 'cs_test_123',
      checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
    });

    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        lineItems: [
          {
            displayName: 'BlackBox Records - Disintegration - Black Vinyl LP',
            lineAmountMinor: 2800,
            optionLabel: null,
            quantity: 1,
            storeItemSlug: 'disintegration-black-vinyl-lp',
            stripePriceId: 'price_test_barren_point',
            unitAmountMinor: 2800,
            variantId: 'variant_disintegration-black-vinyl-lp_standard',
          },
        ],
        cancelUrl: 'https://example.com/checkout',
        newsletterOptIn: false,
        successUrl: 'https://example.com/return',
      }),
    );
    expect(orders.records.get('cs_test_123')).toEqual(
      expect.objectContaining({
        checkoutSessionId: 'cs_test_123',
        shippingLocker: null,
        status: 'pending_payment',
        storeItemSlug: 'disintegration-black-vinyl-lp',
        variantId: 'variant_disintegration-black-vinyl-lp_standard',
      }),
    );
    expect(catalogReconciler.calls[0]?.options.apply).toBe(true);
  });

  it('reserves the native 30-minute minimum plus one minute for creation before requesting provider authority', async () => {
    checkoutGateway.createHostedCheckoutSession = vi.fn(async (request) => {
      const [sessionlessHold] = [...orders.records.values()];

      expect(sessionlessHold).toMatchObject({
        checkoutSessionId: null,
        status: 'pending_payment',
      });
      expect(sessionlessHold?.lines).toHaveLength(1);
      expect(request.orderId).toBe(sessionlessHold?.id);
      expect(request.checkoutExpiresAt).toEqual(sessionlessHold?.checkoutExpiresAt);
      expect(request.checkoutExpiresAt.getTime() - sessionlessHold!.createdAt.getTime()).toBe(31 * 60 * 1000);

      return {
        checkoutExpiresAt: new Date('2026-09-09T10:35:02.000Z'),
        checkoutSessionId: checkoutSessionId('cs_test_123'),
        checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
      };
    });

    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      {
        cancelUrl: 'https://example.com/checkout',
        successUrl: 'https://example.com/return',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
    );
  });

  it('checks only the five oldest expired provider holds before one hold retry', async () => {
    const now = new Date('2026-09-01T00:00:00.000Z');
    const staleSessionIds: CheckoutSessionId[] = [];
    await stock.save(storeItem.variantId, { onlineQuantity: 6, quantity: 6 });
    orders.effectiveAvailability.set(storeItem.variantId, 6);

    for (let index = 0; index < 6; index += 1) {
      const createdAt = new Date(now.getTime() - (70 - index) * 60 * 1000);
      const created = await orders.createPendingHold({
        checkoutExpiresAt: new Date(createdAt.getTime() + 30 * 60 * 1000),
        createdAt,
        lines: [
          {
            displayName: 'Stale item',
            lineAmountMinor: 2500,
            optionLabel: null,
            quantity: cartQuantity(1),
            storeItemSlug: storeItem.storeItemSlug,
            stripePriceId: stripePriceId(`price_test_stale_${index}`),
            unitAmountMinor: 2500,
            variantId: storeItem.variantId,
          },
        ],
        orderId: `order_stale_${index}`,
      });
      expect(created.kind).toBe('created');
      if (created.kind !== 'created') continue;

      const sessionId = checkoutSessionId(`cs_test_stale_${index}`);
      staleSessionIds.push(sessionId);
      await orders.bindCheckoutSession(created.hold, sessionId, createdAt);
    }

    orders.createPendingHoldCalls = 0;
    checkoutGateway.readCheckoutSession = vi.fn(async (sessionId) => ({
      amountTotalMinor: null,
      checkoutSessionId: sessionId,
      currencyCode: null,
      customer: { email: null, name: null, phone: null },
      newsletterConsentCopyVersion: null,
      newsletterOptIn: false,
      paymentStatus: 'unpaid' as const,
      shippingAddress: null,
      shippingRecipientName: null,
      status: 'expired' as const,
    }));

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
        undefined,
        { now },
      ),
    ).resolves.toEqual(expect.objectContaining({ checkoutSessionId: 'cs_test_123' }));

    expect(checkoutGateway.readCheckoutSession).toHaveBeenCalledTimes(5);
    expect(vi.mocked(checkoutGateway.readCheckoutSession).mock.calls.map(([sessionId]) => sessionId)).toEqual(
      staleSessionIds.slice(0, 5),
    );
    expect(orders.createPendingHoldCalls).toBe(2);
    expect(orders.records.get(staleSessionIds[5]!)).toMatchObject({ status: 'pending_payment' });
  });

  it('does not release a locally expired hold while its provider session remains open', async () => {
    const now = new Date('2026-09-01T00:00:00.000Z');
    orders.effectiveAvailability.set(storeItem.variantId, 1);
    const created = await orders.createPendingHold({
      checkoutExpiresAt: new Date(now.getTime() - 60 * 1000),
      createdAt: new Date(now.getTime() - 31 * 60 * 1000),
      lines: [
        {
          displayName: 'Stale item',
          lineAmountMinor: 2500,
          optionLabel: null,
          quantity: cartQuantity(1),
          storeItemSlug: storeItem.storeItemSlug,
          stripePriceId: stripePriceId('price_test_stale_open'),
          unitAmountMinor: 2500,
          variantId: storeItem.variantId,
        },
      ],
      orderId: 'order_stale_open',
    });
    expect(created.kind).toBe('created');
    if (created.kind !== 'created') return;
    await orders.bindCheckoutSession(created.hold, checkoutSessionId('cs_test_stale_open'), now);
    orders.createPendingHoldCalls = 0;
    checkoutGateway.readCheckoutSession = vi.fn(async () => ({
      amountTotalMinor: null,
      checkoutSessionId: checkoutSessionId('cs_test_stale_open'),
      currencyCode: null,
      customer: { email: null, name: null, phone: null },
      newsletterConsentCopyVersion: null,
      newsletterOptIn: false,
      paymentStatus: 'unpaid' as const,
      shippingAddress: null,
      shippingRecipientName: null,
      status: 'open' as const,
    }));

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
        undefined,
        { now },
      ),
    ).rejects.toBeInstanceOf(CheckoutUnavailableError);

    expect(orders.createPendingHoldCalls).toBe(1);
    expect(orders.records.get('cs_test_stale_open')).toMatchObject({ status: 'pending_payment' });
  });

  it('fails closed when provider confirmation for a stale hold errors', async () => {
    const now = new Date('2026-09-01T00:00:00.000Z');
    orders.effectiveAvailability.set(storeItem.variantId, 1);
    const created = await orders.createPendingHold({
      checkoutExpiresAt: new Date(now.getTime() - 60 * 1000),
      createdAt: new Date(now.getTime() - 31 * 60 * 1000),
      lines: [
        {
          displayName: 'Stale item',
          lineAmountMinor: 2500,
          optionLabel: null,
          quantity: cartQuantity(1),
          storeItemSlug: storeItem.storeItemSlug,
          stripePriceId: stripePriceId('price_test_stale_error'),
          unitAmountMinor: 2500,
          variantId: storeItem.variantId,
        },
      ],
      orderId: 'order_stale_error',
    });
    expect(created.kind).toBe('created');
    if (created.kind !== 'created') return;
    await orders.bindCheckoutSession(created.hold, checkoutSessionId('cs_test_stale_error'), now);
    orders.createPendingHoldCalls = 0;
    checkoutGateway.readCheckoutSession = vi.fn(async () => {
      throw new Error('provider unavailable');
    });

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
        undefined,
        { now },
      ),
    ).rejects.toBeInstanceOf(CheckoutUnavailableError);

    expect(orders.createPendingHoldCalls).toBe(1);
    expect(orders.records.get('cs_test_stale_error')).toMatchObject({ status: 'pending_payment' });
  });

  it('retains a sessionless hold when provider creation is uncertain', async () => {
    checkoutGateway.createHostedCheckoutSession = vi.fn(async () => {
      throw new Error('provider unavailable');
    });

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toThrow('provider unavailable');

    expect([...orders.records.values()]).toEqual([
      expect.objectContaining({ checkoutSessionId: null, status: 'pending_payment' }),
    ]);
  });

  it('expires a provider session before releasing a hold after binding fails', async () => {
    orders.bindShouldFail = true;

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toBeInstanceOf(CheckoutUnavailableError);

    expect(checkoutGateway.expireHostedCheckoutSession).toHaveBeenCalledWith('cs_test_123');
    expect([...orders.records.values()]).toEqual([
      expect.objectContaining({ checkoutSessionId: 'cs_test_123', status: 'not_paid' }),
    ]);
  });

  it('starts hosted Checkout with the current replacement Stripe Price', async () => {
    catalogReconciler.prices.set(
      storeItem.variantId,
      createCatalogPrice({
        amountMinor: 3200,
        priceId: 'price_test_replacement_black_vinyl',
        storeItem,
      }),
    );

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).resolves.toEqual({
      checkoutSessionId: 'cs_test_123',
      checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
    });

    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        lineItems: [
          expect.objectContaining({
            stripePriceId: 'price_test_replacement_black_vinyl',
          }),
        ],
      }),
    );
  });

  it('baseline: repeated keyless checkout submissions repeat the hold and provider call', async () => {
    const command = {
      cancelUrl: 'https://example.com/checkout',
      successUrl: 'https://example.com/return',
      storeItemSlug: storeItem.storeItemSlug,
      variantId: storeItem.variantId,
    };

    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );

    expect(orders.createPendingHoldCalls).toBe(2);
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(2);
  });

  it('replays a keyed checkout without creating a second hold or provider session', async () => {
    checkoutGateway.readCheckoutSession = vi.fn(async () => ({
      amountTotalMinor: 2800,
      checkoutSessionId: checkoutSessionId('cs_test_123'),
      checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
      currencyCode: 'EUR',
      customer: { email: null, name: null, phone: null },
      newsletterConsentCopyVersion: null,
      newsletterOptIn: false,
      paymentStatus: 'unpaid' as const,
      shippingAddress: null,
      shippingRecipientName: null,
      status: 'open' as const,
    }));
    const command = {
      cancelUrl: 'https://example.com/checkout',
      idempotencyKey: 'checkout-key-1',
      successUrl: 'https://example.com/return',
      storeItemSlug: storeItem.storeItemSlug,
      variantId: storeItem.variantId,
    };

    const first = await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );
    const reconciliationCount = catalogReconciler.calls.length;
    catalogReconciler.prices.set(
      storeItem.variantId,
      createCatalogPrice({ amountMinor: 9999, priceId: 'price_test_changed_after_hold', storeItem }),
    );
    const replay = await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
      undefined,
      { monetaryPolicyReference: 'synthetic-local-no-tax-collected-2026-10-09-v1' },
    );

    expect(replay).toEqual(first);
    expect(await orders.findByCheckoutSessionId('cs_test_123')).toMatchObject({
      monetaryPolicyReference: 'synthetic-local-inclusive-v1',
    });
    expect(orders.createPendingHoldCalls).toBe(1);
    expect(catalogReconciler.calls).toHaveLength(reconciliationCount);
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(1);
    expect(checkoutGateway.readCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it('uses the created and resumed provider showcase totals only while the accepted delivery and expiry match', async () => {
    const now = new Date('2027-01-15T12:00:00.000Z');
    const expiresAt = new Date('2027-01-15T12:31:00.000Z').toISOString();
    const create = vi.fn<CheckoutGateway['createHostedCheckoutSession']>(async (request) => {
      if (!request.monetaryPolicy) throw new Error('Expected the accepted delivery policy.');
      const deliveryAmountMinor = request.monetaryPolicy.acceptedDeliveryAmountMinor;
      return {
        checkoutSessionId: checkoutSessionId('cs_test_123'),
        checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
        checkoutExpiresAt: new Date(expiresAt),
        showcaseSummary: {
          amountDiscountMinor: 420,
          amountTotalMinor: 2380 + deliveryAmountMinor,
          deliveryAmountMinor,
          currencyCode: 'EUR',
          expiresAt,
        },
      };
    });
    checkoutGateway.createHostedCheckoutSession = create;
    const checkout = () =>
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
          idempotencyKey: 'checkout-test-showcase',
          showcaseCode: 'BBR-T7X',
        },
        undefined,
        { now },
      );
    const prepared = await checkout();
    expect(prepared.showcaseSummary).toMatchObject({ amountDiscountMinor: 420, expiresAt });
    expect(checkoutGateway.readCheckoutSession).not.toHaveBeenCalled();

    const summary = prepared.showcaseSummary!;
    const resumedSummary = { ...summary, amountTotalMinor: summary.amountTotalMinor + 1 };
    const provider = {
      ...(await checkoutGateway.readCheckoutSession(prepared.checkoutSessionId)),
      paymentStatus: 'unpaid' as const,
      status: 'open' as const,
    };
    checkoutGateway.readCheckoutSession = vi
      .fn<CheckoutGateway['readCheckoutSession']>()
      .mockResolvedValueOnce({ ...provider, showcaseSummary: resumedSummary })
      .mockResolvedValueOnce({ ...provider, showcaseSummary: { ...resumedSummary, deliveryAmountMinor: 9999 } })
      .mockResolvedValueOnce({ ...provider, showcaseSummary: { ...resumedSummary, expiresAt: now.toISOString() } });
    await expect(checkout()).resolves.toEqual({ ...prepared, showcaseSummary: resumedSummary });
    await expect(checkout()).resolves.toEqual({
      checkoutSessionId: prepared.checkoutSessionId,
      checkoutUrl: prepared.checkoutUrl,
    });
    await expect(checkout()).resolves.toEqual({
      checkoutSessionId: prepared.checkoutSessionId,
      checkoutUrl: prepared.checkoutUrl,
    });
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ showcasePromotion: true }));
  });

  it.each([
    ['synthetic-local-inclusive-v1', 'synthetic-local-no-tax-collected-2026-10-09-v1'],
    ['owner-assumed-vinyl-packing-no-tax-collected-prd-2026-10-09-v1', hostedMonetaryPolicyReference],
    ['owner-assumed-universal-packing-no-tax-collected-prd-2026-10-09-v1', hostedMonetaryPolicyReference],
    ['synthetic-uat-no-tax-collected-2026-10-09-v1', 'quantity-band-shipping-no-tax-collected-uat-2026-10-09-v1'],
  ])(
    'resumes an ambiguous sessionless attempt retaining %s after switching to %s',
    async (acceptedReference, currentReference) => {
      const provider = vi.fn(checkoutGateway.createHostedCheckoutSession);
      provider.mockRejectedValueOnce(new CheckoutCreationError(false));
      checkoutGateway.createHostedCheckoutSession = provider;
      const command = {
        cancelUrl: 'https://example.com/checkout',
        successUrl: 'https://example.com/return',
        idempotencyKey: 'checkout-old-policy-retry',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      };
      const now = new Date('2026-09-09T10:04:00.000Z');
      await expect(
        startCheckout(
          storeItems,
          itemAvailability,
          stock,
          catalogReconciler,
          productProjections,
          checkoutGateway,
          orders,
          command,
          undefined,
          { now, monetaryPolicyReference: acceptedReference },
        ),
      ).rejects.toBeInstanceOf(CheckoutCreationError);
      const firstRequest = provider.mock.calls[0]![0];
      await expect(
        startCheckout(
          storeItems,
          itemAvailability,
          stock,
          catalogReconciler,
          productProjections,
          checkoutGateway,
          orders,
          command,
          undefined,
          {
            now: new Date(now.getTime() + 31_000),
            monetaryPolicyReference: currentReference,
            packingPolicy: createPackingPolicy('prd'),
          },
        ),
      ).resolves.toMatchObject({ checkoutSessionId: 'cs_test_123' });
      expect(provider).toHaveBeenCalledTimes(2);
      expect(provider.mock.calls[1]![0]).toEqual(firstRequest);
      expect(firstRequest.monetaryPolicy?.monetaryPolicyReference).toBe(acceptedReference);
      expect(orders.createPendingHoldCalls).toBe(1);
      expect(await orders.findByCheckoutSessionId('cs_test_123')).toMatchObject({
        monetaryPolicyReference: acceptedReference,
      });
    },
  );

  it('keeps a concurrent keyed provider request behind the claim lease', async () => {
    let releaseProvider!: () => void;
    let signalProviderStarted!: () => void;
    const providerStarted = new Promise<void>((resolve) => {
      signalProviderStarted = resolve;
    });
    const providerGate = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    checkoutGateway.createHostedCheckoutSession = vi.fn(async () => {
      signalProviderStarted();
      await providerGate;
      return {
        checkoutExpiresAt: new Date('2026-09-09T10:35:02.000Z'),
        checkoutSessionId: checkoutSessionId('cs_test_claimed'),
        checkoutUrl: 'https://checkout.stripe.test/session/cs_test_claimed',
      };
    });
    const command = {
      cancelUrl: 'https://example.com/checkout',
      idempotencyKey: 'checkout-key-claim',
      successUrl: 'https://example.com/return',
      storeItemSlug: storeItem.storeItemSlug,
      variantId: storeItem.variantId,
    };

    const first = startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );
    await providerStarted;

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        command,
      ),
    ).rejects.toBeInstanceOf(CheckoutRetryableError);

    releaseProvider();
    await expect(first).resolves.toEqual({
      checkoutSessionId: 'cs_test_claimed',
      checkoutUrl: 'https://checkout.stripe.test/session/cs_test_claimed',
    });
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it('rejects a keyed checkout when the retry payload changes', async () => {
    const command = {
      cancelUrl: 'https://example.com/checkout',
      idempotencyKey: 'checkout-key-2',
      successUrl: 'https://example.com/return',
      storeItemSlug: storeItem.storeItemSlug,
      variantId: storeItem.variantId,
    };

    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      command,
    );

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          ...command,
          newsletterOptIn: true,
        },
      ),
    ).rejects.toBeInstanceOf(CheckoutIdempotencyConflictError);
    expect(orders.createPendingHoldCalls).toBe(1);
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it('rejects checkout when active Stripe Price Authority is ambiguous', async () => {
    catalogReconciler.prices.clear();
    catalogReconciler.issues.set(storeItem.variantId, [
      {
        code: 'ambiguous_active_price',
        detail: 'Multiple active Prices match this Store Item variant.',
        driftCategory: 'price_authority',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
    ]);

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).rejects.toBeInstanceOf(CatalogDriftError);

    expect(checkoutGateway.createHostedCheckoutSession).not.toHaveBeenCalled();
    expect(orders.records.size).toBe(0);
  });

  it.each(['quantity two', 'duplicates', 'mixed cart', 'two custom Prices'])(
    'rejects a current custom Price with %s before any hold or Session write',
    async (scenario) => {
      const secondItem = {
        ...storeItem,
        storeItemSlug: storeItemSlug('second-item'),
        variantId: toVariantId('variant_second_item'),
      };
      storeItems = new InMemoryStoreItemOptionRepository([storeItem, secondItem]);
      for (const item of [storeItem, secondItem]) {
        itemAvailability.records.set(item.variantId, {
          ...itemAvailability.records.get(storeItem.variantId)!,
          variantId: item.variantId,
        });
        await stock.save(item.variantId, { quantity: 3, onlineQuantity: 3 });
        productProjections.projections.set(item.variantId, {
          ...productProjections.projections.get(storeItem.variantId)!,
        });
        catalogReconciler.prices.set(
          item.variantId,
          createCatalogPrice({
            customUnitAmount: { maximumAmountMinor: 10000, minimumAmountMinor: 100, presetAmountMinor: 500 },
            priceId: `price_test_${item.variantId}`,
            priceKind: item === secondItem && scenario === 'mixed cart' ? 'fixed' : 'pay_what_you_want',
            storeItem: item,
          }),
        );
      }
      const line = {
        quantity: cartQuantity(scenario === 'quantity two' ? 2 : 1),
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      };
      const lines =
        scenario === 'quantity two'
          ? [line]
          : scenario === 'duplicates'
            ? [line, line]
            : [
                line,
                { quantity: cartQuantity(1), storeItemSlug: secondItem.storeItemSlug, variantId: secondItem.variantId },
              ];
      await expect(
        startCheckout(
          storeItems,
          itemAvailability,
          stock,
          catalogReconciler,
          productProjections,
          checkoutGateway,
          orders,
          { lines, cancelUrl: 'https://example.com/checkout', successUrl: 'https://example.com/return' },
        ),
      ).rejects.toBeInstanceOf(CustomPriceCartError);
      expect(orders.createPendingHoldCalls).toBe(0);
      expect(orders.records.size).toBe(0);
      expect(checkoutGateway.createHostedCheckoutSession).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])('releases only definitive non-creation (%s)', async (definitive) => {
    checkoutGateway.createHostedCheckoutSession = vi.fn(async () => {
      throw new CheckoutCreationError(definitive);
    });
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
        },
      ),
    ).rejects.toBeInstanceOf(CheckoutCreationError);
    expect([...orders.records.values()][0]?.status).toBe(definitive ? 'not_paid' : 'pending_payment');
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it.each(['open', 'timeout'])(
    'retains Session identity after binding failure and %s expiry outcome',
    async (outcome) => {
      vi.spyOn(orders, 'bindCheckoutSession').mockRejectedValue(new Error('D1 binding failed'));
      const session = await checkoutGateway.readCheckoutSession(checkoutSessionId('cs_test_123'));
      checkoutGateway.expireHostedCheckoutSession = vi.fn(async () => {
        if (outcome === 'timeout') throw new Error('expiry timeout');
        return { ...session, status: 'open' as const, paymentStatus: 'unpaid' as const };
      });
      await expect(
        startCheckout(
          storeItems,
          itemAvailability,
          stock,
          catalogReconciler,
          productProjections,
          checkoutGateway,
          orders,
          {
            storeItemSlug: storeItem.storeItemSlug,
            variantId: storeItem.variantId,
            cancelUrl: 'https://example.com/checkout',
            successUrl: 'https://example.com/return',
          },
        ),
      ).rejects.toThrow();
      expect(orders.records.get('cs_test_123')).toMatchObject({
        checkoutSessionId: 'cs_test_123',
        status: 'pending_payment',
        checkoutExpiresAt: new Date('2026-09-09T10:35:02.000Z'),
      });
      expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(1);
    },
  );

  it('retains a known Session and accepted expiry when its URL is missing', async () => {
    orders.bindShouldFail = true;
    const acceptedExpiry = new Date('2026-09-09T10:35:02.000Z');
    checkoutGateway.createHostedCheckoutSession = vi.fn(async () => {
      throw new CheckoutCreationError(false, {
        checkoutSessionId: checkoutSessionId('cs_test_no_url'),
        checkoutExpiresAt: acceptedExpiry,
      });
    });
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
        },
      ),
    ).rejects.toBeInstanceOf(CheckoutCreationError);
    expect(orders.records.get('cs_test_no_url')).toMatchObject({
      status: 'pending_payment',
      checkoutExpiresAt: acceptedExpiry,
    });
    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it('starts hosted Checkout for pay-what-you-want items using only the Stripe Price ID', async () => {
    catalogReconciler.prices.set(
      storeItem.variantId,
      createCatalogPrice({
        customUnitAmount: {
          maximumAmountMinor: 10000,
          minimumAmountMinor: 100,
          presetAmountMinor: 500,
        },
        priceId: 'price_test_pay_what_you_want',
        priceKind: 'pay_what_you_want',
        storeItem,
      }),
    );

    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      ),
    ).resolves.toEqual({
      checkoutSessionId: 'cs_test_123',
      checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
    });

    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        lineItems: [
          {
            displayName: 'BlackBox Records - Disintegration - Black Vinyl LP',
            lineAmountMinor: null,
            optionLabel: null,
            quantity: 1,
            storeItemSlug: 'disintegration-black-vinyl-lp',
            stripePriceId: 'price_test_pay_what_you_want',
            unitAmountMinor: null,
            variantId: 'variant_disintegration-black-vinyl-lp_standard',
          },
        ],
        cancelUrl: 'https://example.com/checkout',
        newsletterOptIn: false,
        successUrl: 'https://example.com/return',
      }),
    );
  });

  it.each([
    { kind: 'month', month: '2026-11', part: 'early' },
    { kind: 'month', month: '2026-09', part: null },
    { kind: 'date', date: '2026-10-20' },
    { kind: 'date', date: '2026-10-02' },
    { kind: 'date', date: '2026-10-01' },
  ] satisfies StockPreorder['shipEstimate'][])(
    'snapshots the shopper pre-order in a mixed cart (%j) without forwarding it to the gateway',
    async (shipEstimate) => {
      const ordinary = {
        ...storeItem,
        sourceId: 'ordinary',
        storeItemSlug: storeItemSlug('ordinary-record'),
        variantId: toVariantId('variant_ordinary-record_standard'),
      };
      storeItems = new InMemoryStoreItemOptionRepository([storeItem, ordinary]);
      itemAvailability.records.set(ordinary.variantId, {
        canBuy: true,
        status: 'available',
        updatedAt: new Date(),
        variantId: ordinary.variantId,
      });
      await stock.save(ordinary.variantId, { quantity: 3, onlineQuantity: 3 });
      productProjections.projections.set(ordinary.variantId, {
        ...productProjections.projections.get(storeItem.variantId)!,
        name: 'Ordinary record',
      });
      catalogReconciler.prices.set(ordinary.variantId, createCatalogPrice({ storeItem: ordinary }));
      stock.records.get(storeItem.variantId)!.preorder = { startedAt: '2026-09-01T10:00:00.000Z', shipEstimate };
      const command = {
        cancelUrl: 'https://example.com/checkout',
        successUrl: 'https://example.com/return',
        lines: [storeItem, ordinary].map((item) => ({
          storeItemSlug: item.storeItemSlug,
          variantId: item.variantId,
          quantity: cartQuantity(1),
        })),
      };
      const options = { now: new Date('2026-10-02T10:00:00Z') };
      await startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        command,
        undefined,
        options,
      );
      const lines = orders.records.get('cs_test_123')!.lines!;
      const expected =
        shipEstimate.kind === 'date' && shipEstimate.date <= '2026-10-02'
          ? undefined
          : {
              startedAt: '2026-09-01T10:00:00.000Z',
              shipEstimate: shipEstimate.kind === 'month' && shipEstimate.month < '2026-10' ? null : shipEstimate,
            };
      expect(lines[0]?.preorder).toEqual(expected);
      expect(lines[1]?.preorder).toBeUndefined();
      stock.records.get(storeItem.variantId)!.preorder = null;
      expect(lines[0]?.preorder).toEqual(expected);
      const request = vi.mocked(checkoutGateway.createHostedCheckoutSession).mock.calls[0]![0];
      expect(request.lineItems?.every((line) => !('preorder' in line))).toBe(true);
      await startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        command,
        undefined,
        options,
      );
      const ordinaryRequest = vi.mocked(checkoutGateway.createHostedCheckoutSession).mock.calls[1]![0];
      expect(request).toEqual({ ...ordinaryRequest, orderId: request.orderId });
    },
  );

  it('merges duplicate CartLines into one immutable order-line snapshot per variant', async () => {
    await expect(
      startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          lines: [
            {
              quantity: cartQuantity(1),
              storeItemSlug: storeItem.storeItemSlug,
              variantId: storeItem.variantId,
            },
            {
              quantity: cartQuantity(1),
              storeItemSlug: storeItem.storeItemSlug,
              variantId: storeItem.variantId,
            },
          ],
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
        },
      ),
    ).resolves.toEqual({
      checkoutSessionId: 'cs_test_123',
      checkoutUrl: 'https://checkout.stripe.test/session/cs_test_123',
    });

    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        lineItems: [
          {
            displayName: 'BlackBox Records - Disintegration - Black Vinyl LP',
            lineAmountMinor: 5600,
            optionLabel: null,
            quantity: 2,
            storeItemSlug: 'disintegration-black-vinyl-lp',
            stripePriceId: 'price_test_barren_point',
            unitAmountMinor: 2800,
            variantId: 'variant_disintegration-black-vinyl-lp_standard',
          },
        ],
        cancelUrl: 'https://example.com/checkout',
        newsletterOptIn: false,
        successUrl: 'https://example.com/return',
      }),
    );
    expect(orders.records.get('cs_test_123')?.lines).toEqual([
      expect.objectContaining({
        displayName: 'BlackBox Records - Disintegration - Black Vinyl LP',
        lineAmountMinor: 5600,
        optionLabel: null,
        quantity: 2,
        unitAmountMinor: 2800,
        variantId: 'variant_disintegration-black-vinyl-lp_standard',
      }),
    ]);
  });

  it('passes checkout newsletter opt-in to the hosted Checkout Session request', async () => {
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      {
        cancelUrl: 'https://example.com/checkout',
        newsletterOptIn: true,
        successUrl: 'https://example.com/return',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
    );

    expect(checkoutGateway.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        newsletterOptIn: true,
      }),
    );
  });

  it('maps Stripe Checkout Session status into app-owned return state without D1 writes', async () => {
    await expect(readCheckoutState(checkoutGateway, orders, checkoutSessionId('cs_test_123'))).resolves.toEqual({
      checkoutSessionId: 'cs_test_123',
      orderStatus: null,
      paymentStatus: 'paid',
      preorder: null,
      shippingLocker: null,
      state: 'paid',
      status: 'complete',
    });

    expect(checkoutGateway.readCheckoutSession).toHaveBeenCalledWith('cs_test_123');
  });

  it.each([
    { name: 'legacy order without lines', estimates: [], expected: null },
    { name: 'ordinary line', estimates: [undefined], expected: null },
    {
      name: 'mixed order uses the later exact date',
      estimates: [undefined, { kind: 'month', month: '2026-10', part: 'early' }, { kind: 'date', date: '2026-10-15' }],
      expected: { shipEstimate: { kind: 'date', date: '2026-10-15' } },
    },
    {
      name: 'whole month sorts after an exact date in that month',
      estimates: [
        { kind: 'month', month: '2026-10', part: null },
        { kind: 'date', date: '2026-10-20' },
      ],
      expected: { shipEstimate: { kind: 'month', month: '2026-10', part: null } },
    },
    {
      name: 'month parts sort in order',
      estimates: [
        { kind: 'month', month: '2026-10', part: 'late' },
        { kind: 'month', month: '2026-10', part: 'mid' },
      ],
      expected: { shipEstimate: { kind: 'month', month: '2026-10', part: 'late' } },
    },
    {
      name: 'withheld estimate makes the order estimate unknown',
      estimates: [{ kind: 'date', date: '2026-10-20' }, null],
      expected: { shipEstimate: null },
    },
    {
      name: 'past snapshot stays immutable after stock is no longer a pre-order',
      estimates: [{ kind: 'date', date: '2020-01-01' }],
      expected: { shipEstimate: { kind: 'date', date: '2020-01-01' } },
    },
  ] satisfies {
    name: string;
    estimates: (PreorderShipEstimate | null | undefined)[];
    expected: ShopperPreorder | null;
  }[])('summarizes saved pre-order lines: $name', async ({ estimates, expected }) => {
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      {
        cancelUrl: 'https://example.com/checkout',
        successUrl: 'https://example.com/return',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
    );
    const order = orders.records.get('cs_test_123')!;
    const line = order.lines![0]!;
    order.lines = estimates.length
      ? estimates.map((shipEstimate, index): CheckoutOrderLineRecord => ({
          ...line,
          id: `snapshot_${index}`,
          preorder: shipEstimate === undefined ? null : { startedAt: '2020-01-01T10:00:00.000Z', shipEstimate },
        }))
      : undefined;
    const before = structuredClone(order);
    const saveTransition = vi.spyOn(orders, 'saveTransition');
    const createPending = vi.spyOn(orders, 'createPending');

    const state = await readCheckoutState(checkoutGateway, orders, checkoutSessionId('cs_test_123'));

    expect(state.preorder).toEqual(expected);
    expect(state).not.toHaveProperty('lines');
    expect(JSON.stringify(state)).not.toMatch(/startedAt|snapshot_/);
    expect(order).toEqual(before);
    expect(saveTransition).not.toHaveBeenCalled();
    expect(createPending).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'paid immutable details', paymentStatus: 'paid', orderStatus: 'paid', complete: true, projected: true },
    {
      name: 'delayed persisted order',
      paymentStatus: 'paid',
      orderStatus: 'pending_payment',
      complete: true,
      projected: false,
    },
    { name: 'unpaid provider', paymentStatus: 'unpaid', orderStatus: 'paid', complete: true, projected: false },
    { name: 'legacy missing identity', paymentStatus: 'paid', orderStatus: 'paid', complete: false, projected: false },
  ] as const)(
    'exposes only shopper-safe $name without writes',
    async ({ paymentStatus, orderStatus, complete, projected }) => {
      await startCheckout(
        storeItems,
        itemAvailability,
        stock,
        catalogReconciler,
        productProjections,
        checkoutGateway,
        orders,
        {
          cancelUrl: 'https://example.com/checkout',
          successUrl: 'https://example.com/return',
          storeItemSlug: storeItem.storeItemSlug,
          variantId: storeItem.variantId,
        },
      );
      const order = orders.records.get('cs_test_123')!;
      order.status = orderStatus;
      order.paidAt = new Date('2026-10-03T12:00:00.000Z');
      const line = order.lines![0]!;
      const savedEstimate = { kind: 'month', month: '2020-01', part: null } as const;
      order.lines = [
        {
          ...line,
          displayName: complete ? 'Saved record' : null,
          optionLabel: 'Vinyl',
          preorder: { startedAt: '2020-01-01T00:00:00.000Z', shipEstimate: savedEstimate },
        },
        { ...line, id: 'ordinary_line', displayName: 'Ordinary record', optionLabel: null, preorder: null },
      ];
      // Current stock's later cycle cannot alter an order's recorded estimate.
      stock.records.get(storeItem.variantId)!.preorder = {
        startedAt: '2026-10-03T10:00:00.000Z',
        shipEstimate: { kind: 'month', month: '2027-03', part: null },
      };
      const session = await checkoutGateway.readCheckoutSession(checkoutSessionId('cs_test_123'));
      vi.mocked(checkoutGateway.readCheckoutSession).mockResolvedValue({ ...session, paymentStatus });
      const before = structuredClone(order);
      const saveTransition = vi.spyOn(orders, 'saveTransition');
      const createPending = vi.spyOn(orders, 'createPending');
      const state = await readCheckoutState(checkoutGateway, orders, checkoutSessionId('cs_test_123'));
      if (projected) {
        expect(state.orderSnapshot?.reference).toMatch(/^BBR-2026-10-03-[A-Z]+-[A-Z]+-[A-Z]+$/);
        expect(state.orderSnapshot?.lines).toEqual([
          {
            displayName: 'Saved record',
            optionLabel: 'Vinyl',
            quantity: line.quantity,
            storeItemSlug: line.storeItemSlug,
            preorder: { shipEstimate: savedEstimate },
          },
          {
            displayName: 'Ordinary record',
            optionLabel: null,
            quantity: line.quantity,
            storeItemSlug: line.storeItemSlug,
            preorder: null,
          },
        ]);
        expect(JSON.stringify(state.orderSnapshot)).not.toMatch(
          /startedAt|stripePriceId|shopperEmail|variantId|ordinary_line|2027-03/,
        );
      } else {
        expect(state).not.toHaveProperty('orderSnapshot');
      }
      expect(order).toEqual(before);
      expect(saveTransition).not.toHaveBeenCalled();
      expect(createPending).not.toHaveBeenCalled();
    },
  );

  it('surfaces manual BOX NOW return state without a persisted locker snapshot', async () => {
    await startCheckout(
      storeItems,
      itemAvailability,
      stock,
      catalogReconciler,
      productProjections,
      checkoutGateway,
      orders,
      {
        cancelUrl: 'https://example.com/checkout',
        successUrl: 'https://example.com/return',
        storeItemSlug: storeItem.storeItemSlug,
        variantId: storeItem.variantId,
      },
    );

    await expect(readCheckoutState(checkoutGateway, orders, checkoutSessionId('cs_test_123'))).resolves.toEqual({
      checkoutSessionId: 'cs_test_123',
      orderStatus: 'pending_payment',
      paymentStatus: 'paid',
      preorder: null,
      shippingLocker: null,
      state: 'paid',
      status: 'complete',
    });
  });
});
