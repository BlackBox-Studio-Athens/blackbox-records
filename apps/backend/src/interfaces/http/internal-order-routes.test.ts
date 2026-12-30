import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createHttpApp } from './app';
import { currentPaidCheckoutOrder } from '../../../test/fixtures/current-paid-checkout-order';

const LOCAL_ENV = {
  PRODUCT_ENVIRONMENT: 'LOCAL' as const,
  COMMERCE_DB: {} as D1Database,
  LOCAL_OPERATOR_EMAIL: 'operator@blackboxrecords.example',
};
const HOSTED_ENV = {
  PRODUCT_ENVIRONMENT: 'UAT' as const,
  COMMERCE_DB: {} as D1Database,
  CF_ACCESS_POLICY_AUD: 'operator-audience',
  CF_ACCESS_TEAM_DOMAIN: 'https://blackbox.cloudflareaccess.com',
};

const mockDisconnect = vi.fn(async () => {});
const mockReadCheckoutOrder = vi.fn();
const mockReadRecentCheckoutOrders = vi.fn();
const mockSetDispatch = vi.fn();
const mockPreviewShippingEmail = vi.fn();
const mockListShippingEmails = vi.fn();
const mockCorrectShipping = vi.fn();
const mockCreateInternalOrderServices = vi.fn();

function expectNoStoreCacheControl(response: Response): void {
  expect(response.headers.get('Cache-Control')).toBe('no-store');
}

vi.mock('../../application/commerce/orders/internal-order-services', () => ({
  createInternalOrderServices: (...args: unknown[]) => {
    mockCreateInternalOrderServices(...args);

    return {
      disconnect: mockDisconnect,
      readCheckoutOrder: mockReadCheckoutOrder,
      readRecentCheckoutOrders: mockReadRecentCheckoutOrders,
      setDispatch: mockSetDispatch,
      previewShippingEmail: mockPreviewShippingEmail,
      listShippingEmails: mockListShippingEmails,
      correctShipping: mockCorrectShipping,
    };
  },
}));

