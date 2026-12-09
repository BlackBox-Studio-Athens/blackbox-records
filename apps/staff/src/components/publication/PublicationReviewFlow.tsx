import { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, ArrowLeft, ArrowRight, Clock3, RefreshCw } from 'lucide-react';
import type { PublicationReview, PublicationReviewInput } from '@blackbox/content-model';
import { changedPublicationFields } from '@blackbox/content-model';
import { Button } from '../ui/button';
import { Tabs } from 'radix-ui';
import { Skeleton } from '../ui/skeleton';
import ContentPreview from './ContentPreview';
import PublicationComparison from './PublicationComparison';
import { type ContentSection } from '../../lib/content-sections';
import { readPublicationReview, publicationStage } from '../../lib/backend/content-publication-api';
import {
  itemPublicationCommerce,
  planItemPublication,
  shopIntent,
  type ItemCommerceState,
} from '../../lib/item-commerce';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../ui/empty';
import { Checkbox } from '../ui/checkbox';
import { ItemChangeRows, ItemPublishProgress, type ItemStepState } from './ItemChanges';
import { restorePublication } from './publication-selection';
import { publicationRefusal, refusalActionLabel, type RefusalAction } from './publication-refusal';
import { publicationPreviewDestination, retainedRequest } from './review-phase';
import { forgetPublication, readSellingRuns, runItemSteps, saveSellingRuns, type ItemRun } from './publication-run';
import { itemRunDeps, useContentPublication } from './use-content-publication';
import { freshData, freshOnly, fromFresh, screenData, writeFromFresh } from '../../lib/staff-query';

const entryKey = (entry?: { collection: string; recordId: string }) =>
  entry ? `${entry.collection}/${entry.recordId}` : '';

export function directPublicationSelection(review: PublicationReview) {
  if (
    review.dependencies.length ||
    !review.entries.some((entry) => changedPublicationFields(entry).length) ||
    review.entries.some((entry) => entry.issues.length || !entry.expectedRevision)
  )
    return null;
  return {
    baseline: review.baseline,
    records: review.entries.map(({ collection, recordId, expectedRevision }) => ({
      collection,
      recordId,
      expectedRevision,
    })),
  };
}

