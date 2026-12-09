import type { InternalApiComponents } from '@blackbox/api-client/internal';
import { extractSafeProblemDetail } from './problem-details';
import { takeEarlyRead } from '../early-reads';
import {
  cmsContentSchemas,
  isCmsCollection,
  publicationRecordSchema,
  type CmsCollection,
  type DISTRO_GROUP_VALUES,
  type ReleaseCatalogNumbers,
} from '@blackbox/content-model';
import { z } from 'zod';

// Price drafts live in the EmDash `blackbox-editorial` plugin. A draft is never Price Authority:
// only the confirmed price command below changes what shoppers pay.
export type DraftPrice =
  | { kind: 'fixed'; currencyCode: 'EUR'; amountMinor: number }
  | {
      kind: 'pay_what_you_want';
      currencyCode: 'EUR';
      minimumAmountMinor: number;
      presetAmountMinor: number;
      maximumAmountMinor: number;
    };

/** One publish attempt: exactly the idempotent command a retry resends, on any device. */
export type PriceAttempt =
  | { command: 'change'; operationId: string; expectedRevision: number }
  | { command: 'initialize'; operationId: string; expectedRevision: number; cmsRevision: string; itemType: string };

/** What the staff editor writes. */
export type PriceDraftInput = {
  collection: 'releases' | 'distro';
  recordId: string;
  price: DraftPrice;
  /** Format chosen for a first price before any attempt. */
  itemType?: string;
  /** The live amount the member saw while typing; a different live price is a conflict. */
  liveAmountWhenStaged: number | null;
  attempt: PriceAttempt | null;
};

/** A stored draft, always with the revision needed to save over or remove it. */
export type PriceDraft = PriceDraftInput & { revision: string; updatedBy: string | null; updatedAt: string };

export type EditorialRecord = {
  id: string;
  slug: string;
  data: Record<string, unknown>;
  liveRevisionId?: string | null;
  draftRevisionId?: string | null;
  collection?: string;
  artistTitle?: string | null;
  publicationState?: 'draft' | 'changes' | 'pending' | 'published' | undefined;
  acceptedData?: Record<string, unknown> | null;
  selling?:
    | {
        variantId: string;
        storeItemSlug: string;
        itemType: string | null;
        quantity: number | null;
        onlineQuantity: number | null;
        preorderOpen: boolean;
        amountMinor: number | null;
        currencyCode: string | null;
        catalogAvailability: string;
        freshUntil: string | null;
      }
    | null
    | undefined;
  /** Absent when the workspace could not read drafts; null when the item has none. */
  priceDraft?: PriceDraft | null;
  /** Review changes reads each selling row's selling state with the row. */
  sellingDetail?: ReviewSellingDetail;
};
export type ReviewSellingDetail =
  InternalApiComponents['schemas']['StaffReviewChangesResponse']['data']['items'][number]['sellingDetail'];
export type EditorialMedia = {
  id: string;
  filename: string;
  url?: string;
  storageKey?: string;
  meta?: { storageKey?: string };
  alt: string | null;
  width?: number;
  height?: number;
};
export type EditorialList<T> = { items: T[]; nextCursor?: string; priceDraftsUnavailable?: boolean };