describe('internal order routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects a hosted request without an Access assertion before service construction', async () => {
    const app = createHttpApp();

    const response = await app.request('https://ops.example/api/internal/orders', undefined, HOSTED_ENV);

    expect(response.status).toBe(401);
    expectNoStoreCacheControl(response);
    await expect(response.json()).resolves.toEqual({
      type: '/problems/unauthorized',
      title: 'Unauthorized.',
      status: 401,
      detail: 'Unauthorized.',
      code: 'unauthorized',
      error: 'Unauthorized.',
      requestId: expect.any(String),
    });
    expect(mockCreateInternalOrderServices).not.toHaveBeenCalled();
    expect(mockReadRecentCheckoutOrders).not.toHaveBeenCalled();
  });

  it('searches beyond one page with server filters and a stable continuation cursor', async () => {
    const first = currentPaidCheckoutOrder();
    const second = { ...first, id: 'older_order', createdAt: new Date(first.createdAt.getTime() - 1000) };
    mockReadRecentCheckoutOrders.mockResolvedValueOnce([
      { order: first, deliveries: [], awaitingStock: true },
      { order: second, deliveries: [], awaitingStock: true },
    ]);
    const app = createHttpApp();
    const response = await app.request(
      'http://127.0.0.1/api/internal/orders/search?limit=1&q=Example&status=paid&notification=pending&awaitingStock=true',
      undefined,
      LOCAL_ENV,
    );
    expect(response.status).toBe(200);
    expectNoStoreCacheControl(response);
    const result = (await response.json()) as { items: unknown[]; nextCursor: string };
    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).toBe(`${first.createdAt.toISOString()}~${first.id}`);
    expect(mockReadRecentCheckoutOrders).toHaveBeenLastCalledWith({
      limit: 2,
      status: 'paid',
      q: 'Example',
      notification: 'pending',
      awaitingStock: true,
    });
    mockReadRecentCheckoutOrders.mockResolvedValueOnce([{ order: second, deliveries: [], awaitingStock: true }]);
    const next = await app.request(
      `http://127.0.0.1/api/internal/orders/search?limit=1&q=Example&status=paid&notification=pending&awaitingStock=true&cursor=${encodeURIComponent(result.nextCursor)}`,
      undefined,
      LOCAL_ENV,
    );
    expect(await next.json()).toMatchObject({
      nextCursor: null,
      items: [{ orderReference: second.id, awaitingStock: true }],
    });
    expect(mockReadRecentCheckoutOrders).toHaveBeenLastCalledWith({
      limit: 2,
      status: 'paid',
      q: 'Example',
      notification: 'pending',
      awaitingStock: true,
      cursor: { createdAt: first.createdAt, id: first.id },
    });
  });

  it('denies hosted order search before constructing a repository', async () => {
    const response = await createHttpApp().request(
      'https://ops.example/api/internal/orders/search?q=customer',
      undefined,
      HOSTED_ENV,
    );
    expect(response.status).toBe(401);
    expect(mockCreateInternalOrderServices).not.toHaveBeenCalled();
  });

  it.each(['false', '1', 'yes'])('rejects awaitingStock=%s before constructing services', async (value) => {
    const response = await createHttpApp().request(
      `http://127.0.0.1/api/internal/orders/search?awaitingStock=${value}`,
      undefined,
      LOCAL_ENV,
    );
    expect(response.status).toBe(400);
    expect(mockCreateInternalOrderServices).not.toHaveBeenCalled();
  });

  it('exposes the immutable line estimate and derived awaiting flag in detail', async () => {
    const order = currentPaidCheckoutOrder();
    order.lines[0]!.preorder = {
      startedAt: '2026-09-01T00:00:00.000Z',
      shipEstimate: { kind: 'month', month: '2026-11', part: 'mid' },
    };
    mockReadCheckoutOrder.mockResolvedValueOnce({ order, deliveries: [], awaitingStock: true });
    const response = await createHttpApp().request(
      'http://127.0.0.1/api/internal/orders/checkout-sessions/cs_test_paid',
      undefined,
      LOCAL_ENV,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      awaitingStock: true,
      fulfillment: { kind: 'current', lines: [{ preorder: order.lines[0]!.preorder }] },
    });
  });

  it('lists recent checkout orders for operators on the protected internal surface', async () => {
    const paidOrder = currentPaidCheckoutOrder();
    Object.assign(paidOrder, {
      amountTotalMinor: 2750,
      merchandiseGrossMinor: 2500,
      deliveryGrossMinor: 250,
      deliveryVatMinor: 48,
      totalVatMinor: 532,
      acceptedDeliveryAmountMinor: 250,
      acceptedParcelTier: 'small',
      monetaryPolicyReference: 'private-seller-policy',
    });
    Object.assign(paidOrder.lines[0]!, { lineVatMinor: 484, taxRatePercent: 24 });
    mockReadRecentCheckoutOrders.mockResolvedValueOnce([
      {
        awaitingStock: false,
        deliveries: [
          {
            attemptCount: 1,
            createdAt: new Date('2026-08-31T10:00:00.000Z'),
            deliveredAt: new Date('2026-08-31T10:01:00.000Z'),
            id: 'delivery_internal_only',
            kind: 'shopper_confirmation',
            needsReviewAt: null,
            nextAttemptAt: null,
            orderId: paidOrder.id,
            providerMessageId: 'provider_internal_only',
            safeReason: null,
            status: 'delivered',
            updatedAt: new Date('2026-08-31T10:01:00.000Z'),
          },
        ],
        order: paidOrder,
      },
    ]);

    const app = createHttpApp();
    const response = await app.request(
      'http://127.0.0.1/api/internal/orders?status=paid&limit=10',
      undefined,
      LOCAL_ENV,
    );

    expect(mockReadRecentCheckoutOrders).toHaveBeenCalledWith({
      limit: 10,
      status: 'paid',
    });
    expect(response.status).toBe(200);
    expectNoStoreCacheControl(response);
    const body = await response.json();
    expect(body).toEqual([
      expect.objectContaining({
        deliveries: [
          {
            attemptCount: 1,
            createdAt: '2026-08-31T10:00:00.000Z',
            deliveredAt: '2026-08-31T10:01:00.000Z',
            kind: 'shopper_confirmation',
            needsReviewAt: null,
            nextAttemptAt: null,
            safeReason: null,
            status: 'delivered',
            updatedAt: '2026-08-31T10:01:00.000Z',
          },
        ],
        fulfillment: {
          merchandiseGrossMinor: 2500,
          deliveryGrossMinor: 250,
          deliveryVatMinor: 48,
          totalVatMinor: 532,
          amountTotalMinor: 2750,
          currencyCode: 'EUR',
          kind: 'current',
          lines: [
            expect.objectContaining({
              displayName: 'Disintegration Black Vinyl LP',
              lineAmountMinor: 2500,
              unitAmountMinor: 2500,
              lineVatMinor: 484,
              taxRatePercent: 24,
            }),
          ],
          newsletterConsent: {
            consentedAt: '2026-08-31T10:00:00.000Z',
            copyVersion: 'blackbox-newsletter-v1',
            optedIn: true,
          },
          paidAt: '2026-08-31T10:00:00.000Z',
          recipientName: 'Buyer Name',
          shippingLocker: null,
          shippingAddress: {
            city: 'Athens',
            country: 'GR',
            line1: 'Long Street 1',
            line2: null,
            postalCode: '10558',
            state: null,
          },
          shopperContact: {
            email: 'buyer@example.com',
            phone: '+302100000000',
          },
        },
        status: 'paid',
      }),
    ]);
    expect(JSON.stringify(body)).not.toContain('provider_internal_only');
    expect(JSON.stringify(body)).not.toContain('delivery_internal_only');
    expect(JSON.stringify(body)).not.toContain('leaseUntil');
  });

  it('returns checkout order detail by checkout session id', async () => {
    mockReadCheckoutOrder.mockResolvedValueOnce({
      awaitingStock: false,
      deliveries: [],
      order: {
        checkoutExpiresAt: new Date('2026-04-25T11:30:00.000Z'),
        checkoutSessionId: 'cs_test_review',
        createdAt: new Date('2026-04-25T11:00:00.000Z'),
        id: 'order_2',
        needsReviewAt: new Date('2026-04-25T11:05:00.000Z'),
        needsReviewReason: 'stock_unavailable',
        notPaidAt: null,
        paidAt: null,
        shippingLocker: null,
        status: 'needs_review',
        statusUpdatedAt: new Date('2026-04-25T11:05:00.000Z'),
        storeItemSlug: 'caregivers-vinyl',
        stripePaymentIntentId: 'pi_test_review',
        updatedAt: new Date('2026-04-25T11:05:00.000Z'),
        variantId: 'variant_caregivers-vinyl_standard',
      },
    });

    const app = createHttpApp();
    const response = await app.request(
      'http://127.0.0.1/api/internal/orders/checkout-sessions/cs_test_review',
      undefined,
      LOCAL_ENV,
    );

    expect(mockReadCheckoutOrder).toHaveBeenCalledWith('cs_test_review');
    expect(response.status).toBe(200);
    expectNoStoreCacheControl(response);
    await expect(response.json()).resolves.toEqual({
      awaitingStock: false,
      orderReference: 'order_2',
      acceptedDeliveryAmountMinor: null,
      acceptedParcelTier: null,
      monetaryPolicyReference: null,
      taxCollectionMode: null,
      checkoutExpiresAt: '2026-04-25T11:30:00.000Z',
      checkoutSessionId: 'cs_test_review',
      createdAt: '2026-04-25T11:00:00.000Z',
      deliveries: [],
      dispatch: {
        shippedAt: null,
        updatedAt: null,
        updatedBy: null,
        shippingEmailSuppressed: false,
        lockerUsed: null,
        parcelNumbers: [],
      },
      fulfillment: { kind: 'unavailable' },
      needsReviewAt: '2026-04-25T11:05:00.000Z',
      needsReviewReason: 'stock_unavailable',
      notPaidAt: null,
      paidAt: null,
      shippingLocker: null,
      status: 'needs_review',
      statusUpdatedAt: '2026-04-25T11:05:00.000Z',
      storeItemSlug: 'caregivers-vinyl',
      stripePaymentIntentId: 'pi_test_review',
      updatedAt: '2026-04-25T11:05:00.000Z',
      variantId: 'variant_caregivers-vinyl_standard',
    });
  });

  it('does not expose partial fulfillment fields from an incomplete paid row', async () => {
    mockReadCheckoutOrder.mockResolvedValueOnce({
      awaitingStock: false,
      deliveries: [],
      order: {
        ...currentPaidCheckoutOrder(),
        recipientName: null,
        shopperEmail: 'must-not-leak@example.com',
        shippingAddressLine1: 'Must Not Leak 1',
      },
    });

    const response = await createHttpApp().request(
      'http://127.0.0.1/api/internal/orders/checkout-sessions/cs_test_paid',
      undefined,
      LOCAL_ENV,
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expectNoStoreCacheControl(response);
    expect(body).toEqual(
      expect.objectContaining({ fulfillment: { kind: 'incomplete', reason: 'incomplete_paid_fulfillment' } }),
    );
    expect(JSON.stringify(body)).not.toContain('must-not-leak@example.com');
    expect(JSON.stringify(body)).not.toContain('Must Not Leak 1');
  });

  it('returns 404 when an order cannot be found by checkout session id', async () => {
    mockReadCheckoutOrder.mockResolvedValueOnce(null);

    const app = createHttpApp();
    const response = await app.request(
      'http://127.0.0.1/api/internal/orders/checkout-sessions/cs_missing',
      undefined,
      LOCAL_ENV,
    );

    expect(response.status).toBe(404);
    expectNoStoreCacheControl(response);
    await expect(response.json()).resolves.toEqual({
      type: '/problems/not_found',
      title: 'Not Found',
      status: 404,
      detail: 'Checkout order not found.',
      code: 'not_found',
      error: 'Checkout order not found.',
      requestId: expect.any(String),
    });
  });

  describe('dispatch', () => {
    const url = 'http://127.0.0.1/api/internal/orders/checkout-sessions/cs_test_paid/dispatch';
    const request = (
      headers: Record<string, string> = { origin: 'http://127.0.0.1', 'x-blackbox-request': '1' },
      sendShippingEmail?: unknown,
    ) =>
      createHttpApp().request(
        url,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ shipped: true, expectedShipped: false, sendShippingEmail }),
        },
        LOCAL_ENV,
      );

    it('records the mark with the operator and returns the order', async () => {
      const dispatch = {
        orderId: 'order',
        shippingEmailSuppressed: false,
        shippedAt: '2026-10-13T10:00:00.000Z',
        updatedAt: '2026-10-13T10:00:00.000Z',
        updatedBy: LOCAL_ENV.LOCAL_OPERATOR_EMAIL,
      };
      mockSetDispatch.mockResolvedValueOnce({
        kind: 'updated',
        read: {
          order: currentPaidCheckoutOrder(),
          deliveries: [
            {
              id: 'shipping_delivery',
              orderId: 'order',
              kind: 'shopper_shipping',
              status: 'pending',
              attemptCount: 0,
              createdAt: new Date(dispatch.shippedAt),
              updatedAt: new Date(dispatch.shippedAt),
              nextAttemptAt: new Date(dispatch.shippedAt),
              deliveredAt: null,
              needsReviewAt: null,
              safeReason: null,
            },
          ],
          awaitingStock: false,
          dispatch,
        },
      });
      const response = await request();
      expect(response.status).toBe(200);
      expectNoStoreCacheControl(response);
      expect(await response.json()).toMatchObject({
        dispatch: { shippedAt: dispatch.shippedAt, updatedAt: dispatch.updatedAt, updatedBy: dispatch.updatedBy },
        deliveries: [{ kind: 'shopper_shipping', status: 'pending' }],
      });
      expect(mockSetDispatch).toHaveBeenCalledWith('cs_test_paid', {
        shipped: true,
        expectedShipped: false,
        sendShippingEmail: true,
        operatorEmail: LOCAL_ENV.LOCAL_OPERATOR_EMAIL,
        at: expect.any(Date),
      });
    });

    it.each([
      [['123']],
      [['1234567890', '1234567890']],
      [['1234567890', '1234567891', '1234567892', '1234567893', '1234567894', '1234567895']],
    ])('rejects invalid parcel numbers %j without writing', async (parcelNumbers) => {
      const response = await createHttpApp().request(
        url,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', 'x-blackbox-request': '1' },
          body: JSON.stringify({ shipped: true, expectedShipped: false, parcelNumbers }),
        },
        LOCAL_ENV,
      );
      expect(response.status).toBe(400);
      expect(mockSetDispatch).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      'passes an explicit shipping email choice of %s and exposes suppression',
      async (sendShippingEmail) => {
        mockSetDispatch.mockResolvedValueOnce({
          kind: 'updated',
          read: {
            order: currentPaidCheckoutOrder(),
            deliveries: [],
            awaitingStock: false,
            dispatch: {
              orderId: 'order',
              shippedAt: '2026-10-24T10:00:00.000Z',
              updatedAt: '2026-10-24T10:00:00.000Z',
              updatedBy: LOCAL_ENV.LOCAL_OPERATOR_EMAIL,
              shippingEmailSuppressed: !sendShippingEmail,
            },
          },
        });
        const response = await request(undefined, sendShippingEmail);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ dispatch: { shippingEmailSuppressed: !sendShippingEmail } });
        expect(mockSetDispatch).toHaveBeenCalledWith('cs_test_paid', expect.objectContaining({ sendShippingEmail }));
      },
    );

    it.each(['false', 0, null])('rejects an invalid shipping email choice %j', async (value) => {
      expect((await request(undefined, value)).status).toBe(400);
      expect(mockSetDispatch).not.toHaveBeenCalled();
    });

    it.each([
      ['conflict', 409, 'dispatch_conflict'],
      ['not_ready', 409, 'dispatch_not_ready'],
      ['not_found', 404, 'not_found'],
    ])('maps %s to %i', async (kind, status, code) => {
      mockSetDispatch.mockResolvedValueOnce({ kind });
      const response = await request();
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ code });
    });

    it('refuses cross-origin or unmarked requests before constructing services', async () => {
      expect((await request({ origin: 'https://evil.example', 'x-blackbox-request': '1' })).status).toBe(403);
      expect((await request({ origin: 'http://127.0.0.1' })).status).toBe(403);
      expect(mockCreateInternalOrderServices).not.toHaveBeenCalled();
    });

    it('refuses a silent hosted mark without Access before constructing services', async () => {
      const response = await createHttpApp().request(
        'https://ops.example/api/internal/orders/checkout-sessions/cs_test_paid/dispatch',
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', origin: 'https://ops.example', 'x-blackbox-request': '1' },
          body: JSON.stringify({ shipped: true, expectedShipped: false, sendShippingEmail: false }),
        },
        HOSTED_ENV,
      );
      expect(response.status).toBe(401);
      expect(mockCreateInternalOrderServices).not.toHaveBeenCalled();
      expect(mockSetDispatch).not.toHaveBeenCalled();
    });

    it('rejects an unchanged mark', async () => {
      const response = await createHttpApp().request(
        url,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1', 'x-blackbox-request': '1' },
          body: JSON.stringify({ shipped: true, expectedShipped: true }),
        },
        LOCAL_ENV,
      );
      expect(response.status).toBe(400);
      expect(mockSetDispatch).not.toHaveBeenCalled();
    });
  });

  describe('shipping email', () => {
    const base = 'http://127.0.0.1/api/internal/orders/checkout-sessions/cs_test_paid';
    const sameOrigin = { origin: 'http://127.0.0.1', 'x-blackbox-request': '1' };
    const post = (path: string, body: unknown, headers: Record<string, string> = sameOrigin) =>
      createHttpApp().request(
        `${base}${path}`,
        { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) },
        LOCAL_ENV,
      );
    const expectedUpdatedAt = '2026-10-13T10:00:00.000Z';

    it('previews without the plain-text part and never caches it', async () => {
      const email = { recipient: 'buyer@example.com', subject: 'Shipped', html: '<p>Hi</p>' };
      mockPreviewShippingEmail.mockResolvedValueOnce({ kind: 'ready', email: { ...email, text: 'Hi' } });
      const response = await post('/shipping-email/preview', { correction: false, note: ' Hi ' });
      expect(response.status).toBe(200);
      expectNoStoreCacheControl(response);
      expect(await response.json()).toEqual(email);
      expect(mockPreviewShippingEmail).toHaveBeenCalledWith('cs_test_paid', { correction: false, note: 'Hi' });
    });

    it('lists the saved copies', async () => {
      const copy = {
        id: 'copy',
        kind: 'shopper_shipping',
        recipient: 'buyer@example.com',
        subject: 'Shipped',
        html: '<p>Hi</p>',
        createdAt: expectedUpdatedAt,
        createdBy: 'a@example.com',
        sentAt: expectedUpdatedAt,
        status: 'sent',
      };
      mockListShippingEmails.mockResolvedValueOnce([{ ...copy, text: 'Hi' }]).mockResolvedValueOnce(null);
      const read = () => createHttpApp().request(`${base}/shipping-emails`, undefined, LOCAL_ENV);
      const response = await read();
      expectNoStoreCacheControl(response);
      expect(await response.json()).toEqual([copy]);
      expect((await read()).status).toBe(404);
    });

    it.each([
      ['conflict', 409],
      ['not_ready', 409],
      ['unchanged', 400],
      ['not_found', 404],
    ])('maps a %s correction to %i', async (kind, status) => {
      mockCorrectShipping.mockResolvedValueOnce({ kind });
      expect((await post('/shipping-email/corrections', { expectedUpdatedAt })).status).toBe(status);
      expect(mockCorrectShipping).toHaveBeenCalledWith('cs_test_paid', {
        expectedUpdatedAt,
        operatorEmail: LOCAL_ENV.LOCAL_OPERATOR_EMAIL,
        at: expect.any(Date),
      });
    });

    it('refuses cross-origin, unmarked and invalid requests before constructing services', async () => {
      for (const path of ['/shipping-email/preview', '/shipping-email/corrections']) {
        const body = path.endsWith('preview') ? { correction: false } : { expectedUpdatedAt };
        expect((await post(path, body, { ...sameOrigin, origin: 'https://evil.example' })).status).toBe(403);
        expect((await post(path, body, { origin: sameOrigin.origin })).status).toBe(403);
        expect((await post(path, { ...body, note: 'x'.repeat(501) })).status).toBe(400);
      }
      expect(mockCreateInternalOrderServices).not.toHaveBeenCalled();
    });
  });

  it('passes the not-shipped filter to the order search', async () => {
    mockReadRecentCheckoutOrders.mockResolvedValueOnce([]);
    const response = await createHttpApp().request(
      'http://127.0.0.1/api/internal/orders/search?dispatch=not_shipped',
      undefined,
      LOCAL_ENV,
    );
    expect(response.status).toBe(200);
    expect(mockReadRecentCheckoutOrders).toHaveBeenLastCalledWith(expect.objectContaining({ notShipped: true }));
  });
});
