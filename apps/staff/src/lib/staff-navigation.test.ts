import { afterEach, expect, test, vi } from 'vitest';
import {
  staffLabel,
  staffParent,
  staffTarget,
  staffEntry,
  staffPages,
  writeStaffLocation,
  staffReturn,
  staffLink,
  followStaffHistory,
  beginStaffVisit,
  followStaffLink,
  onStaffLeave,
  setStaffRouter,
  staffHistoryFollowed,
} from './staff-navigation';

const origin = 'https://staff.example';
afterEach(() => vi.unstubAllGlobals());

test('Stats history accepts report dates, independent filters and metric choices', () => {
  const target =
    '/stats/?range=custom&start=2026-01-01&end=2026-10-19&report=search&compare=true&grain=Months&visits.page=%2Fstore%2F&search.query=records&search.metric=position&search.group=page';
  expect(staffTarget(target, origin)).toBe(target);
  expect(staffTarget('/stats/?range=ytd', origin)).toBeNull();
  expect(staffTarget('/stats/?report=admin', origin)).toBeNull();
  expect(staffTarget('/stats/?search.metric=token', origin)).toBeNull();
  expect(staffTarget(`/stats/?search.query=${'x'.repeat(4097)}`, origin)).toBeNull();
});

test('return targets accept only bounded same-origin staff navigation', () => {
  for (const target of [
    '//evil.test/',
    'https://evil.test/content/',
    'https://user:pass@staff.example/',
    '/api/internal/stock',
    '/_emdash/login',
    '/missing/',
    '/content/?collection=unknown',
    '/content/?tab=admin',
    '/content/?id=../secret',
    '/content/?q=a&q=b',
    '/orders/?awaitingStock=false',
    '/orders/?awaitingStock=',
    '/orders/?awaitingStock=1',
    '/orders/?awaitingStock=TRUE',
    '/orders/?awaitingStock=true&awaitingStock=true',
    '/stock/?awaitingStock=true',
    `/content/?q=${'x'.repeat(201)}`,
    `/content/?cursor=${'x'.repeat(2049)}`,
  ]) {
    expect(staffTarget(target, origin), target).toBeNull();
  }
  expect(staffTarget('/content/?collection=distro&q=record&cursor=opaque%2F%2B%3D&returnTo=%2Forders%2F', origin)).toBe(
    '/content/?collection=distro&q=record&cursor=opaque%2F%2B%3D',
  );
  expect(staffTarget('/items/new/?kind=release&collection=releases&id=one', origin)).toBe(
    '/items/new/?kind=release&collection=releases&id=one',
  );
  expect(staffTarget('/orders/?awaitingStock=true&cursor=page-two', origin)).toBe(
    '/orders/?awaitingStock=true&cursor=page-two',
  );
  // Overview to-do links and the Orders "Not shipped" filter.
  expect(staffTarget('/orders/?status=paid&dispatch=not_shipped', origin)).toBe(
    '/orders/?status=paid&dispatch=not_shipped',
  );
  expect(staffTarget('/orders/?dispatch=shipped', origin)).toBeNull();
  expect(staffTarget('/?range=30d', origin)).toBe('/?range=30d');
  expect(staffTarget('/?range=forever', origin)).toBeNull();
  expect(staffTarget('/orders/?view=all', origin)).toBe('/orders/?view=all');
  expect(staffTarget('/orders/?view=media', origin)).toBeNull();
});

test('an order task retains the awaiting-stock filter and pagination in its return entry', () => {
  browser('/orders/?awaitingStock=true&cursor=page-two');
  writeStaffLocation('/orders/?awaitingStock=true&cursor=page-two', { pages: ['', 'page-two'] });
  writeStaffLocation('/orders/?checkoutSessionId=cs_one', { push: true, task: true });
  expect(staffReturn()).toEqual({ url: '/orders/?awaitingStock=true&cursor=page-two', label: 'Orders', delta: -1 });
  expect(staffPages('page-two')).toEqual(['', 'page-two']);
});

