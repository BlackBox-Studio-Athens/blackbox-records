import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InternalOrderApiError, type InternalOrder } from './internal-order-api';
import {
  activeOrderFilters,
  createOrderWorkspace,
  orderListLocation,
  orderListView,
  parseOrderListLocation,
  toShipFilters,
} from './order-workspace';
import { boxNowTrackingUrl } from '@coding-tree-io/boxnow-widget';
import OrderDetail, { money, notificationStatus } from './OrderDetail';
import type { DispatchActions } from './OrderDispatch';
import { exampleOrder } from './order-fixtures.test-support.ts';
import OrderWorkspace from './OrderWorkspace';
import { writeStaffLocation } from '../../lib/staff-navigation';
import { freshData } from '../../lib/staff-query';
import type * as StaffQuery from '../../lib/staff-query';

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useEffect: vi.fn(),
}));
vi.mock('./order-workspace', async (importOriginal) => {
  const actual = await importOriginal<{ createOrderWorkspace: typeof createOrderWorkspace }>();
  return { ...actual, createOrderWorkspace: vi.fn(actual.createOrderWorkspace) };
});
vi.mock('../../lib/staff-query', async (original) => ({
  ...(await original<typeof StaffQuery>()),
  useStaffRead: vi.fn(),
}));
vi.mock('../../lib/staff-navigation', () => ({
  // The screen follows its own Back and Forward through the window listener this test captures.
  onStaffPop: vi.fn((follow: () => void) => {
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }),
  writeStaffLocation: vi.fn(),
  staffPages: vi.fn(() => []),
  rememberStaffPosition: vi.fn(),
  restoreStaffPosition: vi.fn(),
  returnStaffTask: vi.fn(),
}));
afterEach(() => vi.unstubAllGlobals());

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const api = () => ({ list: vi.fn(async () => [exampleOrder]), detail: vi.fn(async () => exampleOrder) });

describe('Private order workspace concurrency', () => {
  it.each([401, 403])('clears both views on %i and rejects late successes or further retries', async (status) => {
    const client = api();
    const workspace = createOrderWorkspace(client);
    await workspace.loadList();
    await workspace.lookup('cs_test_example');
    const late = deferred<InternalOrder[]>();
    const denial = deferred<InternalOrder>();
    client.list.mockReturnValueOnce(late.promise);
    client.detail.mockReturnValueOnce(denial.promise);
    const list = workspace.loadList();
    const detail = workspace.lookup('cs_denied');
    denial.reject(new InternalOrderApiError(status));
    await detail;
    late.resolve([exampleOrder]);
    await list;
    await workspace.loadList();
    expect(workspace.getSnapshot()).toMatchObject({
      denied: true,
      session: null,
      list: { data: null },
      detail: { data: null },
    });
    expect(client.list).toHaveBeenCalledTimes(2);
  });
  it('also invalidates a late detail success after a list denial', async () => {
    const client = api();
    const workspace = createOrderWorkspace(client);
    const late = deferred<InternalOrder>();
    client.detail.mockReturnValueOnce(late.promise);
    client.list.mockRejectedValueOnce(new InternalOrderApiError(401));
    const detail = workspace.lookup('cs_test_example');
    await workspace.loadList();
    late.resolve(exampleOrder);
    await detail;
    expect(workspace.getSnapshot().detail.data).toBeNull();
  });
  it('ignores superseded filters and detail requests, including after returning to the list', async () => {
    const client = api();
    const workspace = createOrderWorkspace(client);
    const oldList = deferred<InternalOrder[]>();
    client.list.mockReturnValueOnce(oldList.promise);
    const old = workspace.loadList('paid');
    client.list.mockResolvedValueOnce([]);
    await workspace.loadList('needs_review');
    oldList.resolve([exampleOrder]);
    await old;
    expect(workspace.getSnapshot()).toMatchObject({ status: 'needs_review', list: { data: [] } });
    const oldDetail = deferred<InternalOrder>();
    client.detail.mockReturnValueOnce(oldDetail.promise);
    const lookup = workspace.lookup('old');
    await workspace.lookup('new');
    workspace.back();
    oldDetail.resolve(exampleOrder);
    await lookup;
    expect(workspace.getSnapshot()).toMatchObject({ selected: false, detail: { data: null } });
  });
  it('retains same-query stale data with read time, but clears data for failed new queries', async () => {
    const client = api();
    const workspace = createOrderWorkspace(client);
    await workspace.loadList('paid');
    const readAt = workspace.getSnapshot().list.readAt;
    client.list.mockRejectedValueOnce(new InternalOrderApiError(503));
    await workspace.loadList('paid');
    expect(workspace.getSnapshot().list).toMatchObject({ data: [exampleOrder], readAt, loading: false });
    expect(workspace.getSnapshot().list.error).toBeTruthy();
    client.list.mockRejectedValueOnce(new InternalOrderApiError(503));
    await workspace.loadList('needs_review');
    expect(workspace.getSnapshot().list.data).toBeNull();
    await workspace.lookup('first');
    const detailReadAt = workspace.getSnapshot().detail.readAt;
    client.detail.mockRejectedValueOnce(new InternalOrderApiError(503));
    await workspace.lookup('first');
    expect(workspace.getSnapshot().detail).toMatchObject({ data: exampleOrder, readAt: detailReadAt });
    client.detail.mockRejectedValueOnce(new InternalOrderApiError(404));
    await workspace.lookup('missing');
    expect(workspace.getSnapshot().detail).toMatchObject({ data: null, readAt: null });
  });
  it('inspects no-session rows without lookup and looks up sessions outside the recent list', async () => {
    const client = api();
    client.list.mockResolvedValueOnce([]);
    const workspace = createOrderWorkspace(client);
    await workspace.loadList();
    workspace.inspectUnbound({ ...exampleOrder, checkoutSessionId: null });
    expect(workspace.getSnapshot()).toMatchObject({ selected: true, session: null });
    expect(client.detail).not.toHaveBeenCalled();
    await workspace.lookup('cs_older');
    expect(client.detail).toHaveBeenCalledWith('cs_older');
    expect(workspace.getSnapshot().detail.data).toEqual(exampleOrder);
  });
  it('preserves stale provenance when inspecting an unbound row', async () => {
    const client = api();
    const workspace = createOrderWorkspace(client);
    await workspace.loadList();
    client.list.mockRejectedValueOnce(new InternalOrderApiError(503));
    await workspace.loadList();
    workspace.inspectUnbound({ ...exampleOrder, checkoutSessionId: null });
    expect(workspace.getSnapshot().detail.error).toBe(workspace.getSnapshot().list.error);
    expect(workspace.getSnapshot().detail.readAt).toBe(workspace.getSnapshot().list.readAt);
  });
});

