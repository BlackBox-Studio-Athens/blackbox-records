// Closed states of the release and distro record page: section words, save state and the one website state.
import type { ContentPublication } from '../../lib/backend/content-publication-api';
import type { ItemPublicationStatus } from '../stock/ItemPublication';
import { distroCards, releaseCards, type DistroCardId, type ReleaseCardId } from './collection-cards';

export type CardState = 'done' | 'missing' | 'optional' | 'problem';

export type RecordCollection = 'releases' | 'distro';
export type SectionId = ReleaseCardId | DistroCardId;

const sectionsOf = (collection: RecordCollection) => (collection === 'releases' ? releaseCards : distroCards);

/** The section that edits a stored field. A field no section edits has none. */
export function sectionOfField(collection: RecordCollection, field: string): SectionId | null {
  return sectionsOf(collection).find((card) => card.paths.some((path) => path.split('.')[0] === field))?.id ?? null;
}

/** Sections whose saved values differ from the version on the website, in page order. */
export function changedSections(collection: RecordCollection, fields: readonly string[]): SectionId[] {
  const changed = new Set(fields.map((field) => sectionOfField(collection, field)));
  return sectionsOf(collection)
    .map((card) => card.id)
    .filter((id) => changed.has(id));
}

export const sectionTitle = (collection: RecordCollection, id: SectionId) =>
  sectionsOf(collection).find((card) => card.id === id)?.title ?? id;

/** The one word a section row shows, only when it asks for something. */
export type SectionWord = 'changed' | 'attention';
/**
 * A blank section reads as a quiet Needs attention until Publish asks for the missing details. So does every section
 * of a new entry that was never saved, even when a default such as the release stage fills part of it.
 */
export type SectionState = { word: SectionWord; quiet: boolean };

export function sectionState(
  stored: CardState,
  changed: boolean,
  publishPressed: boolean,
  blank = false,
): SectionState | null {
  switch (stored) {
    case 'problem':
      return { word: 'attention', quiet: blank && !publishPressed };
    case 'missing':
      return { word: 'attention', quiet: !publishPressed };
    case 'done':
    case 'optional':
      return changed ? { word: 'changed', quiet: false } : null;
    default:
      return stored satisfies never;
  }
}

/**
 * Save state of the current edits. A blank new entry has nothing to save and shows no save text. Not saved names a
 * short reason; `retry` is false when Retry cannot help until that reason is resolved, and `help` says what to do.
 */
export type SaveState =
  | { kind: 'nothing' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: number }
  | { kind: 'not-saved'; reason: string; help: string; retry: boolean };

/** Everything that decides whether the current edits save. */
export type SaveInput = {
  error: string;
  saving: boolean;
  /** Edits not saved yet; they wait for the 1.5 s autosave. */
  dirty: boolean;
  savedAt: number | null;
  /** Someone else saved the entry; autosave stops until the saved version is loaded. */
  conflict: boolean;
  /** A website update is running; autosave waits for it. */
  updating: boolean;
  /** A typed Bandcamp link waits for its check, or failed it and cannot be saved. */
  bandcamp: false | 'checking' | 'failed';
  uploading: boolean;
};

export function saveState(input: SaveInput): SaveState {
  if (input.conflict)
    return {
      kind: 'not-saved',
      reason: 'someone else changed this entry',
      help: 'Your text is still here. Copy what you need, then choose More, Discard unsaved changes to load the saved version.',
      retry: false,
    };
  if (input.bandcamp === 'failed')
    return { kind: 'not-saved', reason: 'resolve the Bandcamp link in Listening', help: '', retry: false };
  if (input.updating && input.dirty)
    return { kind: 'not-saved', reason: 'waits for the website update to finish', help: '', retry: false };
  if (input.error) return { kind: 'not-saved', reason: 'the last save failed', help: input.error, retry: true };
  if (input.saving || input.dirty || input.bandcamp || input.uploading) return { kind: 'saving' };
  return input.savedAt === null ? { kind: 'nothing' } : { kind: 'saved', at: input.savedAt };
}

/** What stops saved changes reaching the website: a failed update (Retry) or an administrator review. */
export type WebsiteProblem = { kind: 'failed'; at: number | null } | { kind: 'needs-review' };

/** The website state of one entry, from Step 0. The website includes the shop. */
export type WebsiteState =
  | { kind: 'draft'; problem: WebsiteProblem | null }
  /** `changed` is empty when the changed sections cannot be named. */
  | { kind: 'unpublished'; changed: readonly string[]; problem: WebsiteProblem | null }
  | { kind: 'updating'; since: number | null }
  | { kind: 'check-needed'; since: number | null }
  | { kind: 'on-website' }
  /** The entry summary has not been read yet; no state word is shown. */
  | { kind: 'loading' };

