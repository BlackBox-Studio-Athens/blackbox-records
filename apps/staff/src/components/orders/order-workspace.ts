import {
  InternalOrderApiError,
  type createInternalOrderApi,
  type InternalOrder,
  type OrderStatus,
  type ShippingEmail,
  type ShippingEmailFacts,
  type ShippingEmailPreview,
} from './internal-order-api';
import { freshData, writeFromFresh, type FreshData, type ScreenData } from '../../lib/staff-query';

type ReadState<T> = { data: T | null; readAt: string | null; loading: boolean; error: string | null };
const emptyRead = <T>(): ReadState<T> => ({ data: null, readAt: null, loading: false, error: null });

/** The open order as screen data: cached while its read runs, fresh once it finished. */
export function orderScreenData(detail: ReadState<InternalOrder>): ScreenData<InternalOrder> | null {
  if (!detail.data) return null;
  const readAt = detail.readAt ? Date.parse(detail.readAt) : 0;
  return detail.loading ? { kind: 'cached', value: detail.data, readAt } : freshData(detail.data, readAt);
}

export type OrderListFilters = {
  status: OrderStatus | '';
  query: string;
  notification: '' | 'pending' | 'needs_review';
  cursor?: string | undefined;
  awaitingStock: boolean;
  notShipped: boolean;
};
const orderStatuses: OrderStatus[] = ['paid', 'not_paid', 'needs_review', 'pending_payment'];
const noFilters: OrderListFilters = {
  status: '',
  query: '',
  notification: '',
  awaitingStock: false,
  notShipped: false,
};
/** Paid orders that have not left the label yet: the list staff open Orders for. */
export const toShipFilters: OrderListFilters = { ...noFilters, status: 'paid', notShipped: true };

/** A bare `/orders/` opens the orders to ship; `view=all` keeps an explicit unfiltered list across reloads. */
export function parseOrderListLocation(search: string): OrderListFilters {
  const params = new URLSearchParams(search);
  params.delete('returnTo');
  if (!params.size) return toShipFilters;
  const status = params.get('status') as OrderStatus;
  const notification = params.get('notification');
  const cursor = params.get('cursor');
  return {
    status: orderStatuses.includes(status) ? status : '',
    query: params.get('q') ?? '',
    notification: notification === 'pending' || notification === 'needs_review' ? notification : '',
    ...(cursor ? { cursor } : {}),
    awaitingStock: params.get('awaitingStock') === 'true',
    notShipped: params.get('dispatch') === 'not_shipped',
  };
}

export function orderListLocation(filters: OrderListFilters): string {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.query) params.set('q', filters.query);
  if (filters.notification) params.set('notification', filters.notification);
  if (filters.awaitingStock) params.set('awaitingStock', 'true');
  if (filters.notShipped) params.set('dispatch', 'not_shipped');
  if (filters.cursor) params.set('cursor', filters.cursor);
  if (!params.size) params.set('view', 'all');
  return `/orders/?${params}`;
}

export function orderListView(filters: OrderListFilters): 'to_ship' | 'all' | 'custom' {
  const active = filters.query || filters.notification || filters.awaitingStock;
  if (!active && filters.status === 'paid' && filters.notShipped) return 'to_ship';
  if (!active && !filters.status && !filters.notShipped) return 'all';
  return 'custom';
}

/** Number of filters that differ from the unfiltered list, shown on the collapsed phone filter button. */
export const activeOrderFilters = (filters: OrderListFilters) =>
  [filters.status, filters.query, filters.notification, filters.awaitingStock, filters.notShipped].filter(Boolean)
    .length;