describe('Order facts and notification language', () => {
  it('labels zero tax collection separately from tax liability and an unapplied rate', () => {
    if (exampleOrder.fulfillment.kind !== 'current') throw new Error('Expected paid fixture');
    const html = renderToStaticMarkup(
      <OrderDetail
        order={{
          ...exampleOrder,
          taxCollectionMode: 'NO_TAX_COLLECTED',
          fulfillment: {
            ...exampleOrder.fulfillment,
            deliveryVatMinor: 0,
            totalVatMinor: 0,
            lines: exampleOrder.fulfillment.lines.map((line) => ({ ...line, lineVatMinor: 0, taxRatePercent: null })),
          },
        }}
      />,
    );
    expect(html).toContain('VAT collected at checkout');
    expect(html).toContain('€0.00');
    expect(html).toContain('Not applied');
    expect(html).not.toContain('Total VAT (included)');
  });
  it('renders complete multi-line data, unknown historical VAT and escaped private text', () => {
    const html = renderToStaticMarkup(<OrderDetail order={exampleOrder} />);
    expect(html).toContain('Example LP');
    expect(html).toContain('Example tape');
    expect(html).toContain('€32.00');
    expect(html).toContain('Unknown');
    expect(html).toContain('not parcel dispatch or proof that an email arrived or was read');
    expect(money(null)).toBe('Unknown');
    expect(money(0)).toBe('€0.00');
    const review = renderToStaticMarkup(
      <OrderDetail
        order={{
          ...exampleOrder,
          status: 'needs_review',
          needsReviewReason: '<script>alert(1)</script>',
          fulfillment: { kind: 'incomplete', reason: 'incomplete_paid_fulfillment' },
        }}
      />,
    );
    expect(review).toContain('&lt;script&gt;');
    expect(review).not.toContain('<script>');
    expect(review).toContain('reason is unknown');
  });
  it.each(['stock_unavailable', 'line_mismatch', 'incomplete_fulfillment'])(
    'offers manual review guidance for %s',
    (reason) => {
      const html = renderToStaticMarkup(
        <OrderDetail order={{ ...exampleOrder, status: 'needs_review', needsReviewReason: reason }} />,
      );
      expect(html).toContain('Manual review required');
      expect(html).not.toContain('reason is unknown');
      expect(html).toContain('Do not treat this order as ready for normal fulfillment');
    },
  );
  it('keeps notification attention independent of payment', () => {
    const delivery = exampleOrder.deliveries[0];
    if (!delivery) throw new Error('Missing synthetic delivery');
    expect(notificationStatus(exampleOrder)).toBe('delivered');
    expect(notificationStatus({ ...exampleOrder, deliveries: [] })).toBeNull();
    expect(
      notificationStatus({
        ...exampleOrder,
        deliveries: [
          { ...delivery, status: 'pending' },
          { ...delivery, status: 'needs_review' },
        ],
      }),
    ).toBe('needs_review');
  });
});

