import type { PublicationReview } from '@blackbox/content-model';
import type { ContentPublication, SelectedPublicationRequest } from '../../lib/backend/content-publication-api';
import type { ItemStepState } from './ItemChanges';
import type { PublicationRefusal } from './publication-refusal';

/** A submitted content publication; its ID makes every resend the same request. */
export type RetainedPublication = Extract<SelectedPublicationRequest, { records: unknown }>;

/** One change of a Publish run: an ordinary entry in the content publication, or a selling item's own steps. */
export type RowRun =
  | { kind: 'content'; title: string; status: 'waiting' | 'updating' | 'live' | 'failed' }
  | { kind: 'selling'; title: string; steps: ItemStepState[] };
export type RowRuns = Readonly<Record<string, RowRun>>;

/** Where one review and its publication stand. A run's rows live inside the phase, so no bar can outlive its phase. */
export type ReviewPhase =
  /** Publish was pressed outside the review: the saved version is checked before it is sent. */
  | { kind: 'preparing' }
  /** The member checks the review; a stale review must be read again before Publish. */
  | { kind: 'reviewing'; stale: boolean }
  /** The server refused the review or the publication. A kept request is only for Retry and Check status. */
  | { kind: 'refused'; refusal: PublicationRefusal; request: RetainedPublication | null; runs: RowRuns }
  | {
      kind: 'publishing';
      request: RetainedPublication;
      operation: ContentPublication | null;
      /** Another publication runs first; this one starts after it. */
      queued: boolean;
      problem: string;
      runs: RowRuns;
    }
  /** The content publication is live, or the run had none; selling rows may still be running. */
  | { kind: 'published'; request: RetainedPublication | null; operation: ContentPublication | null; runs: RowRuns }
  | { kind: 'failed'; request: RetainedPublication; operation: ContentPublication; runs: RowRuns }
  /** A request kept by this browser could not be restored. */
  | { kind: 'lost'; message: string };

export type ReviewEvent =
  | { type: 'reviewed' }
  | { type: 'stale' }
  | { type: 'refused'; refusal: PublicationRefusal; request?: RetainedPublication | null }
  | { type: 'submitted'; request: RetainedPublication; runs?: RowRuns }
  /** A run with no content publication: only selling items. */
  | { type: 'started'; runs: RowRuns }
  | { type: 'row'; key: string; run: RowRun }
  | { type: 'status'; operation: ContentPublication | null }
  | { type: 'problem'; message: string }
  | { type: 'queued' }
  | { type: 'lost'; message: string };

export const requestNotFound = 'Request not found yet. Retry sends the same publication, not a second update.';

export function retainedRequest(phase: ReviewPhase): RetainedPublication | null {
  return 'request' in phase ? phase.request : null;
}

export const phaseRuns = (phase: ReviewPhase): RowRuns => ('runs' in phase ? phase.runs : {});

const contentRows = (runs: RowRuns, status: 'updating' | 'live' | 'failed'): RowRuns =>
  Object.fromEntries(
    Object.entries(runs).map(([key, run]) =>
      run.kind === 'content' && (status !== 'updating' || run.status === 'waiting')
        ? [key, { ...run, status }]
        : [key, run],
    ),
  );

export function rowSettled(run: RowRun) {
  return run.kind === 'content'
    ? run.status === 'live' || run.status === 'failed'
    : run.steps.every((step) => step.status === 'done') ||
        run.steps.some((step) => step.status === 'failed' || step.status === 'review');
}
export const rowLive = (run: RowRun) =>
  run.kind === 'content' ? run.status === 'live' : run.steps.every((step) => step.status === 'done');

export function reviewPhase(phase: ReviewPhase, event: ReviewEvent): ReviewPhase {
  switch (event.type) {
    case 'reviewed':
      return { kind: 'reviewing', stale: false };
    case 'stale':
      return phase.kind === 'reviewing' ? { kind: 'reviewing', stale: true } : phase;
    case 'refused': {
      const request = event.request ?? null;
      // Without a kept request nothing runs any more, so the rows return to the list.
      return { kind: 'refused', refusal: event.refusal, request, runs: request ? phaseRuns(phase) : {} };
    }
    case 'submitted':
      return {
        kind: 'publishing',
        request: event.request,
        operation: null,
        queued: false,
        problem: '',
        runs: event.runs ?? phaseRuns(phase),
      };
    case 'started':
      return { kind: 'published', request: null, operation: null, runs: event.runs };
    case 'row':
      return 'runs' in phase ? { ...phase, runs: { ...phase.runs, [event.key]: event.run } } : phase;
    case 'lost':
      return { kind: 'lost', message: event.message };
    case 'problem':
      return phase.kind === 'publishing' ? { ...phase, problem: event.message } : phase;
    case 'queued':
      return phase.kind === 'publishing' && (phase.operation?.stage ?? 'queued') === 'queued'
        ? { ...phase, queued: true }
        : phase;
    case 'status': {
      const request = retainedRequest(phase);
      if (!request) return phase;
      const runs = phaseRuns(phase);
      const operation = event.operation;
      if (!operation)
        return phase.kind === 'publishing'
          ? { ...phase, problem: requestNotFound }
          : { kind: 'publishing', request, operation: null, queued: false, problem: requestNotFound, runs };
      if (operation.status === 'live')
        return { kind: 'published', request, operation, runs: contentRows(runs, 'live') };
      if (operation.status === 'failed')
        return { kind: 'failed', request, operation, runs: contentRows(runs, 'failed') };
      return {
        kind: 'publishing',
        request,
        operation,
        queued: phase.kind === 'publishing' && phase.queued && operation.stage === 'queued',
        problem: '',
        runs: contentRows(runs, 'updating'),
      };
    }
  }
}

const entryKey = (entry?: { collection: string; recordId: string }) =>
  entry ? `${entry.collection}/${entry.recordId}` : '';

/** The page a preview opens for the active entry; shared website parts preview on the homepage. */
export function publicationPreviewDestination(review: PublicationReview, activeEntry: string) {
  const destinations = review.destinations?.length ? review.destinations : review.entries;
  const selected = review.entries.find((entry) => entryKey(entry) === activeEntry);
  if (!selected) return destinations[0];
  if (['navigation', 'socials', 'settings', 'newsletter'].includes(selected.collection))
    return destinations.find((entry) => entry.collection === 'home') ?? destinations[0];
  return destinations.find((entry) => entryKey(entry) === activeEntry) ?? destinations[0];
}
