import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Separator } from '../ui/separator';
import { newChoices } from './new-choices';

/** Where focus goes when the menu replaces the eager New button: the button itself, or the first choice after a key opened it. */
export type NewMenuEntry = 'none' | 'trigger' | 'first-choice';

/** The New menu. Loaded on first approach, so its menu and positioning code stays out of every page load. */
export default function NewMenu({
  open,
  onOpenChange,
  entry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: NewMenuEntry;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Only the first opening follows the eager button; Radix handles every later one.
  const [pendingEntry, setPendingEntry] = useState(entry);
  useEffect(() => {
    if (pendingEntry === 'trigger') trigger.current?.focus();
  }, [pendingEntry]);

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} className="staff-new">
          <Plus aria-hidden="true" />
          New
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="cms-surface staff-add-menu"
        // Radix focuses the first item only for keys it saw; the key that opened the eager button came before it loaded.
        onFocus={(event) => {
          if (pendingEntry !== 'first-choice' || event.target !== event.currentTarget) return;
          setPendingEntry('none');
          event.currentTarget.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
        }}
      >
        {newChoices.map(({ group, choices }, index) => (
          <div key={group} role="group" aria-label={group}>
            {index > 0 && <Separator className="my-1" />}
            <div className="staff-menu-label" aria-hidden="true">
              {group}
            </div>
            {choices.map(({ label, href, icon: Icon }) => (
              <DropdownMenuItem key={href} asChild onSelect={(event) => event.preventDefault()}>
                <a href={href}>
                  <Icon aria-hidden="true" />
                  {label}
                </a>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