it('sends complete search filters and cursors to the server', async () => {
  const search = vi.fn(async () => ({ items: [exampleOrder], nextCursor: 'next-page' }));
  const workspace = createOrderWorkspace({ ...api(), search });
  await workspace.loadList('paid', 'customer@example.com', 'pending');
  expect(search).toHaveBeenLastCalledWith({ status: 'paid', q: 'customer@example.com', notification: 'pending' });
  expect(workspace.getSnapshot().nextCursor).toBe('next-page');
  await workspace.loadList('paid', 'customer@example.com', 'pending', 'next-page');
  expect(search).toHaveBeenLastCalledWith({
    status: 'paid',
    q: 'customer@example.com',
    notification: 'pending',
    cursor: 'next-page',
  });
});

describe('Awaiting-stock orders', () => {
  it('clears the previous page cursor during a new filtered read and after failure, then uses fresh pagination', async () => {
    const search = vi.fn(async (): Promise<{ items: InternalOrder[]; nextCursor: string | null }> => ({
      items: [exampleOrder],
      nextCursor: 'old-next-page',
    }));
    const workspace = createOrderWorkspace({ ...api(), search });
    await workspace.loadList('paid', '', '', 'old-page');
    expect(workspace.getSnapshot().nextCursor).toBe('old-next-page');

    const pending = deferred<{ items: InternalOrder[]; nextCursor: string | null }>();
    search.mockReturnValueOnce(pending.promise);
    const filtered = workspace.loadList('paid', '', '', undefined, true);
    expect(workspace.getSnapshot()).toMatchObject({
      awaitingStock: true,
      cursor: undefined,
      nextCursor: null,
      list: { data: null, loading: true },
    });
    pending.reject(new InternalOrderApiError(503));
    await filtered;
    expect(workspace.getSnapshot()).toMatchObject({ nextCursor: null, list: { loading: false } });
    expect(workspace.getSnapshot().list.error).toBeTruthy();

    search.mockResolvedValueOnce({ items: [exampleOrder], nextCursor: 'filtered-next-page' });
    await workspace.loadList();
    expect(search).toHaveBeenLastCalledWith({ status: 'paid', awaitingStock: 'true' });
    expect(workspace.getSnapshot().nextCursor).toBe('filtered-next-page');
    search.mockResolvedValueOnce({ items: [exampleOrder], nextCursor: null });
    await workspace.loadList('paid', '', '', 'filtered-next-page');
    expect(search).toHaveBeenLastCalledWith({ status: 'paid', awaitingStock: 'true', cursor: 'filtered-next-page' });
    expect(workspace.getSnapshot().nextCursor).toBeNull();
  });

  it('keeps the filter across pages and retries, clears old filter rows, and turns it off', async () => {
    const search = vi.fn(async () => ({ items: [exampleOrder], nextCursor: 'next-page' }));
    const workspace = createOrderWorkspace({ ...api(), search });
    await workspace.loadList('paid', '', '', undefined, true);
    await workspace.loadList('paid', '', '', 'next-page');
    expect(search).toHaveBeenLastCalledWith({ status: 'paid', awaitingStock: 'true', cursor: 'next-page' });
    await workspace.loadList();
    expect(search).toHaveBeenLastCalledWith({ status: 'paid', awaitingStock: 'true' });
    search.mockRejectedValueOnce(new InternalOrderApiError(503));
    await workspace.loadList('paid', '', '', undefined, false);
    expect(search).toHaveBeenLastCalledWith({ status: 'paid' });
    expect(workspace.getSnapshot()).toMatchObject({ awaitingStock: false, list: { data: null } });
  });

  it.each([401, 403])('clears awaiting stock on access denial %i', async (status) => {
    const search = vi.fn(async () => ({ items: [exampleOrder], nextCursor: null }));
    const workspace = createOrderWorkspace({ ...api(), search });
    await workspace.loadList('paid', '', '', undefined, true);
    search.mockRejectedValueOnce(new InternalOrderApiError(status));
    await workspace.loadList();
    expect(workspace.getSnapshot()).toMatchObject({ denied: true, awaitingStock: false, list: { data: null } });
    vi.mocked(React.useEffect).mockClear();
    vi.mocked(createOrderWorkspace).mockReturnValueOnce(workspace);
    const html = renderToStaticMarkup(<OrderWorkspace backendBaseUrl="" />);
    vi.mocked(React.useEffect).mock.calls[1]?.[0]();
    expect(writeStaffLocation).toHaveBeenLastCalledWith('/orders/');
    expect(html).toContain('Access required');
    expect(html).not.toContain('Awaiting stock');
  });

  it.each(['true', 'false', 'unknown', ''])(
    'restores only the exact URL filter %j and writes it back',
    async (value) => {
      const search = vi.fn(async () => ({ items: [{ ...exampleOrder, awaitingStock: true }], nextCursor: null }));
      const workspace = createOrderWorkspace({ ...api(), search });
      const events = new Map<string, EventListener>();
      vi.stubGlobal('window', {
        location: { search: `?awaitingStock=${value}&cursor=page-two` },
        addEventListener: (name: string, listener: EventListener) => events.set(name, listener),
        removeEventListener: (name: string) => events.delete(name),
      });
      const render = () => {
        vi.mocked(React.useEffect).mockClear();
        vi.mocked(createOrderWorkspace).mockReturnValueOnce(workspace);
        return renderToStaticMarkup(<OrderWorkspace backendBaseUrl="" />);
      };
      render();
      const stop = vi.mocked(React.useEffect).mock.calls[0]?.[0]();
      await vi.waitFor(() => expect(workspace.getSnapshot().list.loading).toBe(false));
      expect(search).toHaveBeenLastCalledWith({
        cursor: 'page-two',
        ...(value === 'true' ? { awaitingStock: 'true' } : {}),
      });
      const html = render();
      expect(html).toContain('<span class="order-status">Awaiting stock</span>');
      expect(html).toContain('Paid, Not shipped, Awaiting stock"');
      expect(html.includes('checked=""')).toBe(value === 'true');
      vi.mocked(React.useEffect).mock.calls[2]?.[0]();
      expect(writeStaffLocation).toHaveBeenLastCalledWith(
        `/orders/?${value === 'true' ? 'awaitingStock=true&' : ''}cursor=page-two`,
        { pages: ['page-two'] },
      );
      // Browser history follows the same URL restore path.
      window.location.search = '?awaitingStock=true';
      events.get('popstate')?.(new Event('popstate'));
      await vi.waitFor(() => expect(workspace.getSnapshot().list.loading).toBe(false));
      expect(search).toHaveBeenLastCalledWith({ awaitingStock: 'true' });
      if (stop) stop();
    },
  );

  it('renders a meaningful empty filtered list and no awaiting-stock chip for ordinary rows', async () => {
    const search = vi.fn(async () => ({ items: [] as InternalOrder[], nextCursor: null }));
    const workspace = createOrderWorkspace({ ...api(), search });
    await workspace.loadList('', '', '', undefined, true);
    vi.mocked(createOrderWorkspace).mockReturnValueOnce(workspace);
    const html = renderToStaticMarkup(<OrderWorkspace backendBaseUrl="" />);
    expect(html).toContain('No orders awaiting stock match these filters.');
    expect(html).toContain('Clear filters');
    search.mockResolvedValueOnce({ items: [exampleOrder], nextCursor: null });
    await workspace.loadList('', '', '', undefined, false);
    vi.mocked(createOrderWorkspace).mockReturnValueOnce(workspace);
    const ordinary = renderToStaticMarkup(<OrderWorkspace backendBaseUrl="" />);
    expect(ordinary).not.toContain('<span class="order-status">Awaiting stock</span>');
    expect(ordinary).not.toContain('checked=""');
  });

  type Estimate = NonNullable<
    NonNullable<Extract<InternalOrder['fulfillment'], { kind: 'current' }>['lines'][number]['preorder']>['shipEstimate']
  >;
  it.each<[Estimate | null, string]>([
    [{ kind: 'month', month: '2026-10', part: null }, 'Pre-order · ships around October 2026 (shown at order time)'],
    [
      { kind: 'month', month: '2026-10', part: 'early' },
      'Pre-order · ships around early October 2026 (shown at order time)',
    ],
    [
      { kind: 'month', month: '2026-10', part: 'mid' },
      'Pre-order · ships around mid October 2026 (shown at order time)',
    ],
    [
      { kind: 'month', month: '2026-10', part: 'late' },
      'Pre-order · ships around late October 2026 (shown at order time)',
    ],
    [{ kind: 'date', date: '2026-10-20' }, 'Pre-order · ships on 20 October 2026 (shown at order time)'],
    [null, 'Pre-order (shown at order time)'],
  ])('renders the saved line estimate %j even after the hold ends', (shipEstimate, text) => {
    if (exampleOrder.fulfillment.kind !== 'current') throw new Error('Expected current fulfillment');
    const order: InternalOrder = {
      ...exampleOrder,
      awaitingStock: true,
      fulfillment: {
        ...exampleOrder.fulfillment,
        lines: exampleOrder.fulfillment.lines.map((line, index) =>
          index === 0 ? { ...line, preorder: { startedAt: '2026-09-01T00:00:00Z', shipEstimate } } : line,
        ),
      },
    };
    const waiting = renderToStaticMarkup(<OrderDetail order={order} />);
    expect(waiting).toContain('Awaiting stock. Hold this order until the pre-order copies arrive.');
    expect(waiting).toContain(text);
    expect(waiting.match(/shown at order time/g)).toHaveLength(1);
    expect(waiting).not.toContain('type="checkbox"');
    const released = renderToStaticMarkup(<OrderDetail order={{ ...order, awaitingStock: false }} />);
    expect(released).not.toContain('Hold this order');
    expect(released).toContain(text);
  });
});