export type StaffListCollection = 'releases' | 'distro' | 'artists' | 'news' | 'shows' | 'navigation' | 'socials';
export type StaffWebsiteState = 'draft' | 'changes' | 'pending' | 'checkNeeded' | 'checkUnknown' | 'published';
export type StaffListQuery = {
  collection: StaffListCollection;
  q?: string;
  sort?: 'title' | 'updated' | 'date';
  cursor?: string;
  limit?: number;
  area?: 'all' | 'distro' | 'merch';
  format?: (typeof DISTRO_GROUP_VALUES)[number];
};
export type StaffLinkOrderInput = {
  collection: 'navigation' | 'socials';
  entries: { id: string; expectedRevision: string }[];
};
export type StaffLinkOrderResult = { changedIds: string[] };
export type StaffLinkOrderConflict = 'order_conflict' | 'publication_in_progress';
export type StaffListSelling = NonNullable<EditorialRecord['selling']> & {
  cmsSourceId: string | null;
  sourceId: string;
  sourceKind: 'release' | 'distro';
  catalogRevision: number;
  stockRevision: number | null;
};
export type StaffListItem = {
  id: string;
  slug: string | null;
  updatedAt: string;
  data: Record<string, unknown>;
  liveRevisionId: string | null;
  draftRevisionId: string | null;
  artistTitle: string | null;
  publicationState: StaffWebsiteState;
  acceptedRevisionId: string | null;
  selling: StaffListSelling | null;
  priceDraft: PriceDraft | null;
} & (
  | { collection: 'navigation' | 'socials'; orderRevision: string }
  | { collection: Exclude<StaffListCollection, 'navigation' | 'socials'>; orderRevision: null }
);
export type StaffListPage = {
  items: StaffListItem[];
  total: number;
  nextCursor?: string | undefined;
};
export type StaffPickerQuery = Pick<StaffListQuery, 'collection' | 'q' | 'cursor' | 'limit'>;
const staffPickerPage = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: publicationRecordSchema.shape.recordId,
        slug: z.string(),
        data: z.record(z.string(), z.unknown()),
        artistTitle: z.string().nullable(),
      }),
    )
    .max(50),
  nextCursor: publicationRecordSchema.shape.recordId.optional(),
});
export type StaffPickerPage = z.infer<typeof staffPickerPage>;

const nonnegativeInt = z.int().nonnegative();
const positiveInt = z.int().positive();
const countSchema = z.union([
  z.strictObject({ total: z.literal(true), count: nonnegativeInt }),
  z.strictObject({ total: z.literal(false), atLeast: nonnegativeInt }),
]);
const unavailable = z.strictObject({ kind: z.literal('unavailable') });
function readSchema<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('ready'), value }), unavailable]);
}
const entrySchema = z.strictObject({
  entryId: publicationRecordSchema.shape.recordId,
  collection: z.custom<CmsCollection>((value) => typeof value === 'string' && isCmsCollection(value)),
  title: z.string(),
});
const checkSchema = z.discriminatedUnion('kind', [
  entrySchema.extend({
    kind: z.literal('website'),
    status: z.enum(['pending', 'failed']),
    publicationId: z.uuid(),
  }),
  entrySchema.extend({
    kind: z.literal('item'),
    collection: z.enum(['releases', 'distro']),
    status: z.enum(['pending', 'failed', 'needs_review']),
    variantId: z.string().regex(/^variant_[A-Za-z0-9_-]+$/),
    // A stopped shop update names its operation, so Check again can verify it.
    operationId: z.uuid().optional(),
    reason: z.enum(['provider_outcome_unknown', 'identity_conflict', 'revision_conflict']).optional(),
  }),
]);
const shipSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('empty') }),
  z.strictObject({ kind: z.literal('unconfirmed') }),
  z.strictObject({
    kind: z.literal('ready'),
    count: z.union([
      z.strictObject({ total: z.literal(true), count: positiveInt }),
      z.strictObject({ total: z.literal(false), atLeast: positiveInt }),
    ]),
    oldest: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('known'), paidAt: z.iso.datetime({ offset: true }) }),
      z.strictObject({ kind: z.literal('unknown') }),
    ]),
  }),
]);
const reviewCountSchema = readSchema(countSchema);
const checksSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('complete'), entries: z.array(checkSchema) }),
  z.strictObject({ kind: z.literal('partial'), entries: z.array(checkSchema) }),
]);
const finishedAt = z.iso.datetime();
const recentlyDoneItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('website_publication'),
    finishedAt,
    action: z.enum(['publish', 'withdraw']),
    entryCount: positiveInt,
  }),
  z.strictObject({
    kind: z.literal('check_resolved'),
    finishedAt,
    entry: entrySchema,
    outcome: z.enum(['published', 'verified', 'published_again', 'website_confirmed']),
  }),
  z.strictObject({
    kind: z.literal('orders_shipped'),
    finishedAt,
    orderCount: positiveInt,
    shippingEmail: z.enum(['delivered', 'partly_delivered', 'not_delivered']),
  }),
]);
const todoSchema = z.strictObject({
  changes: readSchema(z.strictObject({ count: countSchema, firstEntries: z.array(entrySchema) })),
  orders: readSchema(z.strictObject({ toShip: shipSchema, waitingForStock: countSchema, needsReview: countSchema })),
  checks: readSchema(checksSchema),
  recentlyDone: readSchema(z.array(recentlyDoneItemSchema).max(5)),
});