/** The retained shop update of a selling item, as far as the website state needs it. */
export type ShopUpdate =
  | { kind: 'none' }
  | { kind: 'running'; since: number | null }
  | { kind: 'failed'; at: number | null }
  | { kind: 'needs-review' }
  | { kind: 'unknown' };

/** The newest website publication that included this entry. */
export type EntryPublication =
  | { kind: 'none' }
  /** The publication list could not be read, so a pending result cannot be confirmed. */
  | { kind: 'unknown' }
  | { kind: 'pending'; requestedAt: number; confirmed: boolean }
  | { kind: 'failed'; at: number }
  | { kind: 'live'; at: number };

export function websiteState(input: {
  /** Undefined until the entry summary is read. */
  publicationState: 'draft' | 'changes' | 'pending' | 'published' | undefined;
  /** The entry summary read failed, so an unknown state needs a check rather than a wait. */
  summaryFailed?: boolean;
  /** Names of what is saved and not on the website, such as section titles and Price. */
  changed: readonly string[];
  shop: ShopUpdate;
  publication: EntryPublication;
}): WebsiteState {
  const { shop, publication } = input;
  if (shop.kind === 'running') return { kind: 'updating', since: shop.since };
  if (shop.kind === 'unknown') return { kind: 'check-needed', since: null };
  if (input.publicationState === 'pending' || publication.kind === 'pending') {
    const since = publication.kind === 'pending' ? publication.requestedAt : null;
    return publication.kind === 'unknown' || (publication.kind === 'pending' && !publication.confirmed)
      ? { kind: 'check-needed', since }
      : { kind: 'updating', since };
  }
  const problem: WebsiteProblem | null =
    shop.kind === 'failed'
      ? { kind: 'failed', at: shop.at }
      : shop.kind === 'needs-review'
        ? { kind: 'needs-review' }
        : publication.kind === 'failed' && input.publicationState !== 'published'
          ? { kind: 'failed', at: publication.at }
          : null;
  switch (input.publicationState) {
    case 'draft':
      return { kind: 'draft', problem };
    case 'changes':
      return { kind: 'unpublished', changed: input.changed, problem };
    case 'published':
      return input.changed.length || problem
        ? { kind: 'unpublished', changed: input.changed, problem }
        : { kind: 'on-website' };
    case undefined:
      return input.summaryFailed ? { kind: 'check-needed', since: null } : { kind: 'loading' };
    default:
      return input.publicationState satisfies never;
  }
}

/** The one action of the Website card. An administrator review of a shop update does not stop publishing saved changes. */
export function websiteAction(state: WebsiteState): 'publish' | 'retry' | 'check-again' | 'none' {
  switch (state.kind) {
    case 'draft':
    case 'unpublished':
      return state.problem?.kind === 'failed' ? 'retry' : 'publish';
    case 'check-needed':
      return 'check-again';
    case 'updating':
    case 'on-website':
    case 'loading':
      return 'none';
    default:
      return state satisfies never;
  }
}

/** The newest website publication that included this entry, and whether its result is still unconfirmed. */
export function entryPublication(
  publications: readonly ContentPublication[],
  recordId: string,
  unconfirmed: boolean,
): { latest: ContentPublication | null; state: EntryPublication } {
  const latest = publications.find((item) => item.entries?.some((entry) => entry.recordId === recordId)) ?? null;
  if (!latest) return { latest, state: { kind: unconfirmed ? 'unknown' : 'none' } };
  switch (latest.status) {
    case 'pending':
      return { latest, state: { kind: 'pending', requestedAt: latest.requestedAt, confirmed: !unconfirmed } };
    case 'failed':
      return { latest, state: { kind: 'failed', at: latest.completedAt ?? latest.requestedAt } };
    case 'live':
      return { latest, state: { kind: 'live', at: latest.completedAt ?? latest.requestedAt } };
    default:
      return latest.status satisfies never;
  }
}

/** The shop update as the website state needs it. */
export function shopUpdate(status: ItemPublicationStatus | null): ShopUpdate {
  if (!status) return { kind: 'none' };
  switch (status.kind) {
    case 'checking':
    case 'not-published':
    case 'live':
      return { kind: 'none' };
    case 'publishing':
      return { kind: 'running', since: null };
    case 'running':
      return { kind: 'running', since: status.startedAt };
    case 'failed':
      return { kind: 'failed', at: status.failedAt };
    case 'needs-review':
      return { kind: 'needs-review' };
    case 'unknown':
      return { kind: 'unknown' };
    default:
      return status satisfies never;
  }
}

/** "Text", "Text and Tracklist", "Text, Tracklist and Price". */
export function nameList(names: readonly string[]) {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
