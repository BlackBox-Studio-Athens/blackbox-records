import { SwitchTrack } from '../fields/Switch';
import {
  ArrowDownUp,
  ClipboardCheck,
  Disc3,
  ChevronLeft,
  FileText,
  Hash,
  Package,
  Search,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react';
import * as React from 'react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import StaffBack from '../../lib/StaffBack';
import {
  followStaffHistory,
  onStaffLeave,
  openStaffPage,
  rememberStaffPosition,
  restoreStaffPosition,
  returnStaffTask,
  staffLink,
  staffPages,
  writeStaffLocation,
} from '../../lib/staff-navigation';

import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ButtonGroup } from '../ui/button-group';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { LoadingButtonContent, LoadingInline, LoadingStateBlock } from '../ui/loading-feedback';
import { Textarea } from '../ui/textarea';
import {
  createInternalStockApi,
  InternalStockApiError,
  type InternalStockDetail,
  type InternalStockHistoryResponse,
  type InventoryRow,
  type SetStockPreorderBody,
  type SetZeroStockStateBody,
} from '../../lib/backend/internal-stock-api';
import {
  cachedData,
  cachedStaffQuery,
  freshData,
  freshOnly,
  readStaffQuery,
  staffQueries,
  useStaffRead,
  writeFromFresh,
  type ScreenData,
} from '../../lib/staff-query';
import { cn } from '../ui/utils';
import FormatFilter, { formatLabel } from './FormatFilter';
import { inventoryName, isLowStock, isSoldOutOnWebsite, LOW_STOCK_NOTICE_THRESHOLD } from './inventory-row';
import type { EditorialMedia } from '../../lib/backend/editorial-api';
import {
  recordProgress,
  stocktakeKey,
  stocktakeSchema,
  pendingCountKey,
  pendingCountSchema,
  pendingChangeKey,
  pendingChangeSchema,
  pendingForOtherItem,
  stockChangeReasons,
  type StockChangeReason,
  type Stocktake,
} from './stocktake';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '../ui/alert-dialog';

import CountStepper from '../fields/CountStepper';
import SegmentedChoice from '../fields/SegmentedChoice';
import ZeroStockStateControl, { type ZeroStockState } from './ZeroStockStateControl';
import CopiesArrivedStep from './CopiesArrivedStep';
import { copyWord, splitCopies } from './copies';

const PreorderControl = lazy(() => import('./PreorderControl'));

interface StockOperationsAppProps {
  backendBaseUrl: string;
  embedded?: {
    variantId: string;
    onLeaveGuard(guard: (() => boolean) | null): void;
    onStockRead?(detail: InternalStockDetail | null): void;
  };
}

type HistoryEntry = InternalStockHistoryResponse['entries'][number];
export type StockLoadingIntent = 'refresh' | 'search' | 'variant' | 'workspace' | null;

type StockSubmittingIntent = 'stockChange' | 'stockCount' | 'zeroStockState' | 'lowStockNotice' | 'preorder' | null;