export type Count = z.infer<typeof countSchema>;
export type Read<T> = { kind: 'ready'; value: T } | z.infer<typeof unavailable>;
type EntryChangesCollection = Extract<CmsCollection, 'releases' | 'distro'>;
type EntryFieldKey<C extends EntryChangesCollection> = C extends EntryChangesCollection
  ? Extract<keyof (typeof cmsContentSchemas)[C]['shape'], string>
  : never;
export type EntryChanges<C extends EntryChangesCollection> =
  | { kind: 'draft'; priceDraft: boolean }
  | { kind: 'published'; changedFields: EntryFieldKey<C>[]; priceDraft: boolean };
export type Entry<C extends CmsCollection = CmsCollection> = z.infer<typeof entrySchema> & { collection: C };
export type Check = z.infer<typeof checkSchema>;
export type RecentlyDoneItem = z.infer<typeof recentlyDoneItemSchema>;
export type Ship = z.infer<typeof shipSchema>;
export type Todo = z.infer<typeof todoSchema>;

const nativeMediaPath = '/_emdash/api/media/file/';
const staffThumbnailMaxDimension = 96;
const staffThumbnailMaxBytes = 40 * 1024;

function isStaffThumbnailOriginalKey(value: string): boolean {
  if (
    value.length < 5 ||
    value.length > 200 ||
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return character === '/' || character === '\\' || code <= 0x1f || (code >= 0x7f && code <= 0x9f);
    }) ||
    !/\.(?:png|jpe?g|webp)$/i.test(value) ||
    value.slice(0, value.lastIndexOf('.')).length === 0
  )
    return false;
  try {
    encodeURIComponent(value);
    return true;
  } catch {
    return false;
  }
}

export function editorialMediaUrl(item: EditorialMedia, origin: string): string {
  const storageKey = item.storageKey ?? item.meta?.storageKey;
  const path = item.url ?? (storageKey ? `${nativeMediaPath}${encodeURIComponent(storageKey)}` : '');
  if (!path) return '';
  try {
    const url = new URL(path, origin);
    return url.origin === new URL(origin).origin && url.pathname.startsWith(nativeMediaPath) ? url.href : '';
  } catch {
    return '';
  }
}

export function staffThumbnailUrl(item: EditorialMedia, origin: string): string {
  const candidates = [item.storageKey, item.meta?.storageKey];
  const original = editorialMediaUrl(item, origin);
  if (original) {
    try {
      const url = new URL(original);
      const encodedKey = url.pathname.slice(nativeMediaPath.length);
      if (!url.search && !url.hash && encodedKey && !encodedKey.includes('/')) {
        const decodedKey = decodeURIComponent(encodedKey);
        if (encodeURIComponent(decodedKey) === encodedKey) candidates.push(decodedKey);
      }
    } catch {
      // Keep the empty fallback below.
    }
  }
  const storageKey = candidates.find(
    (candidate): candidate is string => !!candidate && isStaffThumbnailOriginalKey(candidate),
  );
  if (!storageKey) return '';
  try {
    const base = new URL(origin).origin;
    return `${base}/_emdash/api/blackbox/thumbnails/${encodeURIComponent(storageKey)}`;
  } catch {
    return '';
  }
}

// Native reads enrich images with delivery metadata; editorial writes accept the media identity only.
export function editorialWriteData(data: Record<string, unknown>): Record<string, unknown> {
  function field(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(field);
    if (!value || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    if (record.provider === 'local' && typeof record.id === 'string') return { id: record.id };
    return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, field(value)]));
  }

  return field(data) as Record<string, unknown>;
}

export class EditorialApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}

export class StaffLinkOrderError extends EditorialApiError {
  constructor(
    readonly code: StaffLinkOrderConflict,
    message: string,
  ) {
    super(409, message);
  }
}

/** A multipart POST that reports upload progress, which fetch cannot; answers like fetch. */
function sendWithProgress(url: string, body: FormData, onProgress: (percent: number) => void, signal?: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.setRequestHeader('X-EmDash-Request', '1');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () =>
      resolve(
        new Response(request.responseText, {
          status: request.status,
          headers: { 'Content-Type': request.getResponseHeader('Content-Type') ?? 'application/json' },
        }),
      );
    request.onerror = () => reject(new Error('The connection dropped.'));
    request.onabort = () => reject(new DOMException('Upload canceled.', 'AbortError'));
    signal?.addEventListener('abort', () => request.abort(), { once: true });
    request.send(body);
  });
}

