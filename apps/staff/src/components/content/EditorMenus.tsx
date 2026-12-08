// Loaded on demand: the publish options and More menu of the editor used by Artists, News, Shows and pages.
import { ChevronDown, History, MoreHorizontal, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../ui/button';
import { ButtonGroup } from '../ui/button-group';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';

export default function EditorMenus({
  publish,
  optionsDisabled,
  canDiscardUnsaved,
  canDiscardSaved,
  discardSavedDisabled,
  trash,
  onReview,
  onHistory,
  onDiscardUnsaved,
  onDiscardSaved,
  onTrash,
}: {
  /** The Publish changes button, which stays eager so the toolbar keeps its size while this loads. */
  publish: ReactNode;
  optionsDisabled: boolean;
  canDiscardUnsaved: boolean;
  canDiscardSaved: boolean;
  discardSavedDisabled: boolean;
  /** Move to trash is offered for News, Shows and Social links; disabled until saved and clean. */
  trash: { disabled: boolean } | null;
  onReview(): void;
  onHistory(): void;
  onDiscardUnsaved(): void;
  onDiscardSaved(): void;
  onTrash(): void;
}) {
  return (
    <>
      <ButtonGroup aria-label="Publish this item">
        {publish}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              className="border-l border-primary-foreground/30"
              aria-label="Publishing options"
              disabled={optionsDisabled}
            >
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="cms-surface" align="end">
            <DropdownMenuItem onSelect={onReview}>Review before publishing</DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="/review/">Review all saved changes</a>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="More draft actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="cms-surface" align="end">
          <DropdownMenuItem onSelect={onHistory}>
            <History />
            Publication history
          </DropdownMenuItem>
          {canDiscardUnsaved && (
            <DropdownMenuItem onSelect={onDiscardUnsaved}>Discard unsaved changes</DropdownMenuItem>
          )}
          {canDiscardSaved && (
            <DropdownMenuItem disabled={discardSavedDisabled} onSelect={onDiscardSaved}>
              Discard saved changes
            </DropdownMenuItem>
          )}
          {trash && (
            <DropdownMenuItem disabled={trash.disabled} onSelect={onTrash}>
              <Trash2 />
              Move to trash
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
