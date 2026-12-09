import type { ReleaseCatalogNumbers } from '@blackbox/content-model';
import type {
  EditorialList,
  EditorialMedia,
  EditorialRecord,
  EntryChanges,
  Read,
  StaffRecordRead,
} from '../../lib/backend/editorial-api';
import type { RecordCollection } from './record-state';

type RecordReads = {
  document: Promise<{ item: EditorialRecord; _rev: string }>;
  summary: Promise<EditorialList<EditorialRecord>>;
  changes: Promise<Read<EntryChanges<RecordCollection>>>;
  commerce: Promise<StaffRecordRead['commerce']>;
  publication: Promise<StaffRecordRead['publicationSummary']>;
};

let opening:
  | {
      key: string;
      base: string;
      at: number;
      opened: boolean;
      taken: Set<string>;
      read: Promise<StaffRecordRead>;
      reads: RecordReads;
    }
  | undefined;
const reuseWithinMs = 10_000;
const takeWithinMs = 5_000;
const keyOf = (base: string, collection: string, id: string) => JSON.stringify([base, collection, id]);

/**
 * The record page's one read: the Worker's combined record read, split into the parts the page uses. A route change
 * may start it before the page's code has loaded; opening the record moments later reuses it.
 */
export function prefetchRecord(base: string, collection: RecordCollection, id: string) {
  // The page may have opened the record first; a route change never reads it twice.
  return recent(base, collection, id) ?? startRecordRead(base, collection, id);
}

const recent = (base: string, collection: string, id: string) =>
  opening?.key === keyOf(base, collection, id) && Date.now() - opening.at < reuseWithinMs ? opening : undefined;

function startRecordRead(base: string, collection: RecordCollection, id: string) {
  const key = keyOf(base, collection, id);
  const read = import('../../lib/backend/editorial-api').then((api) => api.readStaffRecord(base, collection, id));
  // The Worker's record shapes are open objects; the editor reads them as its own record types.
  const reads: RecordReads = {
    document: read.then(({ record, artistTitle }) => ({
      // The header names the artist at first paint.
      item: {
        ...(record.item as EditorialRecord),
        ...(artistTitle.kind === 'ready' ? { artistTitle: artistTitle.value } : {}),
      },
      _rev: record._rev,
    })),
    summary: read.then(({ workspace, priceDraftsUnavailable }) => ({
      items: [workspace as EditorialRecord],
      ...(priceDraftsUnavailable ? { priceDraftsUnavailable } : {}),
    })),
    changes: read.then(({ entryChanges }) => entryChanges as Read<EntryChanges<RecordCollection>>),
    commerce: read.then(({ commerce }) => commerce),
    publication: read.then(({ publicationSummary }) => publicationSummary),
  };
  // Each consumer reports its own failure; an unused part must not surface as an unhandled rejection.
  for (const part of [read, ...Object.values(reads)]) part.catch(() => {});
  opening = { key, base, at: Date.now(), opened: false, taken: new Set(), read, reads };
  return opening;
}

/** Opens a record from its one read; opening it again, such as after a discard, reads again. */
export function openRecord(base: string, collection: RecordCollection, id: string): RecordReads['document'] {
  const prefetched = recent(base, collection, id);
  const started = prefetched && !prefetched.opened ? prefetched : startRecordRead(base, collection, id);
  started.opened = true;
  return started.reads.document;
}

/** Each consumer takes a part of the opening read once; its later reads go to the Worker again. */
export function takeRecordRead<K extends 'summary' | 'changes' | 'commerce' | 'publication'>(
  base: string,
  collection: string,
  id: string,
  read: K,
  consumer: string,
): RecordReads[K] | undefined {
  const name = `${read}:${consumer}`;
  // Only the opening's first readers share it; a later refresh, such as after a discard, reads again.
  if (opening?.key !== keyOf(base, collection, id) || opening.taken.has(name) || Date.now() - opening.at > takeWithinMs)
    return undefined;
  opening.taken.add(name);
  return opening.reads[read];
}

/** What the opening read says about a field: a value, unavailable, or nothing (the field reads on its own). */
export type Opened<T> = { kind: 'ready'; value: T } | { kind: 'unavailable' } | { kind: 'not-read' };

/** A field of the open record takes the opening read's answer once; later reads, after an edit, read again. */
function openedField<T>(base: string, consumer: string, pick: (read: StaffRecordRead) => Opened<T>) {
  if (opening?.base !== base || opening.taken.has(consumer) || Date.now() - opening.at > takeWithinMs) return undefined;
  opening.taken.add(consumer);
  return opening.read.then(pick, (): Opened<T> => ({ kind: 'not-read' }));
}

const reference = (value: unknown) =>
  typeof value === 'string' ? value : ((value as { id?: unknown } | null)?.id ?? undefined);

/** The artist the record names, for the Artist field's label. */
export const openedArtistTitle = (base: string, artistId: string) =>
  openedField<string>(base, `artist:${artistId}`, ({ record, artistTitle }) =>
    reference(record.item.data.artist) === artistId && artistTitle.kind === 'ready' && artistTitle.value !== null
      ? { kind: 'ready', value: artistTitle.value }
      : { kind: 'not-read' },
  );

/** The release catalog numbers, for the Catalog number field of this record. */
export const openedCatalogNumbers = (base: string, recordId: string) =>
  openedField<ReleaseCatalogNumbers>(base, `catalog:${recordId}`, ({ record, catalogNumbers }) =>
    record.item.id !== recordId
      ? { kind: 'not-read' }
      : catalogNumbers.kind === 'unavailable'
        ? { kind: 'unavailable' }
        : catalogNumbers.value
          ? { kind: 'ready', value: catalogNumbers.value as ReleaseCatalogNumbers }
          : { kind: 'not-read' },
  );

/** The record's cover image, for the image field that shows it. */
export const openedCoverMedia = (base: string, mediaId: string) =>
  openedField<EditorialMedia>(base, `media:${mediaId}`, ({ record, coverMedia }) =>
    reference(record.item.data.cover_image) !== mediaId
      ? { kind: 'not-read' }
      : coverMedia.kind === 'unavailable'
        ? { kind: 'unavailable' }
        : coverMedia.value
          ? { kind: 'ready', value: coverMedia.value as EditorialMedia }
          : { kind: 'not-read' },
  );
