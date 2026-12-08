import { describe, expect, it } from 'vitest';
import {
  changedSections,
  entryPublication,
  nameList,
  saveState,
  sectionOfField,
  sectionState,
  shopUpdate,
  websiteAction,
  websiteState,
} from './record-state';

describe('changed sections', () => {
  it('maps saved fields to their section in page order and ignores fields no section edits', () => {
    expect(sectionOfField('releases', 'bandcamp_embed_url')).toBe('listening');
    expect(sectionOfField('releases', 'not_a_field')).toBeNull();
    expect(changedSections('releases', ['tracklist', 'summary', 'title', 'not_a_field'])).toEqual([
      'basics',
      'text',
      'tracklist',
    ]);
    expect(changedSections('distro', ['summary_rich', 'format'])).toEqual(['basics', 'text']);
  });
});

describe('sectionState', () => {
  it('keeps a blank required section quiet until Publish is pressed', () => {
    expect(sectionState('missing', false, false)).toEqual({ word: 'attention', quiet: true });
    expect(sectionState('missing', true, true)).toEqual({ word: 'attention', quiet: false });
    expect(sectionState('problem', true, false)).toEqual({ word: 'attention', quiet: false });
    // A new entry's seeded default (release stage) does not make Basics loud before Publish.
    expect(sectionState('problem', false, false, true)).toEqual({ word: 'attention', quiet: true });
    expect(sectionState('problem', false, true, true)).toEqual({ word: 'attention', quiet: false });
  });

  it('shows Changed for saved changes not on the website, and no word for a filled or optional section', () => {
    expect(sectionState('done', true, false)).toEqual({ word: 'changed', quiet: false });
    expect(sectionState('done', false, false)).toBeNull();
    expect(sectionState('optional', true, false)).toEqual({ word: 'changed', quiet: false });
    expect(sectionState('optional', false, true)).toBeNull();
  });
});

describe('saveState', () => {
  const base = {
    error: '',
    saving: false,
    dirty: false,
    savedAt: null,
    conflict: false,
    updating: false,
    bandcamp: false,
    uploading: false,
  } as const;

  it('prefers a save error, then a pending save, then the last save time', () => {
    expect(saveState({ ...base, error: 'Offline', saving: true })).toMatchObject({
      kind: 'not-saved',
      help: 'Offline',
      retry: true,
    });
    expect(saveState({ ...base, dirty: true, savedAt: 5 })).toEqual({ kind: 'saving' });
    expect(saveState({ ...base, bandcamp: 'checking' })).toEqual({ kind: 'saving' });
    expect(saveState({ ...base, savedAt: 5 })).toEqual({ kind: 'saved', at: 5 });
    expect(saveState(base)).toEqual({ kind: 'nothing' });
  });

  it('never reads Saving… while autosave is blocked, and names the reason without a useless Retry', () => {
    expect(saveState({ ...base, dirty: true, bandcamp: 'failed' })).toMatchObject({
      kind: 'not-saved',
      reason: 'resolve the Bandcamp link in Listening',
      retry: false,
    });
    expect(saveState({ ...base, dirty: true, updating: true })).toMatchObject({ kind: 'not-saved', retry: false });
    expect(saveState({ ...base, dirty: true, conflict: true, error: 'Someone changed this entry.' })).toMatchObject({
      kind: 'not-saved',
      reason: 'someone else changed this entry',
      retry: false,
    });
    expect(saveState({ ...base, updating: true, savedAt: 5 })).toEqual({ kind: 'saved', at: 5 });
  });
});