async function editorialResponse(
  base: string,
  path: string,
  body: object | FormData | undefined,
  method: string,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<Response> {
  // A promise serializes to `{}`, which would send an empty command instead of the member's edits.
  if (typeof (body as { then?: unknown } | undefined)?.then === 'function')
    throw new TypeError('Await the request body before sending it.');
  const multipart = body instanceof FormData;
  const url = `${base}/_emdash/api/${path}`;
  // A full page load may have started this screen read already.
  const early = method === 'GET' && !signal ? takeEarlyRead(url) : undefined;
  const response = early
    ? await early
    : multipart && onProgress
      ? await sendWithProgress(url, body, onProgress, signal)
      : await fetch(url, {
          method,
          signal: signal ?? null,
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'X-EmDash-Request': '1',
            ...(multipart || body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          body: multipart ? body : body === undefined ? null : JSON.stringify(body),
        });
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    const detail = extractSafeProblemDetail(details, '');
    if (path === 'blackbox/link-order' && response.status === 409) {
      const code: unknown = details?.code;
      if ((code === 'order_conflict' || code === 'publication_in_progress') && details.type === `/problems/${code}`)
        throw new StaffLinkOrderError(code, detail || 'The link order could not be saved.');
    }
    const validation = [400, 422].includes(response.status) && detail ? detail : null;
    throw new EditorialApiError(
      response.status,
      response.status === 409
        ? 'Someone changed this entry. Your text is still here. Load the saved version before saving again.'
        : (validation ?? 'We could not confirm this request. Check your connection and try again.'),
      validation && details?.fieldErrors && typeof details.fieldErrors === 'object'
        ? Object.fromEntries(
            Object.entries(details.fieldErrors).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
          )
        : undefined,
    );
  }
  return response;
}

export async function editorialRequest<T>(
  base: string,
  path: string,
  body?: object | FormData,
  method = body === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<T> {
  const response = await editorialResponse(base, path, body, method, signal, onProgress);
  const result = (await response.json()) as { success: boolean; data: T };
  if (!result.success) throw new Error('We could not read the result. Try again.');
  if (
    typeof window !== 'undefined' &&
    method !== 'GET' &&
    (path.startsWith('content/') || path.startsWith('plugins/blackbox-editorial/price-drafts'))
  )
    window.dispatchEvent(new Event('staff:editorial-change'));
  return result.data;
}

function parseEditorialData<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = z.strictObject({ success: z.literal(true), data: schema }).safeParse(body);
  if (!result.success) throw new Error('We could not read the result. Try again.');
  return result.data.data;
}

export async function readStaffPicker(
  base: string,
  query: StaffPickerQuery,
  signal?: AbortSignal,
): Promise<StaffPickerPage> {
  const params = new URLSearchParams({ view: 'picker' });
  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value));
  const response = await editorialResponse(base, `blackbox/workspace?${params}`, undefined, 'GET', signal);
  return parseEditorialData(staffPickerPage, await response.json());
}

