import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, MoreHorizontal, RefreshCw, Search, Trash2 } from 'lucide-react';
import { changedPublicationFields, type PublicationReview } from '@blackbox/content-model';
import { onStaffPop, openStaffPage, staffPages, writeStaffLocation } from '../../lib/staff-navigation';
import { readChangesPage } from './review-reads';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group';
import { NativeSelect } from '../ui/native-select';
import { Skeleton } from '../ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';
import {
  editorialRequest,
  EditorialApiError,
  type EditorialList,
  type EditorialRecord,
} from '../../lib/backend/editorial-api';
import { readPublicationReview } from '../../lib/backend/content-publication-api';
import { createInternalStockApi, type CatalogSellingDetail } from '../../lib/backend/internal-stock-api';
import { freshData, freshOnly, fromFresh, readStaffQuery, screenData, useStaffRead } from '../../lib/staff-query';
import { contentSections, type ContentSection } from '../../lib/content-sections';
import { scrollWithLenis } from '../../lib/lenis-scroll';
import {
  describePrice,
  formatEuro,
  itemPublicationCommerce,
  planItemPublication,
  shopIntent,
  type ItemCommerceState,
} from '../../lib/item-commerce';
import { getContentValidation } from './content-validation';
import {
  readSelection,
  saveSelection,
  restorePublication,
  type PublicationSelectionItem,
} from './publication-selection';
import { EntryComparison, publicationFieldLabel } from './PublicationComparison';

// The preview tab loads its code when a member opens it, not with the page.
const ContentPreview = lazy(() => import('./ContentPreview'));
import { publicationRefusal, refusalActionLabel, type RefusalAction } from './publication-refusal';
import {
  phaseRuns,
  publicationPreviewDestination,
  retainedRequest,
  rowSettled,
  type RowRun,
  type RowRuns,
} from './review-phase';
import {
  dropUnpublishedSellingRuns,
  readSellingRuns,
  runItemSteps,
  splitKeptSellingRuns,
  saveSellingRuns,
  type ItemRun,
} from './publication-run';
import { itemRunDeps, useContentPublication } from './use-content-publication';
import { useSavedChangeDiscard } from './use-saved-change-discard';
import {
  Notice,
  RowWord,
  SellingSteps,
  StageTrack,
  Thumb,
  canDiscardSavedChanges,
  changes,
  entryHref,
  key,
  references,
  sellingState,
  stageIndex,
  title,
  barAnnouncement,
  barState,
} from './review-changes-parts';
import './review-changes.css';

type Dependency = PublicationReview['dependencies'][number];
type Commerce = { status: 'loading' } | { status: 'unavailable' } | { status: 'ready'; state: ItemCommerceState };
type Fix = { label: string; href: string };
/** Where a change sits: it needs a decision, it can publish, or it needs fixing first. */
type Placement =
  | { group: 'decision'; kind: 'dependency'; dependencies: Dependency[] }
  | { group: 'decision'; kind: 'live-shop' }
  | { group: 'ready' }
  | { group: 'blocked'; reasons: string[]; fix: Fix };
/** `item` is null for a ticked change that is not on this page. */
type Row = { key: string; collection: string; recordId: string; title: string; item: EditorialRecord | null };
type Parked = { title: string; reasons: string[]; fix: Fix };
/** A single-entry review for the change in the pane when the ticked review does not cover it. */
type PaneReview = { key: string; review: PublicationReview } | { key: string; error: string };

/** The ID of the request this browser keeps, or null when there is none or it cannot be read. */
function keptRequestId(base: string) {
  try {
    return restorePublication(base)?.id ?? null;
  } catch {
    return null;
  }
}

