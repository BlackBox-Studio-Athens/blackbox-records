// Loaded on demand: the release and distro record page. Sections column on the left; Website (with the last
// publication), Price and Stock on the right; one More menu; Preview and Edit price open as side sheets.
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Check, Copy, Ellipsis, Eye, History, Pencil, RefreshCw, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import './record-page.css';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';
import { requestPublicationHistory } from '../../lib/publication-history-events';
import type { ContentPublication } from '../../lib/backend/content-publication-api';
import type { EditorialRecord } from '../../lib/backend/editorial-api';
import {
  createInternalStockApi,
  InternalStockApiError,
  type CatalogItemPublishDetail,
  type CatalogSellingDetail,
  type InternalStockDetail,
} from '../../lib/backend/internal-stock-api';
import {
  describePrice,
  draftLookup,
  formatEuro,
  startItemPublication,
  type DraftLookup,
  type ItemCommerce,
  type PriceDraft,
  type ShopStatus,
} from '../../lib/item-commerce';
import { usePublicationPolling } from '../publication/PublicationStatus';
import type { ContentValidation } from '../publication/content-validation';
import { itemPublicationState, type ItemPublicationStatus } from '../stock/ItemPublication';
import { distroCards, releaseCards } from './collection-cards';
import { takeRecordRead } from './record-reads';

// The price editor loads when its sheet opens, not with the record page.
const ItemPriceEditor = lazy(() => import('../stock/ItemPriceEditor'));
import { cardState, RecordSection, type RecordSections } from './EditorCards';
import type { EditorDialog, EditorPhase } from './editor-state';
import { freshData, type FreshData } from '../../lib/staff-query';
import {
  changedSections,
  entryPublication,
  nameList,
  saveState,
  sectionState,
  sectionTitle,
  shopUpdate,
  websiteAction,
  websiteState,
  type RecordCollection,
  type SaveInput,
  type SaveState,
  type WebsiteState,
} from './record-state';

const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (at: number) =>
  new Date(at).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Ships around November 2026 / ships late November 2026 / ships 12 Nov 2026. */
