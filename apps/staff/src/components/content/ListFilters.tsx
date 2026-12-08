// The phone Filters sheet: the Distro & merch selects and Sort. Loaded when a member opens it.
import { X } from 'lucide-react';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';
import { CatalogSelects, SortSelect, type ListCriteria } from './list-controls';
import type { ListConfig } from './list-model';

export default function ListFilters({
  config,
  criteria,
  onCriteria,
  onReset,
  onClose,
}: {
  config: ListConfig;
  criteria: ListCriteria;
  onCriteria(patch: Partial<ListCriteria>): void;
  /** Present only while a filter or sort is set. */
  onReset?: () => void;
  onClose(): void;
}) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="bottom" className="lst-sheet">
        <SheetHeader className="lst-sheet-head">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription className="sr-only">Filters and sort for {config.name}</SheetDescription>
        </SheetHeader>
        <div className="lst-sheet-body">
          {config.catalogFilters && (
            <div className="lst-tool-group">
              <CatalogSelects criteria={criteria} onCriteria={onCriteria} />
            </div>
          )}
          {config.sorted && <SortSelect value={criteria.sort} onChange={(sort) => onCriteria({ sort })} />}
        </div>
        <div className="lst-sheet-foot">
          {onReset && (
            <Button variant="ghost" className="flex-1" onClick={onReset}>
              <X aria-hidden="true" />
              Reset filters
            </Button>
          )}
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Done
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
