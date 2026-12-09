import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { ChevronDown, ExternalLink, History, Menu, PanelLeft, Plus, RefreshCw, Search } from 'lucide-react';
import { Button } from '../ui/button';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../ui/breadcrumb';
import { Kbd } from '../ui/kbd';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from '../ui/sidebar';
import { getInternalStockApiBaseUrl } from '../../lib/backend/internal-stock-api';
import { publicationHistoryEvent, type PublicationHistoryFilter } from '../../lib/publication-history-events';
import {
  followStaffLink,
  returnStaffTask,
  staffEntry,
  staffEntryName,
  staffEntryNameEvent,
  staffTarget,
} from '../../lib/staff-navigation';
import { acquireLenisModalLock } from '../../lib/lenis-scroll';
import { singletonContentSections, type ContentSection } from '../../lib/content-sections';
import {
  shellPlace,
  showsBreadcrumb,
  isGroupFolded,
  navigation,
  overviewPlace,
  railLinkSize,
  reviewChangesHref,
  type PlaceGroup,
} from './shell-places';
import type { default as NewMenuComponent, NewMenuEntry } from './NewMenu';

const PublicationHistory = lazy(() => import('../publication/PublicationHistory'));
const ReviewChangesControl = lazy(() => import('./ReviewChangesControl'));
const SearchPalette = lazy(() => import('./SearchPalette'));
// The back link shows only after hydration, on list pages, so it loads then.
const StaffBack = lazy(() => import('../../lib/StaffBack'));

/** The one shell surface open over the page: the phone menu, Publication history, the search palette or the New menu. */
export type ShellOverlay =
  | { kind: 'none' }
  | { kind: 'menu' }
  | { kind: 'history'; filter: PublicationHistoryFilter }
  | { kind: 'palette' }
  | { kind: 'new' };

const noOverlay: ShellOverlay = { kind: 'none' };

/** Opening the overlay that is already open closes it; any other request replaces the open one. */
export function toggleOverlay(current: ShellOverlay, next: ShellOverlay): ShellOverlay {
  return current.kind === next.kind ? noOverlay : next;
}

type BreadcrumbClick = Pick<
  MouseEvent,
  'defaultPrevented' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'preventDefault'
>;

/** Back to the list keeps its page, filters and the row that was open. */
export function returnFromBreadcrumb(event: BreadcrumbClick) {
  // A prevented click belongs to an editor leave guard, which returns once it may.
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  returnStaffTask();
}

const sidebarPreferenceKey = 'staff-navigation:sidebar';
const retiredSidebarKeys = ['staff-navigation:Catalog', 'staff-navigation:Website'];

/** The rail preference; a member who hid either old contextual sidebar starts collapsed. */
function readSidebarCollapsed(): boolean {
  try {
    const stored = localStorage.getItem(sidebarPreferenceKey);
    if (stored) return stored === 'collapsed';
    return retiredSidebarKeys.some((key) => localStorage.getItem(key) === 'hidden');
  } catch {
    return false;
  }
}

function storeSidebarCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(sidebarPreferenceKey, collapsed ? 'collapsed' : 'expanded');
  } catch {
    /* Optional preference. */
  }
}

type NewMenu = typeof NewMenuComponent;
const loadNewMenu = () => import('./NewMenu').then((module) => module.default);

/**
 * Loads the New menu once. Approaching the button only warms the load; only an open request shows the menu,
 * so the button is never swapped between a press and its click.
 */
export function newMenuLoader<M>(load: () => Promise<M>, show: (menu: M) => void) {
  let loading: Promise<M> | null = null;
  const start = () =>
    (loading ??= load().catch((error: unknown) => {
      loading = null;
      throw error;
    }));
  return {
    warm: () => void start().catch(() => undefined),
    open: () => void start().then(show, () => undefined),
  };
}

// The keys that open a Radix menu from its trigger.
const newMenuKeys = new Set(['Enter', ' ', 'ArrowDown']);