export async function readStaffList(base: string, query: StaffListQuery, signal?: AbortSignal): Promise<StaffListPage> {
  const { collection, q, sort, cursor, limit, area, format } = query;
  const params = new URLSearchParams({ collection });
  for (const [key, value] of Object.entries({ q, sort, cursor, limit, area, format }))
    if (value !== undefined) params.set(key, String(value));
  const response = await editorialResponse(base, `blackbox/workspace?${params}`, undefined, 'GET', signal);
  const id = publicationRecordSchema.shape.recordId;
  const string = z.string();
  const money = { currencyCode: z.literal('EUR') };
  const price = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('fixed'), ...money, amountMinor: nonnegativeInt }),
    z.strictObject({
      kind: z.literal('pay_what_you_want'),
      ...money,
      minimumAmountMinor: nonnegativeInt,
      presetAmountMinor: nonnegativeInt,
      maximumAmountMinor: nonnegativeInt,
    }),
  ]);
  const revision = { operationId: string, expectedRevision: nonnegativeInt };
  const priceDraft = z
    .strictObject({
      collection: z.enum(['releases', 'distro']),
      recordId: id,
      price,
      itemType: string.optional(),
      liveAmountWhenStaged: nonnegativeInt.nullable(),
      attempt: z
        .discriminatedUnion('command', [
          z.strictObject({ command: z.literal('change'), ...revision }),
          z.strictObject({ command: z.literal('initialize'), ...revision, cmsRevision: string, itemType: string }),
        ])
        .nullable(),
      revision: string,
      updatedBy: string.nullable(),
      updatedAt: string,
    })
    .transform(({ itemType, ...draft }) => (itemType === undefined ? draft : { ...draft, itemType }));
  const selling = z.strictObject({
    cmsSourceId: string.nullable(),
    sourceId: string,
    sourceKind: z.enum(['release', 'distro']),
    variantId: string,
    storeItemSlug: string,
    itemType: string.nullable(),
    catalogAvailability: string,
    catalogRevision: nonnegativeInt,
    stockRevision: nonnegativeInt.nullable(),
    quantity: nonnegativeInt.nullable(),
    onlineQuantity: nonnegativeInt.nullable(),
    preorderOpen: z.boolean(),
    amountMinor: nonnegativeInt.nullable(),
    currencyCode: string.nullable(),
    freshUntil: string.nullable(),
  });
  const state = z.enum(['draft', 'changes', 'pending', 'checkNeeded', 'checkUnknown', 'published']);
  const item = z.strictObject({
    id,
    slug: string.nullable(),
    updatedAt: string,
    data: z.record(string, z.unknown()),
    artistTitle: string.nullable(),
    liveRevisionId: id.nullable(),
    draftRevisionId: id.nullable(),
    acceptedRevisionId: id.nullable(),
    publicationState: state,
    selling: selling.nullable(),
    priceDraft: priceDraft.nullable(),
  });
  const page = z
    .strictObject({
      items: z
        .array(
          z.union([
            item.extend({ collection: z.enum(['navigation', 'socials']), orderRevision: string.min(1).max(512) }),
            item.extend({
              collection: z.enum(['releases', 'distro', 'artists', 'news', 'shows']),
              orderRevision: z.null(),
            }),
          ]),
        )
        .max(50),
      total: nonnegativeInt,
      nextCursor: string.min(1).max(2048).optional(),
    })
    .refine(({ items, total }) => items.length <= total && items.every((entry) => entry.collection === collection));
  return parseEditorialData(page, await response.json());
}

export async function saveStaffLinkOrder(base: string, input: StaffLinkOrderInput): Promise<StaffLinkOrderResult> {
  const response = await editorialResponse(base, 'blackbox/link-order', input, 'PUT');
  const ids = new Set(input.entries.map(({ id }) => id));
  const result = parseEditorialData(
    z
      .strictObject({ changedIds: z.array(publicationRecordSchema.shape.recordId).max(100) })
      .refine(
        ({ changedIds }) => new Set(changedIds).size === changedIds.length && changedIds.every((id) => ids.has(id)),
      ),
    await response.json(),
  );
  if (result.changedIds.length && typeof window !== 'undefined')
    window.dispatchEvent(new Event('staff:editorial-change'));
  return result;
}

async function readWorkspaceView<T extends z.ZodType>(
  base: string,
  query: { view: 'todo' | 'review-count' } | { view: 'entry-changes'; collection: EntryChangesCollection; id: string },
  schema: T,
  signal?: AbortSignal,
): Promise<z.infer<T>> {
  const response = await editorialResponse(
    base,
    `blackbox/workspace?${new URLSearchParams(query)}`,
    undefined,
    'GET',
    signal,
  );
  const result = schema.safeParse(
    await response.json().catch(() => {
      signal?.throwIfAborted();
      return null;
    }),
  );
  if (!result.success) throw new Error('We could not read the result. Try again.');
  return result.data;
}

export function readStaffTodo(base: string, signal?: AbortSignal): Promise<Todo> {
  return readWorkspaceView(base, { view: 'todo' }, todoSchema, signal);
}

export function readStaffReviewCount(base: string, signal?: AbortSignal): Promise<Read<Count>> {
  return readWorkspaceView(base, { view: 'review-count' }, reviewCountSchema, signal);
}

export type StaffRecordRead = InternalApiComponents['schemas']['StaffRecordResponse']['data'];

