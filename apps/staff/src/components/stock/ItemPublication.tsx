import { useEffect, useRef, useState } from 'react';
import { usePublicationPolling } from '../publication/PublicationStatus';
import { useStaffRead } from '../../lib/staff-query';
import { Button } from '../ui/button';
import { createInternalStockApi, type CatalogItemPublishDetail } from '../../lib/backend/internal-stock-api';
import { itemPublicationStatus, PriceConflictError, startItemPublication } from '../../lib/item-commerce';

/** Where the item's retained shop update stands. The website includes the shop. */
export type ItemPublicationStatus =
  | { kind: 'checking' }
  | { kind: 'publishing' }
  | { kind: 'not-published' }
  | { kind: 'running'; startedAt: number | null }
  | { kind: 'live' }
  | { kind: 'failed'; failedAt: number | null }
  | { kind: 'needs-review' }
  | { kind: 'unknown' };

/** Maps a publication detail; an item never sent to the shop has no retained update to report. */
export function itemPublicationState(detail: CatalogItemPublishDetail): ItemPublicationStatus {
  if (
    !detail.pending &&
    !detail.operationStatus &&
    detail.publicationStatus === null &&
    detail.availability !== 'published'
  )
    return { kind: 'not-published' };
  const status = itemPublicationStatus(detail);
  switch (status) {
    case 'pending':
      return { kind: 'running', startedAt: detail.startedAt };
    case 'live':
      return { kind: 'live' };
    case 'failed':
      return { kind: 'failed', failedAt: detail.publicationStatus === 'failed' ? detail.failedAt : null };
    case 'needs_review':
      return { kind: 'needs-review' };
    default:
      return status satisfies never;
  }
}

const timeOf = (at: number | null) =>
  at === null ? '' : ` at ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

function statusLine(status: ItemPublicationStatus, availability: CatalogItemPublishDetail['availability'] | null) {
  switch (status.kind) {
    case 'checking':
      return 'Loading shop publication…';
    case 'publishing':
      return 'Updating website…';
    case 'not-published':
    case 'live':
      // Ledger shop status words; the update itself is On the website once it has finished.
      return `Shop status: ${availability === 'published' ? 'In the shop' : availability === 'retired' ? 'Retired' : 'Not on sale yet'}`;
    case 'running':
      return `Updating website… Started${timeOf(status.startedAt)}. You can close this page and check again later.`;
    case 'failed':
      return `The website update${timeOf(status.failedAt)} failed. Retry sends the same saved content.`;
    case 'needs-review':
      return 'Publication needs an administrator review. Your operation has been retained.';
    case 'unknown':
      return 'Check needed. Shop publication could not be checked. Check again before assuming a change is live.';
    default:
      return status satisfies never;
  }
}

export default function ItemPublication({
  variantId,
  backendBaseUrl,
  intent,
}: {
  variantId: string;
  backendBaseUrl: string;
  intent?: 'publish';
}) {
  const api = createInternalStockApi({ backendBaseUrl });
  const [detail, setDetail] = useState<CatalogItemPublishDetail | null>(null);
  const [status, setStatus] = useState<ItemPublicationStatus>({ kind: 'checking' });
  const [conflict, setConflict] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const autoPublish = useRef(intent === 'publish');

  async function check() {
    try {
      const current = await api.readPublication(variantId);
      setDetail(current);
      const next = itemPublicationState(current);
      setStatus(next);
      return { current, next };
    } catch {
      setStatus({ kind: 'unknown' });
      return null;
    }
  }

  async function publish() {
    if (status.kind === 'publishing' || status.kind === 'needs-review') return;
    setStatus({ kind: 'publishing' });
    setConflict('');
    try {
      await startItemPublication(backendBaseUrl, api, variantId);
    } catch (error) {
      if (error instanceof PriceConflictError) setConflict(error.message);
    }
    setConfirmed(false);
    await check();
  }

  useEffect(() => {
    void check().then((result) => {
      if (!autoPublish.current) return;
      autoPublish.current = false;
      if (result && ['not-published', 'live'].includes(result.next.kind)) void publish();
    });
  }, [variantId, backendBaseUrl]);
  const polling = usePublicationPolling(status.kind === 'running' ? variantId : '', async () => void (await check()));
  useStaffRead(['item-publication', backendBaseUrl, variantId], async () => void (await check()), {
    enabled: status.kind === 'live' || status.kind === 'not-published',
  });

  const shown: ItemPublicationStatus = polling.paused ? { kind: 'unknown' } : status;
  const needsConfirmation =
    !!detail?.requiresLiveConfirmation && (shown.kind === 'not-published' || shown.kind === 'live');
  return (
    <section aria-labelledby="item-publication-heading" className="grid gap-2 border-b border-border pb-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="item-publication-heading" className="text-lg font-semibold">
          Shop publication
        </h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Publish saved title, description and artwork. Price and stock are separate.
      </p>
      <p className="text-sm" role="status">
        {conflict || statusLine(shown, detail?.availability ?? null)}
      </p>
      {needsConfirmation && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          Confirm publication in the live shop
        </label>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {detail && (
          <a
            className="inline-flex min-h-11 items-center underline"
            href={`/content/?collection=${detail.collection}&id=${encodeURIComponent(detail.cmsSourceId)}`}
          >
            Review {detail.title}
          </a>
        )}
        <ItemPublicationAction
          status={shown}
          blocked={needsConfirmation && !confirmed}
          checking={polling.checking}
          onPublish={() => void publish()}
          onCheck={() => void (polling.paused ? polling.check() : check())}
        />
      </div>
    </section>
  );
}

/** One action per status: publish, retry, or check again. */
function ItemPublicationAction({
  status,
  blocked,
  checking,
  onPublish,
  onCheck,
}: {
  status: ItemPublicationStatus;
  blocked: boolean;
  checking: boolean;
  onPublish(): void;
  onCheck(): void;
}) {
  switch (status.kind) {
    case 'checking':
    case 'publishing':
      return (
        <Button className="min-h-11" disabled>
          {status.kind === 'publishing' ? 'Updating website…' : 'Publish item to shop'}
        </Button>
      );
    case 'not-published':
    case 'live':
      return (
        <Button className="min-h-11" disabled={blocked} onClick={onPublish}>
          Publish item to shop
        </Button>
      );
    case 'failed':
      return (
        <Button className="min-h-11" onClick={onPublish}>
          Retry publication
        </Button>
      );
    case 'running':
    case 'unknown':
      return (
        <Button variant="outline" className="min-h-11" disabled={checking} onClick={onCheck}>
          Check again
        </Button>
      );
    case 'needs-review':
      return null;
    default:
      return status satisfies never;
  }
}