function shipsText(stock: InternalStockDetail | null) {
  const estimate = stock?.stock.preorder?.shipEstimate;
  if (!estimate) return 'Pre-order';
  if (estimate.kind === 'date')
    return `Pre-order, ships ${new Date(`${estimate.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const month = new Date(`${estimate.month}-15T12:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });
  return `Pre-order, ships ${estimate.part ? `${estimate.part} ` : 'around '}${month}`;
}

type Selling = NonNullable<EditorialRecord['selling']>;

/** Selling, stock and the retained shop update of the open item. */
function useRecordCommerce({
  base,
  item,
  onCommerce,
  onSummary,
}: {
  base: string;
  item: EditorialRecord;
  onCommerce(commerce: ItemCommerce): void;
  onSummary(item: EditorialRecord): void;
}) {
  const api = createInternalStockApi({ backendBaseUrl: base });
  const [read, setRead] = useState<
    | { kind: 'loading' }
    | { kind: 'failed' }
    | {
        kind: 'ready';
        selling: Selling | null;
        draft: DraftLookup;
        /** The selling read; the price editor writes only from a fresh one. */
        readiness: FreshData<CatalogSellingDetail> | null;
        stock: InternalStockDetail | null;
      }
  >({ kind: 'loading' });
  const [priceDraft, setPriceDraft] = useState<PriceDraft | null>(item.priceDraft ?? null);
  const [shop, setShop] = useState<ItemPublicationStatus | null>(null);
  const [publication, setPublication] = useState<CatalogItemPublishDetail | null>(null);
  const sequence = useRef(0);
  const collection = item.collection === 'distro' ? 'distro' : 'releases';

  const checkShop = useCallback(
    async (variantId: string, opened?: unknown) => {
      try {
        const detail = opened === undefined ? await api.readPublication(variantId) : await api.parsePublication(opened);
        setPublication(detail);
        setShop(itemPublicationState(detail));
      } catch (error) {
        // 409 "Item setup is incomplete": the item was never sent to the shop, so Publish stays available.
        setShop(
          error instanceof InternalStockApiError && error.status === 409
            ? { kind: 'not-published' }
            : { kind: 'unknown' },
        );
      }
    },
    [base],
  );

  const load = useCallback(async () => {
    const request = ++sequence.current;
    setRead({ kind: 'loading' });
    try {
      // The record page's first summary and selling state come from its opening read; a refresh reads again.
      const opened = takeRecordRead(base, collection, item.id, 'commerce', 'record-page');
      const page =
        (await takeRecordRead(base, collection, item.id, 'summary', 'record-page')) ??
        (await (
          await import('../../lib/backend/editorial-api')
        ).editorialRequest<{ items: EditorialRecord[] }>(
          base,
          `blackbox/workspace?${new URLSearchParams({ collection, id: item.id })}`,
        ));
      const fresh = page.items.find((record) => record.id === item.id);
      if (!fresh) throw new Error('Item is unavailable.');
      if (request !== sequence.current) return;
      onSummary(fresh);
      setPriceDraft(fresh.priceDraft ?? null);
      const selling = fresh.selling ?? null;
      const commerce = opened && (await opened);
      const combined = selling && commerce?.variantId === selling.variantId ? commerce : null;
      // Unavailable parts keep their existing states: no selling fails the read, no stock shows none.
      if (combined && combined.selling.kind !== 'ready') throw new Error('Selling is unavailable.');
      const [readiness, stock] = combined
        ? [
            combined.selling.kind === 'ready' ? (combined.selling.value as CatalogSellingDetail) : null,
            combined.stock.kind === 'ready' ? (combined.stock.value as InternalStockDetail) : null,
          ]
        : selling
          ? await Promise.all([api.readSelling(selling.variantId), api.readStock(selling.variantId).catch(() => null)])
          : [null, null];
      if (request !== sequence.current) return;
      setRead({
        kind: 'ready',
        selling,
        draft: draftLookup(fresh),
        readiness: readiness && freshData(readiness),
        stock,
      });
      // An unavailable shop state reads again on its own, which tells "never sent to the shop" (409) apart.
      if (selling)
        void checkShop(
          selling.variantId,
          combined?.publication.kind === 'ready' ? combined.publication.value : undefined,
        );
    } catch {
      if (request === sequence.current) setRead({ kind: 'failed' });
    }
  }, [base, item.id, collection]);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('staff:item-published', refresh);
    return () => {
      sequence.current++;
      window.removeEventListener('staff:item-published', refresh);
    };
  }, [load]);

  const ready = read.kind === 'ready' ? read : null;
  const selling = ready?.selling ?? null;
  const readiness = ready?.readiness?.value ?? null;
  const livePrice = readiness?.state === 'ready' ? readiness.detail.price : null;
  const availability = selling?.catalogAvailability;
  const shopStatus: ShopStatus =
    availability === 'published'
      ? 'on_sale'
      : availability === 'withheld' && (livePrice || priceDraft)
        ? 'ready_to_sell'
        : 'not_ready';
  useEffect(() => {
    if (read.kind === 'failed') return onCommerce({ status: 'unavailable' });
    if (!selling || !readiness) return onCommerce({ status: read.kind === 'ready' ? 'unavailable' : 'loading' });
    onCommerce({
      status: 'ready',
      state: {
        variantId: selling.variantId,
        shop: shopStatus,
        requiresLiveConfirmation:
          readiness.state === 'ready'
            ? readiness.detail.requiresLiveConfirmation
            : readiness.state === 'setup_required'
              ? readiness.requiresLiveConfirmation
              : false,
        livePrice,
        priceDraft,
      },
    });
  }, [read, selling, readiness, priceDraft, shopStatus, livePrice, onCommerce]);

  const polling = usePublicationPolling(shop?.kind === 'running' && selling ? selling.variantId : '', async () => {
    if (selling) await checkShop(selling.variantId);
  });

  async function retryShop() {
    if (!selling) return;
    setShop({ kind: 'publishing' });
    try {
      await startItemPublication(base, api, selling.variantId);
    } catch {
      /* The read below reports where the update stands. */
    }
    await checkShop(selling.variantId);
  }

  return {
    read,
    selling,
    readiness,
    livePrice,
    priceDraft,
    setPriceDraft,
    shop: polling.paused ? ({ kind: 'unknown' } as const) : shop,
    publication,
    checkShop: () => (selling ? (polling.paused ? polling.check() : checkShop(selling.variantId)) : Promise.resolve()),
    retryShop,
    reload: load,
  };
}

export type RecordPageProps = {
  base: string;
  collection: RecordCollection;
  item: EditorialRecord;
  revision: string;
  title: string;
  data: Record<string, unknown>;
  validation: ContentValidation;
  publishPressed: boolean;
  /** Stored fields saved and not on the website, or null while that read is unavailable. */
  changedFields: readonly string[] | null;
  /** Null for a blank new entry, which has nothing to save yet. The page adds the conflict and update facts. */
  save: Omit<SaveInput, 'conflict' | 'updating'> | null;
  phase: EditorPhase;
  /** One message at a time in the Website card, such as a conflict or a discard result. */
  message: string;
  publications: readonly ContentPublication[];
  publicationUnconfirmed: boolean;
  dialog: EditorDialog;
  canDiscardUnsaved: boolean;
  canDiscardSaved: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  /** The sections column, rendered by ContentFields. */
  sections(record: RecordSections): ReactNode;
  onDialog(dialog: EditorDialog): void;
  onRetrySave(): void;
  onPublish(): void;
  /** Reads the publication list and the entry summary again. */
  onCheckPublications(): Promise<void>;
  onCommerce(commerce: ItemCommerce): void;
  onLeaveGuard(guard: (() => boolean) | null): void;
  onSummary(item: EditorialRecord): void;
};

export default function RecordPage(props: RecordPageProps) {
  const { collection, item, data, validation } = props;
  const commerce = useRecordCommerce({
    base: props.base,
    item,
    onCommerce: props.onCommerce,
    onSummary: props.onSummary,
  });
  const priceGuard = useRef<(() => boolean) | null>(null);
  const registerPrice = useCallback((guard: (() => boolean) | null) => {
    priceGuard.current = guard;
  }, []);
  const { onLeaveGuard } = props;
  useEffect(() => {
    onLeaveGuard(() => priceGuard.current?.() ?? true);
    return () => onLeaveGuard(null);
  }, [onLeaveGuard]);
  // The record read names the artist for the title line at first paint; a newly picked artist replaces it.
  const [artist, setArtist] = useState(item.artistTitle ?? '');
  useEffect(() => {
    // A fresh record read, such as after a discard, names the artist again; a save's result carries no name.
    if (item.artistTitle !== undefined) setArtist(item.artistTitle ?? '');
  }, [item.artistTitle]);

  const cards = collection === 'releases' ? releaseCards : distroCards;
  const changedIds = props.changedFields ? changedSections(collection, props.changedFields) : [];
  const changed = new Set<string>(changedIds);
  const attention = cards.filter(
    (card) =>
      sectionState(cardState(card.paths, data, validation), changed.has(card.id), props.publishPressed)?.word ===
      'attention',
  );
  const changedTitles = changedIds.map((id) => sectionTitle(collection, id));
  const { latest, state: publication } = entryPublication(props.publications, item.id, props.publicationUnconfirmed);
  const website = websiteState({
    // An entry that was never saved is a draft before the summary read names its state.
    publicationState: item.id ? item.publicationState : 'draft',
    summaryFailed: commerce.read.kind === 'failed',
    changed: [...changedTitles, ...(commerce.priceDraft ? ['Price'] : [])],
    shop: shopUpdate(commerce.shop),
    publication,
  });
  // A content publication started here, in /review/ or in another tab settles without a reload.
  const { onCheckPublications } = props;
  usePublicationPolling(
    item.id && (publication.kind === 'pending' || item.publicationState === 'pending') ? item.id : '',
    onCheckPublications,
  );
  const sells = !!commerce.selling;
  const blank = !item.id;
  const sectionGroup = `${collection === 'releases' ? 'release' : 'distro'}-${item.id || 'new'}`;
  const meta = (
    collection === 'releases' ? [artist, data.catalog_number] : [data.artist_or_label, data.catalog_number, data.format]
  ).filter((part): part is string => typeof part === 'string' && !!part);

  return (
    <div className="rec-page">
      <TitleRow
        title={props.title}
        meta={meta}
        save={
          props.save
            ? saveState({
                ...props.save,
                conflict: props.phase.kind === 'conflict',
                updating: item.publicationState === 'pending',
              })
            : { kind: 'nothing' }
        }
        blank={blank}
        headingRef={props.headingRef}
        onRetrySave={props.onRetrySave}
        menu={
          <MoreMenu
            title={props.title}
            changed={changedTitles}
            canDiscardUnsaved={props.canDiscardUnsaved}
            canDiscardSaved={props.canDiscardSaved}
            sells={sells}
            published={!!item.publicationState && item.publicationState !== 'draft'}
            onDialog={props.onDialog}
          />
        }
      />
      <div className="rec-grid">
        <div className="rec-sections-frame" aria-label="Sections" role="group">
          {props.sections({ changed, publishPressed: props.publishPressed, blank: !item.id, onArtist: setArtist })}
          <RecordSection name={sectionGroup} id="technical" title="Technical details" summary="Identifiers for support">
            <TechnicalDetails
              collection={collection}
              item={item}
              revision={props.revision}
              latest={latest}
              publication={commerce.publication}
              readiness={commerce.readiness}
            />
          </RecordSection>
        </div>
        <aside className="rec-summary" aria-label="Summary">
          <WebsiteCard
            website={website}
            sells={sells}
            blank={blank}
            // Validation code loads on demand; an unloaded result is invalid with no issues.
            ready={validation.valid || validation.issues.length > 0}
            phase={props.phase}
            message={
              props.message ||
              (props.publishPressed && attention.length
                ? `${plural(attention.length, 'section needs', 'sections need')} attention: ${nameList(attention.map((card) => card.title))}. The first one is open.`
                : '')
            }
            onPublish={props.onPublish}
            onRetry={() =>
              website.kind !== 'on-website' && commerce.shop?.kind === 'failed'
                ? commerce.retryShop()
                : props.onPublish()
            }
            onCheckAgain={() => {
              void props.onCheckPublications();
              void commerce.checkShop();
            }}
            onPreview={() => props.onDialog({ kind: 'preview' })}
            last={
              <LastPublication
                latest={latest}
                neverPublished={!item.id || item.publicationState === 'draft'}
                onHistory={() => requestPublicationHistory({ collection, ...(item.id ? { recordId: item.id } : {}) })}
              />
            }
          />
          <div className="rec-summary-rest">
            <PriceCard commerce={commerce} item={item} onEdit={() => props.onDialog({ kind: 'price' })} />
            <StockCard commerce={commerce} />
          </div>
        </aside>
      </div>
      <Sheet
        open={props.dialog.kind === 'price'}
        onOpenChange={(open) => props.onDialog(open ? { kind: 'price' } : { kind: 'none' })}
      >
        <SheetContent className="cms-surface rec-sheet w-full sm:max-w-[480px]">
          <SheetHeader className="rec-sheet-head">
            <SheetTitle>Edit price</SheetTitle>
            <SheetDescription>
              {props.title}
              {commerce.selling?.itemType ? ` · ${commerce.selling.itemType}` : ''}
            </SheetDescription>
          </SheetHeader>
          <PriceSheetBody
            base={props.base}
            collection={collection}
            item={item}
            commerce={commerce}
            registerPrice={registerPrice}
            onCheckAndPublish={() => {
              if (priceGuard.current && !priceGuard.current()) return false;
              props.onDialog({ kind: 'none' });
              props.onPublish();
              return true;
            }}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}

function TitleRow({
  title,
  meta,
  save,
  blank,
  headingRef,
  onRetrySave,
  menu,
}: {
  title: string;
  meta: readonly string[];
  save: SaveState;
  blank: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onRetrySave(): void;
  menu: ReactNode;
}) {
  const parts: ReactNode[] = [...meta];
  switch (save.kind) {
    case 'nothing':
      break;
    case 'saving':
      parts.push('Saving…');
      break;
    case 'saved':
      parts.push(`Saved ${clock(save.at)}`);
      break;
    case 'not-saved':
      parts.push(
        <span key="not-saved" className="rec-not-saved">
          <TriangleAlert aria-hidden="true" />
          {/* One line: a failed save names its error; a blocked save names its reason and what to do. */}
          Not saved: {save.retry ? save.help || save.reason : [save.reason, save.help].filter(Boolean).join('. ')}
          {save.retry && (
            <Button variant="ghost" size="sm" className="rec-inline-action" onClick={onRetrySave}>
              <RefreshCw aria-hidden="true" />
              Retry
            </Button>
          )}
        </span>,
      );
      break;
    default:
      save satisfies never;
  }
  if (blank) parts.push('Fill in the required details, then publish.');
  return (
    <header className="rec-title">
      <div className="min-w-0">
        <h1 ref={headingRef} tabIndex={-1} className="staff-page-title outline-none">
          {title}
        </h1>
        <p className="rec-meta">
          {parts.map((part, index) => (
            <span key={index}>
              {index > 0 && (
                <span aria-hidden="true" className="rec-sep">
                  {' · '}
                </span>
              )}
              {part}
            </span>
          ))}
        </p>
        {/* Announces only a failed or blocked save, not every autosave. */}
        <p role="status" className="sr-only">
          {save.kind === 'not-saved' ? `Not saved: ${save.reason}. ${save.help}` : ''}
        </p>
      </div>
      {menu}
    </header>
  );
}

function MoreMenu({
  title,
  changed,
  canDiscardUnsaved,
  canDiscardSaved,
  sells,
  published,
  onDialog,
}: {
  title: string;
  /** Section titles with saved changes; Discard never touches the price draft. */
  changed: readonly string[];
  canDiscardUnsaved: boolean;
  canDiscardSaved: boolean;
  sells: boolean;
  published: boolean;
  onDialog(dialog: EditorDialog): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Unavailable items stay focusable (aria-disabled), so keyboard and screen reader users reach their reason.
  const item = (available: boolean, dialog: EditorDialog) => ({
    'aria-disabled': !available || undefined,
    onSelect(event: Event) {
      if (!available) return event.preventDefault();
      // The confirmation returns focus to the More button, not to this item, which closes with the menu.
      trigger.current?.focus();
      onDialog(dialog);
    },
  });
  const discardSaved = !sells && canDiscardSaved;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          variant="outline"
          size="icon"
          className="size-11"
          aria-label={`More actions for ${title}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="cms-surface rec-menu">
        <DropdownMenuItem className="rec-menu-item" {...item(canDiscardUnsaved, { kind: 'discard-unsaved' })}>
          <Undo2 aria-hidden="true" />
          <span>
            Discard unsaved changes
            <small>{canDiscardUnsaved ? 'Your last edits, not saved yet' : 'Nothing unsaved'}</small>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="rec-menu-item"
          variant="destructive"
          {...item(discardSaved, { kind: 'discard-saved' })}
        >
          <Undo2 aria-hidden="true" />
          <span>
            Discard saved changes
            <small>
              {sells
                ? 'Not available for an item on sale'
                : canDiscardSaved
                  ? `${changed.length ? nameList(changed) : 'Saved changes'} go back to the website version`
                  : 'Nothing saved to discard'}
            </small>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem className="rec-menu-item" variant="destructive" {...item(false, { kind: 'trash' })}>
          <Trash2 aria-hidden="true" />
          <span>
            Move to trash
            <small>
              {published
                ? 'A catalog entry on the website stays in the catalog'
                : 'Catalog entries cannot be moved to the trash here'}
            </small>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WebsiteCard({
  website,
  sells,
  blank,
  ready,
  phase,
  message,
  onPublish,
  onRetry,
  onCheckAgain,
  onPreview,
  last,
}: {
  website: WebsiteState;
  sells: boolean;
  blank: boolean;
  /** Validation has loaded, so Publish can show what is missing. */
  ready: boolean;
  phase: EditorPhase;
  message: string;
  onPublish(): void;
  onRetry(): void;
  onCheckAgain(): void;
  onPreview(): void;
  /** The last publication line with its Publication history link. */
  last: ReactNode;
}) {
  const busy = phase.kind !== 'idle';
  let word: ReactNode;
  let detail: ReactNode;
  const problemLine = (problem: NonNullable<Extract<WebsiteState, { kind: 'draft' }>['problem']>) => {
    switch (problem.kind) {
      case 'failed':
        return (
          <p className="rec-card-message rec-failed" role="alert">
            The website update{problem.at === null ? '' : ` at ${clock(problem.at)}`} failed. Retry sends the same saved
            changes.
          </p>
        );
      case 'needs-review':
        return (
          <p className="rec-card-message" role="alert">
            A label administrator must review the last shop update. You can still publish your saved changes.
          </p>
        );
      default:
        return problem satisfies never;
    }
  };
  switch (website.kind) {
    case 'loading':
      word = <span className="rec-word-placeholder" aria-hidden="true" />;
      break;
    case 'draft':
      word = 'Draft';
      detail = website.problem ? (
        problemLine(website.problem)
      ) : blank ? (
        <p id="rec-publish-reason">Never published. Fill in the required details first; they save as you type.</p>
      ) : (
        <p>Never published.</p>
      );
      break;
    case 'unpublished':
      word = 'Unpublished changes';
      detail = website.problem ? (
        problemLine(website.problem)
      ) : (
        <p>
          {website.changed.length
            ? `${nameList(website.changed)} ${website.changed.length > 1 ? 'are' : 'is'} saved, not on the website yet.`
            : 'Saved changes are not on the website yet.'}
        </p>
      );
      break;
    case 'updating':
      word = (
        <>
          <RefreshCw aria-hidden="true" className="staff-spin" />
          Updating website…
        </>
      );
      detail = <p>{website.since === null ? '' : `Started ${clock(website.since)}. `}You can leave this page.</p>;
      break;
    case 'check-needed':
      word = (
        <>
          <TriangleAlert aria-hidden="true" />
          Check needed
        </>
      );
      detail = (
        <p>
          We could not confirm the last publish{website.since === null ? '' : ` of ${clock(website.since)}`}. Check
          again before publishing again.
        </p>
      );
      break;
    case 'on-website':
      word = (
        <>
          <Check aria-hidden="true" />
          On the website
        </>
      );
      break;
    default:
      return website satisfies never;
  }
  const kind = websiteAction(website);
  let action: ReactNode = null;
  switch (kind) {
    case 'publish':
      action = (
        <Button
          className="rec-primary min-h-11"
          disabled={busy || blank || !ready}
          aria-describedby={blank ? 'rec-publish-reason' : undefined}
          onClick={onPublish}
        >
          {phase.kind === 'preparing' ? 'Saving draft…' : sells ? 'Check and publish' : 'Publish'}
        </Button>
      );
      break;
    case 'retry':
      action = (
        <Button className="rec-primary min-h-11" disabled={busy} onClick={onRetry}>
          <RefreshCw aria-hidden="true" />
          Retry
        </Button>
      );
      break;
    case 'check-again':
      action = (
        <Button className="rec-primary min-h-11" onClick={onCheckAgain}>
          <RefreshCw aria-hidden="true" />
          Check again
        </Button>
      );
      break;
    case 'none':
      break;
    default:
      kind satisfies never;
  }
  return (
    <section
      className="rec-card rec-website"
      aria-labelledby="rec-website-title"
      data-kind={website.kind}
      data-failed={kind === 'retry' || undefined}
    >
      <h2 id="rec-website-title" className="rec-card-label">
        Website
      </h2>
      <p className="rec-word" role="status">
        {word}
      </p>
      <div className="rec-card-detail">
        {message ? (
          <p className="rec-card-message" role="alert">
            {message}
          </p>
        ) : (
          detail
        )}
      </div>
      <div className="rec-card-actions">
        {action}
        <Button variant="ghost" className="rec-preview-button min-h-11" disabled={blank} onClick={onPreview}>
          <Eye aria-hidden="true" />
          Preview
        </Button>
      </div>
      {last}
    </section>
  );
}

type Commerce = ReturnType<typeof useRecordCommerce>;

/** Shop status words from the ledger; a retired or withheld item is not sold on the website. */
const shopWord = (availability: string) =>
  availability === 'published' ? 'In the shop' : availability === 'retired' ? 'Retired' : 'Not on sale yet';

function PriceCard({ commerce, item, onEdit }: { commerce: Commerce; item: EditorialRecord; onEdit(): void }) {
  const { read, selling, readiness, livePrice, priceDraft } = commerce;
  let body: ReactNode;
  if (!item.id) body = <p className="rec-muted">Save the title first to set up price and stock.</p>;
  else if (read.kind === 'loading') body = <p className="rec-muted">Loading selling details…</p>;
  else if (read.kind === 'failed')
    body = (
      <>
        <p className="rec-muted">Selling details could not be read.</p>
        <div className="rec-card-actions">
          <Button variant="outline" className="min-h-11" onClick={() => void commerce.reload()}>
            <RefreshCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      </>
    );
  else if (!selling)
    body = (
      <>
        <p className="rec-muted">No selling price yet. This entry is on the website only.</p>
        <div className="rec-card-actions">
          <Button variant="outline" className="min-h-11" asChild>
            <a
              href={`/items/new/?${new URLSearchParams({ collection: item.collection === 'distro' ? 'distro' : 'releases', id: item.id })}`}
            >
              Set up selling
            </a>
          </Button>
        </div>
      </>
    );
  else {
    const live = livePrice
      ? describePrice(livePrice)
      : typeof selling.amountMinor === 'number'
        ? formatEuro(selling.amountMinor)
        : null;
    const editable = readiness?.state !== 'blocked' || ['resume', 'price_change'].includes(readiness.action);
    const onSale = selling.catalogAvailability === 'published';
    // A price on sale with no draft needs no note: the price above is the website price.
    const note = [
      readiness?.state === 'blocked' && !editable
        ? readiness.reason
        : selling.catalogAvailability === 'retired'
          ? 'Shoppers cannot buy it on the website.'
          : priceDraft
            ? live && onSale
              ? `Shoppers see ${live} until you publish.`
              : 'The new price goes on the website when you publish.'
            : !live
              ? 'Set the first price, then publish.'
              : onSale
                ? ''
                : 'Shoppers cannot buy it yet.',
      onSale && selling.preorderOpen ? `${shipsText(read.kind === 'ready' ? read.stock : null)}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    body = (
      <>
        <p className="rec-price">
          <span>{live ?? 'No price yet'}</span>
          {priceDraft && (
            <span className="rec-price-draft">
              <span aria-hidden="true">→</span> {describePrice(priceDraft.price)} <small>draft</small>
            </span>
          )}
        </p>
        <p className="rec-shop">{shopWord(selling.catalogAvailability)}</p>
        {note && <p className="rec-muted">{note}</p>}
        {editable && (
          <div className="rec-card-actions">
            <Button variant="outline" className="min-h-11" onClick={onEdit}>
              <Pencil aria-hidden="true" />
              Edit price
            </Button>
          </div>
        )}
      </>
    );
  }
  return (
    <section className="rec-card" aria-labelledby="rec-price-title">
      <h2 id="rec-price-title" className="rec-card-label">
        Price
      </h2>
      {body}
    </section>
  );
}

function PriceSheetBody({
  base,
  collection,
  item,
  commerce,
  registerPrice,
  onCheckAndPublish,
}: {
  base: string;
  collection: RecordCollection;
  item: EditorialRecord;
  commerce: Commerce;
  registerPrice(guard: (() => boolean) | null): void;
  onCheckAndPublish(): boolean;
}) {
  const [waiting, setWaiting] = useState(false);
  const read = commerce.read.kind === 'ready' ? commerce.read : null;
  if (!read?.selling || !read.readiness)
    return <p className="rec-sheet-body rec-muted">Selling details are not available. Close this and Retry.</p>;
  return (
    <>
      <div className="rec-sheet-body">
        <Suspense fallback={null}>
          <ItemPriceEditor
            variantId={read.selling.variantId}
            backendBaseUrl={base}
            readiness={read.readiness}
            target={{ collection, recordId: item.id }}
            stored={read.draft}
            onRefresh={commerce.reload}
            onDraftChange={commerce.setPriceDraft}
            onLeaveGuard={registerPrice}
          />
        </Suspense>
        {waiting && (
          <p role="status" className="rec-muted">
            The price draft is still saving. Check and publish again in a moment.
          </p>
        )}
      </div>
      <div className="rec-sheet-foot">
        <Button className="rec-primary min-h-11" onClick={() => setWaiting(!onCheckAndPublish())}>
          Check and publish
        </Button>
      </div>
    </>
  );
}

function StockCard({ commerce }: { commerce: Commerce }) {
  const read = commerce.read.kind === 'ready' ? commerce.read : null;
  if (!read?.selling) return null;
  const detail = read.stock;
  const preorder = !!detail?.stock.preorder?.open;
  const rows: [string, string | number][] = detail
    ? [
        // An open pre-order has no copies in the office yet; For sale and Sold, not sent stay visible.
        ['On hand', preorder ? 'Not here yet' : detail.stock.quantity + detail.owedQuantity],
        ['Sold, not sent', detail.owedQuantity],
        ['For sale', detail.stock.quantity],
        ['For sale online', detail.stock.onlineQuantity],
        ['In checkouts', detail.heldQuantity ?? 0],
      ]
    : [];
  return (
    <section className="rec-card" aria-labelledby="rec-stock-title">
      <div className="rec-card-head">
        <h2 id="rec-stock-title" className="rec-card-label">
          Stock
        </h2>
        <Button variant="link" size="sm" className="rec-card-link" asChild>
          <a href={`/stock/?${new URLSearchParams({ variantId: read.selling.variantId })}`} aria-label="Open stock">
            Open
          </a>
        </Button>
      </div>
      {detail ? (
        <dl className="rec-stock">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="rec-muted">Stock could not be read. Open Stock to see it.</p>
      )}
    </section>
  );
}

function LastPublication({
  latest,
  neverPublished,
  onHistory,
}: {
  latest: ContentPublication | null;
  /** A draft that never reached the website, as opposed to one whose publication is older than the recent list. */
  neverPublished: boolean;
  onHistory(): void;
}) {
  // A live publication needs no word: the card headline above already says where the entry stands.
  const result = (status: ContentPublication['status']) => {
    switch (status) {
      case 'live':
        return '';
      case 'pending':
        return ' · Updating website…';
      case 'failed':
        return ' · Failed';
      default:
        return status satisfies never;
    }
  };
  // A draft says Never published in the card above, so it shows only the history link.
  return (
    <p className="rec-last">
      {latest ? (
        <span>
          Last publication {day(latest.completedAt ?? latest.requestedAt)}
          {result(latest.status)}
        </span>
      ) : (
        !neverPublished && <span>Not in recent publications</span>
      )}
      <Button variant="link" size="sm" className="rec-card-link" onClick={onHistory}>
        <History aria-hidden="true" />
        Publication history
      </Button>
    </p>
  );
}

function TechnicalDetails({
  collection,
  item,
  revision,
  latest,
  publication,
  readiness,
}: {
  collection: RecordCollection;
  item: EditorialRecord;
  revision: string;
  latest: ContentPublication | null;
  publication: CatalogItemPublishDetail | null;
  readiness: CatalogSellingDetail | null;
}) {
  const [copied, setCopied] = useState(false);
  const rows = [
    ['Entry', `${collection} · ${item.id || 'not saved yet'}`],
    ['Saved revision', revision],
    ['Shop item', item.selling?.variantId],
    [
      'Last shop update',
      publication?.pending?.operationId ?? (readiness?.state === 'blocked' ? readiness.operationId : undefined),
    ],
    ['Publication', latest?.id],
    ['Publication stage', latest?.stage],
    ['Failure', latest?.status === 'failed' ? latest.failureReason : undefined],
  ].filter((row): row is [string, string] => !!row[1]);
  const text = rows.map(([label, value]) => `${label}: ${value}`).join('\n');
  return (
    <div className="col-span-full grid gap-3">
      <dl className="rec-tech">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          <Copy aria-hidden="true" />
          {copied ? 'Copied' : 'Copy technical details'}
        </Button>
      </div>
    </div>
  );
}
