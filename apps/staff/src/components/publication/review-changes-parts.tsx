// Pure helpers and small presentational parts of Review changes (WebsiteChanges.tsx).
import { useState, type ReactNode } from 'react';
import { Check, Circle, CircleAlert, Clock3, ImageIcon } from 'lucide-react';
import type { PublicationReview } from '@blackbox/content-model';
import { Button } from '../ui/button';
import { Spinner } from '../ui/spinner';
import { staffThumbnailUrl, type EditorialMedia, type EditorialRecord } from '../../lib/backend/editorial-api';
import type { ContentPublication } from '../../lib/backend/content-publication-api';
import type { createInternalStockApi } from '../../lib/backend/internal-stock-api';
import { contentSections, type ContentSection } from '../../lib/content-sections';
import type { ItemCommerceState, ItemPublicationStep, ShopStatus } from '../../lib/item-commerce';
import type { ItemStepState } from './ItemChanges';
import { phaseRuns, rowLive, rowSettled, type ReviewPhase, type RowRun } from './review-phase';

type ReviewEntry = PublicationReview['entries'][number];

export const key = (item: { collection?: string; id?: string; recordId?: string }) =>
  `${item.collection}/${item.recordId ?? item.id}`;
export const title = (item: EditorialRecord) =>
  String(item.data.title || item.data.label_name || contentSections[item.collection as ContentSection] || 'Untitled');
export const entryHref = (row: { collection: string; recordId: string }) =>
  `/content/?${new URLSearchParams({ collection: row.collection, id: row.recordId })}`;
export const canDiscardSavedChanges = (item: EditorialRecord) =>
  Boolean(
    item.collection &&
    !item.selling &&
    ((item.liveRevisionId && item.draftRevisionId && item.publicationState === 'changes') ||
      (item.publicationState === 'draft' &&
        !item.liveRevisionId &&
        ['artists', 'releases', 'news', 'shows', 'socials'].includes(item.collection))),
  );
export const changes = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;
const stepLabel: Record<ItemPublicationStep, string> = { price: 'Price', content: 'Website', item: 'Shop' };
const stages = ['Preparing', 'Checking website', 'Confirming'] as const;
export const stageIndex = (operation: ContentPublication | null) =>
  operation?.status === 'live'
    ? 3
    : (({ verifying: 1, confirming: 2 } as Record<string, number>)[operation?.stage ?? ''] ?? 0);

/** Entries this entry shows on the website: its Artist, or a show's lineup. */
export function references(entry: ReviewEntry): Set<string> {
  const found = new Set<string>();
  if (typeof entry.after.artist === 'string') found.add(`artists/${entry.after.artist}`);
  if (Array.isArray(entry.after.lineup))
    for (const row of entry.after.lineup as { artist?: unknown; release?: unknown }[]) {
      if (typeof row?.artist === 'string') found.add(`artists/${row.artist}`);
      if (typeof row?.release === 'string') found.add(`releases/${row.release}`);
    }
  return found;
}

export function sellingState(
  item: EditorialRecord,
  readiness: Awaited<ReturnType<ReturnType<typeof createInternalStockApi>['readSelling']>>,
): ItemCommerceState {
  const livePrice = readiness.state === 'ready' ? readiness.detail.price : null;
  const priceDraft = item.priceDraft ?? null;
  const availability = item.selling!.catalogAvailability;
  const shop: ShopStatus =
    availability === 'published'
      ? 'on_sale'
      : availability === 'withheld' && (livePrice || priceDraft)
        ? 'ready_to_sell'
        : 'not_ready';
  return {
    variantId: item.selling!.variantId,
    shop,
    requiresLiveConfirmation:
      readiness.state === 'ready'
        ? readiness.detail.requiresLiveConfirmation
        : readiness.state === 'setup_required'
          ? readiness.requiresLiveConfirmation
          : false,
    livePrice,
    priceDraft,
  };
}

export function Thumb({ item, base, size = 40 }: { item: EditorialRecord | null; base: string; size?: number }) {
  const [failed, setFailed] = useState('');
  const artwork = item?.data.cover_image ?? item?.data.image;
  const src =
    artwork && typeof artwork === 'object'
      ? staffThumbnailUrl(artwork as EditorialMedia, new URL(base || window.location.origin).origin)
      : '';
  return src && failed !== src ? (
    <img
      className="rv-thumb"
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(src)}
    />
  ) : (
    <span className="rv-thumb rv-thumb-empty" style={{ width: size, height: size }} aria-hidden="true">
      <ImageIcon />
    </span>
  );
}

