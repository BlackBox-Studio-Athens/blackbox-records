import { useState } from 'react';
import { freshData, writeFromFresh, type FreshData } from '../../lib/staff-query';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import {
  editorialRequest,
  EditorialApiError,
  type EditorialList,
  type EditorialRecord,
} from '../../lib/backend/editorial-api';
import { canDiscardSavedChanges, changes, key, title } from './review-changes-parts';

type CurrentEditorialDocument = { item: EditorialRecord; _rev: string };
type DiscardCandidate = { document: CurrentEditorialDocument; record: EditorialRecord };
export type DiscardTarget = { key: string; collection: string; recordId: string; title: string };
/** One discard at a time: reading the saved versions, waiting for confirmation, then discarding. */
export type Discard =
  | { kind: 'idle' }
  | { kind: 'preparing'; key: string }
  // The saved versions read just before confirming; Discard writes only from these fresh reads.
  | { kind: 'confirming'; candidates: FreshData<DiscardCandidate[]>; skipped: string[] }
  | { kind: 'discarding'; candidates: FreshData<DiscardCandidate[]> };

/** Why a change keeps its saved version: the true reason, read from its current state. */
function keptReason(record: EditorialRecord | undefined) {
  if (!record) return 'no longer saved';
  if (record.selling) return 'sells in the shop; discard its changes from the item';
  if (record.publicationState === 'pending') return 'is updating the website';
  if (record.publicationState === 'draft') return 'a new entry of this kind moves to trash from its editor';
  return 'has no saved changes to discard';
}

/** Discard saved changes from Review changes: one entry, the ticked ones, or every page. */
export function useSavedChangeDiscard(
  base: string,
  onMessage: (message: string) => void,
  onDiscarded: (keys: ReadonlySet<string>) => void,
) {
  const [discard, setDiscard] = useState<Discard>({ kind: 'idle' });

  async function prepareDiscard(entries: DiscardTarget[] | 'all') {
    if (discard.kind !== 'idle') return;
    setDiscard({
      kind: 'preparing',
      key: entries === 'all' ? 'all' : entries.length === 1 ? entries[0]!.key : 'selected',
    });
    try {
      let chosen: { collection: string; recordId: string; title: string }[] = [];
      if (entries === 'all') {
        let continuation: string | undefined;
        const seen = new Set<string>();
        do {
          const params = new URLSearchParams({ view: 'changes', scope: 'all', limit: '25' });
          if (continuation) params.set('cursor', continuation);
          const page = await editorialRequest<EditorialList<EditorialRecord>>(base, `blackbox/workspace?${params}`);
          chosen.push(
            ...page.items.map((item) => ({ collection: item.collection!, recordId: item.id, title: title(item) })),
          );
          continuation = page.nextCursor;
          if (chosen.length > 100 || seen.size >= 100 || (continuation && seen.has(continuation)))
            throw new Error('Too many changes for one discard. Discard the ticked changes, 20 at a time.');
          if (continuation) seen.add(continuation);
        } while (continuation);
      } else chosen = entries;
      const candidates: DiscardCandidate[] = [];
      const skipped: string[] = [];
      for (const entry of chosen) {
        const [document, workspace] = await Promise.all([
          editorialRequest<CurrentEditorialDocument>(
            base,
            `content/${entry.collection}/${encodeURIComponent(entry.recordId)}`,
          ),
          editorialRequest<EditorialList<EditorialRecord>>(
            base,
            `blackbox/workspace?collection=${encodeURIComponent(entry.collection)}&id=${encodeURIComponent(entry.recordId)}`,
          ),
        ]);
        const current = workspace.items[0];
        if (current && canDiscardSavedChanges(current)) candidates.push({ document, record: current });
        else skipped.push(`${entry.title} (${keptReason(current)})`);
      }
      if (!candidates.length) {
        onMessage(skipped.length ? `Nothing to discard: ${skipped.join(', ')}.` : 'There are no changes to discard.');
        return setDiscard({ kind: 'idle' });
      }
      // Remove unpublished releases before their artists; retain each exact reviewed revision.
      candidates.sort((a, b) => Number(a.record.collection === 'artists') - Number(b.record.collection === 'artists'));
      onMessage('');
      setDiscard({ kind: 'confirming', candidates: freshData(candidates), skipped });
    } catch (error) {
      onMessage(error instanceof Error ? error.message : 'We could not load the latest saved versions. Retry.');
      setDiscard({ kind: 'idle' });
    }
  }

  async function discardSavedChanges() {
    if (discard.kind !== 'confirming') return;
    const { candidates } = discard;
    setDiscard({ kind: 'discarding', candidates });
    const discarded = new Set<string>();
    try {
      await writeFromFresh(candidates, async (fresh) => {
        for (const candidate of fresh) {
          const collection = candidate.record.collection!;
          const existing = Boolean(candidate.record.liveRevisionId);
          await editorialRequest(
            base,
            `content/${collection}/${encodeURIComponent(candidate.record.id)}${existing ? '/discard-draft' : ''}`,
            { _rev: candidate.document._rev, ...(!existing ? { confirm: true } : {}) },
            existing ? 'POST' : 'DELETE',
          );
          discarded.add(key(candidate.record));
        }
      });
    } catch (error) {
      onMessage(
        error instanceof EditorialApiError && error.status === 409
          ? `${discarded.size} changes discarded. The next saved version changed; remaining changes were kept.`
          : `${discarded.size} changes discarded. We could not discard the next entry; remaining changes were kept.`,
      );
    } finally {
      setDiscard({ kind: 'idle' });
      onDiscarded(discarded);
    }
  }

  const dialog = (
    <AlertDialog
      open={discard.kind === 'confirming' || discard.kind === 'discarding'}
      onOpenChange={(open) => {
        if (!open && discard.kind === 'confirming') setDiscard({ kind: 'idle' });
      }}
    >
      <AlertDialogContent className="cms-surface">
        {(discard.kind === 'confirming' || discard.kind === 'discarding') && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard {changes(discard.candidates.value.length)}?</AlertDialogTitle>
              <AlertDialogDescription>
                Published entries return to their live version. New entries move to trash. The public site stays
                unchanged.
              </AlertDialogDescription>
              <ul className="max-h-60 overflow-y-auto text-sm">
                {discard.candidates.value.map(({ record }) => (
                  <li key={key(record)}>
                    {title(record)} · {record.liveRevisionId ? 'Restore live version' : 'Move new draft to trash'}
                  </li>
                ))}
              </ul>
              {discard.kind === 'confirming' && discard.skipped.length > 0 && (
                <p className="text-sm text-muted-foreground">Kept: {discard.skipped.join(', ')}.</p>
              )}
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={discard.kind === 'discarding'}>Keep saved changes</AlertDialogCancel>
              <AlertDialogAction
                disabled={discard.kind === 'discarding'}
                onClick={(event) => {
                  event.preventDefault();
                  void discardSavedChanges();
                }}
              >
                {discard.kind === 'discarding' ? 'Discarding…' : 'Discard changes'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
  return { discard, prepareDiscard, dialog };
}