/** The record page's combined read: the record, its workspace state, saved changes, review count and selling state. */
export function readStaffRecord(base: string, collection: EntryChangesCollection, id: string) {
  return editorialRequest<StaffRecordRead>(
    base,
    `blackbox/workspace?${new URLSearchParams({ view: 'record', collection, id })}`,
  );
}

export function readStaffEntryChanges<C extends EntryChangesCollection>(
  base: string,
  collection: C,
  id: string,
  signal?: AbortSignal,
): Promise<Read<EntryChanges<C>>> {
  const shape = cmsContentSchemas[collection].shape;
  const fieldKey = z.custom<EntryFieldKey<C>>((key) => typeof key === 'string' && Object.hasOwn(shape, key));
  const schema = readSchema(
    z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('draft'), priceDraft: z.boolean() }),
      z.strictObject({
        kind: z.literal('published'),
        changedFields: z.array(fieldKey).max(Object.keys(shape).length),
        priceDraft: z.boolean(),
      }),
    ]),
  );
  return readWorkspaceView(base, { view: 'entry-changes', collection, id }, schema, signal);
}

export function readReleaseCatalogNumbers(base: string, signal?: AbortSignal): Promise<ReleaseCatalogNumbers> {
  return editorialRequest(base, 'blackbox/release-catalog-numbers', undefined, 'GET', signal);
}

export async function createEditorialDraft(
  base: string,
  collection: 'artists' | 'releases' | 'distro',
  command: { slug: string; data: Record<string, unknown> },
) {
  try {
    return await editorialRequest<{ item: EditorialRecord; _rev: string }>(
      base,
      `content/${collection}/${encodeURIComponent(command.slug)}`,
    );
  } catch (error) {
    if (!(error instanceof EditorialApiError) || error.status !== 404) throw error;
  }
  return editorialRequest<{ item: EditorialRecord; _rev: string }>(base, `content/${collection}`, command);
}

/** Saves edits over the loaded revision. The saved slug and identity stay unchanged when the member renames a title. */
export function saveEditorialRecord(
  base: string,
  collection: string,
  command: { id: string; revision: string; data: Record<string, unknown> },
) {
  if (!command.revision) throw new Error('Load the saved version before publishing.');
  return editorialRequest<{ item: EditorialRecord; _rev: string }>(
    base,
    `content/${collection}/${encodeURIComponent(command.id)}`,
    { _rev: command.revision, data: editorialWriteData(command.data) },
    'PUT',
  );
}

export function editorialSlug(title: string, identity: string): string {
  const name = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 70)
    .replace(/-$/, '');
  return `${name || 'item'}-${identity}`;
}

export async function uploadArtwork(
  base: string,
  file: File,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<EditorialMedia> {
  signal?.throwIfAborted();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw new Error('Choose a JPG, PNG or WebP image smaller than 20 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image preview is unavailable. Try another browser.');
    let thumbnail: Blob | null = null;
    for (
      let maxDimension = staffThumbnailMaxDimension;
      maxDimension >= 1;
      maxDimension = Math.max(1, Math.floor(maxDimension * 0.8))
    ) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const candidate = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (candidate && candidate.size <= staffThumbnailMaxBytes) {
        thumbnail = candidate;
        break;
      }
      if (maxDimension === 1) break;
    }
    if (!thumbnail) throw new Error('We could not prepare this image. Choose another file.');
    const form = new FormData();
    form.set('file', file);
    form.set('thumbnail', thumbnail, 'thumbnail.png');
    signal?.throwIfAborted();
    const result = await editorialRequest<{ item: EditorialMedia }>(base, 'media', form, 'POST', signal, onProgress);
    return result.item;
  } finally {
    bitmap.close();
  }
}

export async function uploadArtworkFiles(
  files: readonly File[],
  upload: (file: File) => Promise<EditorialMedia>,
): Promise<{ uploaded: EditorialMedia[]; failed: Array<{ file: File; message: string }> }> {
  const uploaded: EditorialMedia[] = [];
  const failed: Array<{ file: File; message: string }> = [];
  for (const file of files) {
    try {
      uploaded.push(await upload(file));
    } catch (error) {
      failed.push({
        file,
        message: error instanceof Error ? error.message : 'The image could not be uploaded. Try again.',
      });
    }
  }
  return { uploaded, failed };
}