function StepIcon({ state }: { state: 'done' | 'running' | 'waiting' | 'failed' }) {
  if (state === 'done') return <Check aria-hidden="true" />;
  if (state === 'running') return <Spinner aria-hidden="true" />;
  if (state === 'failed') return <CircleAlert aria-hidden="true" />;
  return <Circle aria-hidden="true" />;
}

/** Preparing → Checking website → Confirming → On the website. */
export function StageTrack({ stage }: { stage: number }) {
  return (
    <ol className="rv-track" aria-label="Publication stages">
      {stages.map((name, index) => {
        const state = index < stage ? 'done' : index === stage ? 'running' : 'waiting';
        return (
          <li key={name} data-state={state}>
            <StepIcon state={state} />
            {name}
          </li>
        );
      })}
      <li data-state={stage >= 3 ? 'live' : 'waiting'}>
        <StepIcon state={stage >= 3 ? 'done' : 'waiting'} />
        On the website
      </li>
    </ol>
  );
}

export function SellingSteps({ steps }: { steps: ItemStepState[] }) {
  return (
    <span className="rv-steps" aria-label="Steps of this publication">
      {steps.map((state) => {
        const shown = state.status === 'review' ? 'failed' : state.status;
        return (
          <span key={state.step} data-state={shown}>
            <StepIcon state={shown} />
            {stepLabel[state.step]}
          </span>
        );
      })}
    </span>
  );
}

export function RowWord({ run }: { run: RowRun }) {
  if (run.kind === 'selling') return null;
  if (run.status === 'live')
    return (
      <span className="rv-word rv-word-live">
        <Check aria-hidden="true" />
        On the website
      </span>
    );
  if (run.status === 'failed')
    return (
      <span className="rv-word rv-word-failed">
        <CircleAlert aria-hidden="true" />
        Not published
      </span>
    );
  return (
    <span className="rv-word">
      {run.status === 'updating' ? <Spinner aria-hidden="true" /> : <Clock3 aria-hidden="true" />}
      {run.status === 'updating' ? 'Updating website…' : 'Waiting to start'}
    </span>
  );
}

export function Notice({
  tone,
  children,
  action,
}: {
  tone: 'attention' | 'info';
  children: ReactNode;
  action?: { label: string; disabled?: boolean; run(): void } | undefined;
}) {
  return (
    <div className="rv-notice" data-tone={tone} role={tone === 'attention' ? 'alert' : 'status'}>
      {tone === 'attention' ? <CircleAlert aria-hidden="true" /> : <Clock3 aria-hidden="true" />}
      <p>{children}</p>
      {action && (
        <Button variant="outline" className="min-h-11" disabled={action.disabled} onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** What the fixed bar shows. A refused or failed batch never reads as published, whatever its rows say. */
export type BarState =
  | { kind: 'choosing' }
  | { kind: 'stages'; paused: boolean }
  | { kind: 'refused'; kept: boolean }
  | { kind: 'failed' }
  /** The content publication is done; selling items still run their steps in this browser. */
  | { kind: 'shop-steps' }
  | { kind: 'settled'; live: number; failed: number };

export function barState(phase: ReviewPhase, paused: boolean): BarState {
  if (phase.kind === 'publishing') return { kind: 'stages', paused };
  if (phase.kind === 'refused') return { kind: 'refused', kept: !!phase.request };
  if (phase.kind === 'failed') return { kind: 'failed' };
  const rows = Object.values(phaseRuns(phase));
  if (!rows.length) return { kind: 'choosing' };
  if (!rows.every(rowSettled)) return { kind: 'shop-steps' };
  const live = rows.filter(rowLive).length;
  return { kind: 'settled', live, failed: rows.length - live };
}

/** The one sentence a screen reader hears when the bar changes. */
export function barAnnouncement(state: BarState, selected: number): string {
  switch (state.kind) {
    case 'choosing':
      return `${selected} selected`;
    case 'stages':
      return state.paused ? 'Update not confirmed' : 'Publishing';
    case 'refused':
      return 'Not published';
    case 'failed':
      return 'The website update failed';
    case 'shop-steps':
      return 'The website is updated. The shop steps are running.';
    case 'settled':
      return `${state.live === 1 ? '1 change is' : `${state.live} changes are`} on the website`;
  }
}