export default function WebsiteChanges({ base }: { base: string }) {
  const [items, setItems] = useState<EditorialRecord[]>([]);
  const [selection, setSelection] = useState<PublicationSelectionItem[]>([]);
  const [deselected, setDeselected] = useState<ReadonlySet<string>>(new Set());
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  // A ticked change that cannot publish leaves the selection and waits here, so it never holds one of the 20 places.
  const [parked, setParked] = useState<ReadonlyMap<string, Parked>>(new Map());
  // Ticked Releases and Distro items on another page, read by ID so they publish with their selling details.
  const [offPage, setOffPage] = useState<ReadonlyMap<string, EditorialRecord | 'failed'>>(new Map());
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('all');
  const [pages, setPages] = useState<string[]>(['']);
  const [cursor, setCursor] = useState('');
  const [next, setNext] = useState<string>();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [message, setMessage] = useState('');
  const [priceDraftsUnavailable, setPriceDraftsUnavailable] = useState(false);
  const [review, setReview] = useState<PublicationReview | null>(null);
  const reviewedAt = useRef(0);
  const [reviewing, setReviewing] = useState(false);
  const [reviewNonce, setReviewNonce] = useState(0);
  const [paneReview, setPaneReview] = useState<PaneReview | null>(null);
  const [commerce, setCommerce] = useState<ReadonlyMap<string, Commerce>>(new Map());
  const sellingTargets = useRef<Record<string, ItemRun>>({});
  const [sellingBusy, setSellingBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [active, setActive] = useState('');
  const [view, setView] = useState('changes');
  const [phone, setPhone] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sequence = useRef(0);
  const reviewSequence = useRef(0);
  const mounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const restorePosition = useRef(true);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // Focus follows the bar only after the member acts, never after a background read.
  const memberAction = useRef(false);

  const { discard, prepareDiscard, dialog } = useSavedChangeDiscard(base, setMessage, (discarded) => {
    select(selectionRef.current.filter((entry) => !discarded.has(key(entry))));
    // Preserve failure feedback while updating the surviving records.
    sequence.current++;
    setItems((current) => current.filter((entry) => !discarded.has(key(entry))));
  });
  const { phase, phaseRef, dispatch, send, polling } = useContentPublication(
    base,
    { kind: 'reviewing', stale: false },
    (published) => {
      const done = new Set(published.records.map(key));
      select(selectionRef.current.filter((entry) => !done.has(key(entry))));
      void runSelling();
    },
  );
  const request = retainedRequest(phase);
  const runs = phaseRuns(phase);
  // A run from an earlier publish shows on its own row but never counts in the kept batch's outcome.
  const [earlierRuns, setEarlierRuns] = useState<RowRuns>({});
  const shownRuns: RowRuns = { ...earlierRuns, ...runs };
  const running = Object.keys(runs).length > 0;
  const settledRun = running && barState(phase, false).kind === 'settled';
  const locked = running && !settledRun;

  function select(value: PublicationSelectionItem[]) {
    try {
      setSelection(saveSelection(base, value.slice(0, 20)));
    } catch {
      setMessage('This browser cannot remember your selection. Allow session storage and retry.');
    }
  }

  async function list() {
    const read = ++sequence.current;
    setLoading(true);
    try {
      const changes = await readChangesPage(
        (params) =>
          readStaffQuery(['website-changes', base, params], () =>
            editorialRequest<EditorialList<EditorialRecord>>(base, `blackbox/workspace?${params}`),
          ),
        { scope, q: query, cursor },
        () => read === sequence.current,
      );
      if (!changes) return;
      const { items: found, next: continuation, draftsUnavailable } = changes;
      const onPage = new Set(found.map(key));
      const extra = new Map<string, EditorialRecord | 'failed'>();
      await Promise.all(
        selectionRef.current
          .filter((entry) => ['releases', 'distro'].includes(entry.collection) && !onPage.has(key(entry)))
          .map(async (entry) => {
            try {
              const one = await editorialRequest<EditorialList<EditorialRecord>>(
                base,
                `blackbox/workspace?collection=${encodeURIComponent(entry.collection)}&id=${encodeURIComponent(entry.recordId)}`,
              );
              const record = one.items[0];
              extra.set(
                key(entry),
                record ? { ...record, collection: record.collection ?? entry.collection } : 'failed',
              );
            } catch {
              extra.set(key(entry), 'failed');
            }
          }),
      );
      if (read !== sequence.current) return;
      // Selling details are read again with every list, so a later run never plans with an old price draft.
      readCommerce([...found, ...[...extra.values()].filter((record) => record !== 'failed')]);
      setOffPage(extra);
      setItems(found);
      setPriceDraftsUnavailable(draftsUnavailable);
      setNext(continuation);
      setListError('');
    } catch (error) {
      if (read !== sequence.current) return;
      if (error instanceof EditorialApiError && [401, 403].includes(error.status)) {
        setItems([]);
        setSelection([]);
      }
      setListError('Website changes could not be loaded. Retry to continue.');
    } finally {
      if (read === sequence.current) setLoading(false);
    }
  }

  // Selling items need their live price and confirmation rule before they can join a Publish. A refresh keeps the
  // current details until the new read lands, so ticked selling rows never drop out of Publish meanwhile.
  function readCommerce(records: EditorialRecord[]) {
    const selling = records.filter((record) => record.selling);
    if (!selling.length) return;
    setCommerce((current) => {
      const next = new Map(current);
      for (const record of selling) if (!next.has(key(record))) next.set(key(record), { status: 'loading' });
      return next;
    });
    const api = createInternalStockApi({ backendBaseUrl: base });
    for (const item of selling) {
      // A changes row carries its selling state; a row read on its own (off the page) reads it separately.
      const detail = item.sellingDetail;
      void (
        detail
          ? Promise.resolve<Commerce>(
              detail.kind === 'ready'
                ? { status: 'ready', state: sellingState(item, detail.value as CatalogSellingDetail) }
                : { status: 'unavailable' },
            )
          : api
              .readSelling(item.selling!.variantId)
              .then((readiness): Commerce => ({ status: 'ready', state: sellingState(item, readiness) }))
              .catch((): Commerce => ({ status: 'unavailable' }))
      ).then((read) => mounted.current && setCommerce((current) => new Map(current).set(key(item), read)));
    }
  }

  const selectedKeys = new Set(selection.map(key));
  const reviewEntries = new Map((review?.entries ?? []).map((entry) => [key(entry), entry]));
  const offPageItems = [...offPage.values()].filter((record): record is EditorialRecord => record !== 'failed');
  const rows: Row[] = [
    ...[...items, ...offPageItems].map((item) => ({
      key: key(item),
      collection: item.collection!,
      recordId: item.id,
      title: title(item),
      item,
    })),
    ...selection.map((entry) => ({ ...entry, key: key(entry), item: null })),
    ...[...parked].map(([rowKey, row]) => {
      const [collection = '', recordId = ''] = rowKey.split('/');
      return { key: rowKey, collection, recordId, title: row.title, item: null };
    }),
    ...Object.entries(shownRuns).map(([rowKey, run]) => {
      const [collection = '', recordId = ''] = rowKey.split('/');
      return { key: rowKey, collection, recordId, title: run.title, item: null };
    }),
  ].filter((row, index, all) => all.findIndex((other) => other.key === row.key) === index);
  const titleOf = (rowKey: string) => rows.find((row) => row.key === rowKey)?.title ?? rowKey;

  function sellingPlan(row: Row): ItemRun | null {
    const read = commerce.get(row.key);
    const entry = reviewEntries.get(row.key);
    if (!row.item?.selling || read?.status !== 'ready' || !entry || !review) return null;
    const state = itemPublicationCommerce({ ...review, entries: [entry] }, read.state);
    if (!state) return null;
    const plan = planItemPublication({
      contentChanged: changedPublicationFields(entry).length > 0,
      priceDraft: !!state.priceDraft,
      shop: shopIntent(state.shop, false),
      dependencies: false,
    });
    return plan.length
      ? {
          title: row.title,
          commerce: state,
          records: [
            { collection: entry.collection, recordId: entry.recordId, expectedRevision: entry.expectedRevision },
          ],
          steps: plan.map((step) => ({ step, status: 'waiting' })),
          contentRequest: null,
        }
      : null;
  }

  const openFix = (row: Row): Fix => ({ label: 'Open entry to fix', href: entryHref(row) });
  const checkingShop = 'Checking the shop details…';
  function place(row: Row): Placement {
    const item = row.item;
    const waiting = parked.get(row.key);
    if (waiting) return { group: 'blocked', reasons: waiting.reasons, fix: waiting.fix };
    if (!item && selectedKeys.has(row.key) && ['releases', 'distro'].includes(row.collection))
      return offPage.get(row.key) === 'failed'
        ? { group: 'blocked', reasons: ['Its details could not load. Open its page to publish.'], fix: openFix(row) }
        : { group: 'blocked', reasons: [checkingShop], fix: openFix(row) };
    if (item?.publicationState === 'pending')
      return { group: 'blocked', reasons: ['Updating the website now.'], fix: openFix(row) };
    if (item) {
      const validation = getContentValidation(item.collection as ContentSection, item.data);
      if (!validation.valid)
        return { group: 'blocked', reasons: validation.issues.map((issue) => issue.message), fix: openFix(row) };
    }
    const issues = reviewEntries.get(row.key)?.issues;
    if (issues?.length) return { group: 'blocked', reasons: issues, fix: openFix(row) };
    if (item?.selling) {
      const read = commerce.get(row.key);
      if (!read || read.status === 'loading') return { group: 'blocked', reasons: [checkingShop], fix: openFix(row) };
      if (read.status === 'unavailable')
        return { group: 'blocked', reasons: ['Shop details could not load.'], fix: openFix(row) };
      if (read.state.requiresLiveConfirmation && !confirmed.has(row.key))
        return { group: 'decision', kind: 'live-shop' };
    }
    const entry = reviewEntries.get(row.key);
    if (entry) {
      const refs = references(entry);
      // A required draft belongs to the entry that names it and actually references it.
      const dependencies = (review?.dependencies ?? []).filter(
        (dependency) =>
          dependency.requiredBy === entry.title && refs.has(key(dependency)) && !selectedKeys.has(key(dependency)),
      );
      if (dependencies.length) return { group: 'decision', kind: 'dependency', dependencies };
      if (!changedPublicationFields(entry).length && !sellingPlan(row))
        return { group: 'blocked', reasons: ['Nothing differs from the website.'], fix: openFix(row) };
    }
    return { group: 'ready' };
  }

  const firstPass = rows.map((row) => ({ row, placement: place(row) }));
  const batchKeys = new Set(
    firstPass
      .filter(
        ({ row, placement }) =>
          placement.group === 'ready' && selectedKeys.has(row.key) && reviewEntries.has(row.key) && !sellingPlan(row),
      )
      .map(({ row }) => row.key),
  );
  // A ticked entry this one shows and that was never published must publish in the same content publication, or the
  // server refuses it. A published one is already in the website snapshot.
  const placed = firstPass.map(({ row, placement }) => {
    const entry = reviewEntries.get(row.key);
    if (placement.group !== 'ready' || !entry) return { row, placement };
    const missing = [...references(entry)].find(
      (ref) => selectedKeys.has(ref) && !reviewEntries.get(ref)?.before && !batchKeys.has(ref),
    );
    if (!missing) return { row, placement };
    const [collection = '', recordId = ''] = missing.split('/');
    return {
      row,
      placement: {
        group: 'blocked',
        reasons: [`Needs ${titleOf(missing)}, which is not ready yet.`],
        fix: { label: `Open ${titleOf(missing)}`, href: entryHref({ collection, recordId }) },
      } satisfies Placement,
    };
  });
  const tickedReady = placed.filter(({ row, placement }) => placement.group === 'ready' && selectedKeys.has(row.key));
  const publishable = tickedReady.filter(({ row }) => reviewEntries.has(row.key));
  const reviewCurrent = !reviewing && phase.kind === 'reviewing' && !!review;
  // The review shown while a new one is read is cached; Publish takes only the fresh one.
  const reviewRead = review && screenData(review, reviewedAt.current, !reviewCurrent);

  // Ready changes start ticked, except the ones the member unticked in this visit.
  useEffect(() => {
    if (running || loading) return;
    const additions = placed
      .filter(
        ({ row, placement }) =>
          row.item &&
          placement.group === 'ready' &&
          !selectedKeys.has(row.key) &&
          !deselected.has(row.key) &&
          !parked.has(row.key),
      )
      .map(({ row }) => ({ collection: row.collection, recordId: row.recordId, title: row.title }));
    if (additions.length && selection.length < 20) select([...selection, ...additions]);
  }, [items, commerce, loading, running]);

  // A ticked change that cannot publish leaves the selection with its reason, so it never holds one of the 20
  // places. Selling details that are still loading are not a reason.
  const toPark = placed.filter(
    ({ row, placement }) =>
      selectedKeys.has(row.key) && placement.group === 'blocked' && placement.reasons[0] !== checkingShop,
  );
  const toParkSignature = toPark.map(({ row }) => row.key).join('|');
  useEffect(() => {
    if (running || !toPark.length) return;
    setParked(
      (current) =>
        new Map([
          ...current,
          ...toPark.map(
            ({ row, placement }) =>
              [
                row.key,
                placement.group === 'blocked'
                  ? { title: row.title, reasons: placement.reasons, fix: placement.fix }
                  : { title: row.title, reasons: [], fix: openFix(row) },
              ] as const,
          ),
        ]),
    );
    const out = new Set(toPark.map(({ row }) => row.key));
    select(selection.filter((entry) => !out.has(key(entry))));
  }, [toParkSignature, running]);

  // The review covers exactly the ticked changes and is read again when they change.
  const selectionSignature = selection.map(key).join('|');
  useEffect(() => {
    if (!ready || locked || retainedRequest(phaseRef.current)) return;
    const read = ++reviewSequence.current;
    if (!selection.length) {
      setReview(null);
      setReviewing(false);
      return;
    }
    setReviewing(true);
    const timer = setTimeout(() => {
      readPublicationReview(base, {
        records: selection.map(({ collection, recordId }) => ({ collection, recordId })),
      })
        .then((next) => {
          if (read !== reviewSequence.current) return;
          reviewedAt.current = Date.now();
          setReview(next);
          dispatch({ type: 'reviewed' });
        })
        .catch((error) => {
          if (read === reviewSequence.current) dispatch({ type: 'refused', refusal: publicationRefusal(error) });
        })
        .finally(() => read === reviewSequence.current && setReviewing(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [ready, selectionSignature, reviewNonce]);

  useEffect(() => {
    const changed = () => {
      if (!retainedRequest(phaseRef.current) && !Object.keys(phaseRuns(phaseRef.current)).length)
        if (document.visibilityState === 'visible') setReviewNonce((nonce) => nonce + 1);
    };
    window.addEventListener('online', changed);
    window.addEventListener('staff:editorial-change', changed);
    return () => {
      window.removeEventListener('online', changed);
      window.removeEventListener('staff:editorial-change', changed);
    };
  }, []);

  useEffect(() => {
    if (!dropUnpublishedSellingRuns(base, phase)) return;
    sellingTargets.current = {};
    setEarlierRuns({});
  }, [phase]);

  function replaceSellingRuns(next: Record<string, ItemRun>) {
    sellingTargets.current = next;
    saveSellingRuns(base, next);
    setEarlierRuns({});
  }

  function sellingRow(run: ItemRun): RowRun {
    return { kind: 'selling', title: run.title, steps: run.steps };
  }

  // Each selling item runs its own price, website and shop plan in turn, after the content publication.
  async function runSelling(only?: string) {
    const pending = Object.entries(sellingTargets.current).filter(([rowKey, run]) =>
      only ? rowKey === only : !rowSettled(sellingRow(run)),
    );
    if (!pending.length || !mounted.current) return;
    setSellingBusy(true);
    try {
      for (const [rowKey, start] of pending) {
        const finished = await runItemSteps(
          start,
          itemRunDeps(base, () => mounted.current),
          (run) => {
            sellingTargets.current = { ...sellingTargets.current, [rowKey]: run };
            saveSellingRuns(base, sellingTargets.current);
            dispatch({ type: 'row', key: rowKey, run: sellingRow(run) });
          },
        );
        if (finished.steps.every((step) => step.status === 'done')) {
          select(selectionRef.current.filter((entry) => key(entry) !== rowKey));
          window.dispatchEvent(new Event('staff:item-published'));
        }
      }
    } finally {
      if (Object.values(sellingTargets.current).every((run) => run.steps.every((step) => step.status === 'done')))
        saveSellingRuns(base, {});
      if (mounted.current) setSellingBusy(false);
      window.dispatchEvent(new Event('staff:editorial-change'));
    }
  }

  // Two clicks: the ticked ready changes are already reviewed, so Publish sends them at once.
  async function publish() {
    const reviewed = freshOnly(reviewRead);
    if (!reviewed || !publishable.length || submitting) return;
    memberAction.current = true;
    const targets: Record<string, ItemRun> = {};
    for (const { row } of publishable) {
      const plan = sellingPlan(row);
      if (plan) targets[row.key] = plan;
    }
    const batch = publishable.filter(({ row }) => !targets[row.key]);
    const start: RowRuns = Object.fromEntries(
      publishable.map(({ row }) => [
        row.key,
        targets[row.key]
          ? sellingRow(targets[row.key]!)
          : ({ kind: 'content', title: row.title, status: 'waiting' } satisfies RowRun),
      ]),
    );
    replaceSellingRuns(targets);
    if (!batch.length) {
      dispatch({ type: 'started', runs: start });
      return void runSelling();
    }
    const id = crypto.randomUUID();
    setSubmitting(true);
    let sent = false;
    try {
      sent = await send(
        fromFresh(reviewed, (fresh) => ({
          id,
          baseline: fresh.baseline,
          records: batch.map(({ row }) => {
            const entry = reviewEntries.get(row.key)!;
            return { collection: entry.collection, recordId: entry.recordId, expectedRevision: entry.expectedRevision };
          }),
        })),
        start,
      );
    } finally {
      setSubmitting(false);
      // A batch the server will never run leaves its selling items unstarted.
      if (!sent && keptRequestId(base) !== id) replaceSellingRuns({});
    }
  }

  function startOver() {
    replaceSellingRuns({});
    setParked(new Map());
    setPaneReview(null);
    dispatch({ type: 'reviewed' });
    setReviewNonce((nonce) => nonce + 1);
    void list();
  }

  function includeDependencies(dependencies: Dependency[]) {
    const available = dependencies.filter((dependency) => dependency.available && !selectedKeys.has(key(dependency)));
    select([...selection, ...available.map(({ collection, recordId, title }) => ({ collection, recordId, title }))]);
  }

  function act(action: RefusalAction) {
    memberAction.current = true;
    if (action === 'review-again') startOver();
    else if (action === 'include-dependency') {
      startOver();
      includeDependencies(review?.dependencies ?? []);
    } else if (action === 'open-entry') {
      const target = placed.find(({ placement }) => placement.group === 'blocked') ?? publishable[0];
      if (target) openStaffPage(entryHref(target.row));
    } // Retry resends the kept request unchanged; the Worker checks its revisions again.
    else if (action === 'retry' && request) void send(freshData(request));
    else if (action === 'sign-in') location.reload();
    else if (request) void polling.check();
    else startOver();
  }

  function actOnRow(rowKey: string, action: RefusalAction | null | undefined) {
    memberAction.current = true;
    if (action === 'open-entry') openStaffPage(entryHref(rows.find((row) => row.key === rowKey)!));
    else if (action === 'sign-in') location.reload();
    // Review again reads the changes afresh, so a changed draft gets its new revision.
    else if (action === 'include-dependency' || action === 'review-again') startOver();
    // Retry and Check status resume the item: the website step reads the latest baseline.
    else void runSelling(rowKey);
  }

  useEffect(() => {
    mounted.current = true;
    const media = matchMedia('(max-width: 767px)');
    const updatePhone = () => setPhone(media.matches);
    updatePhone();
    media.addEventListener('change', updatePhone);
    const restore = () => {
      const params = new URLSearchParams(location.search);
      setQuery(params.get('q') ?? '');
      setScope(params.get('scope') ?? 'all');
      setCursor(params.get('cursor') ?? '');
      setPages(staffPages(params.get('cursor') ?? ''));
      restorePosition.current = true;
    };
    restore();
    try {
      const saved = readSelection(base);
      setSelection(saved);
      // A reload resumes the run where it stood: the batch by its kept request, selling items by their kept steps.
      const retained = restorePublication(base);
      sellingTargets.current = readSellingRuns(base);
      const { waiting, earlier } = splitKeptSellingRuns(sellingTargets.current, !!retained);
      setEarlierRuns(Object.fromEntries(Object.entries(earlier).map(([rowKey, run]) => [rowKey, sellingRow(run)])));
      const sellingRows = Object.fromEntries(Object.entries(waiting).map(([rowKey, run]) => [rowKey, sellingRow(run)]));
      if (retained) {
        const contentRows = Object.fromEntries(
          retained.records.map((record): [string, RowRun] => [
            key(record),
            {
              kind: 'content',
              title: saved.find((entry) => key(entry) === key(record))?.title ?? record.recordId,
              status: 'updating',
            },
          ]),
        );
        dispatch({ type: 'submitted', request: retained, runs: { ...contentRows, ...sellingRows } });
      } else if (Object.keys(sellingRows).length) {
        dispatch({ type: 'started', runs: sellingRows });
        void runSelling();
      }
    } catch (error) {
      dispatch({
        type: 'lost',
        message:
          error instanceof Error
            ? error.message
            : 'Saved selection or publication could not be restored. Check publication history before continuing.',
      });
    }
    setReady(true);
    const stopFollowing = onStaffPop(restore);
    window.addEventListener('pageshow', restore);
    return () => {
      mounted.current = false;
      media.removeEventListener('change', updatePhone);
      stopFollowing();
      window.removeEventListener('pageshow', restore);
    };
  }, [base]);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void list(), 300);
    return () => {
      clearTimeout(timer);
      sequence.current++;
    };
  }, [ready, query, scope, cursor]);
  useEffect(() => {
    if (loading || !ready || !restorePosition.current) return;
    restorePosition.current = false;
    const saved = history.state?.reviewPosition;
    if (!saved || !root.current) return;
    [...root.current.querySelectorAll<HTMLAnchorElement>('a')]
      .find((link) => link.href === saved.href)
      ?.focus({ preventScroll: true });
    scrollWithLenis(root.current, saved.scroll, { immediate: true });
    scrollWithLenis(null, saved.windowScroll, { immediate: true });
  }, [loading, ready]);
  useStaffRead(['website-changes-return', base, query, scope, cursor], list, { enabled: ready && !locked });

  function browse(q: string, area: string, page = '', trail = ['']) {
    if (settledRun) startOver();
    setQuery(q);
    setScope(area);
    setCursor(page);
    setPages(trail);
    const params = new URLSearchParams({ q, scope: area });
    if (page) params.set('cursor', page);
    writeStaffLocation(`/review/?${params}`, { push: true, pages: trail });
  }

  function toggle(row: Row, on: boolean) {
    if (on) {
      setDeselected((current) => new Set([...current].filter((value) => value !== row.key)));
      select([...selection, { collection: row.collection, recordId: row.recordId, title: row.title }]);
    } else {
      setDeselected((current) => new Set(current).add(row.key));
      select(selection.filter((entry) => key(entry) !== row.key));
    }
  }

  function open(row: Row) {
    setActive(row.key);
    setView('changes');
    if (phone) setSheetOpen(true);
  }

  const decisions = placed.filter(({ placement }) => placement.group === 'decision');
  const readyRows = placed.filter(({ row, placement }) =>
    running ? row.key in shownRuns : placement.group === 'ready',
  );
  const blockedRows = placed.filter(
    ({ row, placement }) => placement.group === 'blocked' && !(running && row.key in shownRuns),
  );
  const shownCount = decisions.length + readyRows.length + blockedRows.length;
  const activeRow = rows.find((row) => row.key === active) ?? decisions[0]?.row ?? readyRows[0]?.row ?? rows[0];

  // The pane compares any change, ticked or not: one entry's review when the ticked review does not cover it.
  useEffect(() => {
    if (!activeRow || reviewEntries.has(activeRow.key) || paneReview?.key === activeRow.key || reviewing) return;
    const target = activeRow;
    const timer = setTimeout(() => {
      readPublicationReview(base, { records: [{ collection: target.collection, recordId: target.recordId }] })
        .then((next) => mounted.current && setPaneReview({ key: target.key, review: next }))
        .catch(
          (error) => mounted.current && setPaneReview({ key: target.key, error: publicationRefusal(error).reason }),
        );
    }, 150);
    return () => clearTimeout(timer);
  }, [activeRow?.key, review, reviewing]);

  // After a member's Publish, Retry or Review again, focus follows the bar to its action or the title.
  const barView = barState(phase, polling.paused);
  const barMode = barView.kind;
  const lastBarMode = useRef(barMode);
  useEffect(() => {
    if (lastBarMode.current === barMode) return;
    lastBarMode.current = barMode;
    if (!memberAction.current) return;
    if (['choosing', 'settled', 'failed', 'refused'].includes(barMode)) memberAction.current = false;
    requestAnimationFrame(() => {
      const action = barRef.current?.querySelector<HTMLElement>('button:not([disabled]), a[href]');
      (action ?? heading.current)?.focus();
    });
  }, [barMode]);

  const sellingPending = Object.values(runs).some((run) => run.kind === 'selling' && !rowSettled(run));
  const environment = review ? `${review.environment.toUpperCase()} website` : 'Saved drafts stay private';
  const busyAll = discard.kind !== 'idle' || submitting;

  function rowLine(row: Row) {
    const item = row.item;
    const entry = reviewEntries.get(row.key);
    const price =
      item?.priceDraft &&
      `Price ${typeof item.selling?.amountMinor === 'number' ? `${formatEuro(item.selling.amountMinor)} → ` : ''}${describePrice(item.priceDraft.price)}`;
    const fields = entry
      ? entry.before
        ? [...new Set(changedPublicationFields(entry).map((field) => publicationFieldLabel(field)))]
        : ['First publication']
      : [
          item?.publicationState === 'draft'
            ? 'New entry'
            : price && item?.publicationState === 'published'
              ? ''
              : 'Unpublished changes',
        ];
    return [price, ...fields].filter(Boolean).join(' · ');
  }

  // Render functions, not components: a component declared here would remount the preview on every render.
  function rowMenu(row: Row) {
    if (!row.item || !canDiscardSavedChanges(row.item) || running) return null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`More for ${row.title}`}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={busyAll} onSelect={() => void prepareDiscard([row])}>
            <Trash2 aria-hidden="true" />
            {discard.kind === 'preparing' && discard.key === row.key
              ? 'Loading saved version…'
              : 'Discard saved changes'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  function entryText(row: Row, summary = true) {
    return (
      <button type="button" className="rv-entry-text" onClick={() => open(row)}>
        <span className="rv-entry-title">{row.title}</span>
        <span className="rv-entry-meta">
          {contentSections[row.collection as ContentSection]}
          {row.item?.publicationState === 'draft' && ' · Draft'}
        </span>
        {summary && <span className="rv-entry-summary">{rowLine(row)}</span>}
      </button>
    );
  }

  function paneFor(row: Row) {
    const ticked = reviewEntries.get(row.key);
    const single = paneReview?.key === row.key ? paneReview : null;
    const shown = ticked && review ? review : single && 'review' in single ? single.review : null;
    const entry = shown?.entries.find((candidate) => key(candidate) === row.key);
    const rowRun = shownRuns[row.key];
    const read = commerce.get(row.key);
    const draft = row.item?.priceDraft;
    // The preview shows the publishable selection together, so a release and its new artist render resolved.
    const previewReview =
      shown && ticked
        ? {
            ...shown,
            entries: shown.entries.filter((candidate) => batchKeys.has(key(candidate)) || key(candidate) === row.key),
          }
        : shown;
    const preview = previewReview ? publicationPreviewDestination(previewReview, row.key) : undefined;
    return (
      <section className="rv-pane" aria-label={row.title}>
        <div className="rv-pane-head">
          <div className="flex min-w-0 items-center gap-3">
            <Thumb item={row.item} base={base} size={48} />
            <div className="min-w-0">
              <h2 className="rv-pane-title">{row.title}</h2>
              <p className="rv-entry-meta">
                {contentSections[row.collection as ContentSection]} ·{' '}
                {rowRun?.kind === 'content' && rowRun.status === 'live'
                  ? 'On the website'
                  : rowRun?.kind === 'content' && rowRun.status === 'updating'
                    ? 'Updating website…'
                    : row.item?.publicationState === 'draft'
                      ? 'New entry'
                      : 'Unpublished changes'}
              </p>
            </div>
          </div>
          <Button variant="outline" className="min-h-11" asChild>
            <a href={entryHref(row)}>Open entry</a>
          </Button>
        </div>
        {rowRun?.kind === 'selling' && <SellingSteps steps={rowRun.steps} />}
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(value) => value && setView(value)}
          className="rv-tabs"
          aria-label="View"
        >
          <ToggleGroupItem value="changes" className="min-h-9 px-3">
            What changed
          </ToggleGroupItem>
          <ToggleGroupItem value="preview" className="min-h-9 px-3" disabled={!entry}>
            Preview
          </ToggleGroupItem>
        </ToggleGroup>
        {view === 'preview' && entry && previewReview && preview ? (
          <div className="rv-preview">
            <div className="publication-preview-destination">
              <span>Preview</span>
              <strong>{preview.title}</strong>
            </div>
            <Suspense fallback={null}>
              <ContentPreview
                key={`${key(preview)}:${previewReview.entries.length}`}
                base={base}
                collection={preview.collection as ContentSection}
                id={preview.recordId}
                slug={preview.slug}
                data={{}}
                publication={{
                  baseline: previewReview.baseline,
                  records: previewReview.entries.map(({ collection, recordId, expectedRevision }) => ({
                    collection,
                    recordId,
                    expectedRevision,
                  })),
                }}
                active
                dirty={false}
                valid={!entry.issues.length}
              />
            </Suspense>
          </div>
        ) : (
          <div className="rv-diff">
            {draft && (
              <>
                <p className="rv-diff-note">Price, website and shop update together, in this order.</p>
                <section className="publication-field">
                  <h3>Price</h3>
                  <div className="publication-before-after">
                    <div>
                      <p className="publication-value-label">In the shop</p>
                      <p>
                        {read?.status === 'ready' && read.state.livePrice
                          ? describePrice(read.state.livePrice)
                          : typeof row.item?.selling?.amountMinor === 'number'
                            ? formatEuro(row.item.selling.amountMinor)
                            : 'No price yet'}
                      </p>
                    </div>
                    <div>
                      <p className="publication-value-label">After publishing</p>
                      <p>{describePrice(draft.price)}</p>
                    </div>
                  </div>
                </section>
              </>
            )}
            {entry && shown ? (
              <EntryComparison review={shown} entry={entry} />
            ) : single && 'error' in single ? (
              <p className="text-muted-foreground">{single.error}</p>
            ) : (
              <Skeleton className="h-32 w-full" />
            )}
          </div>
        )}
      </section>
    );
  }
  const pane = activeRow && paneFor(activeRow);

  function bar() {
    if (barView.kind === 'stages' && phase.kind === 'publishing')
      return barView.paused ? (
        <>
          <strong>Update not confirmed</strong>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={polling.checking}
            onClick={() => void polling.check()}
          >
            <RefreshCw aria-hidden="true" />
            Check status
          </Button>
        </>
      ) : (
        <>
          <StageTrack stage={stageIndex(phase.operation)} />
          <span className="rv-hint">
            {phase.problem ||
              (phase.operation?.stage === 'retrying'
                ? 'Retrying publication. You can leave this page.'
                : sellingPending
                  ? 'Keep this page open until the shop steps finish.'
                  : 'You can leave this page. Publishing continues.')}
          </span>
          {phase.problem && !phase.operation && (
            <Button className="min-h-11" disabled={submitting} onClick={() => act('retry')}>
              Retry same publication
            </Button>
          )}
        </>
      );
    if (barView.kind === 'refused')
      return (
        <>
          <div className="rv-bar-start">
            <strong>Not published</strong>
            <span className="rv-hint">
              {barView.kept ? 'The request is kept. Retry sends the same publication.' : environment}
            </span>
          </div>
          {!barView.kept && (
            <Button variant="outline" className="min-h-11" onClick={() => act('review-again')}>
              Review remaining changes
            </Button>
          )}
        </>
      );
    if (barView.kind === 'failed' && phase.kind === 'failed')
      return (
        <>
          <strong>{phase.operation.failureReason ?? 'The website update failed.'}</strong>
          <Button className="min-h-11" onClick={() => act('review-again')}>
            Review again
          </Button>
        </>
      );
    if (barView.kind === 'shop-steps')
      return (
        <>
          <StageTrack stage={3} />
          <span className="rv-hint">Keep this page open until the shop steps finish.</span>
        </>
      );
    if (barView.kind === 'settled')
      return (
        <>
          <strong>
            {barView.live === 1 ? '1 change is' : `${barView.live} changes are`} on the website
            {barView.failed ? `. ${barView.failed} ${barView.failed === 1 ? 'needs' : 'need'} a retry.` : '.'}
          </strong>
          <div className="rv-bar-actions">
            <Button variant="ghost" className="min-h-11" onClick={() => act('review-again')}>
              Review remaining changes
            </Button>
            {review && (
              <Button variant="outline" className="min-h-11" asChild>
                <a href={review.publicUrl} target="_blank" rel="noreferrer">
                  View website
                  <ExternalLink aria-hidden="true" />
                </a>
              </Button>
            )}
          </div>
        </>
      );
    return (
      <>
        <div className="rv-bar-start">
          <strong>{tickedReady.length} selected</strong>
          <span className="rv-hint">
            {environment}
            {selection.length >= 20 && ' · 20 is the most in one publication. Untick some to add others.'}
          </span>
        </div>
        {phase.kind !== 'lost' && (
          <div className="rv-bar-actions">
            {/* Every ticked change is read afresh; the dialog names any that keep their saved version and why. */}
            <Button
              variant="ghost"
              className="min-h-11"
              disabled={!selection.length || busyAll}
              onClick={() => void prepareDiscard(selection.map((entry) => ({ ...entry, key: key(entry) })))}
            >
              <Trash2 aria-hidden="true" />
              Discard selected
            </Button>
            {/* Publish never waits for the preview. */}
            <Button
              className="min-h-11 rv-publish"
              disabled={!publishable.length || !reviewCurrent || busyAll}
              onClick={() => void publish()}
            >
              {reviewing ? 'Checking…' : `Publish ${changes(publishable.length)}`}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div
      ref={root}
      data-staff-scroll
      data-lenis-scroll-root
      className="staff-page website-changes"
      onClickCapture={(event) => {
        const link = (event.target as HTMLElement).closest('a');
        if (link)
          history.replaceState(
            {
              ...history.state,
              reviewPosition: { href: link.href, scroll: root.current?.scrollTop ?? 0, windowScroll: window.scrollY },
            },
            '',
            location.href,
          );
      }}
    >
      <div className="rv-page">
        <header className="rv-titlebar">
          <h1 ref={heading} tabIndex={-1} className="staff-page-title">
            Review changes
          </h1>
          <p className="rv-total">{loading && !rows.length ? 'Loading changes…' : changes(shownCount)}</p>
        </header>
        <div className="rv-tools" role="search">
          <InputGroup className="rv-search h-11">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              maxLength={200}
              aria-label="Find a change"
              placeholder="Find a change…"
              value={query}
              disabled={busyAll || locked}
              onChange={(event) => browse(event.target.value, scope)}
            />
          </InputGroup>
          <NativeSelect
            className="h-11"
            aria-label="Area"
            value={scope}
            disabled={busyAll || locked}
            onChange={(event) => browse(query, event.target.value)}
          >
            <option value="all">Website and catalog</option>
            <option value="website">Website</option>
            <option value="catalog">Catalog</option>
          </NativeSelect>
          <Button
            variant="outline"
            className="h-11"
            disabled={loading || busyAll || locked}
            onClick={() => void prepareDiscard('all')}
          >
            <Trash2 aria-hidden="true" />
            Discard all changes
          </Button>
        </div>
        {listError && (
          <Notice tone="attention" action={{ label: 'Retry', disabled: busyAll, run: () => void list() }}>
            {listError}
          </Notice>
        )}
        {message && <Notice tone="attention">{message}</Notice>}
        {phase.kind === 'lost' && <Notice tone="attention">{phase.message}</Notice>}
        {phase.kind === 'refused' && (
          <Notice
            tone="attention"
            action={
              phase.refusal.action
                ? {
                    label: refusalActionLabel[phase.refusal.action],
                    disabled: submitting,
                    run: () => phase.refusal.action && act(phase.refusal.action),
                  }
                : undefined
            }
          >
            {phase.refusal.reason}
          </Notice>
        )}
        {phase.kind === 'publishing' && phase.queued && (
          <Notice
            tone="info"
            action={{ label: 'Check status', disabled: polling.checking, run: () => void polling.check() }}
          >
            Another update is finishing. This one starts right after it.
          </Notice>
        )}
        {priceDraftsUnavailable && (
          <p role="status" className="cms-state-warning">
            Price drafts could not be checked. Items with only a price change may be missing; open an item to see its
            price.
          </p>
        )}
        <div className="rv-grid">
          <div aria-busy={loading} className="website-change-list rv-list">
            {loading && !rows.length && (
              <div role="status" className="p-4">
                <span className="sr-only">Loading changes…</span>
                <Skeleton className="h-24 w-full" />
              </div>
            )}
            {decisions.length > 0 && (
              <section className="rv-group" aria-label="Needs a decision">
                <h3 className="rv-group-label">
                  Needs a decision <span className="rv-group-count">{decisions.length}</span>
                </h3>
                {decisions.map(({ row, placement }) => (
                  <article key={row.key} className="rv-row items-start" aria-current={row === activeRow || undefined}>
                    <span className="rv-gap" aria-hidden="true" />
                    <Thumb item={row.item} base={base} />
                    <div className="min-w-0 flex-1">
                      {entryText(row)}
                      {placement.group === 'decision' && placement.kind === 'dependency' ? (
                        placement.dependencies.map((dependency) => (
                          <div key={key(dependency)}>
                            <p className="rv-attention">Needs {dependency.title} on the website too.</p>
                            <Button
                              variant="outline"
                              className="mt-2 min-h-11"
                              disabled={locked || reviewing || !dependency.available || selection.length >= 20}
                              onClick={() => includeDependencies([dependency])}
                            >
                              Include {dependency.title}
                            </Button>
                            {!dependency.available && (
                              <p className="rv-entry-meta">
                                This reference is unavailable. Edit the selected entry to fix it.
                              </p>
                            )}
                            {selection.length >= 20 && (
                              <p className="rv-entry-meta">Untick a change to make room for this required draft.</p>
                            )}
                          </div>
                        ))
                      ) : (
                        <>
                          <p className="rv-attention">
                            The new price and details apply to the live shop at once. Compare them first.
                          </p>
                          <label className="rv-confirm">
                            <Checkbox
                              className="size-5"
                              disabled={locked}
                              checked={confirmed.has(row.key)}
                              onCheckedChange={(checked) => {
                                setConfirmed((current) => {
                                  const next = new Set(current);
                                  if (checked === true) next.add(row.key);
                                  else next.delete(row.key);
                                  return next;
                                });
                                if (checked === true) {
                                  open(row);
                                  if (!selectedKeys.has(row.key)) toggle(row, true);
                                }
                              }}
                            />
                            <span>I checked the new price and details for the live shop</span>
                          </label>
                        </>
                      )}
                    </div>
                    {rowMenu(row)}
                  </article>
                ))}
              </section>
            )}
            {readyRows.length > 0 && (
              <section className="rv-group" aria-label="Ready">
                <h3 className="rv-group-label">
                  {running ? (settledRun ? 'Published' : 'Publishing') : 'Ready'}{' '}
                  <span className="rv-group-count">{readyRows.length}</span>
                </h3>
                {readyRows.map(({ row }) => {
                  const rowRun = shownRuns[row.key];
                  const failedStep =
                    rowRun?.kind === 'selling'
                      ? rowRun.steps.find((step) => step.status === 'failed' || step.status === 'review')
                      : undefined;
                  const rowAction = failedStep?.status === 'failed' ? (failedStep.action ?? 'retry') : null;
                  return (
                    <article key={row.key} className="rv-row" aria-current={row === activeRow || undefined}>
                      {rowRun ? (
                        <span className="rv-gap" aria-hidden="true" />
                      ) : (
                        <Checkbox
                          className="size-5"
                          aria-label={`Publish ${row.title}`}
                          checked={selectedKeys.has(row.key)}
                          disabled={busyAll || (!selectedKeys.has(row.key) && selection.length >= 20)}
                          onCheckedChange={(checked) => toggle(row, checked === true)}
                        />
                      )}
                      <Thumb item={row.item} base={base} />
                      <div className="min-w-0 flex-1">
                        {entryText(row)}
                        {rowRun?.kind === 'selling' && <SellingSteps steps={rowRun.steps} />}
                        {failedStep && 'message' in failedStep && (
                          <p className="rv-attention" role="alert">
                            {failedStep.message}
                          </p>
                        )}
                      </div>
                      {rowRun && <RowWord run={rowRun} />}
                      {rowAction && (
                        <Button
                          variant="outline"
                          className="min-h-11"
                          disabled={sellingBusy}
                          onClick={() => actOnRow(row.key, rowAction)}
                        >
                          <RefreshCw aria-hidden="true" />
                          {refusalActionLabel[rowAction]}
                        </Button>
                      )}
                      {rowMenu(row)}
                    </article>
                  );
                })}
              </section>
            )}
            {blockedRows.length > 0 && (
              <section className="rv-group" aria-label="Not ready">
                <h3 className="rv-group-label">
                  Not ready <span className="rv-group-count">{blockedRows.length}</span>
                </h3>
                {blockedRows.map(({ row, placement }) => (
                  <article key={row.key} className="rv-row items-start" aria-current={row === activeRow || undefined}>
                    <span className="rv-gap" aria-hidden="true" />
                    <Thumb item={row.item} base={base} />
                    <div className="min-w-0 flex-1">
                      {entryText(row, false)}
                      {placement.group === 'blocked' && (
                        <>
                          <ul className="rv-attention">
                            {placement.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                          <Button variant="outline" className="mt-2 min-h-11" asChild>
                            <a href={placement.fix.href}>{placement.fix.label}</a>
                          </Button>
                        </>
                      )}
                    </div>
                    {rowMenu(row)}
                  </article>
                ))}
              </section>
            )}
            {!loading && !items.length && (
              <p className="p-4">{query ? 'No changes match this search.' : 'No more website changes to review.'}</p>
            )}
          </div>
          {!phone && pane}
        </div>
        <nav aria-label="Changes pages" className="rv-pager">
          <Button
            variant="outline"
            disabled={loading || busyAll || locked || pages.length < 2}
            onClick={() => browse(query, scope, pages.at(-2), pages.slice(0, -1))}
          >
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
          <Button
            variant="outline"
            disabled={loading || busyAll || locked || !next}
            onClick={() => browse(query, scope, next, [...pages, next!])}
          >
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        </nav>
      </div>
      <footer ref={barRef} className="rv-bar">
        <p className="sr-only" role="status">
          {barAnnouncement(barView, tickedReady.length)}
        </p>
        {bar()}
      </footer>
      {dialog}
      {phone && (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="bottom" className="rv-sheet">
            <SheetHeader className="sr-only">
              <SheetTitle>{activeRow?.title ?? 'Change'}</SheetTitle>
            </SheetHeader>
            {pane}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