function useMediaQuery(query: string, serverValue: boolean) {
  const [matches, setMatches] = useState(serverValue);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Follows a link as a click, so save interception and Staff return links apply as for any other link. */
function followLink(href: string, newTab = false) {
  const link = document.createElement('a');
  link.href = href;
  if (newTab) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

function publicWebsiteUrl(environment?: string) {
  return environment === 'uat'
    ? 'https://blackbox-records-web-uat.pages.dev/'
    : environment === 'prd'
      ? 'https://blackbox-records-web.pages.dev/'
      : 'http://127.0.0.1:4321/blackbox-records/';
}

export default function StaffShell({
  children,
  title,
  environment,
  path = '',
}: {
  children: ReactNode;
  title: string;
  environment?: string;
  /** The request path of the server render, so the first paint marks the right place. */
  path?: string;
}) {
  const [location, setLocation] = useState('');
  const [entryName, setEntryName] = useState<string | null>(null);
  useEffect(() => {
    setEntryName(staffEntryName());
    const update = (event: Event) => setEntryName((event as CustomEvent<string | null>).detail);
    window.addEventListener(staffEntryNameEvent, update);
    return () => window.removeEventListener(staffEntryNameEvent, update);
  }, []);
  const [overlay, setOverlay] = useState<ShellOverlay>(noOverlay);
  const [collapsed, setCollapsed] = useState(false);
  const [flippedGroups, setFlippedGroups] = useState<ReadonlySet<PlaceGroup>>(new Set());
  const [shortcut, setShortcut] = useState({ label: 'Ctrl K', keys: 'Control+K' });
  const [newMenu, setNewMenu] = useState<{ Menu: NewMenu; entry: NewMenuEntry } | null>(null);
  const newMenuOpening = useRef<'closed' | 'pointer' | 'key'>('closed');
  const newButton = useRef<HTMLButtonElement | null>(null);
  // The menu replaces the eager button, which keeps focus and the first opening request.
  const [newMenuLoad] = useState(() =>
    newMenuLoader(loadNewMenu, (Menu) => {
      const opening = newMenuOpening.current;
      // An open menu takes focus itself; a closed one keeps it on the button.
      const entry: NewMenuEntry =
        opening === 'key'
          ? 'first-choice'
          : opening === 'closed' && document.activeElement === newButton.current
            ? 'trigger'
            : 'none';
      setNewMenu((shown) => shown ?? { Menu, entry });
    }),
  );
  const wide = useMediaQuery('(min-width: 1024px)', true);
  // Short desktop windows fold the sidebar groups; the phone drawer scrolls instead.
  const shortWindow = useMediaQuery('(max-height: 859px) and (min-width: 768px)', false);
  const historyFocus = useRef<HTMLElement | null>(null);
  const historyUrl = useRef('');
  const menuUnlock = useRef<(() => void) | undefined>(undefined);
  const menuButton = useRef<HTMLButtonElement>(null);
  // After a link in the phone menu opens another screen, focus goes to that screen, not back to Menu.
  const leftByLink = useRef(false);
  const [menuReturn] = useState(() => ({
    get current(): HTMLElement | null {
      const main = document.getElementById('main');
      return leftByLink.current ? (main?.querySelector<HTMLElement>('h1[tabindex]') ?? main) : menuButton.current;
    },
  }));
  const menuScrollRootRef = useCallback((root: HTMLDivElement | null) => {
    menuUnlock.current?.();
    menuUnlock.current = root ? acquireLenisModalLock(root) : undefined;
  }, []);
  const base = getInternalStockApiBaseUrl();

  useEffect(() => {
    let cancelled = false;
    let disconnect: (() => void) | undefined;
    void import('../../lib/lenis-scroll-roots')
      .then(({ connectLenisScrollRoots }) => {
        if (!cancelled) disconnect = connectLenisScrollRoots(document.body);
      })
      .catch(() => {
        /* Native scrolling remains available if the chunk cannot load. */
      });
    return () => {
      cancelled = true;
      disconnect?.();
    };
  }, []);
  useEffect(() => {
    staffEntry();
    const links = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest<HTMLAnchorElement>('a[href]');
      if (
        !link ||
        event.defaultPrevented ||
        link.hasAttribute('data-staff-back') ||
        link.target ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        !staffTarget(link.href, window.location.origin)
      )
        return;
      event.preventDefault();
      followStaffLink(link.href);
    };
    const preserveEntry = () => void staffEntry();
    window.document.addEventListener('click', links);
    window.addEventListener('beforeunload', preserveEntry);
    return () => {
      window.document.removeEventListener('click', links);
      window.removeEventListener('beforeunload', preserveEntry);
    };
  }, []);
  useEffect(() => {
    let visit = staffEntry().visit;
    const update = () => {
      setLocation(window.location.pathname + window.location.search);
      // Another screen closes the menu, history or palette, as a page load did.
      const next = staffEntry().visit;
      if (next === visit) return;
      visit = next;
      leftByLink.current = true;
      setOverlay(noOverlay);
    };
    update();
    setCollapsed(readSidebarCollapsed());
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut({ label: '⌘K', keys: 'Meta+K' });
    window.addEventListener('popstate', update);
    window.addEventListener('staff:navigation', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('staff:navigation', update);
    };
  }, []);
  useEffect(() => {
    const togglePalette = (event: KeyboardEvent) => {
      const mac = /Mac|iPhone|iPad/.test(navigator.platform);
      // The code, not the key, so Greek and other layouts open it too.
      if (event.code !== 'KeyK' || event.altKey || event.shiftKey) return;
      if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return;
      // Radix modal dialogs show an overlay and may not set aria-modal; the palette itself still toggles.
      const modal = document.querySelector(
        '[role="dialog"][aria-modal="true"], dialog[open], [data-slot$="-overlay"][data-state="open"]',
      );
      if (modal && !document.querySelector('.staff-palette[data-state="open"]')) return;
      event.preventDefault();
      setOverlay((current) => toggleOverlay(current, { kind: 'palette' }));
    };
    window.addEventListener('keydown', togglePalette);
    return () => window.removeEventListener('keydown', togglePalette);
  }, []);

  function showHistory(filter: PublicationHistoryFilter = {}, trigger?: HTMLElement | null) {
    historyFocus.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setOverlay(noOverlay);
    window.setTimeout(() => setOverlay({ kind: 'history', filter }), 0);
  }

  function closeHistory(open: boolean) {
    if (open) return;
    setOverlay(noOverlay);
    const trigger = historyFocus.current;
    window.requestAnimationFrame(() => trigger?.focus());
  }

  useEffect(() => {
    const open = (event: Event) => showHistory((event as CustomEvent<PublicationHistoryFilter>).detail ?? {});
    window.addEventListener(publicationHistoryEvent, open);
    return () => window.removeEventListener(publicationHistoryEvent, open);
  }, []);
  useEffect(() => {
    const url = new URL(location || '/', window.location.origin);
    if (url.searchParams.get('history') !== '1' || historyUrl.current === url.href) return;
    historyUrl.current = url.href;
    const collection = url.searchParams.get('collection');
    const recordId = url.searchParams.get('id');
    showHistory({ ...(collection ? { collection } : {}), ...(recordId ? { recordId } : {}) });
  }, [location]);

  const url = new URL(location || '/', 'https://staff.invalid');
  const section = url.searchParams.get('collection');
  const place = shellPlace(location, path);
  // A record page adds its entry name; the section before it links back to the list.
  const trail = !showsBreadcrumb(location, place)
    ? []
    : entryName && place.href && url.searchParams.has('id')
      ? [...place.trail, entryName]
      : place.trail;
  const expanded = !collapsed && wide;
  const publicUrl = publicWebsiteUrl(environment);
  const showBack =
    !!location &&
    url.pathname !== '/' &&
    !url.searchParams.has('id') &&
    !url.searchParams.has('new') &&
    !url.searchParams.has('variantId') &&
    !url.searchParams.has('checkoutSessionId') &&
    url.pathname !== '/items/new/' &&
    !singletonContentSections.includes(section as ContentSection);

  function setExpanded(open: boolean) {
    setCollapsed(!open);
    storeSidebarCollapsed(!open);
  }

  function flipGroup(group: PlaceGroup) {
    setFlippedGroups((current) => {
      const next = new Set(current);
      if (!next.delete(group)) next.add(group);
      return next;
    });
  }

  // The icon rail names each row on hover, as the approved preview does; expanded rows show their text.
  const railTip = (label: string) => (expanded ? undefined : label);

  // Until the page location is known, Review changes cannot tell whether to share the Overview read.
  const reviewPlaceholder = (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        title={railTip('Checking changes…')}
        className={`staff-side-link staff-side-muted ${railLinkSize}`}
      >
        <span role="status">
          <RefreshCw aria-hidden="true" className="staff-spin" />
          <span>Checking changes…</span>
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  function openNewMenu(byKey: boolean) {
    // Space still clicks after its key opened the menu; the first request decides the focus.
    if (newMenuOpening.current === 'closed') newMenuOpening.current = byKey ? 'key' : 'pointer';
    newMenuLoad.open();
    setOverlay({ kind: 'new' });
  }

  function newButtonKey(event: ReactKeyboardEvent) {
    if (!newMenuKeys.has(event.key)) return;
    event.preventDefault();
    openNewMenu(true);
  }

  function go(href: string) {
    setOverlay(noOverlay);
    // An open editor may take over Review changes, as the sidebar link lets it.
    if (href === reviewChangesHref && !window.dispatchEvent(new Event('staff:review-changes', { cancelable: true })))
      return;
    followLink(href);
  }

  return (
    <div className="staff-shell cms-surface">
      {environment === 'uat' && (
        <aside className="uat-site-banner" aria-label="UAT environment">
          <strong>UAT · TESTING ONLY</strong>
          <span>Data here is separate and does not transfer to or from the production site.</span>
          <a href="https://staff.blackboxrecordsathens.com/" target="_blank" rel="noopener noreferrer">
            Open production site <span aria-hidden="true">↗</span>
          </a>
        </aside>
      )}
      <SidebarProvider
        open={expanded}
        onOpenChange={setExpanded}
        openMobile={overlay.kind === 'menu'}
        onOpenMobileChange={(open) => {
          leftByLink.current = false;
          setOverlay(open ? { kind: 'menu' } : noOverlay);
        }}
        className="staff-frame"
        style={{ '--sidebar-width': '248px', '--sidebar-width-icon': '64px' } as CSSProperties}
      >
        <Sidebar
          collapsible="icon"
          className="staff-sidebar"
          mobileTitle="Staff navigation"
          mobileClassName="cms-surface staff-sidebar staff-navigation-drawer"
          mobileRef={menuScrollRootRef}
          mobileReturnFocus={menuReturn}
        >
          <SidebarHeader className="staff-side-head">
            <a className="staff-brand" href={overviewPlace.href} aria-label="BlackBox Records Staff">
              {expanded || overlay.kind === 'menu' ? (
                <img src="/logo-horizontal.png" alt="" width="686" height="162" />
              ) : (
                <img src="/favicon.svg" alt="" width="28" height="28" />
              )}
            </a>
            {wide && (
              <Button
                variant="ghost"
                size="icon"
                className="staff-collapse"
                aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                <PanelLeft aria-hidden="true" />
              </Button>
            )}
          </SidebarHeader>
          <SidebarContent className="staff-side-nav">
            <nav aria-label="Areas">
              {navigation.map(({ group, places }, index) => {
                // The icon rail has no group labels to unfold, so groups fold only in the expanded sidebar.
                const foldable = shortWindow && expanded;
                const folded =
                  !!group &&
                  isGroupFolded(group, { shortWindow: foldable, current: place.group, flipped: flippedGroups });
                return (
                  <SidebarGroup
                    key={group ?? index}
                    className="staff-side-group"
                    // Overview, Images and Stats have no group name, so they are not announced as a group.
                    aria-label={group ?? undefined}
                    role={group ? 'group' : undefined}
                  >
                    {group &&
                      (foldable ? (
                        <SidebarGroupLabel asChild className="staff-side-label">
                          <button type="button" aria-expanded={!folded} onClick={() => flipGroup(group)}>
                            {group}
                            <ChevronDown aria-hidden="true" className="staff-fold-icon" />
                          </button>
                        </SidebarGroupLabel>
                      ) : (
                        <SidebarGroupLabel className="staff-side-label">{group}</SidebarGroupLabel>
                      ))}
                    {!folded && (
                      <SidebarMenu className="staff-side-menu">
                        {places.map(({ label, href, icon: Icon, area }) => (
                          <SidebarMenuItem key={href}>
                            <SidebarMenuButton
                              asChild
                              title={railTip(label)}
                              isActive={place.href === href}
                              className={`staff-side-link ${railLinkSize}`}
                            >
                              <a href={href} data-area={area} aria-current={place.href === href ? 'page' : undefined}>
                                <Icon aria-hidden="true" className="staff-area-glyph" />
                                <span>{label}</span>
                              </a>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    )}
                  </SidebarGroup>
                );
              })}
            </nav>
          </SidebarContent>
          <SidebarFooter className="staff-side-foot">
            <SidebarMenu className="staff-side-menu">
              {location ? (
                <Suspense fallback={reviewPlaceholder}>
                  <ReviewChangesControl
                    overview={place.href === overviewPlace.href}
                    current={place.href === reviewChangesHref}
                  />
                </Suspense>
              ) : (
                reviewPlaceholder
              )}
              <SidebarMenuItem>
                <SidebarMenuButton
                  title={railTip('History')}
                  className={`staff-side-link ${railLinkSize}`}
                  onClick={(event) => showHistory({}, event.currentTarget)}
                >
                  <History aria-hidden="true" />
                  <span>History</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  title={railTip('View website (opens in a new tab)')}
                  className={`staff-side-link ${railLinkSize}`}
                >
                  <a className="staff-view-website" href={publicUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden="true" />
                    <span>View website</span>
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <div className="staff-shell-main">
          <header className="staff-topbar">
            <Button
              ref={menuButton}
              variant="ghost"
              size="icon"
              className="staff-menu-trigger"
              aria-label="Menu"
              aria-expanded={overlay.kind === 'menu'}
              onClick={() => {
                leftByLink.current = false;
                setOverlay({ kind: 'menu' });
              }}
            >
              <Menu aria-hidden="true" />
            </Button>
            {/* Without a breadcrumb an empty spacer keeps search and New at the right. */}
            {!trail.length && <span className="staff-crumb" />}
            <Breadcrumb aria-label="Breadcrumb" className="staff-crumb" hidden={!trail.length}>
              <BreadcrumbList>
                {trail.map((name, index) => (
                  <Fragment key={`${index}:${name}`}>
                    {index > 0 && <BreadcrumbSeparator data-crumb-entry={index >= place.trail.length || undefined} />}
                    <BreadcrumbItem data-crumb-entry={index >= place.trail.length || undefined}>
                      {index === trail.length - 1 ? (
                        <BreadcrumbPage>{name}</BreadcrumbPage>
                      ) : index === place.trail.length - 1 && place.href ? (
                        <BreadcrumbLink href={place.href} data-staff-back onClick={returnFromBreadcrumb}>
                          {name}
                        </BreadcrumbLink>
                      ) : (
                        name
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
            <button
              type="button"
              className="staff-search"
              aria-label="Search or jump to"
              aria-keyshortcuts={shortcut.keys}
              onClick={() => setOverlay({ kind: 'palette' })}
            >
              <Search aria-hidden="true" />
              <span className="staff-search-text" aria-hidden="true">
                Search or jump to…
              </span>
              <Kbd className="staff-search-key">{shortcut.label}</Kbd>
            </button>
            {newMenu ? (
              <newMenu.Menu
                open={overlay.kind === 'new'}
                onOpenChange={(open) => setOverlay(open ? { kind: 'new' } : noOverlay)}
                entry={newMenu.entry}
              />
            ) : (
              <Button
                ref={newButton}
                className="staff-new"
                aria-haspopup="menu"
                aria-expanded={overlay.kind === 'new'}
                onPointerEnter={newMenuLoad.warm}
                onFocus={newMenuLoad.warm}
                onClick={() => openNewMenu(false)}
                onKeyDown={newButtonKey}
              >
                <Plus aria-hidden="true" />
                New
              </Button>
            )}
          </header>
          {showBack && (
            <div className="px-4">
              <Suspense fallback={null}>
                <StaffBack skipOverview />
              </Suspense>
            </div>
          )}
          <main id="main" data-lenis-scroll-root tabIndex={-1} aria-label={title}>
            {children}
          </main>
        </div>
      </SidebarProvider>
      {overlay.kind === 'palette' && (
        <Suspense>
          <SearchPalette
            onClose={() => setOverlay(noOverlay)}
            onGo={go}
            onHistory={() => showHistory({})}
            onWebsite={() => {
              setOverlay(noOverlay);
              followLink(publicUrl, true);
            }}
          />
        </Suspense>
      )}
      {overlay.kind === 'history' && (
        <Suspense fallback={<p role="status">Loading history…</p>}>
          <PublicationHistory
            base={base}
            collection={overlay.filter.collection}
            recordId={overlay.filter.recordId}
            open
            onOpenChange={closeHistory}
          />
        </Suspense>
      )}
    </div>
  );
}
