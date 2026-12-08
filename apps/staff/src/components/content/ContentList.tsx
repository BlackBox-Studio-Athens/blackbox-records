// One list pattern for Releases, Distro & merch, Artists, News, Shows, Navigation and Social links.
// Loaded with the first list so its markup and styles stay out of the Website route's first load.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ImageIcon,
  RefreshCw,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react';
import listStyles from './content-lists.css?inline';
import {
  StaffLinkOrderError,
  staffThumbnailUrl,
  type EditorialMedia,
  type StaffListCollection,
  type StaffListItem,
  type StaffWebsiteState,
} from '../../lib/backend/editorial-api';
import { Button } from '../ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { cn } from '../ui/utils';
import { formatLabel } from '../stock/FormatFilter';
import { CatalogSelects, SortSelect, type ListCriteria } from './list-controls';
import { moveBlock, saveLinkOrder } from './link-order';
import {
  defaultListSort,
  listConfigs,
  pagePosition,
  plural,
  resultTotal,
  rowCells,
  rowTitle,
  sellingSummary,
  shownPage,
  stateWord,
  type ListConfig,
  type ListPage,
  type ListRead,
} from './list-model';

const ListFilters = lazy(() => import('./ListFilters'));

/** `OrderEdit`: one Navigation or Social links order change at a time. */
type OrderEdit =
  | { kind: 'idle' }
  | { kind: 'saving'; id: string }
  | { kind: 'saved'; id: string }
  | { kind: 'failed'; reason: string; retry?: () => void };

type MoveDirection = 'up' | 'down';

/** `stuck`: the read returned a cursor already in the trail, so Next stays off and the pager says why. */
type Paging = { previous: boolean; next: boolean; first: boolean; stuck?: boolean };

type ListAdd = { label: string; href?: string; onAdd?(): void; disabled?: boolean };

const adds: Record<StaffListCollection, ListAdd[]> = {
  releases: [{ label: 'Add release', href: '/items/new/?kind=release' }],
  distro: [
    { label: 'Add distro', href: '/items/new/?kind=distro' },
    { label: 'Add merch', href: '/items/new/?kind=merch' },
  ],
  artists: [{ label: 'Add artist' }],
  news: [{ label: 'Add news' }],
  shows: [{ label: 'Add show' }],
  navigation: [],
  socials: [{ label: 'Add social link' }],
};

function StatusWord({ state }: { state: StaffWebsiteState }) {
  return (
    <span className="lst-status" data-state={state}>
      {state === 'checkNeeded' && <TriangleAlert aria-hidden="true" />}
      {stateWord[state]}
    </span>
  );
}

function Thumb({ item, base }: { item: StaffListItem; base: string }) {
  const [failed, setFailed] = useState('');
  const artwork = item.data.cover_image ?? item.data.image;
  const src =
    artwork && typeof artwork === 'object'
      ? staffThumbnailUrl(artwork as EditorialMedia, new URL(base || window.location.origin).origin)
      : '';
  return src && failed !== src ? (
    <img className="lst-thumb" src={src} alt="" width={40} height={40} loading="lazy" onError={() => setFailed(src)} />
  ) : (
    <span className="lst-thumb lst-thumb-empty" aria-hidden="true">
      <ImageIcon />
    </span>
  );
}

function Pager({
  page,
  total,
  paging,
  busy,
  onTurn,
}: {
  page: ListPage;
  total: number | null;
  paging: Paging;
  /** A read is running: the buttons stay mounted and keep focus, but report unavailable. */
  busy: boolean;
  onTurn(direction: 'previous' | 'next' | 'first'): void;
}) {
  const turn = (direction: 'previous' | 'next' | 'first') => !busy && onTurn(direction);
  return (
    <nav className="lst-pager" aria-label="Pages">
      <p className="lst-position" role="status">
        {pagePosition(page.first, page.items.length, total)}
        {paging.stuck && ' · This page did not advance. Return to the first page to continue.'}
      </p>
      {(paging.previous || paging.next || paging.first) && (
        <div className="lst-pager-buttons">
          <Button
            variant="ghost"
            disabled={!paging.first}
            aria-disabled={busy || undefined}
            onClick={() => turn('first')}
            aria-label="First page"
          >
            <ChevronsLeft aria-hidden="true" />
            <span className="lst-hide-phone">First page</span>
          </Button>
          <Button
            variant="outline"
            disabled={!paging.previous}
            aria-disabled={busy || undefined}
            onClick={() => turn('previous')}
            aria-label="Previous page"
          >
            <ChevronLeft aria-hidden="true" />
            <span className="lst-hide-phone">Previous</span>
          </Button>
          <Button
            variant="outline"
            disabled={!paging.next}
            aria-disabled={busy || undefined}
            onClick={() => turn('next')}
            aria-label="Next page"
          >
            <span className="lst-hide-phone">Next</span>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      )}
    </nav>
  );
}