describe('Order dispatch', () => {
  const actions: DispatchActions = {
    setDispatch: async () => null,
    correctShipping: async () => null,
    previewShippingEmail: async () => ({ recipient: 'buyer@example.invalid', subject: 'Shipped', html: '' }),
    listShippingEmails: async () => [],
  };
  it('shows the dispatch mark and offers the matching control only for complete paid orders', () => {
    const open = renderToStaticMarkup(<OrderDetail order={exampleOrder} dispatchActions={actions} />);
    expect(open).toContain('Not shipped');
    expect(open).toContain('Mark shipped');
    expect(open).toContain('Send shipping email');
    expect(open).toContain('Review email');
    expect(open).toContain('Next: check the email, then send.');
    expect(open).toContain('Note to the customer (optional)');
    expect(open).not.toContain('Why a different locker?');
    expect(open).toContain('type="checkbox"');
    expect(open).toContain('checked=""');
    expect(open).toContain('aria-describedby="dispatch-email-help"');
    expect(open).not.toContain('private dispatch record');
    const shipped = renderToStaticMarkup(
      <OrderDetail
        order={{
          ...exampleOrder,
          dispatch: {
            ...exampleOrder.dispatch,
            shippedAt: '2026-10-13T10:00:00.000Z',
            updatedAt: '2026-10-13T10:00:00.000Z',
            updatedBy: 'ops@example.com',
          },
        }}
        dispatchActions={actions}
      />,
    );
    expect(shipped).toContain('by ops@example.com');
    expect(shipped).toContain('Mark not shipped');
    expect(shipped).not.toContain('Mark shipped<');
    expect(shipped).not.toContain('id="dispatch-email-help"');
    for (const order of [
      { ...exampleOrder, status: 'needs_review' as const },
      { ...exampleOrder, fulfillment: { kind: 'unavailable' as const } },
    ])
      expect(renderToStaticMarkup(<OrderDetail order={order} dispatchActions={actions} />)).not.toContain(
        'Mark shipped',
      );
    expect(renderToStaticMarkup(<OrderDetail order={exampleOrder} />)).not.toContain('Mark shipped');
  });

  it.each(['pending', 'delivered', 'needs_review'] as const)(
    'shows the shipping email %s separately from dispatch',
    (status) => {
      const order: InternalOrder = {
        ...exampleOrder,
        dispatch: {
          ...exampleOrder.dispatch,
          shippedAt: '2026-10-17T10:00:00.000Z',
          updatedAt: '2026-10-17T10:00:00.000Z',
          updatedBy: 'ops@example.com',
        },
        deliveries: [{ ...exampleOrder.deliveries[0]!, kind: 'shopper_shipping', status }],
      };
      const html = renderToStaticMarkup(<OrderDetail order={order} />);
      expect(html).toContain('Shipping email');
      expect(html).toContain('>Shipped</span>');
      expect(notificationStatus(order)).toBe(status);
    },
  );

  it('sends the not-shipped filter and keeps it while paging', async () => {
    const search = vi.fn(async () => ({ items: [exampleOrder], nextCursor: null }));
    const workspace = createOrderWorkspace({ ...api(), search });
    await workspace.loadList('', '', '', undefined, false, true);
    expect(search).toHaveBeenLastCalledWith({ dispatch: 'not_shipped' });
    await workspace.loadList('', '', '', 'next');
    expect(search).toHaveBeenLastCalledWith({ dispatch: 'not_shipped', cursor: 'next' });
  });

  it('shows the saved order after a mark and refreshes after a conflict', async () => {
    const shipped = { ...exampleOrder, dispatch: { ...exampleOrder.dispatch, shippedAt: '2026-10-13T10:00:00.000Z' } };
    const client = { ...api(), setDispatch: vi.fn(async () => shipped) };
    const workspace = createOrderWorkspace(client);
    await workspace.lookup('cs_test_example');
    await expect(workspace.setDispatch(freshData(exampleOrder), true)).resolves.toBeNull();
    expect(client.setDispatch).toHaveBeenCalledWith('cs_test_example', {
      shipped: true,
      expectedShipped: false,
      sendShippingEmail: true,
    });
    expect(workspace.getSnapshot().detail.data).toBe(shipped);
    client.setDispatch.mockRejectedValueOnce(new InternalOrderApiError(409));
    await expect(workspace.setDispatch(freshData(exampleOrder), false)).resolves.toContain(
      'Another operator changed this order',
    );
    expect(client.detail).toHaveBeenCalledTimes(2);
  });

  it('passes an explicit opt-out through the workspace', async () => {
    const saved = { ...exampleOrder, dispatch: { ...exampleOrder.dispatch, shippingEmailSuppressed: true } };
    const client = { ...api(), setDispatch: vi.fn(async () => saved) };
    const workspace = createOrderWorkspace(client);
    await workspace.lookup('cs_test_example');
    await expect(workspace.setDispatch(freshData(exampleOrder), true, false)).resolves.toBeNull();
    expect(client.setDispatch).toHaveBeenCalledWith('cs_test_example', {
      shipped: true,
      expectedShipped: false,
      sendShippingEmail: false,
    });
    expect(workspace.getSnapshot().detail.data?.dispatch.shippingEmailSuppressed).toBe(true);
  });

  it('shows a saved skip after undo without another checkbox or an email failure', () => {
    const order = { ...exampleOrder, dispatch: { ...exampleOrder.dispatch, shippingEmailSuppressed: true } };
    const html = renderToStaticMarkup(<OrderDetail order={order} dispatchActions={actions} />);
    expect(html).toContain('Shipping email skipped');
    expect(html).toContain('Marking shipped again will not send it.');
    expect(html).not.toContain('type="checkbox"');
    expect(notificationStatus(order)).toBe('delivered');
  });

  it('prepares BOX NOW Send parcel with copyable details and a size suggestion', () => {
    const html = renderToStaticMarkup(<OrderDetail order={exampleOrder} dispatchActions={actions} />);
    expect(html).toContain('For BOX NOW Send parcel');
    expect(html).toContain('Small · BOX NOW €3, €4 for an island (we charged €4)');
    expect(html).toContain('Example recipient');
    expect(html).toContain('example@example.invalid');
    expect(html).toContain('BOX NOW STORE - Ακαδημίας 86 (Αθήνα)');
    expect(html).toContain('>7721<');
    expect(html).toContain('Copy all');
    expect(html).toContain('href="https://steiledema.boxnow.gr/en/apostoli-dematos"');
    expect(html).not.toContain('Copy phone');
    expect(html).not.toContain('Parcel value');
  });

  it('says when the customer chose no locker and asks for the agreed one', () => {
    const fulfillment = exampleOrder.fulfillment as Extract<InternalOrder['fulfillment'], { kind: 'current' }>;
    const order: InternalOrder = { ...exampleOrder, fulfillment: { ...fulfillment, shippingLocker: null } };
    const html = renderToStaticMarkup(<OrderDetail order={order} dispatchActions={actions} />);
    expect(html).toContain('No locker chosen: BOX NOW&#x27;s map was unavailable at checkout.');
    expect(html).not.toContain('Copy locker id');
    expect(html).toContain('Choose the locker agreed with the customer.');
    // BOX NOW's map opens first; the manual fields remain a fallback.
    expect(html).toContain('data-staff-locker-map');
    expect(html).toContain('Enter it by hand');
  });

  it('offers locker used and parcel numbers before marking shipped', () => {
    const html = renderToStaticMarkup(<OrderDetail order={exampleOrder} dispatchActions={actions} />);
    expect(html).toContain('Locker used');
    expect(html).toContain('Change');
    expect(html).toContain('BOX NOW parcel number');
    expect(html).toContain('+ Add parcel');
    expect(html).toContain('the one that opens the locker door');
    expect(html).not.toContain('Check the number on BOX NOW');
  });

  it('shows the saved locker and parcel numbers on a shipped order', () => {
    const order: InternalOrder = {
      ...exampleOrder,
      dispatch: {
        ...exampleOrder.dispatch,
        shippedAt: '2026-11-06T10:00:00.000Z',
        updatedAt: '2026-11-06T10:00:00.000Z',
        updatedBy: 'ops@example.com',
        lockerUsed: { lockerId: '7722', name: 'BOX NOW Σόλωνος' },
        parcelNumbers: ['9876543210', '9876543211'],
      },
    };
    const html = renderToStaticMarkup(<OrderDetail order={order} dispatchActions={actions} />);
    expect(html).toContain('Locker used: BOX NOW Σόλωνος · 7722');
    expect(html).toContain('Parcels: 9876543210, 9876543211');
    expect(html).not.toContain('BOX NOW parcel number');
  });

  it('sends the carrier facts only with a shipped mark', async () => {
    const client = { ...api(), setDispatch: vi.fn(async () => exampleOrder) };
    const workspace = createOrderWorkspace(client);
    await workspace.lookup('cs_test_example');
    const carrier = { lockerUsed: { lockerId: '7721', name: 'Locker' }, parcelNumbers: ['9876543210'] };
    await workspace.setDispatch(freshData(exampleOrder), true, true, carrier);
    expect(client.setDispatch).toHaveBeenLastCalledWith('cs_test_example', {
      shipped: true,
      expectedShipped: false,
      sendShippingEmail: true,
      ...carrier,
    });
    await workspace.setDispatch(freshData(exampleOrder), false, true, carrier);
    expect(client.setDispatch).toHaveBeenLastCalledWith('cs_test_example', {
      shipped: false,
      expectedShipped: true,
      sendShippingEmail: true,
    });
  });

  it('builds the BOX NOW tracking link from a parcel number', () => {
    expect(boxNowTrackingUrl('9876543210')).toBe('https://boxnow.gr/en?track=9876543210');
  });

  it('shows existing shipping email outcomes after undo instead of offering a new choice', () => {
    const order: InternalOrder = {
      ...exampleOrder,
      deliveries: [{ ...exampleOrder.deliveries[0]!, kind: 'shopper_shipping', status: 'pending' }],
    };
    const html = renderToStaticMarkup(<OrderDetail order={order} dispatchActions={actions} />);
    expect(html).toContain('Email pending');
    // The email never left, so staff check it again with the new details.
    expect(html).toContain('Review email');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('Shipping email skipped');
    const sent = renderToStaticMarkup(
      <OrderDetail
        order={{ ...order, deliveries: [{ ...order.deliveries[0]!, status: 'delivered' }] }}
        dispatchActions={actions}
      />,
    );
    expect(sent).toContain('Marking shipped again will not create another email.');
    expect(sent).not.toContain('Review email');
  });

  it('offers the sent email and a correction only when the shipping email was sent', () => {
    const shipped = (deliveries: InternalOrder['deliveries']) =>
      renderToStaticMarkup(
        <OrderDetail
          order={{
            ...exampleOrder,
            dispatch: {
              ...exampleOrder.dispatch,
              shippedAt: '2026-12-29T17:09:00.000Z',
              updatedAt: '2026-12-29T18:00:00.000Z',
              updatedBy: 'ops@example.com',
              lockerUsed: { lockerId: '12868', name: 'Empedokleous' },
            },
            deliveries,
          }}
          dispatchActions={actions}
        />,
      );
    const email = { ...exampleOrder.deliveries[0]!, kind: 'shopper_shipping' as const };
    const correction = { ...email, kind: 'shopper_shipping_correction' as const, status: 'pending' as const };
    const sent = shipped([email]);
    expect(sent).toContain('View sent email');
    expect(sent).toContain('Send correction');
    expect(sent).toContain('Shipping email sent to example@example.invalid');
    expect(sent).toContain('Customer chose');
    expect(sent).toContain('Corrected 29 Dec 2026');
    const correcting = shipped([email, correction]);
    expect(correcting).toContain('View sent emails');
    expect(correcting).toContain('Correction not sent yet.');
    expect(correcting).not.toContain('>Send correction<');
    const stopped = (safeReason: string, needsReviewAt = '2026-12-29T18:00:05.000Z') =>
      shipped([email, { ...correction, status: 'needs_review', safeReason, needsReviewAt }]);
    expect(stopped('quota_exceeded')).toContain('Try the correction again');
    expect(stopped('quota_exceeded', '2026-12-29T17:30:00.000Z')).not.toContain('Try the correction again');
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(email.createdAt) + 60_000);
    expect(stopped('provider_outcome_unknown')).toContain('Try the correction again');
    expect(stopped('provider_outcome_unknown')).not.toContain('>Send correction<');
    now.mockReturnValue(Date.parse(email.createdAt) + 25 * 60 * 60_000);
    expect(stopped('provider_outcome_unknown')).not.toContain('Try the correction again');
    expect(stopped('provider_outcome_unknown')).toContain('>Send correction<');
    now.mockRestore();
    expect(shipped([])).not.toContain('View sent email');
    expect(shipped([{ ...email, status: 'needs_review' }])).not.toContain('Send correction');
  });

  it('corrects from the record staff opened and reports email reads as messages', async () => {
    const client = {
      ...api(),
      correctShipping: vi.fn(async () => exampleOrder),
      previewShippingEmail: vi.fn(async () => {
        throw new InternalOrderApiError(500);
      }),
      listShippingEmails: vi.fn(async () => []),
    };
    const workspace = createOrderWorkspace(client);
    await expect(workspace.listShippingEmails()).resolves.toBe('Reload this order and try again.');
    await workspace.lookup('cs_test_example');
    const change = { note: 'Sorry', expectedUpdatedAt: '2026-12-29T17:09:00.000Z' };
    await expect(workspace.correctShipping(freshData(exampleOrder), change)).resolves.toBeNull();
    expect(client.correctShipping).toHaveBeenCalledWith('cs_test_example', change);
    client.correctShipping.mockRejectedValueOnce(new InternalOrderApiError(409));
    await expect(workspace.correctShipping(freshData(exampleOrder), change)).resolves.toContain('Another operator');
    expect(client.detail).toHaveBeenCalledTimes(2);
    client.correctShipping.mockImplementationOnce(async () => {
      await workspace.lookup('cs_test_other');
      throw new InternalOrderApiError(409);
    });
    await workspace.correctShipping(freshData(exampleOrder), change);
    expect(workspace.getSnapshot().session, 'a late answer keeps the order staff opened meanwhile').toBe(
      'cs_test_other',
    );
    await expect(workspace.previewShippingEmail({ correction: false })).resolves.toBe(
      'The email could not be prepared. Please try again.',
    );
    await expect(workspace.listShippingEmails()).resolves.toEqual([]);
  });
});

