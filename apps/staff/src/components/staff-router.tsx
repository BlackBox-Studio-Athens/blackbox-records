import { useEffect, type ComponentType, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { getInternalStockApiBaseUrl } from '../lib/backend/internal-stock-api';
import { scrollWithLenis } from '../lib/lenis-scroll';
import {
  beginStaffVisit,
  setStaffRouter,
  staffEntry,
  staffHistoryFollowed,
  staffMayLeave,
} from '../lib/staff-navigation';

/** A screen opened inside Staff: its page title and a loaded component that renders it with the page's props. */
export type OpenScreen = { title: string; visit: string; push: boolean; Screen: ComponentType<{ push: boolean }> };
type StaffScreen = { title: string; workspace: 'content' | 'staff'; load(): Promise<ComponentType<{ push: boolean }>> };

const base = getInternalStockApiBaseUrl();

const pageStyles = new Map<string, Promise<string>>();
/** A page's stylesheet, as its document inlines it, so a screen opened inside Staff looks exactly as on a page load. */
function readPageStyle(path: string) {
  let read = pageStyles.get(path);
  if (!read) {
    read = fetch(path, { credentials: 'same-origin' }).then(async (response) => {
      // A redirect, such as to sign-in, is not this page: a page load then shows it.
      if (!response.ok || response.redirected) throw new Error(`Staff page ${response.status}`);
      const style = new DOMParser().parseFromString(await response.text(), 'text/html').head.querySelector('style');
      if (!style?.textContent) throw new Error('Staff page has no stylesheet');
      return style.textContent;
    });
    read.catch(() => pageStyles.delete(path));
    pageStyles.set(path, read);
  }
  return read;
}

let shownStyles: Map<string, HTMLStyleElement> | undefined;
/** Shows one page stylesheet and switches the others off, keeping their place among the document's styles. */
function showPageStyle(text: string) {
  // React hoists feature styles with a precedence into the head too; the page's own has none.
  const first = document.head.querySelector<HTMLStyleElement>('style:not([data-precedence])');
  if (!first) return;
  shownStyles ??= new Map([[first.textContent ?? '', first]]);
  let style = shownStyles.get(text);
  if (!style) {
    style = document.createElement('style');
    style.textContent = text;
    first.after(style);
    shownStyles.set(text, style);
  }
  for (const element of shownStyles.values()) {
    if (element === style) element.removeAttribute('media');
    else element.media = 'not all';
  }
}

function screen<P extends object>(
  title: string,
  load: () => Promise<{ default: ComponentType<P> }>,
  render: (Screen: ComponentType<P>) => ReactElement,
  workspace: StaffScreen['workspace'] = 'staff',
): StaffScreen {
  let loaded: Promise<ComponentType<{ push: boolean }>> | undefined;
  return {
    title,
    workspace,
    load: () =>
      (loaded ??= load().then(
        ({ default: Screen }) =>
          function OpenedScreen({ push }: { push: boolean }) {
            return (
              <>
                {render(Screen)}
                <ScreenStart push={push} />
              </>
            );
          },
        (error: unknown) => {
          loaded = undefined;
          throw error;
        },
      )),
  };
}

/** Every Staff page by path, as `src/pages` declares them. */
const staffScreens: Readonly<Record<string, StaffScreen>> = {
  '/': screen(
    'Overview',
    () => import('./StaffOverview'),
    (Overview) => <Overview base={base} />,
  ),
  '/content/': screen(
    'Staff workspace',
    () => import('./content/ContentApp'),
    (Content) => <Content backendBaseUrl={base} />,
    'content',
  ),
  '/items/': screen(
    'Catalog',
    () => import('./content/ContentApp'),
    (Content) => <Content backendBaseUrl={base} />,
  ),
  '/items/new/': screen(
    'Create an item',
    () => import('./content/ItemSetupApp'),
    (ItemSetup) => <ItemSetup backendBaseUrl={base} />,
  ),
  '/review/': screen(
    'Review changes',
    () => import('./publication/WebsiteChanges'),
    (Changes) => <Changes base={base} />,
  ),
  '/calendar/': screen(
    'Publication calendar',
    () => import('./publication/PublicationCalendar'),
    (Calendar) => <Calendar base={base} />,
  ),
  '/stock/': screen(
    'Stock',
    () => import('./stock/StockOperationsApp'),
    (Stock) => <Stock backendBaseUrl={base} />,
  ),
  '/orders/': screen(
    'Orders',
    () => import('./orders/OrderWorkspace'),
    (Orders) => <Orders backendBaseUrl={base} />,
  ),
  '/stats/': screen(
    'Stats',
    () => import('./stats/StatsWorkspace'),
    (Stats) => <Stats backendBaseUrl={base} initialSearch={window.location.search} />,
  ),
};

/**
 * Routes Staff links, Back and Forward to screens in place. A new visit loads its screen before it shows, so the
 * current screen stays until then; a later navigation wins over a slower load. Returns the cleanup.
 */
/** Starts a screen's one read with the route change, beside its code, where the screen exposes that read. */
function startScreenReads(path: string, params: URLSearchParams) {
  const collection = params.get('collection');
  const id = params.get('id');
  if (path === '/content/' && id && (collection === 'releases' || collection === 'distro'))
    import('./content/ContentApp').then(
      ({ prefetchRecord }) => prefetchRecord(base, collection, id),
      () => {},
    );
  if (path === '/stock/')
    import('./stock/StockOperationsApp').then(
      ({ prefetchStock }) => prefetchStock(base, params),
      () => {},
    );
}

export function startStaffRouter(open: (screen: OpenScreen) => void, environment?: string) {
  let shown = staffEntry();
  let rollingBack = false;
  let latest = 0;
  // A page load the browser starts cancels this document's reads; reloading then would cancel that page load.
  let unloading = false;
  const unload = () => {
    unloading = true;
  };
  const show = (push: boolean) => {
    unloading = false;
    shown = staffEntry();
    const visit = shown.visit ?? '';
    const sequence = ++latest;
    const screen = staffScreens[location.pathname];
    if (!screen) {
      location.reload();
      return;
    }
    startScreenReads(location.pathname, new URLSearchParams(location.search));
    Promise.all([screen.load(), readPageStyle(location.pathname)]).then(
      ([Screen, style]) => {
        if (sequence !== latest) return;
        document.title = `${environment === 'uat' ? '[UAT] ' : ''}${screen.title} | BlackBox Records`;
        document.body.dataset.workspace = screen.workspace;
        // Focus leaves a link the old screen removes through main, so a pointer user's heading shows no focus ring.
        const main = document.getElementById('main');
        if (main?.contains(document.activeElement)) main.focus({ preventScroll: true });
        // The stylesheet and the screen change in one frame.
        showPageStyle(style);
        flushSync(() => open({ title: screen.title, visit, push, Screen }));
      },
      () => {
        if (sequence === latest && !unloading) location.reload();
      },
    );
  };
  const stopRouter = setStaffRouter((path, replace) => {
    if (!staffScreens[new URL(path, location.origin).pathname]) {
      if (replace) location.replace(path);
      else location.assign(path);
      return;
    }
    beginStaffVisit(path, replace);
    show(true);
    window.dispatchEvent(new Event('staff:navigation'));
  });
  // A screen that follows history announces its settled entry, also after it has guarded a leave.
  const settled = () => {
    const entry = staffEntry();
    if (entry.visit !== shown.visit) show(false);
    else shown = entry;
  };
  const popped = () => {
    if (rollingBack) {
      rollingBack = false;
      return;
    }
    if (staffHistoryFollowed()) return;
    const entry = staffEntry();
    if (entry.visit === shown.visit) {
      shown = entry;
      return;
    }
    const distance = shown.position - entry.position;
    if (distance && !staffMayLeave()) {
      rollingBack = true;
      history.go(distance);
      return;
    }
    show(false);
  };
  window.addEventListener('staff:navigation', settled);
  window.addEventListener('popstate', popped);
  window.addEventListener('beforeunload', unload);
  return () => {
    stopRouter();
    window.removeEventListener('staff:navigation', settled);
    window.removeEventListener('popstate', popped);
    window.removeEventListener('beforeunload', unload);
  };
}

/** A new screen starts at the top, as a page load does, and its heading takes focus unless the screen placed it. */
function ScreenStart({ push }: { push: boolean }) {
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    if (push) {
      scrollWithLenis(main, 0, { immediate: true });
      scrollWithLenis(null, 0, { immediate: true });
    }
    const focusHeading = () => {
      if (document.activeElement !== main && main.contains(document.activeElement)) return true;
      const heading = [...main.querySelectorAll<HTMLElement>('h1')].find((node) => node.getClientRects().length);
      if (!heading) return false;
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return true;
    };
    if (focusHeading()) return;
    // Some screens show their heading once their first read settles.
    const watch = new MutationObserver(() => {
      if (focusHeading()) watch.disconnect();
    });
    watch.observe(main, { childList: true, subtree: true });
    const stop = window.setTimeout(() => watch.disconnect(), 5000);
    return () => {
      watch.disconnect();
      window.clearTimeout(stop);
    };
  }, [push]);
  return null;
}
