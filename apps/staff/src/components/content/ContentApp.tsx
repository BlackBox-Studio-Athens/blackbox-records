import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { scrollElementWithLenis, scrollWithLenis } from '../../lib/lenis-scroll';
import '../publication/content.css';
import ContentFeature from './ContentFeature';
import StaffGradient from './StaffGradient';
import {
  followStaffHistory,
  rememberStaffPosition,
  restoreStaffPosition,
  staffPages,
  writeStaffLocation,
  staffEntry,
  staffLink,
  returnStaffTask,
  replaceStaffTask,
  announceStaffEntry,
  onStaffLeave,
  openStaffPage,
} from '../../lib/staff-navigation';
import StaffBack from '../../lib/StaffBack';
import { Button } from '../ui/button';
import { ArrowLeft, Eye, EyeOff, Plus, RefreshCw, Search } from 'lucide-react';

import WebsitePages from './WebsitePages';
import { useDraftAutosave } from '../../lib/use-draft-autosave';
import type { ItemCommerce } from '../../lib/item-commerce';
import { freshOnly, readStaffQuery, screenData, useStaffRead, writeFromFresh } from '../../lib/staff-query';
import { noDialog, viewOf, type EditorDialog, type EditorPhase, type WorkspaceView } from './editor-state';
import { headingFocus } from './heading-focus';
import type { RecordCollection } from './record-state';
import { openRecord, takeRecordRead } from './record-reads';
/** The Staff router starts a record's one read on the route change. */
export { prefetchRecord } from './record-reads';
import type { BandcampWait } from './BandcampField';
import type { RecordSections } from './EditorCards';

import { Skeleton } from '../ui/skeleton';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';

import { Alert, AlertDescription } from '../ui/alert';
import { Tabs } from 'radix-ui';
import {
  Group as ResizablePanelGroup,
  Panel as ResizablePanel,
  Separator as ResizableHandle,
} from 'react-resizable-panels';

// Menus, dialogs, sheets and the record page load on demand to keep the Website route's first load small.
const EditorMenus = lazy(() => import('./EditorMenus'));
const EditorDialogs = lazy(() => import('./EditorDialogs'));
const RecordPage = lazy(() => import('./RecordPage'));
const ContentList = lazy(() => import('./ContentList'));
const ImagesPage = lazy(() => import('./ImagesPage'));
const ContentFields = lazy(() => import('./ContentFields'));
import {
  contentSections,
  singletonContentSections,
  type ContentSection,
  type ContentData,
} from '../../lib/content-sections';

const ContentPreview = lazy(() => import('../publication/ContentPreview'));
const PublicationReviewFlow = lazy(() => import('../publication/PublicationReviewFlow'));

import { requestPublicationHistory } from '../../lib/publication-history-events';
import PublicationStatus from '../publication/PublicationStatus';
import type { ContentValidation, getContentValidation } from '../publication/content-validation';
import type { ContentPublication } from '../../lib/backend/content-publication-api';
import type * as EditorialApiModule from '../../lib/backend/editorial-api';
import type {
  EditorialList,
  EditorialRecord,
  EntryChanges,
  Read,
  StaffListItem,
  StaffListQuery,
  StaffRecordRead,
} from '../../lib/backend/editorial-api';
import { defaultListSort, isListCollection, listReadOf, shownPage, staleLaterPage, type ListRead } from './list-model';
import type { ListCriteria } from './list-controls';

// The editorial client carries the strict Staff read schemas, so it loads with the first read, not the page.
type EditorialApi = typeof EditorialApiModule;
let editorialApi: EditorialApi | null = null;
const loadEditorialApi = () => import('../../lib/backend/editorial-api').then((module) => (editorialApi = module));
const editorialRequest = async <T,>(base: string, path: string, body?: object | FormData, method?: string) =>
  (await loadEditorialApi()).editorialRequest<T>(base, path, body, method);
/** The HTTP status of an editorial API error; errors only arrive after the client loaded. */
const apiStatus = (error: unknown) =>
  editorialApi && error instanceof editorialApi.EditorialApiError ? error.status : undefined;
const recordCollections: readonly string[] = ['releases', 'distro'] satisfies RecordCollection[];

// Loaded on demand: the reader brings the content schemas, which the overview does not need.
const typedValues = (collection: string, data: ContentData) =>
  import('./typed-values').then(({ editorData }) => editorData(collection, data));

type Document = { item: EditorialRecord; _rev: string };

const websiteStates: Record<string, string> = {
  published: 'Everything is live',
  draft: 'Draft',
  changes: 'Unpublished changes',
  pending: 'Updating website…',
};

/** List criteria from a location: area, format and sort; search is read on its own. */
const criteriaOf = (params: URLSearchParams): Omit<ListCriteria, 'q'> => ({
  area: params.get('area') ?? 'all',
  format: params.get('format') ?? '',
  sort: params.get('sort') ?? defaultListSort,
});

/** A list row as the editor's record; the list-only Check needed and Status unavailable are read again by the editor. */
const listRecord = ({ slug, publicationState, ...item }: StaffListItem): EditorialRecord => ({
  ...item,
  slug: slug ?? '',
  ...(publicationState === 'checkNeeded' || publicationState === 'checkUnknown' ? {} : { publicationState }),
});