/** The review of one entry, opened from its editor or from item setup. `/review/` has its own page. */
export default function PublicationReviewFlow({
  base,
  records: initialRecords,
  intent = 'review',
  commerce: itemCommerce,
  onBack,
  onPublished,
}: {
  base: string;
  records: PublicationReviewInput['records'];
  intent?: 'review' | 'publish';
  /** Selling state of a catalog item; its price draft and shop checkout publish in the same run. */
  commerce?: ItemCommerceState;
  onBack(): void;
  onPublished?(records: PublicationReviewInput['records']): void;
}) {
  const [records, setRecords] = useState(initialRecords);
  const [review, setReview] = useState<PublicationReview | null>(null);
  const reviewedAt = useRef(0);
  const commerce = itemPublicationCommerce(review, itemCommerce);
  const { phase, phaseRef, dispatch, send, polling } = useContentPublication(
    base,
    intent === 'publish' ? { kind: 'preparing' } : { kind: 'reviewing', stale: false },
    (published) => onPublishedRef.current?.(published.records),
  );
  const [busy, setBusy] = useState(false);
  // An edit or reconnect during a direct read must stop the automatic submit.
  const staleRef = useRef(false);
  const [activeEntry, setActiveEntry] = useState('');
  const [tab, setTab] = useState('changes');
  const [wide, setWide] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const tabId = useId();
  const onPublishedRef = useRef(onPublished);
  onPublishedRef.current = onPublished;
  const [putOnSale, setPutOnSale] = useState(false);
  const [liveConfirmed, setLiveConfirmed] = useState(false);
  // The item's steps are kept under its record, so a reload shows and resumes them with the same identities.
  // Declared before every initializer that reads it: a later `const` is not yet initialized during the first render.
  const itemKey = `${initialRecords[0]?.collection}/${initialRecords[0]?.recordId}`;
  const [keptRun] = useState<ItemRun | null>(() => readSellingRuns(base, 'editor')[itemKey] ?? null);
  const [steps, setSteps] = useState<ItemStepState[] | null>(keptRun?.steps ?? null);
  const itemRun = useRef<ItemRun | null>(keptRun);
  // A failed or reviewed step waits for the member's Retry; only an interrupted run resumes by itself.
  const resumeItem = useRef(
    !!keptRun?.steps.some((state) => state.status === 'running' || state.status === 'waiting') &&
      !keptRun.steps.some((state) => state.status === 'failed' || state.status === 'review'),
  );
  const websitePublished = useRef(false);
  const itemCompleted = useRef(false);
  const confirmId = useId();
  const request = retainedRequest(phase);
  const pending = phase.kind === 'publishing' || phase.kind === 'published' || phase.kind === 'failed';
  const operation = 'operation' in phase ? phase.operation : null;

  async function loadReview(selected = records, direct = false): Promise<PublicationReview | null> {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    staleRef.current = false;
    const read = ++sequence.current;
    let publishing = false;
    try {
      const next = await readPublicationReview(base, {
        records: direct ? selected : selected.map(({ collection, recordId }) => ({ collection, recordId })),
      });
      if (read !== sequence.current) return null;
      reviewedAt.current = Date.now();
      setReview(next);
      setRecords(next.entries);
      const active = next.entries.some((entry) => entryKey(entry) === activeEntry)
        ? activeEntry
        : entryKey(next.entries[0]);
      setActiveEntry(active);
      dispatch({ type: 'reviewed' });
      heading.current?.focus();
      if (direct) {
        const selection =
          selected.every((record) => record.expectedRevision) && !staleRef.current
            ? directPublicationSelection(next)
            : null;
        if (selection) {
          publishing = true;
          void publish(selection, true);
        }
      }
      return next;
    } catch (error) {
      if (read === sequence.current) dispatch({ type: 'refused', refusal: publicationRefusal(error) });
      return null;
    } finally {
      if (!publishing) {
        lock.current = false;
        if (read === sequence.current) setBusy(false);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    const media = matchMedia('(min-width: 1280px)');
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    try {
      const retained = restorePublication(base);
      if (retained) dispatch({ type: 'submitted', request: retained });
      else void loadReview(initialRecords, intent === 'publish');
    } catch (error) {
      dispatch({
        type: 'lost',
        message: error instanceof Error ? error.message : 'Saved publication unavailable. Check history.',
      });
    }
    return () => {
      mounted.current = false;
      media.removeEventListener('change', update);
    };
  }, [base]);
  useEffect(() => {
    const markStale = () => {
      if (!retainedRequest(phaseRef.current) && document.visibilityState === 'visible') {
        staleRef.current = true;
        dispatch({ type: 'stale' });
      }
    };
    window.addEventListener('online', markStale);
    window.addEventListener('staff:editorial-change', markStale);
    return () => {
      window.removeEventListener('online', markStale);
      window.removeEventListener('staff:editorial-change', markStale);
    };
  }, []);

  const reviewHasChanges = Boolean(review?.entries.some((entry) => changedPublicationFields(entry).length > 0));
  const reviewOpen = phase.kind === 'reviewing' && !phase.stale;
  const blocked =
    !review ||
    !reviewHasChanges ||
    !reviewOpen ||
    review.dependencies.length > 0 ||
    review.entries.some((e) => e.issues.length);
  const reviewedSelection = review
    ? {
        baseline: review.baseline,
        records: review.entries.map(({ collection, recordId, expectedRevision }) => ({
          collection,
          recordId,
          expectedRevision,
        })),
      }
    : undefined;

  async function publish(selection = reviewedSelection, ownsLock = false): Promise<boolean> {
    const current = retainedRequest(phaseRef.current);
    if ((!ownsLock && lock.current) || phaseRef.current.kind === 'lost') return false;
    if (!current && (ownsLock ? !selection : blocked)) return false;
    if (!ownsLock) {
      lock.current = true;
      setBusy(true);
    }
    // A kept request resends unchanged; a new one is built from a fresh review, never the one shown while it reads.
    const reviewed = freshOnly(review && screenData(review, reviewedAt.current, busy));
    const request = current
      ? freshData(current)
      : ownsLock
        ? freshData({ id: crypto.randomUUID(), ...selection! }, reviewedAt.current)
        : reviewed && fromFresh(reviewed, () => ({ id: crypto.randomUUID(), ...selection! }));
    try {
      if (!request) return false;
      return await send(request);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const plan = commerce
    ? planItemPublication({
        contentChanged: reviewHasChanges,
        priceDraft: !!commerce.priceDraft,
        shop: shopIntent(commerce.shop, putOnSale),
        dependencies: (review?.entries.length ?? 0) > 1,
      })
    : [];
  const commerceBlocked =
    !review ||
    !reviewOpen ||
    review.dependencies.length > 0 ||
    review.entries.some((entry) => entry.issues.length) ||
    !plan.length ||
    (!!commerce?.requiresLiveConfirmation && !liveConfirmed);
  const changeCount =
    (commerce?.priceDraft ? 1 : 0) +
    (reviewHasChanges ? (review?.entries.length ?? 0) : 0) +
    (putOnSale && !reviewHasChanges ? 1 : 0);

  // One Publish changes run: each step keeps its own identity, so Retry resumes only unfinished work.
  async function publishItem() {
    // The item run starts only from a fresh review, never the one shown while it reads.
    const reviewed = freshOnly(review && screenData(review, reviewedAt.current, busy));
    if (!commerce || !reviewedSelection || !reviewed || lock.current) return;
    const previous = itemRun.current;
    const start: ItemRun =
      previous && previous.steps.some((state) => state.status !== 'done')
        ? previous
        : {
            title: '',
            commerce,
            records: reviewedSelection.records,
            steps: plan.map((step) => ({ step, status: 'waiting' })),
            contentRequest: null,
          };
    lock.current = true;
    setBusy(true);
    itemCompleted.current = false;
    heading.current?.focus();
    const keep = (run: ItemRun | null) => {
      const stored = readSellingRuns(base, 'editor');
      if (run && run.steps.some((state) => state.status !== 'done')) stored[itemKey] = run;
      else delete stored[itemKey];
      saveSellingRuns(base, stored, 'editor');
    };
    try {
      const finished = await writeFromFresh(reviewed, () =>
        runItemSteps(
          start,
          itemRunDeps(base, () => mounted.current),
          (run) => {
            itemRun.current = run;
            keep(run);
            if (mounted.current) setSteps(run.steps);
            // The editor refreshes as soon as the website shows the change, even if a later shop step fails.
            const website = run.steps.find((state) => state.step === 'content' || state.step === 'item');
            if (website?.status === 'done' && !websitePublished.current) {
              websitePublished.current = true;
              onPublishedRef.current?.(records);
            }
          },
        ),
      );
      keep(finished);
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
      window.dispatchEvent(new Event('staff:editorial-change'));
    }
  }
  // A reload resumes a kept item run once its review is read again.
  useEffect(() => {
    if (!review || !commerce || !resumeItem.current) return;
    resumeItem.current = false;
    void publishItem();
  }, [review, commerce]);
  const itemDone = !!steps?.length && steps.every((state) => state.status === 'done');
  useEffect(() => {
    if (!itemDone || itemCompleted.current) return;
    itemCompleted.current = true;
    window.dispatchEvent(new Event('staff:item-published'));
    if (!websitePublished.current) onPublishedRef.current?.(records);
  }, [itemDone]);
  function reviewAgain(saved = request?.records ?? records) {
    forgetPublication(base);
    itemRun.current = null;
    websitePublished.current = false;
    const stored = readSellingRuns(base, 'editor');
    delete stored[itemKey];
    saveSellingRuns(base, stored, 'editor');
    setSteps(null);
    setRecords(saved);
    dispatch({ type: 'reviewed' });
    return loadReview(saved);
  }
  // The member asked for it, so every available required draft joins the review.
  async function includeDependencies() {
    const next = await reviewAgain();
    const needed = next?.dependencies.filter((dependency) => dependency.available) ?? [];
    if (next && needed.length && next.entries.length + needed.length <= 20)
      await loadReview([...next.entries, ...needed.map(({ collection, recordId }) => ({ collection, recordId }))]);
  }
  function act(action: RefusalAction) {
    if (action === 'review-again') void reviewAgain();
    else if (action === 'include-dependency') void includeDependencies();
    else if (action === 'open-entry') onBack();
    else if (action === 'retry') void publish();
    else if (action === 'sign-in') location.reload();
    else if (request) void polling.check();
    // Without a kept request, the record page shows the entry's running update.
    else onBack();
  }
  const preview = review ? publicationPreviewDestination(review, activeEntry) : undefined;
  const previewKey = preview ? entryKey(preview) : '';
  return (
    <section className="publication-flow" aria-label="Publication review">
      <header className="publication-heading">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {steps
              ? itemDone
                ? 'Your changes are live'
                : 'Publishing this item'
              : phase.kind === 'preparing'
                ? 'Publishing this item'
                : pending
                  ? phase.kind === 'published'
                    ? 'Your changes are on the website'
                    : 'Website update'
                  : 'Review your changes'}
          </h1>
          <p className="text-muted-foreground">
            {steps
              ? 'Keep this page open until the shop steps finish. Each step is kept, so a retry never publishes anything twice.'
              : phase.kind === 'preparing'
                ? 'Checking the saved version before publication.'
                : pending
                  ? 'Publication status is confirmed against the public website.'
                  : 'Check what will change. Other drafts stay private.'}
          </p>
        </div>
      </header>
      {phase.kind === 'lost' && (
        <div role="alert" className="publication-issues">
          <CircleAlert aria-hidden="true" />
          <p>{phase.message}</p>
        </div>
      )}
      {phase.kind === 'refused' && (
        <div role="alert" className="publication-issues">
          <CircleAlert aria-hidden="true" />
          <p>{phase.refusal.reason}</p>
          {phase.refusal.action && (
            <Button variant="outline" disabled={busy} onClick={() => phase.refusal.action && act(phase.refusal.action)}>
              <RefreshCw aria-hidden="true" />
              {refusalActionLabel[phase.refusal.action]}
            </Button>
          )}
        </div>
      )}
      {phase.kind === 'publishing' && phase.problem && (
        <div role="alert" className="publication-issues">
          <CircleAlert aria-hidden="true" />
          <p>{phase.problem}</p>
        </div>
      )}
      {phase.kind === 'reviewing' && phase.stale && !steps && (
        <div className="publication-issues">
          <p>Review needs to be refreshed before publishing.</p>
          <Button variant="outline" disabled={busy} onClick={() => void loadReview()}>
            <RefreshCw aria-hidden="true" />
            Review latest changes
          </Button>
        </div>
      )}
      {busy && !review && !pending && (
        <div role="status" className="publication-loading">
          {phase.kind === 'preparing' ? (
            <span>Checking the saved version…</span>
          ) : (
            <>
              <span>Loading saved changes…</span>
              <Skeleton className="h-48 w-full" />
            </>
          )}
        </div>
      )}
      {review && !reviewHasChanges && !busy && !pending && !commerce && (
        <div role="status" className="publication-issues">
          <p>No publishable differences remain. Go back to editing.</p>
        </div>
      )}
      {commerce && review && !plan.length && commerce.shop !== 'ready_to_sell' && !busy && !pending && !steps && (
        <Empty className="border border-dashed border-border">
          <EmptyHeader>
            <EmptyTitle>Everything is live</EmptyTitle>
            <EmptyDescription>This item has no saved changes or price draft waiting to publish.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {steps ? (
        <div className="publication-result grid gap-4" role="status">
          <ItemPublishProgress steps={steps} busy={busy} onRetry={() => void publishItem()} />
          {steps.some((state) => state.step === 'content' && state.status === 'failed') && (
            <Button variant="outline" disabled={busy} onClick={() => void reviewAgain()}>
              <RefreshCw aria-hidden="true" />
              Review changes again
            </Button>
          )}
          {itemDone && review && (
            <a href={review.publicUrl} target="_blank" rel="noreferrer">
              View website
              <ArrowRight className="-rotate-45" aria-hidden="true" />
            </a>
          )}
          <Button variant="outline" disabled={busy} onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            Back to editing
          </Button>
        </div>
      ) : pending ? (
        <div className="publication-result" role="status">
          {phase.kind === 'published' && <CheckCircle2 className="size-8 cms-state-success" aria-hidden="true" />}
          <h3>
            {polling.paused
              ? 'Update not confirmed'
              : phase.kind === 'publishing' && phase.queued
                ? 'Queued'
                : operation
                  ? publicationStage(operation)
                  : 'Checking publication status'}
          </h3>
          {operation?.failureReason && <p>{operation.failureReason}</p>}
          {phase.kind === 'publishing' && phase.queued && (
            <p className="flex items-center gap-2">
              <Clock3 className="size-4" aria-hidden="true" />
              Another update is finishing. This one starts right after it.
            </p>
          )}
          {phase.kind === 'published' ? (
            <>
              <p>The selected saved versions are published. Any newer drafts remain private.</p>
              {review && (
                <a href={review.publicUrl} target="_blank" rel="noreferrer">
                  View website
                  <ArrowRight className="-rotate-45" aria-hidden="true" />
                </a>
              )}
              <Button variant="outline" onClick={onBack}>
                <ArrowLeft aria-hidden="true" />
                Back to editing
              </Button>
            </>
          ) : phase.kind === 'failed' ? (
            <Button disabled={busy} onClick={() => void reviewAgain(phase.request.records)}>
              <RefreshCw aria-hidden="true" />
              Review changes again
            </Button>
          ) : (
            <>
              <p>You can leave this page. Publishing continues.</p>
              <Button variant="outline" disabled={busy || polling.checking} onClick={() => void polling.check()}>
                <RefreshCw aria-hidden="true" />
                Check status
              </Button>
              {!operation && (
                <Button disabled={busy} onClick={() => void publish()}>
                  <RefreshCw aria-hidden="true" />
                  Retry same publication
                </Button>
              )}
            </>
          )}
        </div>
      ) : (
        review && (
          <>
            {review.dependencies.length > 0 && (
              <section className="publication-issues" aria-label="Required drafts">
                <h3>Include required drafts</h3>
                {review.dependencies.map((dependency, index) => (
                  <div key={`${dependency.recordId}/${index}`}>
                    <p>
                      {dependency.requiredBy} needs {dependency.title} on the website.
                    </p>
                    <Button
                      variant="outline"
                      disabled={busy || !dependency.available || records.length >= 20}
                      onClick={() =>
                        void loadReview([
                          ...records,
                          { collection: dependency.collection, recordId: dependency.recordId },
                        ])
                      }
                    >
                      Include {dependency.title}
                    </Button>
                    {!dependency.available && <p>This reference is unavailable. Edit the selected entry to fix it.</p>}
                    {records.length >= 20 && (
                      <p>Remove an entry from selection to make room for this required draft.</p>
                    )}
                  </div>
                ))}
              </section>
            )}
            {commerce && (plan.length > 0 || commerce.shop === 'ready_to_sell') && (
              <ItemChangeRows
                commerce={commerce}
                contentChanged={reviewHasChanges}
                putOnSale={putOnSale}
                onPutOnSale={setPutOnSale}
                disabled={busy}
              />
            )}
            <Tabs.Root value={tab} onValueChange={setTab} className="publication-mobile-tabs">
              <Tabs.List aria-label="Review view">
                <Tabs.Trigger id={`${tabId}-changes-tab`} aria-controls={`${tabId}-changes`} value="changes">
                  Changes
                </Tabs.Trigger>
                <Tabs.Trigger id={`${tabId}-preview-tab`} aria-controls={`${tabId}-preview`} value="preview">
                  Preview
                </Tabs.Trigger>
              </Tabs.List>
            </Tabs.Root>
            <div className="publication-review-grid">
              <div
                id={`${tabId}-changes`}
                role={!wide ? 'tabpanel' : undefined}
                aria-labelledby={!wide ? `${tabId}-changes-tab` : undefined}
                hidden={!wide && tab !== 'changes'}
                className="publication-changes"
              >
                <h3>
                  {review.entries.length} {review.entries.length === 1 ? 'change' : 'changes'} to review
                </h3>
                <PublicationComparison review={review} activeEntry={activeEntry} onActiveEntryChange={setActiveEntry} />
              </div>
              <div
                id={`${tabId}-preview`}
                role={!wide ? 'tabpanel' : undefined}
                aria-labelledby={!wide ? `${tabId}-preview-tab` : undefined}
                hidden={!wide && tab !== 'preview'}
                className="publication-preview-pane"
              >
                {preview && (
                  <div className="publication-preview-destination">
                    <span>Preview</span>
                    <strong>{preview.title}</strong>
                  </div>
                )}
                {preview && (
                  <ContentPreview
                    key={previewKey}
                    base={base}
                    collection={preview.collection as ContentSection}
                    id={preview.recordId}
                    slug={preview.slug}
                    data={{}}
                    publication={reviewedSelection!}
                    active={wide || tab === 'preview'}
                    dirty={false}
                    valid={!blocked}
                  />
                )}
              </div>
            </div>
          </>
        )
      )}
      {!pending && !steps && (
        <footer className="publication-action-bar">
          <div>
            <strong>
              {review
                ? commerce
                  ? changeCount
                    ? `${changeCount} ${changeCount === 1 ? 'change' : 'changes'}`
                    : 'No changes to publish'
                  : reviewHasChanges
                    ? `${review.entries.length} ${review.entries.length === 1 ? 'change' : 'changes'} selected`
                    : 'No changes to publish'
                : 'Review changes'}
            </strong>
            <p className="text-sm text-muted-foreground">
              {commerce
                ? `${review ? `${review.environment.toUpperCase()} website and shop` : 'Saved drafts stay private'} · Stock is not part of publishing.`
                : `${review ? `${review.environment.toUpperCase()} website` : 'Saved drafts stay private'} · Price and stock stay unchanged.`}
            </p>
            {commerce?.requiresLiveConfirmation && (plan.length > 0 || commerce.shop === 'ready_to_sell') && (
              <div className="mt-2 flex items-center gap-3 text-sm">
                <Checkbox
                  id={confirmId}
                  className="size-5"
                  checked={liveConfirmed}
                  disabled={busy}
                  onCheckedChange={(checked) => setLiveConfirmed(checked === true)}
                />
                <label htmlFor={confirmId}>I checked these changes for the live shop</label>
              </div>
            )}
          </div>
          <div className="publication-actions">
            <Button variant="outline" disabled={busy} onClick={onBack}>
              <ArrowLeft aria-hidden="true" />
              Back to editing
            </Button>
            {/* Publish never waits for the preview; the preview stays available beside it. */}
            <Button
              disabled={busy || (commerce ? commerceBlocked : Boolean(blocked)) || phase.kind === 'lost'}
              onClick={() => void (commerce ? publishItem() : publish())}
            >
              <CheckCircle2 aria-hidden="true" />
              {busy
                ? 'Checking…'
                : commerce
                  ? `Publish ${changeCount === 1 ? 'change' : `${changeCount} changes`}`
                  : review?.entries.length === 1
                    ? 'Publish change'
                    : `Publish ${review?.entries.length ?? 0} changes`}
            </Button>
          </div>
        </footer>
      )}
    </section>
  );
}