describe('Orders list defaults', () => {
  it('opens the orders to ship when the URL has no filters', () => {
    expect(parseOrderListLocation('')).toEqual(toShipFilters);
    expect(parseOrderListLocation('?returnTo=%2F')).toEqual(toShipFilters);
    expect(orderListView(toShipFilters)).toBe('to_ship');
    expect(orderListLocation(toShipFilters)).toBe('/orders/?status=paid&dispatch=not_shipped');
  });

  it('keeps an explicit unfiltered list across reloads', () => {
    const all = parseOrderListLocation('?view=all');
    expect(all).toMatchObject({ status: '', notShipped: false, awaitingStock: false, query: '' });
    expect(orderListView(all)).toBe('all');
    expect(orderListLocation(all)).toBe('/orders/?view=all');
  });

  it('treats any other filter combination as custom and counts it', () => {
    const custom = parseOrderListLocation('?status=paid&dispatch=not_shipped&awaitingStock=true&cursor=next');
    expect(orderListView(custom)).toBe('custom');
    expect(activeOrderFilters(custom)).toBe(3);
    expect(orderListLocation(custom)).toBe('/orders/?status=paid&awaitingStock=true&dispatch=not_shipped&cursor=next');
    expect(parseOrderListLocation('?status=refunded').status).toBe('');
  });
});
