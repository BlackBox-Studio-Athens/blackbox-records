import {
  Boxes,
  Building2,
  CalendarDays,
  ChartColumn,
  Disc3,
  FileText,
  House,
  ImageIcon,
  Newspaper,
  Package,
  PanelBottom,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { singletonContentSections, type ContentSection } from '../../lib/content-sections';

/** A Staff area colour, matching `[data-area]` in staff-workspace.css. */
export type AreaColor = 'overview' | 'catalog' | 'website' | 'images' | 'stock' | 'orders' | 'stats';
/** A sidebar group that folds on short windows. */
export type PlaceGroup = 'Catalog' | 'Website' | 'Shop';
/** One sidebar destination. */
export type Place = { label: string; href: string; icon: LucideIcon; area: AreaColor };

export const overviewPlace: Place = { label: 'Overview', href: '/', icon: House, area: 'overview' };

/** Sidebar order: Overview, the three foldable groups, then Images and Stats. */
export const navigation = [
  { group: null, places: [overviewPlace] },
  {
    group: 'Catalog',
    places: [
      { label: 'Releases', href: '/content/?collection=releases', icon: Disc3, area: 'catalog' },
      { label: 'Distro & merch', href: '/content/?collection=distro', icon: Package, area: 'catalog' },
      { label: 'Artists', href: '/content/?collection=artists', icon: Users, area: 'catalog' },
    ],
  },
  {
    group: 'Website',
    places: [
      { label: 'Pages', href: '/content/', icon: FileText, area: 'website' },
      { label: 'News', href: '/content/?collection=news', icon: Newspaper, area: 'website' },
      { label: 'Shows', href: '/content/?collection=shows', icon: CalendarDays, area: 'website' },
      { label: 'Navigation & footer', href: '/content/?view=footer', icon: PanelBottom, area: 'website' },
      { label: 'Label details', href: '/content/?collection=settings', icon: Building2, area: 'website' },
    ],
  },
  {
    group: 'Shop',
    places: [
      { label: 'Stock', href: '/stock/', icon: Boxes, area: 'stock' },
      { label: 'Orders', href: '/orders/', icon: Truck, area: 'orders' },
    ],
  },
  {
    group: null,
    places: [
      { label: 'Images', href: '/content/?view=media', icon: ImageIcon, area: 'images' },
      { label: 'Stats', href: '/stats/', icon: ChartColumn, area: 'stats' },
    ],
  },
] as const satisfies readonly { group: PlaceGroup | null; places: readonly Place[] }[];

export const reviewChangesHref = '/review/';
/** The registry rail squeezes rows to 32 px with `!`; Staff rows keep 44 px targets. */
export const railLinkSize = 'group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:p-0!';
export const calendarHref = '/calendar/';

/** Where the member is: the sidebar entry to mark current and the breadcrumb trail. */
export type CurrentPlace = { href: string | null; group: PlaceGroup | null; trail: readonly string[] };

const catalogSections = ['artists', 'releases', 'distro'];
const footerSections = ['navigation', 'socials', 'newsletter'];
const websiteCollections = ['news', 'shows', 'settings'];

/** Detection order: Orders, Stats, Stock, Images, Catalog, Website, then Overview. Review and Calendar sit outside it. */
export function currentPlace(location: string): CurrentPlace {
  const url = new URL(location || '/', 'https://staff.invalid');
  if (url.pathname.startsWith(reviewChangesHref))
    return { href: reviewChangesHref, group: null, trail: ['Review changes'] };
  if (url.pathname.startsWith(calendarHref)) return { href: null, group: null, trail: ['History', 'Calendar'] };
  const section =
    url.searchParams.get('collection') ??
    (url.pathname.startsWith('/items/')
      ? ['distro', 'merch'].includes(url.searchParams.get('kind') ?? '')
        ? 'distro'
        : 'releases'
      : null);
  const view = url.searchParams.get('view');
  const href = url.pathname.startsWith('/orders/')
    ? '/orders/'
    : url.pathname.startsWith('/stats/')
      ? '/stats/'
      : url.pathname.startsWith('/stock/')
        ? '/stock/'
        : view === 'media'
          ? '/content/?view=media'
          : catalogSections.includes(section ?? '')
            ? `/content/?collection=${section}`
            : url.pathname.startsWith('/content/')
              ? view === 'footer' || footerSections.includes(section ?? '')
                ? '/content/?view=footer'
                : websiteCollections.includes(section ?? '')
                  ? `/content/?collection=${section}`
                  : '/content/'
              : overviewPlace.href;
  const owner = navigation.find(({ places }) => places.some((place) => place.href === href))!;
  const place = owner.places.find((entry) => entry.href === href)!;
  return { href, group: owner.group, trail: owner.group ? [owner.group, place.label] : [place.label] };
}

const recordKeys = ['new', 'variantId', 'checkoutSessionId'];
/** The page a URL names: its view, else its collection; Images keeps the list's collection beside `view=media`. */
const pageKey = (url: URL) => url.searchParams.get('view') ?? url.searchParams.get('collection') ?? '';

/**
 * The breadcrumb is the way back, so it shows only on a record page and on a page with no sidebar entry of its own.
 * Elsewhere the page title and the sidebar highlight name the place.
 */
export function showsBreadcrumb(location: string, place: CurrentPlace): boolean {
  const url = new URL(location || '/', 'https://staff.invalid');
  const section = url.searchParams.get('collection') as ContentSection | null;
  // A single page such as Label details opens its only entry by id; that entry is the page, not a record.
  const entry = url.searchParams.has('id') && !singletonContentSections.includes(section!);
  if (entry || url.pathname.startsWith('/items/') || recordKeys.some((key) => url.searchParams.has(key))) return true;
  if (!place.href) return true;
  const own = new URL(place.href, url.origin);
  return url.pathname !== own.pathname || pageKey(url) !== pageKey(own);
}

/** No current place: the server render of a page whose place depends on its query. */
export const unknownPlace: CurrentPlace = { href: null, group: null, trail: [] };

/**
 * The place before and after hydration. The static server render knows only the request path: it marks the
 * sidebar row of that path and leaves the breadcrumb to the browser. Content and Items pages, whose place comes
 * from the query, mark nothing until the browser location is known.
 */
export function shellPlace(location: string, path: string): CurrentPlace {
  if (location) return currentPlace(location);
  if (!path || path.startsWith('/content/') || path.startsWith('/items/')) return unknownPlace;
  return { ...currentPlace(path), trail: [] };
}

/**
 * Windows under 860 px tall fold the Catalog, Website and Shop groups so rows keep 44 px targets.
 * The group of the current page starts open; `flipped` holds the groups the member opened or closed.
 */
export function isGroupFolded(
  group: PlaceGroup,
  {
    shortWindow,
    current,
    flipped,
  }: { shortWindow: boolean; current: PlaceGroup | null; flipped: ReadonlySet<PlaceGroup> },
): boolean {
  if (!shortWindow) return false;
  return (group !== current) !== flipped.has(group);
}