export default function StockOperationsApp({ backendBaseUrl, embedded }: StockOperationsAppProps) {
  const [otherPending, setOtherPending] = useState(false);
  const [query, setQuery] = useState('');
  const [ready, setReady] = useState(false);
  const typing = useRef(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [area, setArea] = useState('all');
  const [format, setFormat] = useState('');
  const [nextCursor, setNextCursor] = useState<string>();
  const [pages, setPages] = useState<string[]>(['']);
  const [pageCursor, setPageCursor] = useState('');
  const [artwork, setArtwork] = useState<Record<string, string>>({});
  const [stocktake, setStocktake] = useState<Stocktake | null>(null);
  const [startingStocktake, setStartingStocktake] = useState(false);
  const [leaveAction, setLeaveAction] = useState<(() => void) | null>(null);
  const resolveHistoryLeave = useRef<((allowed: boolean) => void) | null>(null);
  const restorePosition = useRef(true);
  const [countEdited, setCountEdited] = useState(false);
  const [countUnconfirmed, setCountUnconfirmed] = useState(false);
  const focusedVariant = useRef('');
  const inventoryRef = useRef<HTMLElement>(null);
  const [variants, setVariants] = useState<InventoryRow[]>([]);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  // The selected item's stock: cached while its read runs, fresh once it finished. Stock writes take only fresh.
  const [stockRead, setStockRead] = useState<ScreenData<InternalStockDetail> | null>(null);
  const stockDetail = stockRead?.value ?? null;
  const hasFreshStock = stockRead?.kind === 'fresh';
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSearchPending, setIsSearchPending] = useState(true);
  const [searchMessage, setSearchMessage] = useState('Loading items.');
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRequest = useRef(0);
  const [historyPending, setHistoryPending] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loadingIntent, setLoadingIntent] = useState<StockLoadingIntent>('workspace');
  const [submittingIntent, setSubmittingIntent] = useState<StockSubmittingIntent>(null);
  const isSubmitting = submittingIntent !== null;
  const [statusMessage, setStatusMessage] = useState('Choose an item to see its stock.');
  const [arrivalOpen, setArrivalOpen] = useState(false);
  // Kept per item so the notice does not follow staff to another record.
  const [arrivalDone, setArrivalDone] = useState<{ variantId: string; ready: number } | null>(null);
  const [arrivalStuckVariant, setArrivalStuckVariant] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [changeUnconfirmed, setChangeUnconfirmed] = useState(false);
  const [changeDelta, setChangeDelta] = useState('');
  const [stockDirection, setStockDirection] = useState<'remove' | 'add'>('remove');
  const [stockMode, setStockMode] = useState<'adjust' | 'count'>('adjust');
  const [changeReason, setChangeReason] = useState<StockChangeReason>('manual_adjustment');
  const [changeNotes, setChangeNotes] = useState('');
  const [countedQuantity, setCountedQuantity] = useState('');
  const [onlineQuantity, setOnlineQuantity] = useState('');
  const [countNotes, setCountNotes] = useState('');
  const [expectedRevision, setExpectedRevision] = useState<number | null>(null);
  const [countNeedsReassessment, setCountNeedsReassessment] = useState(false);
  const countVariantRef = useRef('');
  const activeStockLoadRequestRef = useRef(0);

  const api = createInternalStockApi({ backendBaseUrl });
  const selectedStockDetail = canSubmitStockMutation(selectedVariantId, stockDetail) ? stockDetail : null;
  const canMutateSelectedStock = !!selectedStockDetail && hasFreshStock && !isLoading && !otherPending;
  const selectedRead = selectedStockDetail ? freshOnly(stockRead) : null;
  const preorderOpen = selectedStockDetail?.stock.preorder?.open ?? false;
  // Copies added during a pre-order have not arrived, so the untouched default becomes Pre-order copies.
  useEffect(() => {
    setChangeReason((reason) =>
      preorderOpen && reason === 'manual_adjustment'
        ? 'preorder'
        : !preorderOpen && reason === 'preorder'
          ? 'manual_adjustment'
          : reason,
    );
  }, [preorderOpen]);
  const unit = copyWord(selectedStockDetail?.itemType);
  const soldNotSent = selectedStockDetail?.owedQuantity ?? 0;
  const countValid = /^\d+$/.test(countedQuantity);
  const countSplit = splitCopies(countValid ? Number(countedQuantity) : 0, soldNotSent);
  const savedExpectedMonth = selectedStockDetail?.stock.expectedMonth ?? '';
  const [expectedMonthDraft, setExpectedMonthDraft] = useState(savedExpectedMonth);
  useEffect(() => setExpectedMonthDraft(savedExpectedMonth), [selectedVariantId, savedExpectedMonth]);
  const adjustmentQuantity =
    selectedStockDetail && /^\d+$/.test(changeDelta)
      ? selectedStockDetail.stock.quantity + Number(changeDelta) * (stockDirection === 'remove' ? -1 : 1)
      : null;
  const adjustmentInvalid = adjustmentQuantity !== null && adjustmentQuantity < 0;
  // The stock API rejects a zero change, so an empty count cannot be submitted.
  const hasChange = /^[1-9]\d*$/.test(changeDelta);

  async function searchVariants(nextQuery = query) {
    const requestId = ++searchRequest.current;
    setSearchError(null);
    setIsSearchPending(true);
    setSearchMessage('Searching items.');
    const key = inventoryQueryKey(backendBaseUrl, nextQuery, area, format, pageCursor);
    // A page seen before shows its last rows at once while it reads again; the status line says it is searching.
    const cached = cachedStaffQuery<Awaited<ReturnType<typeof api.readInventory>>>(key);
    if (cached) {
      setVariants(cached.value.items);
      setNextCursor(cached.value.nextCursor);
      setArtwork(staffQueries.getQueryData<Record<string, string>>(['inventory-artwork', ...key]) ?? {});
    }

    try {
      // A read the route change started moments ago is this read.
      const page = await readStaffQuery(
        key,
        () =>
          api.readInventory({
            q: nextQuery,
            area,
            format: format || undefined,
            cursor: pageCursor || undefined,
          }),
        prefetchedWithinMs,
      );
      const results = page.items;
      if (requestId !== searchRequest.current) return;
      setVariants(results);
      setNextCursor(page.nextCursor);
      setSearchMessage(results.length === 0 ? 'No items found.' : `${results.length} items on this page.`);
      const url = new URL(window.location.href);
      for (const [key, value] of Object.entries({ q: nextQuery, area, format, cursor: pageCursor })) {
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      }
      writeStaffLocation(url.pathname + url.search, { pages });
      if (restorePosition.current && !selectedVariantId) {
        restorePosition.current = false;
        restoreStaffPosition(inventoryRef.current);
      }
      void import('../../lib/backend/editorial-api')
        .then(async ({ editorialRequest, staffThumbnailUrl }) => {
          const result = await editorialRequest<{ items: { variantId: string; image: EditorialMedia | null }[] }>(
            backendBaseUrl,
            `blackbox/inventory-artwork?items=${encodeURIComponent(
              JSON.stringify(
                results.map((item) => ({
                  variantId: item.variantId,
                  sourceKind: item.sourceKind,
                  sourceId: item.cmsSourceId ?? item.sourceId,
                })),
              ),
            )}`,
          );
          const shown = Object.fromEntries(
            result.items.map((item) => [
              item.variantId,
              item.image ? staffThumbnailUrl(item.image, new URL(backendBaseUrl || window.location.origin).origin) : '',
            ]),
          );
          staffQueries.setQueryData(['inventory-artwork', ...key], shown);
          if (requestId === searchRequest.current) setArtwork(shown);
        })
        .catch(() => {
          if (requestId === searchRequest.current) setArtwork({});
        });
    } catch (error) {
      if (requestId !== searchRequest.current) return;
      if (error instanceof InternalStockApiError && [401, 403].includes(error.status)) {
        setVariants([]);
        setArtwork({});
      }
      setSearchError(readErrorMessage(error));
      setSearchMessage('Search is unavailable. Try again.');
    } finally {
      if (requestId === searchRequest.current) setIsSearchPending(false);
    }
  }

  async function loadVariant(
    variantId: string,
    shouldUpdateUrl = true,
    intent: Exclude<StockLoadingIntent, null> = 'variant',
  ) {
    if (!variantId) {
      return;
    }

    setSelectedVariantId(variantId);
    if (intent === 'variant') setInventoryOpen(false);
    // A stock seen before shows at once as cached; the shown one stays cached until the new read finishes.
    setStockRead(
      (read) =>
        cachedStaffQuery<InternalStockDetail>(stockQueryKey(backendBaseUrl, variantId)) ?? (read && cachedData(read)),
    );
    embedded?.onStockRead?.(null);
    setErrorMessage(null);
    setIsLoading(true);
    setLoadingIntent(intent);
    setStatusMessage(intent === 'refresh' ? 'Refreshing stock.' : 'Loading selected stock.');
    const requestId = activeStockLoadRequestRef.current + 1;
    activeStockLoadRequestRef.current = requestId;
    if (stockDetail?.variantId !== variantId) setHistory([]);

    try {
      const detail = await readStaffQuery(stockQueryKey(backendBaseUrl, variantId), () => api.readStock(variantId));

      if (activeStockLoadRequestRef.current !== requestId) {
        return;
      }

      if (
        stockDetail?.variantId !== variantId ||
        stockDetail.stock.revision !== detail.stock.revision ||
        historyError
      ) {
        setHistoryPending(true);
        setHistoryError(null);
        void api
          .readStockHistory(variantId, 25)
          .then((result) => {
            if (requestId === activeStockLoadRequestRef.current) setHistory(result.entries);
          })
          .catch((error) => {
            if (requestId === activeStockLoadRequestRef.current) setHistoryError(readErrorMessage(error));
          })
          .finally(() => {
            if (requestId === activeStockLoadRequestRef.current) setHistoryPending(false);
          });
      }
      if (countVariantRef.current === variantId && expectedRevision !== detail.stock.revision)
        setCountNeedsReassessment(true);
      embedded?.onStockRead?.(detail);
      setVariants((rows) =>
        rows.map((row) =>
          row.variantId === detail.variantId
            ? { ...row, quantity: detail.stock.quantity, onlineQuantity: detail.stock.onlineQuantity }
            : row,
        ),
      );
      setStockRead(freshData(detail));
      if (countVariantRef.current !== variantId) {
        countVariantRef.current = variantId;
        setCountedQuantity(String(detail.stock.quantity + detail.owedQuantity));
        setOnlineQuantity(String(detail.stock.onlineQuantity));
        setCountNotes('');
        setExpectedRevision(detail.stock.revision);
        setCountNeedsReassessment(false);
      }
      setStatusMessage('Stock loaded.');

      if (shouldUpdateUrl && !embedded) {
        const url = new URL(window.location.href);
        url.searchParams.set('variantId', variantId);
        writeStaffLocation(url.pathname + url.search, { push: true, task: true, pages });
      }
    } catch (error) {
      if (activeStockLoadRequestRef.current === requestId) {
        setErrorMessage(readErrorMessage(error));
        setStatusMessage(intent === 'refresh' ? 'Stock refresh failed.' : 'Item is not available. Try again.');
      }
    } finally {
      if (activeStockLoadRequestRef.current === requestId) {
        setIsLoading(false);
        setLoadingIntent(null);
      }
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const variantId = embedded?.variantId ?? params.get('variantId');
    setQuery(params.get('q') ?? '');
    setArea(params.get('area') ?? 'all');
    setFormat(params.get('format') ?? '');
    setPageCursor(params.get('cursor') ?? '');
    setPages(staffPages(params.get('cursor') ?? ''));
    try {
      const pending = pendingCountSchema.safeParse(JSON.parse(sessionStorage.getItem(pendingCountKey) ?? 'null'));
      const pendingChange = pendingChangeSchema.safeParse(
        JSON.parse(sessionStorage.getItem(pendingChangeKey) ?? 'null'),
      );
      const stored = stocktakeSchema.safeParse(JSON.parse(sessionStorage.getItem(stocktakeKey) ?? 'null'));
      // The opened item stays shown; the alert says another item's update is unconfirmed and links to it.
      if (
        pendingForOtherItem(variantId, [
          pending.success ? pending.data : null,
          pendingChange.success ? pendingChange.data : null,
        ])
      ) {
        setOtherPending(true);
        if (variantId) void loadVariant(variantId, false);
        setReady(true);
        return () => {
          activeStockLoadRequestRef.current++;
        };
      }
      if (stored.success && !embedded) {
        setStocktake(stored.data);
        setArea(stored.data.area);
        setFormat(stored.data.format);
        setQuery(stored.data.q);
        setStockMode('count');
        void loadVariant(stored.data.items[stored.data.index]!.variantId, false);
      } else if (variantId) void loadVariant(variantId, false);
      if (pendingChange.success) {
        setChangeUnconfirmed(true);
        setStockMode('adjust');
        setStockDirection(pendingChange.data.delta < 0 ? 'remove' : 'add');
        setChangeDelta(String(Math.abs(pendingChange.data.delta)));
        setChangeReason(pendingChange.data.reason);
        setChangeNotes(pendingChange.data.notes ?? '');
        void loadVariant(pendingChange.data.variantId, false);
      }
      if (pending.success) {
        setCountUnconfirmed(true);
        countVariantRef.current = pending.data.variantId;
        setExpectedRevision(pending.data.expectedRevision);
        setCountedQuantity(pending.data.countedQuantity);
        setOnlineQuantity(pending.data.onlineQuantity);
        setCountNotes(pending.data.notes ?? '');
        setCountEdited(true);
        setCountNeedsReassessment(true);
        setStockMode('count');
        setErrorMessage('The last count was not confirmed. Check stock and history before continuing.');
        void loadVariant(pending.data.variantId, false);
      }
    } catch {
      if (variantId) void loadVariant(variantId, false);
    }
    setReady(true);
    return () => {
      searchRequest.current++;
      activeStockLoadRequestRef.current++;
    };
  }, []);

  function protectInput(action: () => void) {
    if (isSubmitting || changeUnconfirmed || countUnconfirmed) return;
    if (changeDelta || changeNotes || countEdited || countNotes) setLeaveAction(() => action);
    else action();
  }

  function chooseVariant(id: string) {
    rememberStaffPosition();
    setChangeDelta('');
    setChangeNotes('');
    setCountEdited(false);
    setCountNotes('');
    countVariantRef.current = '';
    void loadVariant(id);
  }

  useEffect(() => {
    if (embedded || isLoading || !selectedVariantId || inventoryOpen || focusedVariant.current === selectedVariantId)
      return;
    focusedVariant.current = selectedVariantId;
    if (window.document.activeElement?.closest('.staff-stock-controls')) return;
    window.document
      .querySelector<HTMLElement>(stockMode === 'count' ? '#stock-count-counted-quantity' : '#stock-change-direction')
      ?.focus();
  }, [selectedVariantId, isLoading, inventoryOpen]);

  const navigation = useRef({ protectInput, loadVariant, unfinished: false, blocked: false });
  navigation.current = {
    protectInput,
    loadVariant,
    unfinished: !!(
      changeDelta ||
      changeNotes ||
      countEdited ||
      countNotes ||
      changeUnconfirmed ||
      countUnconfirmed ||
      isSubmitting
    ),
    blocked: isSubmitting || changeUnconfirmed || countUnconfirmed,
  };
  useEffect(() => {
    if (!embedded) return;
    embedded.onLeaveGuard(() => {
      if (navigation.current.blocked) return false;
      return (
        !navigation.current.unfinished || window.confirm('Discard the unfinished stock entries and leave this item?')
      );
    });
    return () => embedded.onLeaveGuard(null);
  }, [embedded?.onLeaveGuard]);
  useEffect(() => {
    const beforeUnload = (event: Event) => {
      if (navigation.current.unfinished) event.preventDefault();
    };
    const leave = (event: MouseEvent) => {
      if (embedded || event.defaultPrevented) return;
      const link = (event.target as Element).closest('a[href]');
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.target === '_blank' ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0 ||
        !navigation.current.unfinished
      )
        return;
      event.preventDefault();
      navigation.current.protectInput(() => {
        if (link.hasAttribute('data-staff-back')) returnStaffTask();
        else openStaffPage(staffLink(link.href));
      });
    };
    const back = () => {
      const params = new URLSearchParams(window.location.search);
      typing.current = false;
      setQuery(params.get('q') ?? '');
      setArea(params.get('area') ?? 'all');
      setFormat(params.get('format') ?? '');
      setPageCursor(params.get('cursor') ?? '');
      setPages(staffPages(params.get('cursor') ?? ''));
      const id = params.get('variantId');
      if (id) void navigation.current.loadVariant(id, false);
      else {
        setSelectedVariantId('');
        setInventoryOpen(true);
        restorePosition.current = true;
        restoreStaffPosition(inventoryRef.current);
      }
    };
    const stopWarning = onStaffLeave(beforeUnload);
    window.document.addEventListener('click', leave, true);
    const stopHistory = embedded
      ? () => {}
      : followStaffHistory(back, () => {
          if (navigation.current.blocked) return false;
          if (!navigation.current.unfinished) return true;
          return new Promise<boolean>((resolve) => {
            resolveHistoryLeave.current = resolve;
            navigation.current.protectInput(() => {
              resolveHistoryLeave.current = null;
              resolve(true);
            });
          });
        });
    return () => {
      stopWarning();
      window.document.removeEventListener('click', leave, true);
      stopHistory();
    };
  }, []);

  function saveStocktake(value: Stocktake | null) {
    setStocktake(value);
    try {
      if (value) sessionStorage.setItem(stocktakeKey, JSON.stringify(value));
      else sessionStorage.removeItem(stocktakeKey);
    } catch {
      setErrorMessage('This browser cannot remember counting progress. Recorded counts are safe; keep this tab open.');
    }
  }

  async function startStocktake() {
    setStartingStocktake(true);
    try {
      const items: Stocktake['items'] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      let before: string | undefined;
      do {
        const page = await api.readInventory({
          q: query,
          area,
          format: format || undefined,
          cursor,
          before,
          limit: 50,
        });
        for (const item of page.items)
          if (!seen.has(item.variantId)) {
            seen.add(item.variantId);
            items.push({ variantId: item.variantId });
          }
        cursor = page.nextCursor;
        before = page.before;
        if (items.length > 10000) throw new Error('Choose a smaller group to count.');
      } while (cursor);
      if (!items.length) {
        setStatusMessage('No items to count. Choose another group.');
        return;
      }
      saveStocktake({ items, index: 0, confirmed: [], skipped: [], area, format, q: query });
      setStockMode('count');
      chooseVariant(items[0]!.variantId);
    } catch (error) {
      setErrorMessage(readErrorMessage(error));
    } finally {
      setStartingStocktake(false);
    }
  }

  async function advanceStocktake(status: 'confirmed' | 'skipped') {
    if (!stocktake) return;
    const next = recordProgress(stocktake, status);
    setCountNotes('');
    setCountEdited(false);
    countVariantRef.current = '';
    saveStocktake(next);
    if (next.index === stocktake.index) {
      if (status === 'skipped' && selectedStockDetail) {
        setCountedQuantity(String(selectedStockDetail.stock.quantity + selectedStockDetail.owedQuantity));
        setOnlineQuantity(String(selectedStockDetail.stock.onlineQuantity));
      }
      setStatusMessage('End of the count. Review skipped items or finish.');
      return;
    }
    await loadVariant(next.items[next.index]!.variantId);
  }

  async function handleStockChange(event: { preventDefault(): void }) {
    event.preventDefault();

    const fresh = selectedRead;
    if (!fresh || !canMutateSelectedStock || isSubmitting || changeUnconfirmed || !hasChange) {
      return;
    }

    const variantId = selectedVariantId;
    const delta = Number(changeDelta) * (stockDirection === 'remove' ? -1 : 1);
    const notes = normalizeNotes(changeNotes);
    const pendingChange = pendingChangeSchema.safeParse(JSON.parse(sessionStorage.getItem(pendingChangeKey) ?? 'null'));
    const idempotencyKey =
      pendingChange.success &&
      pendingChange.data.variantId === variantId &&
      pendingChange.data.delta === delta &&
      pendingChange.data.reason === changeReason &&
      pendingChange.data.notes === notes
        ? pendingChange.data.idempotencyKey
        : crypto.randomUUID();
    setSubmittingIntent('stockChange');
    setErrorMessage(null);
    setStatusMessage('Saving stock change.');

    try {
      sessionStorage.setItem(
        pendingChangeKey,
        JSON.stringify({ delta, idempotencyKey, notes, reason: changeReason, variantId }),
      );
      await writeFromFresh(fresh, (detail) =>
        api.recordStockChange(
          detail.variantId,
          {
            delta,
            notes,
            reason: changeReason,
          },
          idempotencyKey,
        ),
      );
      sessionStorage.removeItem(pendingChangeKey);
      setChangeDelta('');
      setChangeNotes('');
      await loadVariant(variantId, false, 'refresh');
      setStatusMessage('Stock updated.');
    } catch (error) {
      setChangeUnconfirmed(true);
      await loadVariant(variantId, false, 'refresh');
      setErrorMessage(
        `Update not confirmed. Check the stock and recent history before entering another change. ${readErrorMessage(error)}`,
      );
    } finally {
      setSubmittingIntent(null);
    }
  }

  async function handleStockCount(event: { preventDefault(): void }) {
    event.preventDefault();

    const fresh = selectedRead;
    if (!fresh || !canMutateSelectedStock || isSubmitting || isLoading || countNeedsReassessment) {
      return;
    }

    const variantId = selectedVariantId;
    const notes = normalizeNotes(countNotes);
    const pendingCount = pendingCountSchema.safeParse(JSON.parse(sessionStorage.getItem(pendingCountKey) ?? 'null'));
    const idempotencyKey =
      pendingCount.success &&
      pendingCount.data.variantId === variantId &&
      pendingCount.data.expectedRevision === expectedRevision &&
      pendingCount.data.countedQuantity === countedQuantity &&
      pendingCount.data.onlineQuantity === onlineQuantity &&
      pendingCount.data.notes === notes
        ? pendingCount.data.idempotencyKey
        : crypto.randomUUID();
    setSubmittingIntent('stockCount');
    setErrorMessage(null);
    setStatusMessage('Saving count.');

    try {
      sessionStorage.setItem(
        pendingCountKey,
        JSON.stringify({ variantId, expectedRevision, countedQuantity, onlineQuantity, notes, idempotencyKey }),
      );
      setCountUnconfirmed(true);
      const counted = await writeFromFresh(fresh, (detail) =>
        api.recordStockCount(
          detail.variantId,
          {
            expectedRevision,
            countedQuantity: Number(countedQuantity),
            notes,
            onlineQuantity: Number(onlineQuantity),
          },
          idempotencyKey,
        ),
      );
      sessionStorage.removeItem(pendingCountKey);
      setCountUnconfirmed(false);
      setCountNotes('');
      setCountEdited(false);
      countVariantRef.current = '';
      await loadVariant(variantId, false, 'refresh');
      setStatusMessage(
        counted.shortfall
          ? `Stock count saved. ${counted.shortfall} short: fewer copies than people who pre-ordered. For sale is 0.`
          : 'Stock count saved.',
      );
      await advanceStocktake('confirmed');
    } catch (error) {
      setCountNeedsReassessment(true);
      await loadVariant(variantId, false, 'refresh');
      if (error instanceof InternalStockApiError && error.status === 409) {
        setStatusMessage('Stock changed. Your count and notes are retained. Reassess before submitting again.');
      } else {
        setStatusMessage(
          'The count was not confirmed. Check the current stock and history before deciding whether to submit again.',
        );
      }
      setErrorMessage(readErrorMessage(error));
    } finally {
      setSubmittingIntent(null);
    }
  }

  async function handleZeroStockStateChange(zeroStockState: ZeroStockState, expectedMonth: string) {
    const fresh = selectedRead;
    if (!fresh || !canMutateSelectedStock || isSubmitting) return;

    const variantId = selectedVariantId;
    setSubmittingIntent('zeroStockState');
    setErrorMessage(null);
    setStatusMessage('Saving what shoppers see when sold out.');
    try {
      const result = await writeFromFresh(fresh, (detail) =>
        saveZeroStockState(
          api,
          detail.variantId,
          { expectedRevision: detail.stock.revision, zeroStockState, expectedMonth: expectedMonth || null },
          () => loadVariant(variantId, false, 'refresh'),
        ),
      );
      setStatusMessage(result.statusMessage);
      if (result.errorMessage) setErrorMessage(result.errorMessage);
    } finally {
      setSubmittingIntent(null);
    }
  }
  async function handleShowLowStockChange(showLowStock: boolean) {
    const fresh = selectedRead;
    if (!fresh || !canMutateSelectedStock || isSubmitting) return;

    const variantId = selectedVariantId;
    setSubmittingIntent('lowStockNotice');
    setErrorMessage(null);
    setStatusMessage('Saving copies-left notice.');
    try {
      await writeFromFresh(fresh, (detail) =>
        api.setShowLowStock(detail.variantId, {
          expectedRevision: detail.stock.revision,
          showLowStock,
        }),
      );
      await loadVariant(variantId, false, 'refresh');
      setStatusMessage('Copies-left notice saved.');
    } catch (error) {
      await loadVariant(variantId, false, 'refresh');
      setStatusMessage(
        error instanceof InternalStockApiError && error.status === 409
          ? 'Stock changed. Review the current item before retrying the copies-left notice.'
          : 'Copies-left notice was not confirmed. Refresh the item before trying again.',
      );
      setErrorMessage(readErrorMessage(error));
    } finally {
      setSubmittingIntent(null);
    }
  }

  async function handlePreorderChange(shipEstimate: SetStockPreorderBody['shipEstimate']) {
    const fresh = selectedRead;
    if (!fresh || !canMutateSelectedStock || isSubmitting) return;
    const variantId = selectedVariantId;
    setSubmittingIntent('preorder');
    setErrorMessage(null);
    setStatusMessage('Saving pre-order.');
    try {
      const result = await writeFromFresh(fresh, (detail) =>
        saveStockPreorder(api, detail.variantId, { expectedRevision: detail.stock.revision, shipEstimate }, () =>
          loadVariant(variantId, false, 'refresh'),
        ),
      );
      setStatusMessage(result.statusMessage);
      if (result.errorMessage) setErrorMessage(result.errorMessage);
    } finally {
      setSubmittingIntent(null);
    }
  }

  // Ending a pre-order records the copies we have first, then ends it with the revision the count returned.
  async function handleArrival(have: number) {
    const fresh = selectedRead;
    if (!fresh || !canMutateSelectedStock || isSubmitting) return;
    const variantId = selectedVariantId;
    const soldNotSent = fresh.value.owedQuantity;
    setSubmittingIntent('preorder');
    setErrorMessage(null);
    setStatusMessage(have === 0 ? 'Stopping the pre-order.' : 'Saving the copies we have.');
    try {
      const result = await writeFromFresh(fresh, (detail) =>
        recordCopiesArrived(api, detail.variantId, detail.stock.revision, have, soldNotSent),
      );
      // Refresh first: loading the item resets the status line.
      await loadVariant(variantId, false, 'refresh');
      setStatusMessage(result.statusMessage);
      setErrorMessage(result.errorMessage);
      if (result.step !== 'count_failed') setArrivalOpen(false);
      setArrivalStuckVariant(result.step === 'end_failed' ? variantId : null);
      setArrivalDone(result.step === 'ended' && have > 0 ? { variantId, ready: Math.min(have, soldNotSent) } : null);
    } finally {
      setSubmittingIntent(null);
    }
  }

  useStaffRead(
    ['stock', backendBaseUrl, selectedVariantId],
    async () => {
      if (selectedVariantId) await loadVariant(selectedVariantId, false, 'refresh');
      else await searchVariants();
    },
    { enabled: ready && !isSubmitting, interval: 60_000 },
  );
  useEffect(() => {
    if (!ready || embedded) return;
    const read = () => {
      typing.current = false;
      if (navigator.onLine && window.document.visibilityState === 'visible') void searchVariants(query);
    };
    if (!typing.current) read();
    const timer = typing.current ? window.setTimeout(read, 300) : undefined;
    return () => {
      window.clearTimeout(timer);
      searchRequest.current++;
    };
  }, [ready, query, area, format, pageCursor]);
  const loadingLabel = readStockLoadingLabel(loadingIntent);

  return (
    <div
      className={
        embedded
          ? 'grid min-w-0 gap-4'
          : `staff-workspace staff-stock-workspace min-h-screen ${selectedVariantId ? 'has-selection' : ''}`
      }
    >
      {!embedded && (
        <header className="inventory-heading">
          <h1 className="staff-page-title">
            {selectedStockDetail?.displayName ?? selectedStockDetail?.storeItemSlug.replaceAll('-', ' ') ?? 'Stock'}
          </h1>
          {selectedVariantId && (
            <div className="inventory-heading-actions">
              <Button
                variant="outline"
                className="inventory-find"
                aria-expanded={inventoryOpen}
                onClick={() => {
                  setInventoryOpen(!inventoryOpen);
                  if (!inventoryOpen)
                    requestAnimationFrame(() =>
                      inventoryRef.current?.querySelector<HTMLInputElement>('input')?.focus(),
                    );
                }}
              >
                {inventoryOpen ? <X aria-hidden="true" /> : <Search aria-hidden="true" />}
                <span className="inventory-find-label">
                  {inventoryOpen ? 'Return to selected item' : 'Find another item'}
                </span>
              </Button>
              <StaffBack />
            </div>
          )}
        </header>
      )}
      <section
        className={
          embedded
            ? 'min-w-0'
            : cn(
                'inventory-workspace',
                selectedVariantId && 'inventory-workspace-selected',
                inventoryOpen && 'inventory-browsing',
              )
        }
      >
        {!embedded && (
          <aside
            ref={inventoryRef}
            data-staff-scroll
            data-lenis-scroll-root
            tabIndex={-1}
            className="inventory-list"
            aria-label="Inventory"
          >
            <div className="inventory-toolbar">
              <Input
                aria-label="Search items"
                maxLength={200}
                placeholder="Search titles…"
                value={query}
                disabled={!!stocktake || startingStocktake}
                onChange={(event) => {
                  typing.current = true;
                  setQuery(event.target.value);
                  setPageCursor('');
                  setPages(['']);
                }}
              />
              <select
                aria-label="Inventory area"
                value={area}
                disabled={!!stocktake || startingStocktake}
                onChange={(event) => {
                  typing.current = false;
                  setArea(event.target.value);
                  setPageCursor('');
                  setPages(['']);
                }}
              >
                <option value="all">All</option>
                <option value="release">Label releases</option>
                <option value="distro">Distro</option>
                <option value="merch">Merch</option>
              </select>
              <FormatFilter
                value={format}
                disabled={!!stocktake || startingStocktake}
                onChange={(value) => {
                  typing.current = false;
                  setFormat(value);
                  setPageCursor('');
                  setPages(['']);
                }}
              />
              {!stocktake && (
                <Button
                  variant="outline"
                  disabled={startingStocktake || isSubmitting}
                  onClick={() => protectInput(() => void startStocktake())}
                >
                  {startingStocktake ? 'Preparing count…' : 'Count stock'}
                </Button>
              )}
            </div>
            <p role="status" className="inventory-message">
              {searchMessage}
            </p>
            {!selectedVariantId && errorMessage && <p role="alert">{errorMessage}</p>}
            {searchError && (
              <p role="alert">
                {searchError}{' '}
                <Button variant="outline" onClick={() => void searchVariants()}>
                  <ArrowDownUp aria-hidden="true" />
                  Retry inventory
                </Button>
              </p>
            )}
            <div className="inventory-columns" aria-hidden="true">
              <span>Title / format</span>
              <span>On hand</span>
              <span>Allocated online</span>
            </div>
            {variants.map((variant) => (
              <button
                type="button"
                key={variant.variantId}
                id={`inventory-${variant.variantId}`}
                className="inventory-row"
                data-staff-row={variant.variantId}
                aria-pressed={selectedVariantId === variant.variantId}
                disabled={isSubmitting || !!stocktake}
                onClick={() => protectInput(() => chooseVariant(variant.variantId))}
              >
                <span className="inventory-identity">
                  {artwork[variant.variantId] ? (
                    <img
                      src={artwork[variant.variantId]}
                      width="48"
                      height="48"
                      alt={inventoryName(variant)}
                      loading="lazy"
                      onError={() =>
                        setArtwork((current) => {
                          if (!current[variant.variantId]) return current;
                          const next = { ...current };
                          delete next[variant.variantId];
                          return next;
                        })
                      }
                    />
                  ) : (
                    <Disc3 aria-hidden="true" className="inventory-artwork-placeholder" />
                  )}
                  <span>
                    <strong>{inventoryName(variant)}</strong>
                    <small>
                      {formatLabel(variant.itemType ?? 'Format not set')}
                      {isSoldOutOnWebsite(variant) && (
                        <Badge variant="outline" className="inventory-sold-out">
                          Sold out on the website
                        </Badge>
                      )}
                    </small>
                  </span>
                </span>
                <span className="inventory-quantity">
                  <strong>{variant.quantity ?? '-'}</strong>
                  <small>{variant.itemType === 'Clothes' ? 'units' : 'copies'} on hand</small>
                </span>
                <span className="inventory-quantity">
                  <strong>{variant.onlineQuantity ?? '-'}</strong>
                  <small>allocated online</small>
                  {isLowStock(variant.onlineQuantity) && (
                    <Badge variant="outline" className="inventory-low">
                      Low stock
                    </Badge>
                  )}
                </span>
              </button>
            ))}
            <nav aria-label="Inventory pages" className="inventory-pagination">
              <Button
                variant="outline"
                disabled={!pageCursor || isSearchPending}
                onClick={() => {
                  typing.current = false;
                  const previous = pages.slice(0, -1);
                  setPages(previous.length ? previous : ['']);
                  setPageCursor(previous.at(-1) ?? '');
                }}
              >
                <ChevronLeft aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={!nextCursor || isSearchPending}
                onClick={() => {
                  if (nextCursor) {
                    typing.current = false;
                    setPages((value) => [...value, nextCursor]);
                    setPageCursor(nextCursor);
                  }
                }}
              >
                Next
                <ChevronLeft className="rotate-180" aria-hidden="true" />
              </Button>
            </nav>
          </aside>
        )}
        {selectedVariantId && (
          <div
            className={embedded ? 'staff-stock-task grid min-w-0 gap-4' : 'staff-stock-task inventory-task'}
            data-lenis-scroll-root={!embedded || undefined}
          >
            {otherPending && (
              <p role="alert">
                Another item's stock update is unconfirmed.{' '}
                <a className="underline" href="/stock/">
                  Check it in Inventory
                </a>{' '}
                before entering a new change.
              </p>
            )}
            {stocktake && (
              <section className="stocktake-progress" aria-label="Counting progress">
                <strong>
                  Count {stocktake.index + 1} of {stocktake.items.length}
                </strong>
                <span>
                  {stocktake.confirmed.length} recorded - {stocktake.skipped.length} skipped
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={isSubmitting || stocktake.index === 0}
                    onClick={() =>
                      protectInput(() => {
                        const previous = { ...stocktake, index: stocktake.index - 1 };
                        saveStocktake(previous);
                        chooseVariant(previous.items[previous.index]!.variantId);
                      })
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    disabled={isSubmitting}
                    onClick={() => protectInput(() => void advanceStocktake('skipped'))}
                  >
                    Skip for now
                  </Button>
                  <Button
                    variant="outline"
                    disabled={isSubmitting}
                    onClick={() => protectInput(() => saveStocktake(null))}
                  >
                    Finish counting
                  </Button>
                </div>
              </section>
            )}
            <p role="status" className="sr-only">
              {statusMessage}
            </p>

            {errorMessage && (
              <div
                className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-foreground"
                role="alert"
              >
                {errorMessage}
              </div>
            )}

            <Card className="staff-current-stock border-border bg-card">
              <CardHeader className="flex-row items-start justify-between gap-4">
                <div className="grid gap-1">
                  <CardTitle>Current stock</CardTitle>
                  <CardDescription>
                    {selectedStockDetail
                      ? (selectedStockDetail.displayName ?? selectedStockDetail.storeItemSlug.replaceAll('-', ' '))
                      : 'Choose an item to see its stock.'}
                  </CardDescription>
                  {selectedStockDetail && !embedded && (
                    <a
                      className="inline-flex min-h-11 items-center underline"
                      href={`/items/?${new URLSearchParams({
                        variantId: selectedStockDetail.variantId,
                        tab: 'selling',
                      })}`}
                      onClick={(event) => {
                        event.preventDefault();
                        const href = event.currentTarget.href;
                        protectInput(() => {
                          openStaffPage(staffLink(href));
                        });
                      }}
                    >
                      Selling
                    </a>
                  )}
                </div>
                {errorMessage && (
                  <Button
                    disabled={isLoading || isSubmitting}
                    onClick={() => void loadVariant(selectedVariantId, false, 'refresh')}
                    variant="outline"
                  >
                    Retry stock
                  </Button>
                )}
              </CardHeader>
              <CardContent className="grid gap-4">
                {isLoading && !selectedStockDetail ? (
                  <LoadingStateBlock
                    className="min-h-40 border-border bg-background"
                    title={loadingLabel}
                    description="Getting the latest stock count."
                  />
                ) : (
                  <div className="grid gap-4">
                    {preorderOpen && (
                      <Badge variant="secondary" className="w-fit uppercase tracking-[0.12em]">
                        Pre-order
                      </Badge>
                    )}
                    <div className="staff-stock-figures grid gap-3 sm:grid-cols-3">
                      <StockMetric
                        label="We have"
                        value={
                          !selectedStockDetail
                            ? undefined
                            : preorderOpen
                              ? 'Not here yet'
                              : selectedStockDetail.stock.quantity + selectedStockDetail.owedQuantity
                        }
                        hint={
                          preorderOpen
                            ? `The ${unit} have not arrived. Press Copies arrived when they do.`
                            : `All ${unit} in the office, including ones packed for orders.`
                        }
                      />
                      <StockMetric
                        label="Sold, not sent"
                        value={selectedStockDetail?.owedQuantity}
                        hint="Paid orders that still need to be sent."
                      />
                      <StockMetric
                        label="For sale"
                        value={selectedStockDetail?.stock.quantity}
                        hint="How many more people can buy."
                        highlight
                      />
                    </div>
                    {arrivalDone?.variantId === selectedVariantId && (
                      <p className="border-l-4 border-primary pl-3">
                        Pre-order ended. <strong>{arrivalDone.ready}</strong> {unit} ready to send.{' '}
                        <a className="underline" href="/orders/">
                          Go to Orders
                        </a>
                      </p>
                    )}
                    {arrivalStuckVariant === selectedVariantId && preorderOpen && (
                      <div role="alert" className="flex flex-wrap items-center gap-3 border border-destructive p-3">
                        <p>The copies are saved, but the pre-order is still open.</p>
                        <Button
                          type="button"
                          disabled={!canMutateSelectedStock || isSubmitting}
                          onClick={() => void handlePreorderChange(null)}
                        >
                          End pre-order
                        </Button>
                      </div>
                    )}
                    <p className="text-sm text-muted-foreground">
                      Online: <strong>{selectedStockDetail?.stock.onlineQuantity ?? '-'}</strong>. Held for checkouts:{' '}
                      <strong>{hasFreshStock ? (selectedStockDetail?.heldQuantity ?? '-') : '-'}</strong>. Updated{' '}
                      {formatDate(selectedStockDetail?.stock.updatedAt)}.
                    </p>
                    <ZeroStockStateControl
                      idPrefix="stock"
                      busy={submittingIntent === 'zeroStockState'}
                      disabled={!canMutateSelectedStock || isSubmitting}
                      value={selectedStockDetail?.stock.zeroStockState ?? 'sold_out'}
                      month={expectedMonthDraft}
                      waitingCount={selectedStockDetail?.availabilityAlertCount}
                      onValueChange={(value) => void handleZeroStockStateChange(value, expectedMonthDraft)}
                      onMonthChange={setExpectedMonthDraft}
                      monthAction={
                        expectedMonthDraft !== savedExpectedMonth && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              void handleZeroStockStateChange(
                                selectedStockDetail?.stock.zeroStockState ?? 'sold_out',
                                expectedMonthDraft,
                              )
                            }
                          >
                            Save month
                          </Button>
                        )
                      }
                    />
                    <StockFlagSwitch
                      busy={submittingIntent === 'lowStockNotice'}
                      checked={selectedStockDetail?.stock.showLowStock ?? false}
                      description={`When ${LOW_STOCK_NOTICE_THRESHOLD} or fewer are left online, shoppers see how many copies remain.`}
                      descriptionId="show-low-stock-description"
                      disabled={!canMutateSelectedStock || isSubmitting}
                      label="Show copies left"
                      onChange={(checked) => void handleShowLowStockChange(checked)}
                    />
                    <Suspense fallback={<p role="status">Loading pre-order settings…</p>}>
                      <PreorderControl
                        key={
                          selectedVariantId +
                          ':' +
                          selectedStockDetail?.stock.revision +
                          ':' +
                          (selectedStockDetail?.stock.preorder?.open ?? false)
                        }
                        preorder={selectedStockDetail?.stock.preorder ?? null}
                        disabled={!canMutateSelectedStock || isSubmitting}
                        busy={submittingIntent === 'preorder'}
                        onSave={handlePreorderChange}
                        onEnd={() => setArrivalOpen(true)}
                      />
                    </Suspense>
                    {arrivalOpen && selectedStockDetail && preorderOpen && (
                      <CopiesArrivedStep
                        key={selectedVariantId}
                        planned={selectedStockDetail.stock.quantity + selectedStockDetail.owedQuantity}
                        soldNotSent={selectedStockDetail.owedQuantity}
                        unit={unit}
                        busy={submittingIntent === 'preorder'}
                        onSave={(have) => void handleArrival(have)}
                        onCancel={() => setArrivalOpen(false)}
                      />
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="staff-stock-controls grid gap-5">
              <ButtonGroup aria-label="Stock operation mode" className="w-full sm:w-fit">
                <Button
                  type="button"
                  variant={stockMode === 'adjust' ? 'secondary' : 'outline'}
                  aria-pressed={stockMode === 'adjust'}
                  disabled={!!stocktake || startingStocktake}
                  onClick={() => setStockMode('adjust')}
                >
                  <ArrowDownUp aria-hidden="true" />
                  Add or remove copies
                </Button>
                <Button
                  type="button"
                  variant={stockMode === 'count' ? 'secondary' : 'outline'}
                  aria-pressed={stockMode === 'count'}
                  onClick={() => setStockMode('count')}
                >
                  <ClipboardCheck aria-hidden="true" />
                  Count stock
                </Button>
              </ButtonGroup>
              {embedded && (
                <p className="text-sm text-muted-foreground">
                  Stock updates immediately and is not part of Publish changes.
                </p>
              )}
              <div className="grid gap-5">
                <div hidden={stockMode !== 'adjust'}>
                  <Card className="border-border bg-card">
                    <CardHeader>
                      <CardTitle className="sr-only">Add or remove copies</CardTitle>
                      <CardDescription>
                        Remove stock after a sale or a gift. Add stock when new copies arrive.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <form
                        className="grid gap-3"
                        onSubmit={handleStockChange}
                        aria-busy={submittingIntent === 'stockChange' ? 'true' : undefined}
                      >
                        <SegmentedChoice
                          label="What changed?"
                          path="stock-change-direction"
                          disabled={!selectedStockDetail || isSubmitting}
                          value={stockDirection}
                          options={[
                            { value: 'remove', label: 'Remove stock' },
                            { value: 'add', label: 'Add stock' },
                          ]}
                          onChange={(next) => setStockDirection(next as 'add' | 'remove')}
                        />
                        <label htmlFor="stock-change-delta" className="flex items-center gap-2">
                          <Hash className="size-4 text-muted-foreground" aria-hidden="true" />
                          How many?
                        </label>
                        <CountStepper
                          id="stock-change-delta"
                          label={stockDirection === 'remove' ? 'copies to remove' : 'copies to add'}
                          disabled={!selectedStockDetail || isSubmitting}
                          value={/^\d+$/.test(changeDelta) ? Number(changeDelta) : null}
                          min={1}
                          onChange={(count) => setChangeDelta(String(count))}
                          onClear={() => setChangeDelta('')}
                        />
                        <label htmlFor="stock-change-reason" className="flex items-center gap-2">
                          <Tag className="size-4 text-muted-foreground" aria-hidden="true" />
                          Reason
                        </label>
                        <select
                          className="min-h-11 border border-input bg-background p-2"
                          disabled={!selectedStockDetail || isSubmitting}
                          id="stock-change-reason"
                          name="reason"
                          onChange={(event) => setChangeReason(event.target.value as StockChangeReason)}
                          required
                          value={changeReason}
                        >
                          {Object.entries(stockChangeReasons)
                            .filter(([reason]) => preorderOpen || reason !== 'preorder')
                            .map(([reason, label]) => (
                              <option key={reason} value={reason}>
                                {label}
                              </option>
                            ))}
                        </select>
                        <label htmlFor="stock-change-notes" className="flex items-center gap-2">
                          <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                          Notes (optional)
                        </label>
                        <Textarea
                          className="border-input bg-background"
                          disabled={!selectedStockDetail || isSubmitting}
                          id="stock-change-notes"
                          maxLength={500}
                          name="notes"
                          onChange={(event) => setChangeNotes(event.target.value)}
                          placeholder="Notes"
                          value={changeNotes}
                        />
                        <div
                          className="staff-operation-preview"
                          data-invalid={adjustmentInvalid ? 'true' : undefined}
                          aria-live="polite"
                        >
                          <span>After this change</span>
                          <strong>
                            {adjustmentInvalid
                              ? 'Cannot go below zero'
                              : adjustmentQuantity === null || !selectedStockDetail
                                ? 'Enter a quantity'
                                : `${adjustmentQuantity} on hand · ${Math.min(adjustmentQuantity, Math.max(0, selectedStockDetail.stock.onlineQuantity + Number(changeDelta) * (stockDirection === 'remove' ? -1 : 1)))} allocated online`}
                          </strong>
                        </div>
                        {changeUnconfirmed && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={!hasFreshStock || historyPending || !!historyError}
                            onClick={() => {
                              setChangeUnconfirmed(false);
                              sessionStorage.removeItem(pendingChangeKey);
                              setChangeDelta('');
                              setChangeNotes('');
                              setErrorMessage(null);
                            }}
                          >
                            I checked the stock and history
                          </Button>
                        )}
                        <Button
                          disabled={
                            !canMutateSelectedStock ||
                            isSubmitting ||
                            !hasChange ||
                            adjustmentInvalid ||
                            changeUnconfirmed
                          }
                          type="submit"
                        >
                          {submittingIntent === 'stockChange' ? (
                            <LoadingButtonContent label="Updating stock" />
                          ) : (
                            'Update stock now'
                          )}
                        </Button>
                      </form>
                    </CardContent>
                  </Card>
                </div>

                <div hidden={stockMode !== 'count'}>
                  <Card className="border-border bg-card">
                    <CardHeader>
                      <CardTitle className="sr-only">Count stock</CardTitle>
                      <CardDescription>
                        Count everything in the office, including copies packed for orders not sent yet.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <form
                        className="grid gap-3"
                        onSubmit={handleStockCount}
                        aria-busy={submittingIntent === 'stockCount' ? 'true' : undefined}
                      >
                        <label htmlFor="stock-count-counted-quantity" className="flex items-center gap-2">
                          <Package className="size-4 text-muted-foreground" aria-hidden="true" />
                          How many {unit} do we have?
                        </label>
                        <CountStepper
                          id="stock-count-counted-quantity"
                          label={unit}
                          invalid={countSplit.short > 0}
                          disabled={!selectedStockDetail || isSubmitting}
                          value={/^\d+$/.test(countedQuantity) ? Number(countedQuantity) : null}
                          min={0}
                          onChange={(count) => {
                            setCountedQuantity(String(count));
                            // Online can never be more than what is for sale.
                            const forSale = splitCopies(count, soldNotSent).forSale;
                            if (/^\d+$/.test(onlineQuantity) && Number(onlineQuantity) > forSale)
                              setOnlineQuantity(String(forSale));
                            setCountEdited(true);
                          }}
                        />
                        <label htmlFor="stock-count-online-quantity" className="flex items-center gap-2">
                          <ShoppingBag className="size-4 text-muted-foreground" aria-hidden="true" />
                          Online
                        </label>
                        <CountStepper
                          id="stock-count-online-quantity"
                          label="online copies"
                          disabled={!selectedStockDetail || isSubmitting}
                          value={/^\d+$/.test(onlineQuantity) ? Number(onlineQuantity) : null}
                          min={0}
                          max={countValid ? countSplit.forSale : undefined}
                          limitMessage="Online cannot be more than For sale."
                          onChange={(count) => {
                            setOnlineQuantity(String(count));
                            setCountEdited(true);
                          }}
                        />
                        <label htmlFor="stock-count-notes" className="flex items-center gap-2">
                          <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                          Notes (optional)
                        </label>
                        <Textarea
                          className="border-input bg-background"
                          disabled={!selectedStockDetail || isSubmitting}
                          id="stock-count-notes"
                          maxLength={500}
                          name="notes"
                          onChange={(event) => setCountNotes(event.target.value)}
                          placeholder="Notes"
                          value={countNotes}
                        />
                        {countNeedsReassessment && (
                          <Button
                            disabled={
                              !canMutateSelectedStock ||
                              !hasFreshStock ||
                              isLoading ||
                              isSubmitting ||
                              historyPending ||
                              !!historyError
                            }
                            onClick={() => {
                              if (!selectedStockDetail || !hasFreshStock) return;
                              setExpectedRevision(selectedStockDetail.stock.revision);
                              sessionStorage.removeItem(pendingCountKey);
                              setCountUnconfirmed(false);
                              setCountNeedsReassessment(false);
                              setStatusMessage(
                                'Count reassessed against the displayed stock. Review and save when ready.',
                              );
                            }}
                            type="button"
                            variant="outline"
                          >
                            I have reassessed this count
                          </Button>
                        )}
                        {countValid && countSplit.short > 0 ? (
                          <p role="alert" className="border border-destructive p-3 text-sm">
                            <strong>{countSplit.short} short.</strong> {soldNotSent} {unit} are sold, not sent. For sale
                            becomes 0.{' '}
                            <a className="underline" href="/orders/">
                              See the orders
                            </a>
                          </p>
                        ) : (
                          <div className="staff-operation-preview" aria-live="polite">
                            <span>Count to save</span>
                            <strong>
                              {countValid && onlineQuantity
                                ? `${soldNotSent} sold, not sent · ${countSplit.forSale} for sale · ${onlineQuantity} online`
                                : 'Enter both numbers'}
                            </strong>
                          </div>
                        )}
                        <Button
                          disabled={
                            !canMutateSelectedStock ||
                            !hasFreshStock ||
                            isSubmitting ||
                            isLoading ||
                            countNeedsReassessment
                          }
                          type="submit"
                        >
                          {submittingIntent === 'stockCount' ? (
                            <LoadingButtonContent label="Saving count" />
                          ) : stocktake ? (
                            'Record count and next'
                          ) : (
                            'Save count'
                          )}
                        </Button>
                      </form>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </div>

            <details open={embedded ? undefined : true} className="border border-border bg-card p-4">
              <summary className="cursor-pointer font-medium">Recent history</summary>
              <Card className="border-0 bg-card shadow-none">
                <CardHeader>
                  <CardTitle className="sr-only">Recent history</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2">
                  {historyPending && <LoadingInline label="Loading stock history" />}
                  {historyError && (
                    <p role="alert" className="text-sm text-destructive">
                      History could not load. {historyError}
                      <Button variant="outline" onClick={() => void loadVariant(selectedVariantId, false, 'refresh')}>
                        Retry history
                      </Button>
                    </p>
                  )}
                  {history.map((entry) => (
                    <HistoryRow entry={entry} key={`${entry.type}-${entry.id}`} />
                  ))}
                  {!historyPending && !historyError && history.length === 0 && (
                    <p className="text-sm text-muted-foreground">No recent history loaded.</p>
                  )}
                </CardContent>
              </Card>
            </details>
          </div>
        )}
      </section>{' '}
      <AlertDialog
        open={!!leaveAction}
        onOpenChange={(open) => {
          if (!open) {
            setLeaveAction(null);
            resolveHistoryLeave.current?.(false);
            resolveHistoryLeave.current = null;
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave this unfinished stock change?</AlertDialogTitle>
            <AlertDialogDescription>
              These entries have not been recorded. Keep editing or discard them to continue.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = leaveAction;
                setLeaveAction(null);
                setChangeDelta('');
                setChangeNotes('');
                setCountEdited(false);
                setCountNotes('');
                action?.();
              }}
            >
              Discard and continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function readStockLoadingLabel(intent: StockLoadingIntent) {
  if (intent === 'refresh') return 'Refreshing stock';
  if (intent === 'search') return 'Searching items';
  if (intent === 'variant') return 'Loading selected stock';
  return 'Loading stock workspace';
}

const prefetchedWithinMs = 2_000;
const inventoryQueryKey = (base: string, q: string, area: string, format: string, cursor: string) =>
  ['inventory-page', base, q, area, format, cursor] as const;
const stockQueryKey = (base: string, variantId: string) => ['stock-detail', base, variantId] as const;

/** Stock's one read, its inventory page, started by the Staff router with the route change. */
export function prefetchStock(base: string, params: URLSearchParams) {
  const [q, area, format, cursor] = [
    params.get('q') ?? '',
    params.get('area') ?? 'all',
    params.get('format') ?? '',
    params.get('cursor') ?? '',
  ];
  readStaffQuery(
    inventoryQueryKey(base, q, area, format, cursor),
    () =>
      createInternalStockApi({ backendBaseUrl: base }).readInventory({
        q,
        area,
        format: format || undefined,
        cursor: cursor || undefined,
      }),
    prefetchedWithinMs,
  ).catch(() => {});
}

export function canSubmitStockMutation(
  selectedVariantId: string,
  stockDetail: Pick<InternalStockDetail, 'variantId'> | null,
) {
  return Boolean(selectedVariantId && stockDetail?.variantId === selectedVariantId);
}

export async function saveStockPreorder(
  api: Pick<ReturnType<typeof createInternalStockApi>, 'setStockPreorder'>,
  variantId: string,
  body: SetStockPreorderBody,
  refresh: () => Promise<void>,
): Promise<{ statusMessage: string; errorMessage: string | null }> {
  try {
    await api.setStockPreorder(variantId, body);
    await refresh();
    return { statusMessage: body.shipEstimate ? 'Pre-order saved.' : 'Pre-order ended.', errorMessage: null };
  } catch (error) {
    await refresh();
    return {
      statusMessage:
        error instanceof InternalStockApiError && error.status === 409
          ? 'Stock changed. Review the current item before retrying the pre-order.'
          : 'Pre-order was not confirmed. Review the refreshed item before trying again.',
      errorMessage: readErrorMessage(error),
    };
  }
}

// Records the copies we have, then ends the pre-order with the revision the count returned. If only the count
// saves, the caller keeps it and offers to end the pre-order again.
export async function recordCopiesArrived(
  api: Pick<ReturnType<typeof createInternalStockApi>, 'recordStockCount' | 'setStockPreorder'>,
  variantId: string,
  expectedRevision: number | null,
  have: number,
  soldNotSent: number,
): Promise<{ step: 'ended' | 'count_failed' | 'end_failed'; statusMessage: string; errorMessage: string | null }> {
  let revision: number | null;
  try {
    const counted = await api.recordStockCount(
      variantId,
      {
        expectedRevision,
        countedQuantity: have,
        notes: have === 0 ? 'The records did not come' : 'Copies arrived',
        onlineQuantity: splitCopies(have, soldNotSent).forSale,
      },
      crypto.randomUUID(),
    );
    revision = counted.stock.revision;
  } catch (error) {
    return {
      step: 'count_failed',
      statusMessage:
        error instanceof InternalStockApiError && error.status === 409
          ? 'Stock changed while the step was open. Check the numbers and save again.'
          : 'The copies were not saved. Check the stock and try again.',
      errorMessage: readErrorMessage(error),
    };
  }
  try {
    await api.setStockPreorder(variantId, { expectedRevision: revision, shipEstimate: null });
    return {
      step: 'ended',
      statusMessage: have === 0 ? 'Pre-order stopped. For sale is 0.' : 'Pre-order ended.',
      errorMessage: null,
    };
  } catch (error) {
    return {
      step: 'end_failed',
      statusMessage: 'The copies are saved, but the pre-order is still open.',
      errorMessage: readErrorMessage(error),
    };
  }
}

// Sold Out never carries an expected month, so choosing it clears any saved month.
export async function saveZeroStockState(
  api: Pick<ReturnType<typeof createInternalStockApi>, 'setZeroStockState'>,
  variantId: string,
  body: SetZeroStockStateBody,
  refresh: () => Promise<void>,
): Promise<{ statusMessage: string; errorMessage: string | null }> {
  try {
    await api.setZeroStockState(variantId, {
      ...body,
      expectedMonth: body.zeroStockState === 'sold_out' ? null : body.expectedMonth,
    });
    await refresh();
    return { statusMessage: 'Saved what shoppers see when sold out.', errorMessage: null };
  } catch (error) {
    await refresh();
    return {
      statusMessage:
        error instanceof InternalStockApiError && error.status === 409
          ? 'Stock changed. Review the current item before choosing again.'
          : error instanceof InternalStockApiError && error.status === 400
            ? 'Choose a month that has not passed, or leave it empty.'
            : 'The sold-out choice was not confirmed. Refresh the item before trying again.',
      errorMessage: readErrorMessage(error),
    };
  }
}

function StockFlagSwitch({
  busy,
  checked,
  description,
  descriptionId,
  disabled,
  label,
  onChange,
}: {
  busy: boolean;
  checked: boolean;
  description: ReactNode;
  descriptionId: string;
  disabled: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        'relative flex items-center justify-between gap-4 border-t border-border pt-4',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
      )}
      aria-busy={busy ? 'true' : undefined}
    >
      <span className="grid gap-1">
        <span className="font-medium">{label}</span>
        <span id={descriptionId} className="text-sm text-muted-foreground">
          {description}
        </span>
      </span>
      <input
        checked={checked}
        className="peer sr-only"
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
        role="switch"
        aria-describedby={descriptionId}
        type="checkbox"
      />
      <SwitchTrack />
    </label>
  );
}

function StockMetric({
  label,
  value,
  hint,
  highlight = false,
}: {
  label: string;
  value?: number | string | null | undefined;
  hint: string;
  highlight?: boolean;
}) {
  return (
    <div
      className="staff-stock-metric grid content-start gap-2 bg-background p-4"
      data-highlight={highlight ? 'true' : undefined}
    >
      <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p
        className={cn(
          'staff-stock-metric-value font-semibold text-foreground',
          typeof value === 'number' && 'font-mono tabular-nums',
        )}
      >
        {value ?? '-'}
      </p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  const quantityLabel =
    entry.type === 'change'
      ? `${entry.quantityDelta > 0 ? '+' : ''}${entry.quantityDelta}`
      : `we have ${entry.countedQuantity}${entry.owedQuantity ? ` · ${entry.owedQuantity} sold, not sent` : ''}`;

  return (
    <article className="staff-history-row grid gap-2 p-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-center">
      <Badge variant="outline" className="w-fit font-mono uppercase tracking-[0.12em]">
        {entry.type === 'change' ? 'Stock change' : 'Stock count'}
      </Badge>
      <div className="grid gap-1">
        <p className="font-mono text-xs text-foreground">{quantityLabel}</p>
        <p className="text-xs text-muted-foreground">
          {entry.actorEmail} / {formatDate(entry.recordedAt)}
        </p>
        {entry.notes && <p className="text-sm text-muted-foreground">{entry.notes}</p>}
      </div>
      {'onlineQuantity' in entry && (
        <p className="font-mono text-xs text-muted-foreground">Online: {entry.onlineQuantity}</p>
      )}
    </article>
  );
}

function formatDate(value?: string | null): string {
  if (!value) {
    return '-';
  }

  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Athens',
  }).format(new Date(value));
}

function normalizeNotes(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown stock operation error.';
}