export function createOrderWorkspace(
  api: Pick<ReturnType<typeof createInternalOrderApi>, 'list' | 'detail'> &
    Partial<
      Pick<
        ReturnType<typeof createInternalOrderApi>,
        'search' | 'setDispatch' | 'previewShippingEmail' | 'listShippingEmails' | 'correctShipping'
      >
    >,
) {
  let state = {
    denied: false,
    status: '' as OrderStatus | '',
    query: '',
    notification: '' as '' | 'pending' | 'needs_review',
    awaitingStock: false,
    notShipped: false,
    nextCursor: null as string | null,
    cursor: undefined as string | undefined,
    selected: false,
    session: null as string | null,
    list: emptyRead<InternalOrder[]>(),
    detail: emptyRead<InternalOrder>(),
  };
  const listeners = new Set<() => void>();
  let listRequest = 0;
  let detailRequest = 0;
  function publish(update: Partial<typeof state>) {
    state = { ...state, ...update };
    listeners.forEach((listener) => listener());
  }
  function denied(error: unknown) {
    if (error instanceof InternalOrderApiError && (error.status === 401 || error.status === 403)) {
      listRequest++;
      detailRequest++;
      publish({
        denied: true,
        query: '',
        notification: '',
        awaitingStock: false,
        notShipped: false,
        cursor: undefined,
        nextCursor: null,
        list: emptyRead(),
        detail: emptyRead(),
        session: null,
        selected: false,
      });
      return true;
    }
    return false;
  }
  const message = (error: unknown) =>
    error instanceof InternalOrderApiError ? error.message : 'Orders could not be read. Please try again.';

  /** Returns an error message, or null once the changed order is shown. */
  async function changeOrder(
    order: FreshData<InternalOrder>,
    session: string,
    write: () => Promise<InternalOrder>,
  ): Promise<string | null> {
    try {
      const data = await writeFromFresh(order, write);
      // Staff may have opened another order meanwhile; its read must go on.
      if (state.session === session) {
        detailRequest++;
        publish({ detail: { data, readAt: new Date().toISOString(), loading: false, error: null } });
      }
      return null;
    } catch (error) {
      if (denied(error)) return null;
      if (error instanceof InternalOrderApiError && error.status === 409 && state.session === session)
        void workspace.lookup(session);
      return message(error);
    }
  }
  /** Returns what was read, or an error message. */
  async function readEmail<T>(read: () => Promise<T>, failure: string): Promise<T | string> {
    try {
      return await read();
    } catch (error) {
      if (denied(error)) return message(error);
      return error instanceof InternalOrderApiError && error.status === 409 ? error.message : failure;
    }
  }

  const workspace = {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    invalidate() {
      listRequest++;
      detailRequest++;
    },
    async loadList(
      status = state.status,
      query = state.query,
      notification = state.notification,
      cursor?: string,
      awaitingStock = state.awaitingStock,
      notShipped = state.notShipped,
    ) {
      if (state.denied) return;
      const request = ++listRequest;
      const previous =
        status === state.status &&
        query === state.query &&
        notification === state.notification &&
        awaitingStock === state.awaitingStock &&
        notShipped === state.notShipped
          ? state.list
          : emptyRead<InternalOrder[]>();
      publish({
        status,
        query,
        notification,
        awaitingStock,
        notShipped,
        cursor,
        nextCursor: null,
        list: { ...previous, loading: true, error: null },
      });
      try {
        const page = api.search
          ? await api.search({
              ...(status ? { status } : {}),
              ...(query ? { q: query } : {}),
              ...(notification ? { notification } : {}),
              ...(awaitingStock ? { awaitingStock: 'true' as const } : {}),
              ...(notShipped ? { dispatch: 'not_shipped' as const } : {}),
              ...(cursor ? { cursor } : {}),
            })
          : { items: await api.list(status || undefined), nextCursor: null };
        const data = page.items;
        if (request !== listRequest || state.denied) return;
        publish({
          nextCursor: page.nextCursor,
          list: { data, readAt: new Date().toISOString(), loading: false, error: null },
        });
      } catch (error) {
        if (denied(error) || request !== listRequest) return;
        publish({ list: { ...previous, loading: false, error: message(error) } });
      }
    },
    async lookup(session: string) {
      if (state.denied) return;
      const request = ++detailRequest;
      const previous = state.selected && session === state.session ? state.detail : emptyRead<InternalOrder>();
      publish({ selected: true, session, detail: { ...previous, loading: true, error: null } });
      try {
        const data = await api.detail(session);
        if (request !== detailRequest || state.denied) return;
        publish({ detail: { data, readAt: new Date().toISOString(), loading: false, error: null } });
      } catch (error) {
        if (denied(error) || request !== detailRequest) return;
        publish({ detail: { ...previous, loading: false, error: message(error) } });
      }
    },
    async setDispatch(
      order: FreshData<InternalOrder>,
      shipped: boolean,
      sendShippingEmail = true,
      facts: ShippingEmailFacts = {},
    ): Promise<string | null> {
      const session = state.session;
      const write = api.setDispatch;
      if (state.denied || !session || !write) return 'Reload this order and try again.';
      return changeOrder(order, session, () =>
        write(session, { shipped, expectedShipped: !shipped, sendShippingEmail, ...(shipped ? facts : {}) }),
      );
    },
    async correctShipping(
      order: FreshData<InternalOrder>,
      change: ShippingEmailFacts & { expectedUpdatedAt: string },
    ): Promise<string | null> {
      const session = state.session;
      const write = api.correctShipping;
      if (state.denied || !session || !write) return 'Reload this order and try again.';
      return changeOrder(order, session, () => write(session, change));
    },
    async previewShippingEmail(
      request: ShippingEmailFacts & { correction: boolean },
    ): Promise<ShippingEmailPreview | string> {
      const session = state.session;
      const read = api.previewShippingEmail;
      if (state.denied || !session || !read) return 'Reload this order and try again.';
      return readEmail(() => read(session, request), 'The email could not be prepared. Please try again.');
    },
    async listShippingEmails(): Promise<ShippingEmail[] | string> {
      const session = state.session;
      const read = api.listShippingEmails;
      if (state.denied || !session || !read) return 'Reload this order and try again.';
      return readEmail(() => read(session), 'The sent email could not be read. Please try again.');
    },
    inspectUnbound(order: InternalOrder) {
      if (state.denied) return;
      detailRequest++;
      publish({
        selected: true,
        session: null,
        detail: { data: order, readAt: state.list.readAt, error: state.list.error, loading: false },
      });
    },
    back() {
      detailRequest++;
      publish({ selected: false, session: null, detail: emptyRead() });
    },
  };
  return workspace;
}
