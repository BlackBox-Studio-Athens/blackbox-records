// Loaded on demand: the editor's one confirmation at a time.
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
import type { EditorDialog } from './editor-state';
import { changedSections, nameList, sectionTitle, type RecordCollection } from './record-state';

export default function EditorDialogs({
  dialog,
  title,
  saved,
  collection,
  changedFields,
  onClose,
  onDiscardUnsaved,
  onDiscardSaved,
  onTrash,
}: {
  dialog: EditorDialog;
  title: string;
  /** The entry exists; a new entry is cleared rather than reloaded. */
  saved: boolean;
  collection: string;
  /** Saved fields that differ from the website; release and distro name them by section. */
  changedFields: readonly string[];
  onClose(): void;
  onDiscardUnsaved(): void;
  onDiscardSaved(): void;
  onTrash(): void;
}) {
  const record = collection === 'releases' || collection === 'distro' ? (collection as RecordCollection) : null;
  const changed = record ? changedSections(record, changedFields).map((id) => sectionTitle(record, id)) : [];
  const openChange = (open: boolean) => {
    if (!open) onClose();
  };
  switch (dialog.kind) {
    case 'discard-unsaved':
      return (
        <AlertDialog open onOpenChange={openChange}>
          <AlertDialogContent className="cms-surface">
            <AlertDialogHeader>
              <AlertDialogTitle>{saved ? 'Discard unsaved changes?' : 'Discard new content?'}</AlertDialogTitle>
              <AlertDialogDescription>
                {saved
                  ? 'Your unsaved edits will be replaced with the saved version.'
                  : 'Your new content will be cleared and will not be saved.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onDiscardUnsaved}>
                Discard changes
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      );
    case 'discard-saved':
      return (
        <AlertDialog open onOpenChange={openChange}>
          <AlertDialogContent className="cms-surface">
            <AlertDialogHeader>
              <AlertDialogTitle>Discard saved changes to {title}?</AlertDialogTitle>
              <AlertDialogDescription>
                Your saved changes{changed.length ? ` to ${nameList(changed)}` : ''} are lost. The entry goes back to
                what is on the website now. You cannot undo this.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <p className="text-sm text-muted-foreground">The version on the website does not change.</p>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep saved changes</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onDiscardSaved}>
                Discard saved changes
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      );
    case 'trash':
      return (
        <AlertDialog open onOpenChange={openChange}>
          <AlertDialogContent className="cms-surface">
            <AlertDialogHeader>
              <AlertDialogTitle>Move {title} to trash?</AlertDialogTitle>
              <AlertDialogDescription>The public site will not change until publication.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep content</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onTrash}>
                Move to trash
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      );
    case 'none':
    case 'preview':
    case 'price':
      return null;
    default:
      return dialog satisfies never;
  }
}