test('direct entries have named parents across the staff surface matrix', () => {
  for (const collection of ['home', 'about', 'services', 'distro_page', 'purchase_information', 'settings'])
    expect(staffParent(`/content/?collection=${collection}&id=one`)).toEqual({ url: '/content/', label: 'Pages' });
  for (const collection of ['newsletter', 'navigation', 'socials'])
    expect(staffParent(`/content/?collection=${collection}&id=one`)).toEqual({
      url: '/content/?view=footer',
      label: 'Navigation & footer',
    });
  for (const collection of ['artists', 'releases', 'distro', 'news'])
    expect(staffParent(`/content/?collection=${collection}&id=one`).url).toBe(`/content/?collection=${collection}`);
  expect(staffParent('/items/new/?kind=merch').url).toBe('/content/?collection=distro&area=merch');
  expect(staffParent('/stock/?variantId=one').url).toBe('/stock/');
  expect(staffParent('/orders/?checkoutSessionId=one').url).toBe('/orders/');
  for (const path of ['/review/', '/content/', '/content/?view=media', '/stock/', '/orders/'])
    expect(staffParent(path)).toEqual({ url: '/', label: 'Overview' });
  expect(staffLabel('/review/?q=record')).toBe('Review changes');
});

function browser(path = '/content/?collection=distro') {
  const location = new URL(path, origin);
  const history = {
    state: { unrelated: 'retained' } as Record<string, unknown>,
    replaceState: vi.fn((state, _title, url) => {
      history.state = state;
      location.href = new URL(url, origin).href;
    }),
    pushState: vi.fn((state, _title, url) => {
      history.state = state;
      location.href = new URL(url, origin).href;
    }),
  };
  const storage = new Map<string, string>();
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', history);
  vi.stubGlobal('window', { dispatchEvent: vi.fn(), scrollY: 12 });
  vi.stubGlobal('document', { activeElement: null, querySelectorAll: () => [] });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key),
    removeItem: (key: string) => storage.delete(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  return { location, history, storage };
}

test('task returns reference the actual source entry and preserve unrelated state', () => {
  const { history } = browser();
  writeStaffLocation('/content/?collection=distro&cursor=opaque', { push: true, pages: ['', 'opaque'] });
  const second = staffEntry();
  writeStaffLocation('/content/?collection=distro&id=record', { push: true, task: true });
  writeStaffLocation('/content/?collection=distro&id=record&tab=selling');
  expect(staffReturn()).toEqual({ url: second.url, label: 'Distro and merch', delta: -1 });
  expect(history.state.unrelated).toBe('retained');
  expect(history.pushState).toHaveBeenCalledTimes(2);
  expect(staffPages('opaque')).toEqual(['', 'opaque']);
  expect(staffPages('copied')).toEqual(['copied']);
  history.state = { __TSR_index: 0 };
  expect(staffReturn()).toEqual({ url: second.url, label: 'Distro and merch', delta: -1 });
  expect(history.state.__TSR_index).toBe(0);
});

test('full-document handoff is exact, single-use and contains navigation only', () => {
  const { location, history, storage } = browser();
  const source = staffEntry();
  const link = staffLink('/review/?returnTo=%2Forders%2F');
  expect(new URL(link, origin).searchParams.get('returnTo')).toBe(source.url);
  history.state = {};
  location.href = new URL(link, origin).href;
  expect(staffEntry().origin).toEqual({ position: source.position, url: source.url });
  expect(storage.size).toBe(0);
  history.state = {};
  location.href = new URL('/orders/', origin).href;
  expect(staffEntry().origin).toBeUndefined();
  expect(staffReturn().delta).toBe(0);
});

test('denied storage and malformed state degrade to explicit parents', () => {
  const { history } = browser('/content/?collection=artists&id=one&returnTo=https://evil.test/');
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('denied');
    },
    removeItem: () => {
      throw new Error('denied');
    },
  });
  history.state.blackboxStaff = { position: -1, url: '/' };
  expect(staffReturn()).toEqual({ url: '/content/?collection=artists', label: 'Artists', delta: 0 });
  expect(() => staffLink('/review/')).not.toThrow();
  history.replaceState.mockImplementation(() => {
    throw new Error('denied');
  });
  history.state = {};
  expect(() => staffEntry()).not.toThrow();
});