describe('websiteState', () => {
  const quiet = { shop: { kind: 'none' }, publication: { kind: 'none' } } as const;

  it('names what is saved and not on the website, and names nothing when the sections are unknown', () => {
    expect(websiteState({ ...quiet, publicationState: 'published', changed: ['Text', 'Price'] })).toEqual({
      kind: 'unpublished',
      changed: ['Text', 'Price'],
      problem: null,
    });
    expect(websiteState({ ...quiet, publicationState: 'changes', changed: [] })).toEqual({
      kind: 'unpublished',
      changed: [],
      problem: null,
    });
    expect(websiteState({ ...quiet, publicationState: 'published', changed: [] })).toEqual({ kind: 'on-website' });
    expect(websiteState({ ...quiet, publicationState: 'draft', changed: ['Text'] })).toEqual({
      kind: 'draft',
      problem: null,
    });
  });

  it('keeps Unpublished changes with the problem when a shop update failed or needs review', () => {
    expect(
      websiteState({ ...quiet, publicationState: 'published', changed: [], shop: { kind: 'failed', at: 9 } }),
    ).toEqual({ kind: 'unpublished', changed: [], problem: { kind: 'failed', at: 9 } });
    expect(
      websiteState({ ...quiet, publicationState: 'changes', changed: ['Price'], shop: { kind: 'needs-review' } }),
    ).toEqual({ kind: 'unpublished', changed: ['Price'], problem: { kind: 'needs-review' } });
  });

  it('reports a running update, and Check needed when the result cannot be read', () => {
    expect(
      websiteState({ ...quiet, publicationState: 'published', changed: [], shop: { kind: 'running', since: 3 } }),
    ).toEqual({ kind: 'updating', since: 3 });
    expect(
      websiteState({
        ...quiet,
        publicationState: 'pending',
        changed: [],
        publication: { kind: 'pending', requestedAt: 4, confirmed: true },
      }),
    ).toEqual({ kind: 'updating', since: 4 });
    expect(
      websiteState({
        ...quiet,
        publicationState: 'changes',
        changed: [],
        publication: { kind: 'pending', requestedAt: 4, confirmed: false },
      }),
    ).toEqual({ kind: 'check-needed', since: 4 });
    expect(
      websiteState({ ...quiet, publicationState: 'pending', changed: [], publication: { kind: 'unknown' } }),
    ).toEqual({ kind: 'check-needed', since: null });
    expect(websiteState({ ...quiet, publicationState: 'published', changed: [], shop: { kind: 'unknown' } })).toEqual({
      kind: 'check-needed',
      since: null,
    });
    expect(websiteState({ ...quiet, publicationState: undefined, changed: [], summaryFailed: true })).toEqual({
      kind: 'check-needed',
      since: null,
    });
    // Before the entry summary read returns, the card shows no state word.
    expect(websiteState({ ...quiet, publicationState: undefined, changed: [] })).toEqual({ kind: 'loading' });
  });

  it('ignores an old failed publication once the entry is on the website', () => {
    expect(
      websiteState({
        ...quiet,
        publicationState: 'published',
        changed: [],
        publication: { kind: 'failed', at: 2 },
      }),
    ).toEqual({ kind: 'on-website' });
  });
});

describe('websiteAction', () => {
  it('keeps Publish while a shop update waits for an administrator review, and Retry after a failure', () => {
    expect(websiteAction({ kind: 'unpublished', changed: ['Text'], problem: { kind: 'needs-review' } })).toBe(
      'publish',
    );
    expect(websiteAction({ kind: 'draft', problem: { kind: 'failed', at: 1 } })).toBe('retry');
    expect(websiteAction({ kind: 'check-needed', since: null })).toBe('check-again');
    expect(websiteAction({ kind: 'loading' })).toBe('none');
  });
});

describe('entryPublication and shopUpdate', () => {
  const publication = (status: 'pending' | 'live' | 'failed', recordId: string) => ({
    id: 'pub-' + recordId,
    status,
    requestedAt: 10,
    completedAt: 20,
    entries: [{ collection: 'releases', recordId, title: 'Barren Point' }],
  });

  it('takes the newest publication that includes the entry, unconfirmed while the list could not be read', () => {
    const list = [publication('live', 'other'), publication('failed', 'r1'), publication('live', 'r1')];
    expect(entryPublication(list, 'r1', false).state).toEqual({ kind: 'failed', at: 20 });
    expect(entryPublication([publication('pending', 'r1')], 'r1', true).state).toEqual({
      kind: 'pending',
      requestedAt: 10,
      confirmed: false,
    });
    expect(entryPublication([], 'r1', true).state).toEqual({ kind: 'unknown' });
  });

  it('maps the shop update; an item never sent to the shop keeps Publish', () => {
    expect(shopUpdate({ kind: 'not-published' })).toEqual({ kind: 'none' });
    expect(shopUpdate({ kind: 'running', startedAt: 7 })).toEqual({ kind: 'running', since: 7 });
    expect(shopUpdate({ kind: 'failed', failedAt: null })).toEqual({ kind: 'failed', at: null });
  });
});

it('joins names as people write them', () => {
  expect(nameList([])).toBe('');
  expect(nameList(['Text'])).toBe('Text');
  expect(nameList(['Text', 'Tracklist', 'Price'])).toBe('Text, Tracklist and Price');
});
