import { writeFromFresh, type FreshData } from '../../lib/staff-query';
import { useEffect, useReducer, useRef } from 'react';
import {
  publishSavedContent,
  readPublicationReview,
  readPublicationStatus,
  type ContentPublication,
} from '../../lib/backend/content-publication-api';
import { createInternalStockApi } from '../../lib/backend/internal-stock-api';
import { readPriceDraft } from '../../lib/item-commerce';
import { usePublicationPolling } from './PublicationStatus';
import { publicationRefusal } from './publication-refusal';
import {
  forgetPublication,
  queuedBehindAnother,
  submitPublication,
  waitUntil,
  type ItemRunDeps,
} from './publication-run';
import { restorePublication } from './publication-selection';
import { retainedRequest, reviewPhase, type RetainedPublication, type ReviewPhase, type RowRuns } from './review-phase';

export const anotherPublicationRetained =
  'Another publication is retained. Check its status before starting this update.';

/**
 * One content publication: send, keep, read its status and map a refusal. Shared by Review changes and the
 * editor's review. `onLive` runs once per publication that goes live.
 */
export function useContentPublication(
  base: string,
  initial: ReviewPhase,
  onLive: (request: RetainedPublication) => void,
) {
  const [phase, dispatch] = useReducer(reviewPhase, initial);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const sending = useRef(false);
  const completed = useRef('');
  const onLiveRef = useRef(onLive);
  onLiveRef.current = onLive;

  function settle(result: ContentPublication, request: RetainedPublication) {
    dispatch({ type: 'status', operation: result });
    // A failed publication is final, so it no longer holds the next one back.
    if (result.status === 'failed') forgetPublication(base);
    if (result.status !== 'live' || completed.current === result.id) return;
    completed.current = result.id;
    forgetPublication(base);
    window.dispatchEvent(new Event('staff:editorial-change'));
    onLiveRef.current(request);
  }

  async function status() {
    const current = retainedRequest(phaseRef.current);
    // The submit response is the first status; no read while it is in flight.
    if (!current || sending.current) return;
    try {
      const result = await readPublicationStatus(base, current.id);
      if (result) settle(result, current);
      else dispatch({ type: 'status', operation: null });
    } catch (error) {
      dispatch({ type: 'problem', message: error instanceof Error ? error.message : 'Update not confirmed.' });
    }
  }
  const polling = usePublicationPolling(phase.kind === 'publishing' ? phase.request.id : '', status);
  const requestId = retainedRequest(phase)?.id;
  useEffect(() => {
    if (requestId) void status();
  }, [requestId]);

  /** Sends a request built from a fresh review, unless another request is still kept in this browser. */
  async function send(request: FreshData<RetainedPublication>, runs?: RowRuns): Promise<boolean> {
    const input = request.value;
    let retained: RetainedPublication | null;
    try {
      retained = restorePublication(base);
    } catch (error) {
      dispatch({ type: 'lost', message: error instanceof Error ? error.message : anotherPublicationRetained });
      return false;
    }
    if (retained && retained.id !== input.id) {
      dispatch({ type: 'submitted', request: retained, runs: {} });
      dispatch({ type: 'problem', message: anotherPublicationRetained });
      return false;
    }
    sending.current = true;
    dispatch({ type: 'submitted', request: input, ...(runs ? { runs } : {}) });
    try {
      const result = await writeFromFresh(request, (fresh) => submitPublication(base, fresh));
      sending.current = false;
      settle(result, input);
      if (result.status === 'pending' && (result.stage ?? 'queued') === 'queued')
        void queuedBehindAnother(base, input.id).then((queued) => queued && dispatch({ type: 'queued' }));
      return true;
    } catch (error) {
      // submitPublication forgets a request the server will never run; a kept one is resent by Retry.
      let kept: RetainedPublication | null;
      try {
        kept = restorePublication(base)?.id === input.id ? input : null;
      } catch {
        kept = null;
      }
      dispatch({ type: 'refused', refusal: publicationRefusal(error), request: kept });
      return false;
    } finally {
      sending.current = false;
    }
  }

  return { phase, phaseRef, dispatch, send, polling };
}

/** What a selling item's steps need from the network: a fresh baseline, the publication and its status. */
export function itemRunDeps(base: string, alive: () => boolean): ItemRunDeps {
  return {
    base,
    api: createInternalStockApi({ backendBaseUrl: base }),
    readBaseline: async (records) =>
      (
        await readPublicationReview(base, {
          records: records.map(({ collection, recordId }) => ({ collection, recordId })),
        })
      ).baseline,
    readPriceDraft: (record) => readPriceDraft(base, record),
    publish: (request) => publishSavedContent(base, request),
    readStatus: (id) => readPublicationStatus(base, id),
    wait: (settled) => waitUntil(settled, alive),
  };
}