function ListTable({
  base,
  collection,
  config,
  items,
  order,
  orderBlocked,
  orderBusy,
  onOpen,
  onMove,
}: {
  base: string;
  collection: StaffListCollection;
  config: ListConfig;
  items: StaffListItem[];
  order: OrderEdit;
  /** Search or the link cap turns moves off. */
  orderBlocked: boolean;
  /** Saving or reading: Move buttons keep focus and report unavailable instead of turning disabled. */
  orderBusy: boolean;
  onOpen(item: StaffListItem): void;
  onMove(id: string, targetId: string, direction: MoveDirection): void;
}) {
  return (
    <Table className="lst-table">
      <TableHeader className="lst-head">
        <TableRow className="hover:bg-transparent">
          {config.columns.map((column) => (
            <TableHead key={column} className={cn(column === 'Status' && 'lst-col-status')}>
              {column}
            </TableHead>
          ))}
          {config.ordered && (
            <TableHead className="lst-col-order">
              <span className="sr-only">Order</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, index) => {
          const title = rowTitle(item);
          const cells = rowCells(collection, item, formatLabel);
          const selling = config.selling ? sellingSummary(item.selling) : '';
          // Phone second line: secondary text, price and For sale online; the item type stays on wide screens.
          const phoneSelling = !config.selling ? [] : item.selling ? selling.split(' · ').slice(1) : [selling];
          const catalogNumber = typeof item.data.catalog_number === 'string' ? item.data.catalog_number : '';
          const href = `/content/?collection=${collection}&id=${encodeURIComponent(item.id)}`;
          const neighbour = (offset: number) => items[index + offset]?.id;
          return (
            <TableRow
              key={item.id}
              className="lst-row"
              data-moved={((order.kind === 'saving' || order.kind === 'saved') && order.id === item.id) || undefined}
            >
              <TableCell className="lst-cell-title">
                <div className="lst-title-cell">
                  {!config.ordered && <Thumb item={item} base={base} />}
                  <div className="min-w-0">
                    <div className="lst-title-line">
                      <a
                        className="lst-row-link"
                        href={href}
                        data-staff-row={item.id}
                        onClick={(event) => {
                          if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
                          event.preventDefault();
                          onOpen(item);
                        }}
                      >
                        {title}
                      </a>
                      <span className="lst-phone-status">
                        <StatusWord state={item.publicationState} />
                      </span>
                    </div>
                    {catalogNumber && <span className="lst-note lst-hide-phone">{catalogNumber}</span>}
                    <span className="lst-phone-sub">{[...cells, ...phoneSelling].filter(Boolean).join(' · ')}</span>
                  </div>
                </div>
              </TableCell>
              {cells.map((cell, cellIndex) => (
                <TableCell key={cellIndex} className="lst-cell-muted lst-hide-phone">
                  {cell}
                </TableCell>
              ))}
              {config.selling && (
                <TableCell className={cn('lst-cell-muted lst-hide-phone', !item.selling && 'lst-not-for-sale')}>
                  {selling}
                </TableCell>
              )}
              <TableCell className="lst-col-status lst-hide-phone">
                <StatusWord state={item.publicationState} />
              </TableCell>
              {config.ordered && (
                <TableCell className="lst-col-order">
                  <div className="lst-move">
                    {(
                      [
                        ['up', -1, ArrowUp],
                        ['down', 1, ArrowDown],
                      ] as const
                    ).map(([direction, offset, Icon]) => {
                      const target = neighbour(offset);
                      return (
                        <Button
                          key={direction}
                          variant="ghost"
                          size="icon"
                          data-move={`${item.id}:${direction}`}
                          disabled={orderBlocked || !target}
                          aria-disabled={orderBusy || undefined}
                          aria-label={`Move ${title} ${direction}`}
                          onClick={() => target && onMove(item.id, target, direction)}
                        >
                          <Icon aria-hidden="true" />
                        </Button>
                      );
                    })}
                  </div>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export default function ContentList({
  icons: { Plus, Search },
  base,
  collection,
  read,
  criteria,
  paging,
  headingRef,
  notice,
  add,
  onCriteria,
  onReset,
  onTurn,
  onRetry,
  onOpen,
  onReload,
}: {
  /** Plus and Search come from ContentApp, which keeps the shell's shared icon chunk whole (Overview budget). */
  icons: { Plus: LucideIcon; Search: LucideIcon };
  base: string;
  collection: StaffListCollection;
  read: ListRead;
  criteria: ListCriteria;
  paging: Paging;
  headingRef: RefObject<HTMLHeadingElement | null>;
  notice?: ReactNode;
  /** In-app Add for Artists, News, Shows and Social links; Releases and Distro & merch open item setup. */
  add: { onAdd(): void; disabled: boolean } | null;
  onCriteria(patch: Partial<ListCriteria>): void;
  onReset(): void;
  onTurn(direction: 'previous' | 'next' | 'first'): void;
  onRetry(): void;
  onOpen(item: StaffListItem): void;
  onReload(): Promise<unknown>;
}) {
  const config = listConfigs[collection];
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [order, setOrder] = useState<OrderEdit>({ kind: 'idle' });
  const saving = useRef(false);
  const movedFocus = useRef<{ id: string; direction: MoveDirection } | null>(null);
  const page = shownPage(read);
  const narrowed = !!criteria.q.trim() || (config.catalogFilters && (criteria.area !== 'all' || !!criteria.format));
  const sorted = config.sorted && criteria.sort !== defaultListSort;
  const filtered = narrowed || sorted;
  const sheetFilters =
    (sorted ? 1 : 0) + (config.catalogFilters ? (criteria.area !== 'all' ? 1 : 0) + (criteria.format ? 1 : 0) : 0);
  const showTools = read.kind !== 'empty';
  const actions = adds[collection].map((action) => (action.href ? action : { ...action, ...add }));
  const orderReason = config.ordered && page ? moveBlock(!!criteria.q.trim(), page.total) : '';
  const orderBusy = order.kind === 'saving' || read.kind === 'loading';

  // After a save or a failure, focus returns to the moved row: its Move button, the other one, or its link.
  useEffect(() => {
    const moved = movedFocus.current;
    if (!moved || orderBusy) return;
    movedFocus.current = null;
    const id = CSS.escape(moved.id);
    const directions = moved.direction === 'down' ? ['down', 'up'] : ['up', 'down'];
    [...directions.map((direction) => `[data-move="${id}:${direction}"]:not(:disabled)`), `[data-staff-row="${id}"]`]
      .map((selector) => document.querySelector<HTMLElement>(selector))
      .find(Boolean)
      ?.focus();
  }, [order, orderBusy]);

  async function move(id: string, targetId: string, direction: MoveDirection) {
    // One guard for the Move buttons and Retry: no second move, and none on a searched, loading or capped list.
    if (!page || saving.current || orderBusy || orderReason) return;
    if (collection !== 'navigation' && collection !== 'socials') return;
    saving.current = true;
    movedFocus.current = { id, direction };
    setOrder({ kind: 'saving', id });
    const reloaded = (reason: string) => onReload().then(() => setOrder({ kind: 'failed', reason }));
    try {
      if (await saveLinkOrder(base, collection, page.items, page.total, id, targetId)) {
        await onReload();
        setOrder({ kind: 'saved', id });
      } else await reloaded('This link is no longer in the list, so the list was reloaded. The order was not saved.');
    } catch (error) {
      const code = error instanceof StaffLinkOrderError ? error.code : null;
      if (code === 'order_conflict')
        await reloaded('These links changed elsewhere, so the list was reloaded. The order was not saved.');
      else
        setOrder({
          kind: 'failed',
          reason:
            code === 'publication_in_progress'
              ? 'The website is updating. Try again when it finishes.'
              : 'The order was not saved.',
          retry: () => void move(id, targetId, direction),
        });
    } finally {
      saving.current = false;
    }
  }

  return (
    <section className="staff-page lst-page" aria-labelledby="lst-heading">
      <style href="staff-content-lists" precedence="staff-feature">
        {listStyles}
      </style>
      <header className="lst-titlebar">
        <div>
          <h1 id="lst-heading" ref={headingRef} tabIndex={-1} className="staff-page-title outline-none">
            {config.name}
          </h1>
          {/* The title line counts the whole collection, never the page or the filtered rows. */}
          {page && <p className="lst-total">{plural(page.total, config.one, config.many)}</p>}
        </div>
        {actions.length > 0 && (
          <div className="lst-adds">
            {actions.map((action, index) =>
              action.href ? (
                <Button key={action.label} variant={index ? 'outline' : 'default'} asChild>
                  <a href={action.href}>
                    <Plus aria-hidden="true" />
                    {action.label}
                  </a>
                </Button>
              ) : (
                <Button key={action.label} disabled={action.disabled} onClick={() => action.onAdd?.()}>
                  <Plus aria-hidden="true" />
                  {action.label}
                </Button>
              ),
            )}
          </div>
        )}
      </header>

      {showTools && (
        <div className="lst-toolbar" role="search">
          <InputGroup className="lst-search lst-control">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={`Search ${config.name.toLowerCase()}`}
              placeholder={`Search ${config.name.toLowerCase()}…`}
              maxLength={200}
              value={criteria.q}
              onChange={(event) => onCriteria({ q: event.target.value })}
            />
          </InputGroup>
          <div className="lst-hide-phone lst-tool-group">
            {config.catalogFilters && <CatalogSelects criteria={criteria} onCriteria={onCriteria} />}
            {config.sorted && <SortSelect value={criteria.sort} onChange={(sort) => onCriteria({ sort })} />}
            {filtered && read.kind !== 'no-results' && (
              <Button variant="ghost" onClick={onReset}>
                <X aria-hidden="true" />
                Reset filters
              </Button>
            )}
          </div>
          {(config.sorted || config.catalogFilters) && (
            <Button variant="outline" className="lst-phone-only" onClick={() => setFiltersOpen(true)}>
              <SlidersHorizontal aria-hidden="true" />
              {sheetFilters ? `Filters · ${sheetFilters}` : 'Filters'}
            </Button>
          )}
        </div>
      )}

      {notice}

      {config.ordered && order.kind === 'saved' && (
        <p className="lst-order-line" role="status">
          <Check aria-hidden="true" />
          Order saved. Publish from Review changes.
        </p>
      )}
      {config.ordered && order.kind === 'saving' && (
        <p className="lst-order-line" role="status">
          Saving the order…
        </p>
      )}
      {config.ordered && order.kind === 'failed' && (
        <div className="lst-order-line lst-order-failed" role="alert">
          <span>{order.reason}</span>
          {order.retry && (
            <Button variant="outline" size="sm" onClick={order.retry}>
              <RefreshCw aria-hidden="true" />
              Retry
            </Button>
          )}
        </div>
      )}
      {orderReason && read.kind !== 'no-results' && <p className="lst-order-line">{orderReason}</p>}

      {page && read.kind !== 'no-results' && (
        <>
          <div className="lst-frame" aria-busy={read.kind === 'loading'}>
            <ListTable
              base={base}
              collection={collection}
              config={config}
              items={page.items}
              order={order}
              orderBlocked={!!orderReason}
              orderBusy={orderBusy}
              onOpen={onOpen}
              onMove={(id, targetId, direction) => void move(id, targetId, direction)}
            />
          </div>
          {(!config.ordered || paging.previous || paging.next || paging.first) && (
            <Pager
              page={page}
              total={resultTotal(page, narrowed)}
              paging={paging}
              busy={read.kind === 'loading'}
              onTurn={onTurn}
            />
          )}
        </>
      )}
      {read.kind === 'loading' && !page && (
        <div className="lst-message" role="status">
          <p>Loading {config.many}…</p>
        </div>
      )}
      {read.kind === 'empty' && (
        <div className="lst-message">
          <p>No {config.many} yet.</p>
        </div>
      )}
      {read.kind === 'no-results' && (
        <div className="lst-message">
          <p>
            {criteria.q.trim()
              ? `No ${config.many} match “${criteria.q.trim()}”.`
              : `No ${config.many} match these filters.`}
          </p>
          <Button variant="outline" onClick={onReset}>
            <X aria-hidden="true" />
            Reset filters
          </Button>
        </div>
      )}
      {read.kind === 'failed' && (
        <div className="lst-message" role="alert">
          <p>
            The {config.many} could not be read. {read.reason}
          </p>
          <Button variant="outline" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}
      {filtersOpen && (
        <Suspense fallback={null}>
          <ListFilters
            config={config}
            criteria={criteria}
            onCriteria={onCriteria}
            {...(filtered ? { onReset } : {})}
            onClose={() => setFiltersOpen(false)}
          />
        </Suspense>
      )}
    </section>
  );
}
