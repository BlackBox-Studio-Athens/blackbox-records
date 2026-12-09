import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import StaffShell, { newMenuLoader, returnFromBreadcrumb, toggleOverlay, type ShellOverlay } from './StaffShell';
import { currentPlace, isGroupFolded, shellPlace, showsBreadcrumb } from './shell-places';

it.each([
  ['mock', 'http://127.0.0.1:4321/blackbox-records/'],
  ['uat', 'https://blackbox-records-web-uat.pages.dev/'],
  ['prd', 'https://blackbox-records-web.pages.dev/'],
])('links the %s workspace to its own public website', (environment, href) => {
  const html = renderToStaticMarkup(
    <StaffShell title="Overview" environment={environment}>
      Workspace
    </StaffShell>,
  );
  expect(html).toMatch(new RegExp(`href="${href}"[^>]*target="_blank" rel="noopener noreferrer"`));
  expect(html.includes('UAT · TESTING ONLY')).toBe(environment === 'uat');
  expect(html.includes('Data here is separate and does not transfer to or from the production site.')).toBe(
    environment === 'uat',
  );
  expect(html.includes('href="https://staff.blackboxrecordsathens.com/" target="_blank"')).toBe(environment === 'uat');
  expect(html).not.toContain('href="/review/"');
});

it('lists Stats after Orders', () => {
  const html = renderToStaticMarkup(
    <StaffShell title="Overview" environment="mock">
      Workspace
    </StaffShell>,
  );
  expect(html.indexOf('href="/stats/"')).toBeGreaterThan(html.indexOf('href="/orders/"'));
  expect(html).toContain('data-area="stats"');
});

it('renders the New button before its menu loads', () => {
  const html = renderToStaticMarkup(
    <StaffShell title="Overview" environment="mock">
      Workspace
    </StaffShell>,
  );
  expect(html).toMatch(/<button[^>]*class="[^"]*staff-new[^"]*"[^>]*aria-haspopup="menu" aria-expanded="false"/);
  expect(html).not.toContain('role="menu"');
});

it('warms the New menu on hover without swapping the button, and shows it once on a click', async () => {
  const load = vi.fn(async () => 'menu');
  const show = vi.fn();
  const menu = newMenuLoader(load, show);
  menu.warm();
  menu.warm();
  await Promise.resolve();
  await Promise.resolve();
  expect(load).toHaveBeenCalledOnce();
  expect(show).not.toHaveBeenCalled();
  menu.open();
  await vi.waitFor(() => expect(show).toHaveBeenCalledExactlyOnceWith('menu'));
  expect(load).toHaveBeenCalledOnce();
});

it('leaves a breadcrumb click that an editor leave guard prevented', () => {
  const preventDefault = vi.fn();
  const click = { defaultPrevented: true, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, preventDefault };
  returnFromBreadcrumb(click);
  expect(preventDefault).not.toHaveBeenCalled();
});

describe('toggleOverlay', () => {
  it('closes the open overlay when it is requested again and replaces any other', () => {
    const palette: ShellOverlay = { kind: 'palette' };
    expect(toggleOverlay(palette, palette)).toEqual({ kind: 'none' });
    expect(toggleOverlay({ kind: 'menu' }, palette)).toEqual(palette);
    expect(toggleOverlay({ kind: 'history', filter: {} }, { kind: 'new' })).toEqual({ kind: 'new' });
  });
});

describe('currentPlace', () => {
  it('detects Orders, Stats, Stock, Images, Catalog and Website before falling back to Overview', () => {
    expect(currentPlace('/orders/?collection=releases').href).toBe('/orders/');
    expect(currentPlace('/content/?view=media&collection=releases').href).toBe('/content/?view=media');
    expect(currentPlace('/items/new/?kind=merch')).toEqual({
      href: '/content/?collection=distro',
      group: 'Catalog',
      trail: ['Catalog', 'Distro & merch'],
    });
    expect(currentPlace('/content/?collection=socials').href).toBe('/content/?view=footer');
    expect(currentPlace('/calendar/').trail).toEqual(['History', 'Calendar']);
    expect(currentPlace('/').trail).toEqual(['Overview']);
  });
});

describe('showsBreadcrumb', () => {
  const shows = (location: string) => showsBreadcrumb(location, currentPlace(location));
  it('shows on record pages and pages without their own sidebar entry, not on sidebar destinations', () => {
    expect(shows('/content/?collection=releases&id=1')).toBe(true);
    expect(shows('/items/new/?kind=release')).toBe(true);
    expect(shows('/content/?collection=socials')).toBe(true);
    expect(shows('/calendar/')).toBe(true);
    expect(shows('/')).toBe(false);
    expect(shows('/content/?collection=releases&q=lotus')).toBe(false);
    expect(shows('/content/?collection=artists&view=media')).toBe(false);
    expect(shows('/content/?collection=settings&id=settings')).toBe(false);
    expect(shows('/content/?collection=home&id=home')).toBe(true);
    expect(shows('/stats/?range=7d')).toBe(false);
  });
});

describe('shellPlace', () => {
  it('marks the request path on the server render and waits for the query on Content and Items pages', () => {
    expect(shellPlace('', '/orders/')).toEqual({ href: '/orders/', group: 'Shop', trail: [] });
    expect(shellPlace('', '/content/')).toEqual({ href: null, group: null, trail: [] });
    expect(shellPlace('', '/items/new/')).toEqual({ href: null, group: null, trail: [] });
    expect(shellPlace('/content/?collection=releases&id=1', '/content/').trail).toEqual(['Catalog', 'Releases']);
  });

  it('does not mark Overview current on other pages before hydration', () => {
    const html = renderToStaticMarkup(
      <StaffShell title="Orders" path="/orders/">
        Workspace
      </StaffShell>,
    );
    expect(html).toMatch(/<a[^>]*href="\/orders\/"[^>]*aria-current="page"/);
    expect(html).not.toMatch(/<a[^>]*href="\/"[^>]*aria-current="page"/);
  });
});

describe('isGroupFolded', () => {
  it('folds groups only on short windows, keeps the current group open and follows the member', () => {
    const flipped = new Set<'Catalog' | 'Website' | 'Shop'>(['Shop']);
    expect(isGroupFolded('Website', { shortWindow: false, current: null, flipped })).toBe(false);
    expect(isGroupFolded('Website', { shortWindow: true, current: null, flipped })).toBe(true);
    expect(isGroupFolded('Catalog', { shortWindow: true, current: 'Catalog', flipped })).toBe(false);
    expect(isGroupFolded('Shop', { shortWindow: true, current: null, flipped })).toBe(false);
  });
});
