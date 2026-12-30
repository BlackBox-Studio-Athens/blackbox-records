import { createInternalApiFetcher, type InternalApiComponents } from '@blackbox/api-client/internal';

export type InternalOrder = InternalApiComponents['schemas']['InternalCheckoutOrder'];
export type OrderStatus = InternalApiComponents['schemas']['InternalOrderStatus'];
/** What the operator records from BOX NOW's Send parcel form when marking an order shipped. */
export type DispatchCarrierFacts = {
  lockerUsed?: { lockerId: string; name: string };
  parcelNumbers?: string[];
};
export type ShippingEmailFacts = DispatchCarrierFacts & {
  lockerChangeReason?: 'locker_full' | 'other';
  note?: string;
};
export type ShippingEmailPreview = InternalApiComponents['schemas']['InternalShippingEmailPreview'];
export type ShippingEmail = InternalApiComponents['schemas']['InternalShippingEmail'];

export class InternalOrderApiError extends Error {
  constructor(readonly status: number) {
    super(
      status === 401 || status === 403
        ? 'Access required. Sign in with an allowed staff account, then reload this page.'
        : status === 404
          ? 'No order found for this Checkout Session. This does not mean a payment never occurred.'
          : status === 409
            ? 'Another operator changed this order, or it is not ready to ship. The order has been refreshed.'
            : 'Orders could not be read. Please try again. If this continues, check staff access and the operations runbook.',
    );
    this.name = 'InternalOrderApiError';
  }
}

export function createInternalOrderApi(baseUrl = '') {
  const client = createInternalApiFetcher(baseUrl);
  client.use(async (url, request) => {
    const response = await fetch(url, request);
    // Access denial must clear private state even if the response body is malformed JSON.
    if (!response.ok) throw new InternalOrderApiError(response.status);
    return {
      data: await response.json(),
      headers: response.headers,
      url: response.url,
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
    };
  });
  const list = client.path('/api/internal/orders').method('get').create();
  const search = client.path('/api/internal/orders/search').method('get').create();
  const detail = client.path('/api/internal/orders/checkout-sessions/{checkoutSessionId}').method('get').create();
  const setDispatch = client
    .path('/api/internal/orders/checkout-sessions/{checkoutSessionId}/dispatch')
    .method('put')
    .create();
  const previewShippingEmail = client
    .path('/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-email/preview')
    .method('post')
    .create();
  const listShippingEmails = client
    .path('/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-emails')
    .method('get')
    .create();
  const correctShipping = client
    .path('/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-email/corrections')
    .method('post')
    .create();
  const init = { cache: 'no-store', credentials: 'same-origin' } as const;
  const sameOriginInit = { ...init, headers: { 'X-Blackbox-Request': '1' } };

  async function read<T>(request: () => Promise<{ data: T }>): Promise<T> {
    try {
      return (await request()).data;
    } catch (error) {
      // Never forward response bodies, provider errors, or Access HTML to the UI.
      const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
      throw new InternalOrderApiError(status);
    }
  }

  return {
    async search(query: {
      limit?: number;
      q?: string;
      cursor?: string;
      status?: OrderStatus;
      notification?: 'pending' | 'needs_review';
      awaitingStock?: 'true';
      dispatch?: 'not_shipped';
    }) {
      return read(() => search({ limit: 25, ...query }, init));
    },
    async list(status?: OrderStatus) {
      const orders = await read(() => list({ limit: 100, ...(status ? { status } : {}) }, init));
      if (!Array.isArray(orders)) throw new InternalOrderApiError(0);
      return orders;
    },
    async detail(checkoutSessionId: string) {
      const order = await read(() => detail({ checkoutSessionId }, init));
      if (!order || typeof order !== 'object' || !order.fulfillment) throw new InternalOrderApiError(0);
      return order;
    },
    async setDispatch(
      checkoutSessionId: string,
      change: {
        shipped: boolean;
        expectedShipped: boolean;
        sendShippingEmail?: boolean;
      } & ShippingEmailFacts,
    ) {
      return read(() =>
        setDispatch(
          { checkoutSessionId, ...change, sendShippingEmail: change.sendShippingEmail ?? true },
          sameOriginInit,
        ),
      );
    },
    async previewShippingEmail(checkoutSessionId: string, request: ShippingEmailFacts & { correction: boolean }) {
      return read(() => previewShippingEmail({ checkoutSessionId, ...request }, sameOriginInit));
    },
    async listShippingEmails(checkoutSessionId: string) {
      return read(() => listShippingEmails({ checkoutSessionId }, init));
    },
    async correctShipping(checkoutSessionId: string, change: ShippingEmailFacts & { expectedUpdatedAt: string }) {
      return read(() => correctShipping({ checkoutSessionId, ...change }, sameOriginInit));
    },
  };
}