test('pending history leaves keep the task URL, cancel coherently, and replay one allowed transition', async () => {
  const { location, history } = browser();
  const events = new EventTarget();
  vi.stubGlobal('window', events);
  const entries: { state: Record<string, unknown>; url: string }[] = [{ state: history.state, url: location.href }];
  let index = 0;
  history.replaceState.mockImplementation((state, _title, url) => {
    history.state = state;
    location.href = new URL(url, origin).href;
    entries[index] = { state, url: location.href };
  });
  history.pushState.mockImplementation((state, _title, url) => {
    index++;
    entries.splice(index);
    history.replaceState(state, '', url);
  });
  const go = vi.fn((distance: number) => {
    index += distance;
    history.state = entries[index]!.state;
    location.href = entries[index]!.url;
    queueMicrotask(() => events.dispatchEvent(new Event('popstate')));
  });
  vi.stubGlobal('history', Object.assign(history, { go }));
  staffEntry();
  writeStaffLocation('/content/?collection=distro&id=one', { push: true, task: true });
  let decision = Promise.withResolvers<boolean>();
  const guard = vi.fn(() => decision.promise);
  const restore = vi.fn();
  const stop = followStaffHistory(restore, guard);
  try {
    go(-1);
    await vi.waitFor(() => expect(location.search).toContain('id=one'));
    go(-1);
    await vi.waitFor(() => expect(index).toBe(1));
    expect(guard).toHaveBeenCalledTimes(1);
    decision.resolve(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(restore).not.toHaveBeenCalled();
    expect(location.search).toContain('id=one');
    decision = Promise.withResolvers<boolean>();
    go(-1);
    await vi.waitFor(() => expect(guard).toHaveBeenCalledTimes(2));
    decision.resolve(true);
    await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    expect(index).toBe(0);
    expect(location.search).not.toContain('id=');
    expect(entries).toHaveLength(2);
  } finally {
    stop();
  }
});

test('a client screen visit is a new entry with the link origin and the next position, like a page load', () => {
  const { history } = browser('/content/?collection=distro');
  const source = staffEntry();
  const path = staffLink('/stock/');
  const visit = beginStaffVisit(path);
  expect(history.pushState).toHaveBeenCalledTimes(1);
  expect(visit).toMatchObject({
    position: source.position + 1,
    origin: { position: source.position, url: source.url },
  });
  expect(visit.visit).toEqual(expect.any(String));
  // In-screen history keeps the visit, so Back inside the screen stays with it.
  writeStaffLocation('/stock/?q=tape', { push: true });
  expect(staffEntry().visit).toBe(visit.visit);
  expect(beginStaffVisit('/orders/', true)).toMatchObject({ position: staffEntry().position });
});

test('links open inside the app once the router runs, and running work may keep the member on the screen', () => {
  const { location } = browser('/content/?collection=distro');
  const events = new EventTarget();
  const confirm = vi.fn(() => false);
  vi.stubGlobal('window', Object.assign(events, { confirm }));
  const assign = vi.fn();
  Object.assign(location, { assign });
  followStaffLink('/stock/');
  expect(assign).toHaveBeenCalledWith(expect.stringMatching(/^\/stock\/\?returnTo=/));
  const route = vi.fn();
  const stop = setStaffRouter(route);
  const stopWarning = onStaffLeave((event) => event.preventDefault());
  try {
    followStaffLink('/orders/');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(route).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    followStaffLink('/orders/');
    expect(route).toHaveBeenCalledWith(expect.stringMatching(/^\/orders\/\?returnTo=/), false);
  } finally {
    stopWarning();
    stop();
  }
  followStaffLink('/review/');
  expect(assign).toHaveBeenCalledTimes(2);
});

test('a history follower guards a leave to another visit but leaves that screen to the shell', async () => {
  const { location, history } = browser();
  const events = new EventTarget();
  vi.stubGlobal('window', Object.assign(events, { confirm: () => true }));
  staffEntry();
  const restore = vi.fn();
  const guard = vi.fn(() => true);
  const stop = followStaffHistory(restore, guard);
  try {
    expect(staffHistoryFollowed()).toBe(true);
    const settled = vi.fn();
    events.addEventListener('staff:navigation', settled);
    beginStaffVisit('/stock/');
    events.dispatchEvent(new Event('staff:navigation'));
    history.state = { blackboxStaff: { position: 0, url: '/content/?collection=distro' } };
    location.href = new URL('/content/?collection=distro', origin).href;
    events.dispatchEvent(new Event('popstate'));
    await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(2));
    expect(guard).toHaveBeenCalledTimes(1);
    expect(restore).not.toHaveBeenCalled();
  } finally {
    stop();
  }
  expect(staffHistoryFollowed()).toBe(false);
});

test('Stats accepts supported date ranges and rejects unrelated workspace parameters', () => {
  expect(staffTarget('/stats/', origin)).toBe('/stats/');
  expect(staffTarget('/stats/?range=30d', origin)).toBe('/stats/?range=30d');
  expect(staffTarget('/stats/?range=90d', origin)).toBe('/stats/?range=90d');
  expect(staffTarget('/stats/?status=paid', origin)).toBeNull();
  expect(staffLabel('/stats/?range=30d')).toBe('Stats');
});