export default function ContentApp({ backendBaseUrl: base }: { backendBaseUrl: string }) {
  const [commerce, setCommerce] = useState<ItemCommerce>({ status: 'loading' });
  const selling = commerce.status === 'ready' ? commerce.state : null;
  const [focusedPath, setFocusedPath] = useState('');
  const commerceGuard = useRef<(() => boolean) | null>(null);
  const registerCommerceGuard = useCallback((guard: (() => boolean) | null) => {
    commerceGuard.current = guard;
  }, []);
  const uploadPending = useRef(false);
  const bandcampPendingRef = useRef<BandcampWait>(false);
  const [bandcampPending, setBandcampPending] = useState<BandcampWait>(false);
  const [editorReset, setEditorReset] = useState(0);
  const registerBandcampPending = useCallback((pending: BandcampWait) => {
    bandcampPendingRef.current = pending;
    setBandcampPending(pending);
  }, []);
  const uploadGroups = useRef(0);
  const publicationRequest = useRef(false);
  const [uploading, setUploading] = useState(false);
  const registerUploadPending = useCallback((pending: boolean) => {
    uploadGroups.current = Math.max(0, uploadGroups.current + (pending ? 1 : -1));
    setUploading((uploadPending.current = uploadGroups.current > 0));
  }, []);
  useEffect(() => {
    return onStaffLeave((event) => {
      if (uploadPending.current || publicationRequest.current || bandcampPendingRef.current) event.preventDefault();
    });
  }, []);
  function canLeaveEditor() {
    if (publicationRequest.current) return false;
    if (bandcampPendingRef.current) {
      setMessage('Resolve, revert or clear the Bandcamp player before saving or leaving this item.');
      return false;
    }
    if (uploadPending.current) {
      setMessage('Wait for the image uploads to finish before leaving this item.');
      return false;
    }
    if (commerceGuard.current && !commerceGuard.current()) {
      setMessage('Finish the stock entry, or wait for the price draft to save, before leaving this item.');
      return false;
    }
    return true;
  }
  const [view, setView] = useState<WorkspaceView>({ kind: 'entries' });
  const landing = view.kind === 'pages' || view.kind === 'footer' ? view.kind : null;
  const media = view.kind === 'media';
  const reviewing = view.kind === 'review' ? view.intent : null;
  const [collection, setCollection] = useState<ContentSection>('artists');
  const [listRead, setListRead] = useState<ListRead>({ kind: 'loading', previous: null });
  const listSequence = useRef(0);
  const editorSequence = useRef(0);
  const [cursor, setCursor] = useState<string>();
  const [query, setQuery] = useState('');
  const [catalogArea, setCatalogArea] = useState('all');
  const [format, setFormat] = useState('');
  const [sort, setSort] = useState<string>(defaultListSort);
  const [pageCursors, setPageCursors] = useState<string[]>(['']);
  const [pageStuck, setPageStuck] = useState(false);
  const pageCursor = useRef('');
  const browseKey = useRef('');
  const listPending = useRef(false);
  const retryList = useRef<() => void>(() => {});
  const rows = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  function turnPage(direction: 'previous' | 'next' | 'first') {
    if (listPending.current || busy) return;
    const trail =
      direction === 'first' ? [''] : direction === 'previous' ? pageCursors.slice(0, -1) : [...pageCursors, cursor!];
    if (!trail.length || (direction === 'next' && !cursor)) return;
    rememberStaffPosition();
    const params = new URLSearchParams(location.search);
    void list(collection, trail.at(-1)!, params.get('q') ?? '', { mode: 'page', trail, criteria: criteriaOf(params) });
  }

  const [mobileEditor, setMobileEditor] = useState(false);
  const [dialog, setDialog] = useState<EditorDialog>(noDialog);
  const reloadFocus = useRef<HTMLElement | null>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const [openedHeading] = useState(() => headingFocus(editorHeading));
  const listHeading = useRef<HTMLHeadingElement>(null);

  function updateUrl(section: ContentSection, id?: string, mediaView = false, replace = false) {
    const params = new URLSearchParams({ collection: section });
    if (section === collection) {
      if (query) params.set('q', query);
      if (catalogArea !== 'all') params.set('area', catalogArea);
      if (format) params.set('format', format);
      if (sort !== defaultListSort) params.set('sort', sort);
      if (pageCursor.current) params.set('cursor', pageCursor.current);
    }
    if (id) params.set('id', id);
    if (mediaView) params.set('view', 'media');
    const returnTo = new URLSearchParams(location.search).get('returnTo');
    if (returnTo) params.set('returnTo', returnTo);
    const next = `${window.location.pathname}?${params}`;
    if (next !== window.location.pathname + window.location.search) {
      rememberStaffPosition();
      writeStaffLocation(next, { push: !replace, task: !replace && !!id, pages: pageCursors });
    }
  }

  useEffect(() => {
    if (mobileEditor && !media) editorHeading.current?.focus();
  }, [mobileEditor, media]);
  const [document, setDocument] = useState<Document | null>(null);
  const [data, setData] = useState<ContentData>({});
  const [dirty, setDirty] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [phase, setPhase] = useState<EditorPhase>({ kind: 'idle' });
  const busy = phase.kind === 'loading';
  const conflict = phase.kind === 'conflict';
  const preparingPublication = phase.kind === 'preparing' ? phase.intent : null;
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const busyFocus = useRef<HTMLElement | null>(null);

  function setBusy(value: boolean) {
    if (value) busyFocus.current = window.document.activeElement as HTMLElement | null;
    setPhase((current) => (value ? { kind: 'loading' } : current.kind === 'loading' ? { kind: 'idle' } : current));
  }
  function setConflict(value: boolean) {
    setPhase((current) => (value ? { kind: 'conflict' } : current.kind === 'conflict' ? { kind: 'idle' } : current));
  }

  useEffect(() => {
    if (busy) return;
    if (busyFocus.current?.isConnected && window.document.activeElement === window.document.body) {
      busyFocus.current.focus();
    }
    busyFocus.current = null;
  }, [busy]);
  const [message, setMessage] = useState('');
  const [ready, setReady] = useState(false);
  const [comparisonRetry, setComparisonRetry] = useState(0);
  const [preview, setPreview] = useState(false);
  const [desktopPreview, setDesktopPreview] = useState(false);
  useEffect(() => {
    try {
      setDesktopPreview(localStorage.getItem('blackbox-content-preview') !== 'closed');
    } catch {
      /* Optional preference. */
    }
  }, []);

  function togglePreview() {
    const next = !desktopPreview;
    setDesktopPreview(next);
    try {
      localStorage.setItem('blackbox-content-preview', next ? 'open' : 'closed');
    } catch {
      /* Optional preference. */
    }
  }

  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1280px)');
    const change = () => {
      setWide(media.matches);
      if (!media.matches) setPreview(false);
    };
    change();
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const [pendingNew, setPendingNew] = useState<ContentData | null>(null);
  const [publications, setPublications] = useState<ContentPublication[]>([]);
  const publicationsRead = useRef(false);
  const [publicationMessage, setPublicationMessage] = useState('');
  const [publicationStatusError, setPublicationStatusError] = useState('');
  const refreshedPublication = useRef('');
  const pendingKey = `blackbox-content-create:${base}`;
  const [entryChanges, setEntryChanges] = useState<Read<EntryChanges<RecordCollection>> | null>(null);
  const recordOpen = !!document && recordCollections.includes(collection);
  // The open record as screen data: cached while it reads again; Discard writes only from the fresh read.
  const documentReadAt = useRef(0);
  const documentRead = document && screenData(document, documentReadAt.current, busy);

  function openPublicationSurface() {
    requestPublicationHistory({
      ...(collection ? { collection } : {}),
      ...(document?.item.id ? { recordId: document.item.id } : {}),
    });
  }

  const [validate, setValidate] = useState<typeof getContentValidation>();
  const hasDocument = !!document;
  useEffect(() => {
    if (!hasDocument || validate) return;
    let active = true;
    void import('../publication/content-validation')
      .then(({ getContentValidation }) => {
        if (active) setValidate(() => getContentValidation);
      })
      .catch(() => {
        if (active) setMessage('Form validation could not load. Reload the workspace to continue.');
      });
    return () => {
      active = false;
    };
  }, [hasDocument, validate]);
  const validation: ContentValidation = validate
    ? validate(collection, data)
    : { valid: false, issues: [], byPath: {} };

  useEffect(() => {
    if (!document?.item.id) return;
    let active = true;
    const id = document.item.id;
    void (
      takeRecordRead(base, collection, id, 'summary', 'editor') ??
      editorialRequest<EditorialList<EditorialRecord>>(
        base,
        `blackbox/workspace?collection=${collection}&id=${encodeURIComponent(id)}`,
      )
    )
      .then((page) => {
        const item = page.items[0];
        if (!item) throw new Error('The accepted version is unavailable.');
        if (active) {
          setDocument((current) =>
            current?.item.id === id
              ? {
                  ...current,
                  item: {
                    ...current.item,
                    publicationState: item.publicationState,
                    selling: item.selling,
                    acceptedData: item.acceptedData ?? null,
                  },
                }
              : current,
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [base, collection, document?.item.id, comparisonRetry]);

  // Per-section Changed comes from the saved entry compared with the accepted website version.
  const changesId = recordOpen ? document?.item.id : '';
  // The first known publication state arrives with the opening reads; only a later change is a new accepted version.
  const [acceptedVersion, setAcceptedVersion] = useState(0);
  const knownPublication = useRef<{ id: string; state: unknown }>({ id: '', state: undefined });
  useEffect(() => {
    const id = document?.item.id ?? '';
    const state = document?.item.publicationState;
    const known = knownPublication.current;
    knownPublication.current = { id, state };
    if (known.id === id && known.state !== undefined && state !== undefined && known.state !== state)
      setAcceptedVersion((version) => version + 1);
  }, [document?.item.id, document?.item.publicationState]);
  useEffect(() => setEntryChanges(null), [changesId]);
  useEffect(() => {
    if (!changesId) return;
    const controller = new AbortController();
    void (
      takeRecordRead(base, collection, changesId, 'changes', 'editor') ??
      loadEditorialApi().then(({ readStaffEntryChanges }) =>
        readStaffEntryChanges(base, collection as RecordCollection, changesId, controller.signal),
      )
    )
      .then((read) => {
        if (!controller.signal.aborted) setEntryChanges(read);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEntryChanges(null);
      });
    return () => controller.abort();
    // A finished publication changes the accepted version; reading the summary at opening does not.
  }, [base, collection, changesId, document?._rev, acceptedVersion, comparisonRetry]);

  useEffect(() => {
    announceStaffEntry(document && recordOpen ? title : null);
  });
  useEffect(() => () => announceStaffEntry(null), []);

  function focusFirstInvalid(result = validation) {
    const path = result.firstPath;
    const controls = [...window.document.querySelectorAll<HTMLElement>('[data-content-path]')];
    const target = path
      ? (controls.find((control) => control.dataset.contentPath === path) ??
        controls.find((control) => path.startsWith(`${control.dataset.contentPath}.`)))
      : controls[0];
    if (!target) return;
    let parent = target.parentElement;
    while (parent) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
      parent = parent.parentElement;
    }
    target.focus({ preventScroll: true });
    scrollElementWithLenis(target, { block: 'center' });
  }

  function requireValidContent(result = validation) {
    if (result.valid) return true;
    setDialog(noDialog);
    setValidationAttempt((attempt) => attempt + 1);
    setMessage('');
    requestAnimationFrame(() => focusFirstInvalid(result));
    return false;
  }

  /** The record read's latest website attempt for this record, shown as the publication list would show it. */
  function showPublicationSummary(
    read: StaffRecordRead['publicationSummary'],
    id: string,
    section: string,
    title: string,
  ) {
    // The full publication list, once read, already covers this record.
    if (publicationsRead.current) return;
    if (read.kind === 'unavailable') {
      setPublicationStatusError('Publication status is unavailable. Check again before assuming a change is live.');
      return;
    }
    const attempt = read.value;
    const items: ContentPublication[] = attempt
      ? [{ ...attempt, entries: [{ collection: section, recordId: id, title }] }]
      : [];
    setPublications(items);
    setPublicationStatusError('');
    setPublicationMessage(items.length ? '' : 'No publication requests yet.');
    // The record read is the fresh record, so this attempt needs no reload of it.
    if (attempt) refreshedPublication.current = attempt.id;
  }

  async function publicationStatus() {
    publicationsRead.current = true;
    try {
      const result = await (await import('../../lib/backend/content-publication-api')).readContentPublications(base);
      setPublications(result.items);
      setPublicationStatusError('');
      setPublicationMessage(result.items.length ? '' : 'No publication requests yet.');
      const latest = result.items[0];
      if (latest && latest.status !== 'pending' && latest.id !== refreshedPublication.current && document?.item.id) {
        const loaded = await editorialRequest<Document>(
          base,
          `content/${collection}/${encodeURIComponent(document.item.id)}`,
        );
        const summary = await editorialRequest<EditorialList<EditorialRecord>>(
          base,
          `blackbox/workspace?collection=${collection}&id=${encodeURIComponent(loaded.item.id)}`,
        );
        setDocument((current) =>
          current?.item.id === loaded.item.id
            ? {
                ...current,
                ...(JSON.stringify(editorialApi?.editorialWriteData(current.item.data)) ===
                JSON.stringify(editorialApi?.editorialWriteData(loaded.item.data))
                  ? { _rev: loaded._rev }
                  : {}),
                item: {
                  ...current.item,
                  publicationState: summary.items[0]?.publicationState,
                  selling: summary.items[0]?.selling,
                  acceptedData: summary.items[0]?.acceptedData ?? null,
                },
              }
            : current,
        );

        refreshedPublication.current = latest.id;
      }
    } catch {
      setPublicationStatusError('Publication status is unavailable. Check again before assuming a change is live.');
    }
  }

  async function list(
    section = collection,
    next = pageCursor.current,
    search = query,
    options: {
      mode?: 'page' | 'criteria' | 'restore';
      trail?: string[];
      criteria?: Omit<ListCriteria, 'q'>;
      /** A background read keeps the shown page and raises nothing if it fails. */
      quiet?: boolean;
    } = {},
  ): Promise<EditorialList<EditorialRecord> | null> {
    if (listPending.current && (!options.mode || options.mode === 'page')) return null;
    const sequence = ++listSequence.current;
    // A quiet read never blocks a page turn; the turn's later sequence supersedes it.
    listPending.current = !options.quiet;
    const mode = options.mode;
    // Page turns and filter changes keep the shown page until the next one is ready.
    if (!options.quiet)
      setListRead((current) => ({
        kind: 'loading',
        previous: mode === 'page' || mode === 'criteria' ? shownPage(current) : null,
      }));
    const locationParams = new URLSearchParams(window.location.search);
    const criteria =
      options.criteria ?? (!ready || !mode ? criteriaOf(locationParams) : { area: catalogArea, format, sort });
    const searchValue = !ready || !mode ? (locationParams.get('q') ?? '') : search.trim();
    const trail = options.trail ?? staffPages(next);
    if (!options.quiet)
      retryList.current = () => void list(section, next, searchValue, { ...options, criteria, trail });
    try {
      let page: EditorialList<EditorialRecord>;
      if (isListCollection(section)) {
        const listQuery: StaffListQuery = { collection: section, limit: 25 };
        if (searchValue) listQuery.q = searchValue;
        if (next) listQuery.cursor = next;
        // Shows read by date and links by position; the other lists sort by title or last edit.
        if (!['shows', 'navigation', 'socials'].includes(section))
          listQuery.sort = criteria.sort === 'title' ? 'title' : 'updated';
        if (section === 'distro') {
          listQuery.area = criteria.area === 'distro' || criteria.area === 'merch' ? criteria.area : 'all';
          if (criteria.format) listQuery.format = criteria.format as NonNullable<StaffListQuery['format']>;
        }
        const read = await readStaffQuery(['catalog-page', base, listQuery], async () =>
          (await loadEditorialApi()).readStaffList(base, listQuery),
        );
        if (sequence !== listSequence.current) return null;
        if (staleLaterPage(read, next))
          return list(section, '', searchValue, { mode: 'criteria', criteria, trail: [''] });
        setListRead(listReadOf(read, trail[0] === '' ? (trail.length - 1) * 25 + 1 : null));
        page = { items: read.items.map(listRecord), ...(read.nextCursor ? { nextCursor: read.nextCursor } : {}) };
      } else {
        // Single pages (Label details, Home and the like) open their only entry; they have no list.
        page = await editorialRequest<EditorialList<EditorialRecord>>(
          base,
          `blackbox/workspace?collection=${section}&limit=25`,
        );
        if (sequence !== listSequence.current) return null;
      }
      pageCursor.current = next;
      setPageCursors(trail);
      setCursor(page.nextCursor && !trail.includes(page.nextCursor) ? page.nextCursor : undefined);
      setPageStuck(!!page.nextCursor && trail.includes(page.nextCursor));
      if (mode === 'page') {
        browseKey.current = JSON.stringify([searchValue, criteria.area, criteria.format, criteria.sort]);
        setQuery(searchValue);
        setCatalogArea(criteria.area);
        setFormat(criteria.format);
        setSort(criteria.sort);
      }
      if (mode !== 'restore') {
        const url = new URL(window.location.href);
        const values = { collection: section, q: searchValue, ...criteria, cursor: next };
        for (const [key, value] of Object.entries(values)) {
          if (value) url.searchParams.set(key, value);
          else url.searchParams.delete(key);
        }
        writeStaffLocation(url.pathname + url.search, { push: mode === 'page', pages: trail });
      }
      if (mode === 'page')
        requestAnimationFrame(() => {
          scrollWithLenis(rows.current, 0, { immediate: true });
          listHeading.current?.focus({ preventScroll: true });
          if (listHeading.current) scrollElementWithLenis(listHeading.current, { block: 'start' });
        });
      else if (mode === 'restore') restoreStaffPosition(listHeading.current);
      return page;
    } catch (error) {
      if (sequence !== listSequence.current || options.quiet) return null;
      const httpStatus = apiStatus(error);
      const denied = httpStatus === 401 || httpStatus === 403;
      if (denied) {
        setDocument(null);
        setCursor(undefined);
      }
      setListRead({
        kind: 'failed',
        reason: denied
          ? 'Access required. Sign in with an allowed staff account and reload.'
          : 'Check your connection and try again.',
      });
      return null;
    } finally {
      if (sequence === listSequence.current) listPending.current = false;
    }
  }

  useEffect(() => {
    setReady(true);
    const listParams = new URLSearchParams(window.location.search);
    const initial = criteriaOf(listParams);
    setQuery(listParams.get('q') ?? '');
    setCatalogArea(initial.area);
    setFormat(initial.format);
    setSort(initial.sort);
    pageCursor.current = listParams.get('cursor') ?? '';
    staffEntry();
    setPageCursors(staffPages(pageCursor.current));
    browseKey.current = JSON.stringify([listParams.get('q') ?? '', initial.area, initial.format, initial.sort]);
    // A record opened directly takes its publication state from the record read (see loadEditor).
    const openedRecord = listParams.has('id') && recordCollections.includes(listParams.get('collection') ?? '');
    if (!openedRecord) void publicationStatus();
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem(pendingKey);
    } catch {
      setMessage('This browser cannot restore pending draft creation. Allow session storage before creating entries.');
    }
    if (pending) {
      try {
        const saved = JSON.parse(pending) as { collection: ContentSection; slug: string; data: ContentData };
        if (!['news', 'shows', 'socials', 'artists', 'releases'].includes(saved.collection))
          throw new Error('Unsupported section');
        setCollection(saved.collection);
        setDocument({ item: { id: '', slug: saved.slug, data: saved.data }, _rev: '' });
        setData(saved.data);
        setPendingNew(saved.data);
        setDirty(true);
        setMobileEditor(true);
        setMessage('Check the last save before creating another entry.');
        void list(saved.collection);
      } catch {
        setMessage('The last save could not be read. Ask a label administrator for help.');
      }
    } else {
      const selected = new URLSearchParams(window.location.search);
      if (selected.get('tab') === 'selling') setDialog({ kind: 'price' });
      if (window.location.pathname.startsWith('/items/')) {
        const variantId = selected.get('variantId');
        if (variantId) {
          void editorialRequest<EditorialList<EditorialRecord>>(
            base,
            `blackbox/workspace?variantId=${encodeURIComponent(variantId)}`,
          )
            .then((page) => {
              const item = page.items[0];
              if (!item) throw new Error('This catalog entry is unavailable.');
              const destination = new URLSearchParams({ collection: item.collection ?? 'releases', id: item.id });
              if (selected.get('tab') === 'selling') destination.set('tab', 'selling');
              if (selected.get('returnTo')) destination.set('returnTo', selected.get('returnTo')!);
              replaceStaffTask(`/content/?${destination}`);
            })
            .catch((error) => setMessage(error.message));
          return;
        }
        selected.set('collection', 'releases');
      }
      const selectedView = viewOf(selected);
      setView(selectedView);
      if (selectedView.kind === 'pages' || selectedView.kind === 'footer') return;
      const mediaView = selectedView.kind === 'media';
      const section = selected.get('collection');
      const id = selected.get('id');
      if (section && Object.hasOwn(contentSections, section)) {
        const contentSection = section as ContentSection;
        setCollection(contentSection);
        // A record page shows no list, so a record opened directly reads only the record.
        const listed = id && recordCollections.includes(contentSection) ? null : list(contentSection);
        if (['artists', 'news', 'shows'].includes(contentSection) && selected.get('new') === '1' && !id) {
          void create(contentSection);
          return;
        }
        if (id) void loadEditor(id, contentSection);
        else if (!mediaView)
          void listed?.then((page) => {
            openSingletonFromPage(contentSection, page);
          });
      } else void list();
    }
  }, []);
  useEffect(() => {
    if (!dirty) return;
    return onStaffLeave((event) => event.preventDefault());
  }, [dirty]);

  function requestDiscard(trigger: HTMLElement | null = window.document.activeElement as HTMLElement | null) {
    reloadFocus.current = trigger;
    setDialog({ kind: 'discard-unsaved' });
  }

  async function discardChanges() {
    if (uploadPending.current) {
      setMessage('Wait for the image uploads to finish before discarding changes.');
      setDialog(noDialog);
      return;
    }
    const current = document;
    const focusTarget = reloadFocus.current ?? editorHeading.current;
    setDialog(noDialog);
    if (!current) return;
    registerBandcampPending(false);
    setEditorReset((value) => value + 1);
    if (!current.item.id) {
      try {
        sessionStorage.removeItem(pendingKey);
      } catch {
        /* Storage can be disabled. */
      }
      setPendingNew(null);
      setDocument(null);
      setData({});
      setDirty(false);
      setValidationAttempt(0);
      setConflict(false);
      setMobileEditor(false);
      updateUrl(collection);
      requestAnimationFrame(() => listHeading.current?.focus());
    } else {
      await open(current.item, true);
    }
    requestAnimationFrame(() => {
      if (focusTarget?.isConnected) focusTarget.focus();
      else listHeading.current?.focus();
      reloadFocus.current = null;
    });
  }

  async function discardSavedDraft() {
    if (bandcampPendingRef.current) {
      setMessage('Resolve, revert or clear the Bandcamp player before discarding saved changes.');
      setDialog(noDialog);
      return;
    }
    if (uploadPending.current) {
      setMessage('Wait for the image uploads to finish before discarding changes.');
      setDialog(noDialog);
      return;
    }
    const fresh = freshOnly(documentRead);
    const current = fresh?.value;
    if (
      !fresh ||
      !current?.item.id ||
      dirty ||
      busy ||
      autosave.saving ||
      conflict ||
      current.item.publicationState === 'pending' ||
      !current.item.liveRevisionId ||
      !current.item.draftRevisionId
    )
      return;
    setDialog(noDialog);
    setBusy(true);
    setMessage('');
    try {
      await writeFromFresh(fresh, (saved) =>
        editorialRequest(
          base,
          `content/${collection}/${encodeURIComponent(saved.item.id)}/discard-draft`,
          { _rev: saved._rev },
          'POST',
        ),
      );
      const loaded = await editorialRequest<Document>(
        base,
        `content/${collection}/${encodeURIComponent(current.item.id)}`,
      );
      const summary = await editorialRequest<EditorialList<EditorialRecord>>(
        base,
        `blackbox/workspace?collection=${collection}&id=${encodeURIComponent(current.item.id)}`,
      );
      const nextItem = {
        ...loaded.item,
        selling: summary.items[0]?.selling,
        publicationState: summary.items[0]?.publicationState,
        acceptedData: summary.items[0]?.acceptedData ?? null,
        collection,
      };
      const nextDocument = { ...loaded, item: nextItem };
      const typed = await typedValues(collection, loaded.item.data);
      currentDocument.current = nextDocument;
      setDocument(nextDocument);
      setData(typed);
      setEditorReset((value) => value + 1);
      setDirty(false);
      setSavedAt(null);
      setValidationAttempt(0);
      setConflict(false);
      setMessage('Saved changes discarded. The live version is now shown.');
    } catch (error) {
      setMessage(
        apiStatus(error) === 409
          ? 'Saved changes cannot be discarded now. Reload the entry to see where it stands.'
          : error instanceof Error
            ? error.message
            : 'We could not discard the saved changes.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadEditor(
    id: string,
    section: ContentSection,
    item?: EditorialRecord,
    sequence = ++editorSequence.current,
  ) {
    setBusy(true);
    setMessage('');
    try {
      // A record page starts its summary and saved-changes reads with the record, not after it.
      const loaded = recordCollections.includes(section)
        ? await openRecord(base, section as RecordCollection, id)
        : await editorialRequest<Document>(base, `content/${section}/${encodeURIComponent(id)}`);
      const typed = await typedValues(section, loaded.item.data);
      if (sequence !== editorSequence.current) return false;
      documentReadAt.current = Date.now();
      void takeRecordRead(base, section, id, 'publication', 'editor')?.then((read) =>
        showPublicationSummary(read, id, section, String(loaded.item.data.title ?? loaded.item.slug)),
      );
      setDocument({
        ...loaded,
        item: {
          ...loaded.item,
          ...(item ? { selling: item.selling, publicationState: item.publicationState } : {}),
          collection: section,
        },
      });
      // Show values saved before the typed-value migration in their new form; saving stores that form.
      setData(typed);
      setDirty(false);
      setSavedAt(null);
      setValidationAttempt(0);
      setConflict(false);
      setMobileEditor(true);
      return true;
    } catch {
      if (sequence === editorSequence.current) setMessage('We could not load this entry. Try again.');
      return false;
    } finally {
      if (sequence === editorSequence.current) setBusy(false);
    }
  }

  async function open(item: EditorialRecord, replace = false, section = collection, navigate = true) {
    if (!canLeaveEditor()) return;
    if (!replace && !(await autosave.flush())) {
      setDialog({ kind: 'discard-unsaved' });
      return;
    }
    if (!replace) {
      rememberStaffPosition();
    }
    if (!(await loadEditor(item.id, section, item))) return;
    if (navigate) updateUrl(section, item.id, false, replace);
    openedHeading.request();
  }

  function openSingletonFromPage(section: ContentSection, page: EditorialList<EditorialRecord> | null) {
    if (!singletonContentSections.includes(section) || page?.items.length !== 1) return;
    const item = page.items[0];
    if (item) void open(item, true, section);
  }

  const currentDocument = useRef(document);
  currentDocument.current = document;
  const latestData = useRef(data);
  latestData.current = data;
  const needsSave = useRef(dirty);
  needsSave.current = dirty;
  const autosave = useDraftAutosave({
    identity: `${collection}:${document?.item.slug || ''}`,
    value: data,
    dirty,
    blocked: !!bandcampPending,
    enabled: !!document && !busy && !conflict && document.item.publicationState !== 'pending',
    async save(snapshot) {
      if (bandcampPendingRef.current) throw new Error('Resolve, revert or clear the Bandcamp player before saving.');
      const current = currentDocument.current;
      if (!current) return;
      try {
        let result: Document;
        if (current.item.id) {
          result = await (
            await loadEditorialApi()
          ).saveEditorialRecord(base, collection, { id: current.item.id, revision: current._rev, data: snapshot });
        } else {
          const { editorialWriteData } = await loadEditorialApi();
          const commandData = pendingNew ?? editorialWriteData(snapshot);
          sessionStorage.setItem(
            pendingKey,
            JSON.stringify({ collection, slug: current.item.slug, data: commandData }),
          );
          setPendingNew(commandData);
          try {
            result = await editorialRequest<Document>(base, `content/${collection}/${current.item.slug}`);
          } catch (error) {
            if (apiStatus(error) !== 404) throw error;
            result = await editorialRequest<Document>(base, `content/${collection}`, {
              slug: current.item.slug,
              data: commandData,
            });
          }
          // Native creation has no revision yet; materialize the private revision for exact publication review.
          result = await editorialRequest<Document>(
            base,
            `content/${collection}/${encodeURIComponent(result.item.id)}`,
            { _rev: result._rev, data: editorialWriteData(snapshot) },
            'PUT',
          );
          sessionStorage.removeItem(pendingKey);
          setPendingNew(null);
        }
        currentDocument.current = result;
        result.item = {
          ...result.item,
          selling: current.item.selling,
          collection,
          publicationState:
            current.item.publicationState === 'published' || current.item.publicationState === 'changes'
              ? 'changes'
              : 'draft',
        };
        setDocument(result);
        updateUrl(collection, result.item.id, false, true);
      } catch (error) {
        if (apiStatus(error) === 409) setConflict(true);
        throw error;
      }
    },
    saved(snapshot) {
      setSavedAt(Date.now());
      if (JSON.stringify(latestData.current) === JSON.stringify(snapshot)) setDirty(false);
    },
  });

  async function saveNew(event: React.FormEvent) {
    event.preventDefault();
    if (!canLeaveEditor()) return;
    await autosave.flush();
  }

  async function startPublication(intent: 'review' | 'publish') {
    if (publicationRequest.current || busy || conflict || !canLeaveEditor()) return;
    if (intent === 'publish' && !requireValidContent()) return;
    const current = currentDocument.current;
    if (!current || current.item.publicationState === 'pending') return;
    if (current.item.selling && commerce.status === 'loading') {
      // Items on sale publish through the shop path, which needs the loaded selling state. If it cannot
      // be read, website-only publication stays available and says price and stock stay unchanged.
      setMessage('Selling details are still loading. Publish again in a moment.');
      return;
    }
    publicationRequest.current = true;
    setPhase({ kind: 'preparing', intent });
    let opened = false;
    try {
      if (!(await autosave.flush())) return;
      const saved = currentDocument.current;
      if (saved?.item.id && saved.item.slug === current.item.slug) {
        setView({ kind: 'review', intent: selling ? 'review' : intent });
        opened = true;
      }
    } catch {
      setMessage('Your draft is safe. Try saving again before publishing.');
    } finally {
      publicationRequest.current = false;
      setPhase((phase) => (phase.kind === 'preparing' ? { kind: 'idle' } : phase));
      if (opened) setDialog(noDialog);
    }
  }
  const publicationAction = useRef(startPublication);
  publicationAction.current = startPublication;

  useEffect(() => {
    if (!document || reviewing) return;
    const review = (event: Event) => {
      if (!currentDocument.current?.item.id && !needsSave.current) return;
      event.preventDefault();
      void publicationAction.current('review');
    };
    window.addEventListener('staff:review-changes', review);
    return () => window.removeEventListener('staff:review-changes', review);
  }, [!!document, reviewing, autosave.flush]);

  useEffect(() => {
    const leave = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest<HTMLAnchorElement>('a[href]');
      if (
        !link ||
        link.classList.contains('staff-review-link') ||
        event.defaultPrevented ||
        link.origin !== location.origin ||
        link.target ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.button !== 0 ||
        (!needsSave.current && !commerceGuard.current && !uploadPending.current && !bandcampPendingRef.current)
      )
        return;
      event.preventDefault();
      if (!canLeaveEditor()) return;
      if (leaving.current) return;
      leaving.current = true;
      void autosave.flush().then((saved) => {
        if (saved) {
          if (link.hasAttribute('data-staff-back')) returnStaffTask();
          else openStaffPage(staffLink(link.href));
        } else setDialog({ kind: 'discard-unsaved' });
        leaving.current = false;
      });
    };
    window.document.addEventListener('click', leave, true);
    return () => window.document.removeEventListener('click', leave, true);
  }, [autosave.flush]);
  useEffect(() => {
    const followHistory = () => {
      void (async () => {
        const params = new URLSearchParams(window.location.search);
        const navigation = ++editorSequence.current;
        listSequence.current++;
        listPending.current = false;
        const criteria = criteriaOf(params);
        const search = params.get('q') ?? '';
        const currentCursor = params.get('cursor') ?? '';
        browseKey.current = JSON.stringify([search, criteria.area, criteria.format, criteria.sort]);
        setQuery(search);
        setCatalogArea(criteria.area);
        setFormat(criteria.format);
        setSort(criteria.sort);
        pageCursor.current = currentCursor;
        setPageCursors(staffPages(currentCursor));
        const nextView = viewOf(params);
        setView(nextView);
        setDocument(null);
        setData({});
        setMobileEditor(false);
        setDialog(params.get('tab') === 'selling' ? { kind: 'price' } : noDialog);
        const section = params.get('collection') as ContentSection;
        if (!section || !Object.hasOwn(contentSections, section)) return;
        setCollection(section);
        const id = params.get('id');
        if (!id) {
          await list(section, currentCursor, search, { mode: 'restore', criteria, trail: staffPages(currentCursor) });
          return;
        }
        await loadEditor(id, section, undefined, navigation);
      })();
    };
    return followStaffHistory(followHistory, () => {
      if (!canLeaveEditor()) return false;
      if (!needsSave.current) return true;
      return autosave.flush().then((saved) => {
        if (!saved) setDialog({ kind: 'discard-unsaved' });
        return saved;
      });
    });
  }, [autosave.flush, collection]);
  // A shown list reads again when the member returns to the tab, and keeps its rows on screen while it reads.
  useStaffRead(
    ['content', base, collection, query, catalogArea, format, sort],
    // A page turn in flight wins; the return read never replaces it with the old cursor.
    async () =>
      listPending.current ||
      list(collection, pageCursor.current, query, { mode: 'criteria', trail: pageCursors, quiet: true }),
    { enabled: ready && !dirty && !media && !landing && !document && !busy, returnEvery: 60_000 },
  );
  useEffect(() => {
    if (!ready || dirty || landing || media) return;
    const key = JSON.stringify([query, catalogArea, format, sort]);
    if (key === browseKey.current) return;
    listSequence.current++;
    listPending.current = false;
    const timer = window.setTimeout(() => {
      browseKey.current = key;
      void list(collection, '', query, { mode: 'criteria', trail: [''] });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, catalogArea, format, sort]);

  async function create(section = collection, initial: ContentData = {}) {
    if (!canLeaveEditor()) return;
    if (!['news', 'shows', 'socials', 'artists', 'releases'].includes(section) || !(await autosave.flush())) return;
    const { editorialSlug } = await loadEditorialApi();
    setCollection(section);
    setDialog(noDialog);
    setPendingNew(null);
    // Start locally; incomplete editorial work is saved privately.
    setDocument({ item: { id: '', slug: editorialSlug(section, crypto.randomUUID()), data: {} }, _rev: '' });
    setData({
      ...(section === 'artists'
        ? { title: '', genre: '', bio: '', image: null, image_alt: '', profile_links: [], videos: [] }
        : section === 'releases'
          ? { title: '', artist: '', release_stage: 'upcoming', cover_image: null, cover_image_alt: '' }
          : section === 'news'
            ? { title: '', date: '', summary: '', image: null, image_alt: '', body: [] }
            : section === 'shows'
              ? {
                  title: '',
                  date: '',
                  doors: '',
                  venue: '',
                  prices: [],
                  ticket_url: '',
                  poster: null,
                  poster_alt: '',
                  lineup: [],
                }
              : { title: '', url: '', order: 0 }),
      ...initial,
    });
    setDirty(false);
    setValidationAttempt(0);
    setConflict(false);
    setMessage('');
    setMobileEditor(true);
    rememberStaffPosition();
    const params = new URLSearchParams(location.search);
    params.set('collection', section);
    params.set('new', '1');
    params.delete('id');
    writeStaffLocation(`/content/?${params}`, { push: true, task: true, pages: pageCursors });
  }

  async function addUpcomingRelease() {
    if (!(await autosave.flush())) return;
    const artist = currentDocument.current?.item;
    if (!artist?.id) {
      setMessage('Enter the artist name and let the draft save before adding a release.');
      return;
    }
    await create('releases', { artist: artist.id });
  }

  async function remove() {
    if (!document?.item.id || busy || !['news', 'shows', 'socials'].includes(collection)) return;
    setDialog(noDialog);
    setBusy(true);
    try {
      await editorialRequest(
        base,
        `content/${collection}/${encodeURIComponent(document.item.id)}`,
        { _rev: document._rev, confirm: true },
        'DELETE',
      );
      setDocument(null);
      setDirty(false);
      setValidationAttempt(0);
      setMessage('Moved to trash. The public site has not changed.');
      setMobileEditor(false);
      updateUrl(collection);
      void list(collection, pageCursor.current, query, { mode: 'criteria', trail: pageCursors });
      listHeading.current?.focus();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'We could not confirm the change.');
    } finally {
      setBusy(false);
    }
  }

  const canCreate = ['news', 'shows', 'socials', 'artists'].includes(collection);
  // Reset clears every criterion and the cursor, then reads the first page even when no criterion changed.
  const resetFilters = () => {
    const criteria = { area: 'all', format: '', sort: defaultListSort };
    setQuery('');
    setCatalogArea(criteria.area);
    setFormat(criteria.format);
    setSort(criteria.sort);
    browseKey.current = JSON.stringify(['', criteria.area, criteria.format, criteria.sort]);
    void list(collection, '', '', { mode: 'criteria', criteria, trail: [''] });
  };

  const title = String(
    data.title ||
      data.label_name ||
      (recordOpen ? (collection === 'distro' ? 'New item' : 'New release') : contentSections[collection]),
  );
  // Selling state belongs to the open item; it stays available while its publish review replaces the editor.
  useEffect(() => {
    setCommerce({ status: 'loading' });
  }, [document?.item.id]);
  const contentChanged = !!document && (dirty || document.item.publicationState !== 'published');
  const pendingAreas = contentChanged ? ['Saved changes'] : [];
  const changedFields: readonly string[] | null =
    entryChanges?.kind === 'ready'
      ? entryChanges.value.kind === 'published'
        ? entryChanges.value.changedFields
        : []
      : null;
  const discardSavedBlocked =
    busy || dirty || autosave.saving || conflict || document?.item.publicationState === 'pending';
  function openDialog(next: EditorDialog) {
    if (next.kind !== 'none') reloadFocus.current = window.document.activeElement as HTMLElement | null;
    setDialog(next);
  }
  function closeDialog() {
    const focusTarget = reloadFocus.current ?? editorHeading.current;
    setDialog(noDialog);
    requestAnimationFrame(() => {
      if (focusTarget?.isConnected) focusTarget.focus();
      else editorHeading.current?.focus();
      reloadFocus.current = null;
    });
  }
  const editorForm = (record?: RecordSections) =>
    document && (
      <form
        id="content-editor-form"
        noValidate
        onSubmit={saveNew}
        onFocusCapture={(event) =>
          setFocusedPath(
            (event.target as HTMLElement).closest<HTMLElement>('[data-content-path]')?.dataset.contentPath ?? '',
          )
        }
      >
        <fieldset
          disabled={busy || !!preparingPublication}
          className={record ? 'cms-fields' : 'cms-fields grid min-w-0 gap-6 @2xl:grid-cols-2'}
        >
          <legend className="sr-only">{contentSections[collection]} details</legend>
          <ContentFeature key={`${collection}:${document.item.slug}:${editorReset}`} name="Editor">
            <ContentFields
              collection={collection}
              data={data}
              base={base}
              disabled={busy || !!preparingPublication}
              validation={validation}
              validationAttempt={validationAttempt}
              onAddUpcomingRelease={addUpcomingRelease}
              editorIdentity={`${collection}:${document.item.slug}`}
              recordId={document.item.id}
              openPreorder={document.item.selling?.preorderOpen === true}
              onUploadPendingChange={registerUploadPending}
              onBandcampPendingChange={registerBandcampPending}
              onAppendGalleryImages={(request) => {
                const current = currentDocument.current;
                if (!current || request.editorIdentity !== `${collection}:${current.item.slug}`) return;
                setData((latest) => {
                  const gallery = Array.isArray(latest.gallery) ? latest.gallery : [];
                  return { ...latest, gallery: [...gallery, ...request.images] };
                });
                setDirty(true);
              }}
              onChange={(next) => {
                setData(next);
                setDirty(true);
              }}
              record={record}
            />
          </ContentFeature>
        </fieldset>
      </form>
    );
  const publishButton = (
    <Button
      type="button"
      disabled={
        !validate ||
        busy ||
        !!preparingPublication ||
        conflict ||
        document?.item.publicationState === 'pending' ||
        !pendingAreas.length
      }
      onClick={() => void startPublication('publish')}
    >
      {preparingPublication ? 'Saving draft…' : 'Publish changes'}
    </Button>
  );
  const previewPane = (active: boolean, onClose: () => void) =>
    document && (
      <ContentFeature name="Preview">
        <ContentPreview
          key={`${collection}:${document.item.id || document.item.slug}`}
          collection={collection}
          focusedPath={focusedPath}
          id={document.item.id}
          slug={document.item.slug}
          data={data}
          base={base}
          dirty={dirty}
          valid={validation.valid}
          onClose={onClose}
          onShowValidation={() => {
            setPreview(false);
            setDialog(noDialog);
            requireValidContent();
          }}
          active={active}
        />
      </ContentFeature>
    );
  const canDiscardSavedDraft = Boolean(
    document?.item.id && document.item.liveRevisionId && document.item.draftRevisionId,
  );
  if (!ready)
    return (
      <div className="cms-surface staff-page" role="status" aria-label="Loading workspace">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="mt-4 h-14" />
      </div>
    );
  if (landing)
    return (
      <>
        <WebsitePages footer={landing === 'footer'} />
        <div className="px-6">
          <PublicationStatus
            items={publications}
            statusError={publicationStatusError}
            message={publicationMessage}
            refresh={publicationStatus}
            compact
          />
        </div>
      </>
    );
  if (reviewing && document)
    return (
      <div className="cms-surface staff-page publication-editor" data-lenis-scroll-root>
        <Button asChild variant="outline">
          <a href="/review/">
            <ArrowLeft aria-hidden="true" />
            All saved changes
          </a>
        </Button>
        <ContentFeature name="Publication review">
          <PublicationReviewFlow
            base={base}
            intent={reviewing}
            {...(selling ? { commerce: selling } : {})}
            records={[{ collection, recordId: document.item.id, expectedRevision: document._rev }]}
            onPublished={() => {
              setSavedAt(null);
              setComparisonRetry((attempt) => attempt + 1);
              void publicationStatus();
            }}
            onBack={() => {
              setView({ kind: 'entries' });
              requestAnimationFrame(() => editorHeading.current?.focus());
            }}
          />
        </ContentFeature>
      </div>
    );
  return (
    <div className="cms-surface cms-workspace">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {media && (
          <section className="min-h-0 flex-1 overflow-y-auto" data-lenis-scroll-root>
            <ContentFeature name="Images">
              <ImagesPage base={base} Search={Search} />
            </ContentFeature>
          </section>
        )}
        {recordOpen && document && !media && (
          <section aria-label="Content editor" className="min-h-0 flex-1 overflow-y-auto" data-lenis-scroll-root>
            <ContentFeature name="Editor">
              <RecordPage
                key={`${collection}:${document.item.id || document.item.slug}`}
                base={base}
                collection={collection as RecordCollection}
                item={document.item}
                revision={document._rev}
                title={title}
                data={data}
                validation={validation}
                publishPressed={validationAttempt > 0}
                changedFields={changedFields}
                save={
                  document.item.id || dirty
                    ? {
                        error: autosave.error,
                        saving: autosave.saving,
                        dirty,
                        savedAt,
                        bandcamp: bandcampPending,
                        uploading,
                      }
                    : null
                }
                phase={phase}
                message={message}
                publications={publications}
                publicationUnconfirmed={!!publicationStatusError}
                dialog={dialog}
                canDiscardUnsaved={dirty || !!bandcampPending}
                canDiscardSaved={canDiscardSavedDraft && !discardSavedBlocked}
                headingRef={openedHeading.mounted}
                sections={editorForm}
                onDialog={(next) => (next.kind === 'none' ? closeDialog() : openDialog(next))}
                onRetrySave={() => void autosave.flush()}
                onPublish={() => void startPublication('publish')}
                onCheckPublications={() => {
                  setComparisonRetry((attempt) => attempt + 1);
                  return publicationStatus();
                }}
                onCommerce={setCommerce}
                onLeaveGuard={registerCommerceGuard}
                onSummary={(summary) =>
                  setDocument((current) =>
                    current?.item.id === summary.id
                      ? {
                          ...current,
                          item: {
                            ...current.item,
                            selling: summary.selling,
                            publicationState: summary.publicationState,
                            acceptedData: summary.acceptedData ?? null,
                          },
                        }
                      : current,
                  )
                }
              />
            </ContentFeature>
            {/* The preview sheet lives here, beside the preview it shows, so the dialog layer loads with the page. */}
            <Sheet
              open={dialog.kind === 'preview'}
              onOpenChange={(open) => (open ? openDialog({ kind: 'preview' }) : closeDialog())}
            >
              <SheetContent
                showCloseButton={false}
                className="cms-surface rec-sheet rec-preview-sheet w-[min(1100px,96vw)] sm:max-w-none"
              >
                <SheetTitle className="sr-only">Preview of {title}</SheetTitle>
                <SheetDescription className="sr-only">The saved version as the website will show it.</SheetDescription>
                {dialog.kind === 'preview' && previewPane(true, closeDialog)}
              </SheetContent>
            </Sheet>
          </section>
        )}
        <Tabs.Root
          value={preview ? 'preview' : 'edit'}
          onValueChange={(value) => setPreview(value === 'preview')}
          className={`cms-content-panes ${document && mobileEditor ? 'cms-editing' : ''} ${desktopPreview ? '' : 'cms-preview-closed'}`}
          hidden={media || recordOpen}
        >
          {document && mobileEditor && !recordOpen && (
            <Tabs.List className="cms-editor-tabs" aria-label="Content view">
              <Tabs.Trigger value="edit">Edit</Tabs.Trigger>
              <Tabs.Trigger value="preview">Preview</Tabs.Trigger>
            </Tabs.List>
          )}
          <section
            aria-label={contentSections[collection]}
            className={`cms-records ${mobileEditor ? 'cms-records-mobile-hidden' : ''}`}
          >
            <div ref={rows} data-staff-scroll data-lenis-scroll-root className="min-h-0 flex-1 overflow-y-auto">
              {isListCollection(collection) && (
                <ContentFeature name="List">
                  <ContentList
                    icons={{ Plus, Search }}
                    base={base}
                    collection={collection}
                    read={listRead}
                    criteria={{ q: query, area: catalogArea, format, sort }}
                    paging={{
                      previous: pageCursors.length > 1,
                      next: !!cursor,
                      first: !!pageCursor.current,
                      stuck: pageStuck,
                    }}
                    headingRef={listHeading}
                    add={canCreate ? { onAdd: () => void create(), disabled: !ready || busy || !!pendingNew } : null}
                    notice={
                      !mobileEditor &&
                      message && (
                        <Alert role={conflict ? 'alert' : 'status'} className="lst-notice">
                          <AlertDescription>{message}</AlertDescription>
                        </Alert>
                      )
                    }
                    onCriteria={(patch) => {
                      if (patch.q !== undefined) setQuery(patch.q);
                      if (patch.area !== undefined) setCatalogArea(patch.area);
                      if (patch.format !== undefined) setFormat(patch.format);
                      if (patch.sort !== undefined) setSort(patch.sort);
                    }}
                    onReset={resetFilters}
                    onTurn={turnPage}
                    onRetry={() => retryList.current()}
                    onOpen={(item) => void open(listRecord(item))}
                    onReload={() =>
                      list(collection, pageCursor.current, query, { mode: 'criteria', trail: pageCursors })
                    }
                  />
                </ContentFeature>
              )}
            </div>
          </section>
          <ResizablePanelGroup
            orientation="horizontal"
            className={`cms-editor-split ${preview ? 'is-preview' : 'is-edit'}`}
          >
            <ResizablePanel
              id="editor"
              defaultSize="50%"
              minSize={wide && desktopPreview ? '35%' : '0%'}
              className="cms-edit-panel"
            >
              <Tabs.Content value="edit" forceMount asChild>
                <section
                  aria-label="Content editor"
                  data-lenis-scroll-root
                  className={`cms-editor ${!mobileEditor ? 'cms-editor-mobile-hidden' : ''}`}
                >
                  {document && !recordOpen ? (
                    <>
                      <header className="cms-editor-toolbar cms-editor-atmosphere">
                        <StaffGradient />
                        <div className="flex items-center justify-between gap-3">
                          <h1 ref={editorHeading} tabIndex={-1}>
                            {title}
                          </h1>
                          <StaffBack />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                            {pendingAreas.length > 0 && document.item.publicationState !== 'pending' && (
                              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--warning)]" />
                            )}
                            <span>
                              {autosave.saving
                                ? 'Saving…'
                                : autosave.error
                                  ? 'Not saved'
                                  : dirty || bandcampPending
                                    ? 'Unsaved changes'
                                    : 'Changes saved'}{' '}
                              ·{' '}
                              {document.item.publicationState === 'pending' ? (
                                'Updating website…'
                              ) : document.item.publicationState === 'draft' ? (
                                'Draft'
                              ) : pendingAreas.length ? (
                                <>
                                  <strong className="font-semibold text-foreground">Not live yet:</strong>{' '}
                                  {pendingAreas.join(', ')}
                                </>
                              ) : (
                                (websiteStates[document.item.publicationState ?? ''] ?? 'Website status unavailable')
                              )}
                            </span>
                          </p>
                          <div className="flex items-center gap-2">
                            {autosave.error && (
                              <Button variant="outline" onClick={() => void autosave.flush()}>
                                <RefreshCw aria-hidden="true" />
                                Retry save
                              </Button>
                            )}
                            {wide && (
                              <Button variant="outline" aria-expanded={desktopPreview} onClick={togglePreview}>
                                {desktopPreview ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                                {desktopPreview ? 'Close preview' : 'Show preview'}
                              </Button>
                            )}
                            <Suspense fallback={publishButton}>
                              <EditorMenus
                                publish={publishButton}
                                optionsDisabled={busy || !!preparingPublication}
                                canDiscardUnsaved={dirty || !!bandcampPending}
                                canDiscardSaved={canDiscardSavedDraft}
                                discardSavedDisabled={discardSavedBlocked}
                                trash={
                                  ['news', 'shows', 'socials'].includes(collection)
                                    ? { disabled: !document.item.id || dirty }
                                    : null
                                }
                                onReview={() => void startPublication('review')}
                                onHistory={openPublicationSurface}
                                onDiscardUnsaved={() => requestDiscard()}
                                onDiscardSaved={() => openDialog({ kind: 'discard-saved' })}
                                onTrash={() => openDialog({ kind: 'trash' })}
                              />
                            </Suspense>
                          </div>
                        </div>
                        {autosave.error && (
                          <p role="alert" className="text-sm cms-state-error">
                            {autosave.error}
                          </p>
                        )}
                      </header>
                      <div className="cms-editor-body">
                        {validationAttempt > 0 && !validation.valid && (
                          <Alert variant="destructive" role="alert" className="mb-6">
                            <AlertDescription>
                              Fix {validation.issues.length === 1 ? 'the highlighted field' : 'the highlighted fields'}{' '}
                              before publishing.
                            </AlertDescription>
                          </Alert>
                        )}
                        {message && (
                          <Alert
                            variant={conflict ? 'destructive' : 'default'}
                            role={conflict ? 'alert' : 'status'}
                            className="mb-6"
                          >
                            <AlertDescription className="whitespace-pre-wrap">{message}</AlertDescription>
                          </Alert>
                        )}
                        {editorForm()}
                      </div>
                    </>
                  ) : (
                    <div className="p-6 text-muted-foreground">Choose a title to edit.</div>
                  )}
                </section>
              </Tabs.Content>
            </ResizablePanel>
            <ResizableHandle
              disabled={!wide || !desktopPreview}
              className="cms-resize-handle"
              aria-label="Resize editor and preview"
            />
            <ResizablePanel
              id="preview"
              defaultSize="50%"
              minSize={wide && desktopPreview ? '25%' : '0%'}
              className="cms-preview-panel"
            >
              {document && mobileEditor && !recordOpen && (
                <Tabs.Content value="preview" forceMount className="cms-preview-pane" id="content-preview-pane">
                  {previewPane(!media && (wide ? desktopPreview : preview), () => {
                    if (wide && desktopPreview) togglePreview();
                    setPreview(false);
                    requestAnimationFrame(() => editorHeading.current?.focus());
                  })}
                </Tabs.Content>
              )}
            </ResizablePanel>
          </ResizablePanelGroup>
        </Tabs.Root>
      </div>
      {(dialog.kind === 'discard-unsaved' || dialog.kind === 'discard-saved' || dialog.kind === 'trash') && (
        <Suspense fallback={null}>
          <EditorDialogs
            dialog={dialog}
            title={title}
            saved={!!document?.item.id}
            collection={collection}
            changedFields={recordOpen ? (changedFields ?? []) : []}
            onClose={closeDialog}
            onDiscardUnsaved={() => void discardChanges()}
            onDiscardSaved={() => void discardSavedDraft()}
            onTrash={() => void remove()}
          />
        </Suspense>
      )}
    </div>
  );
}
