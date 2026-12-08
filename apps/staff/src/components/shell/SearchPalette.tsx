import { CalendarRange, ClipboardCheck, ExternalLink, History } from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '../ui/command';
import { Kbd } from '../ui/kbd';
import { newChoices } from './new-choices';
import { calendarHref, navigation, reviewChangesHref } from './shell-places';

/** Search or jump to: areas, New choices, Publication history and the website. Loaded when first opened. */
export default function SearchPalette({
  onClose,
  onGo,
  onHistory,
  onWebsite,
}: {
  onClose: () => void;
  onGo: (href: string) => void;
  onHistory: () => void;
  onWebsite: () => void;
}) {
  return (
    <CommandDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Search or jump to"
      description="Go to an area, start something new or open the website."
      className="cms-surface staff-palette"
      showCloseButton={false}
    >
      <CommandInput placeholder="Search or jump to…" wrapperClassName="staff-palette-input" />
      <CommandList className="staff-palette-list">
        <CommandEmpty>Nothing matches. Try an area or a verb.</CommandEmpty>
        <CommandGroup heading="Go to">
          {navigation.flatMap(({ places }) =>
            places.map(({ label, href, icon: Icon, area }) => (
              <CommandItem key={href} value={`go ${label}`} onSelect={() => onGo(href)}>
                <Icon aria-hidden="true" data-area={area} className="staff-area-glyph" />
                {label}
              </CommandItem>
            )),
          )}
          <CommandItem value="go Review changes" onSelect={() => onGo(reviewChangesHref)}>
            <ClipboardCheck aria-hidden="true" />
            Review changes
          </CommandItem>
          <CommandItem value="go Calendar" onSelect={() => onGo(calendarHref)}>
            <CalendarRange aria-hidden="true" />
            Calendar
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Do">
          {newChoices.flatMap(({ choices }) =>
            choices.map(({ label, href, icon: Icon }) => (
              <CommandItem key={href} value={`new ${label}`} onSelect={() => onGo(href)}>
                <Icon aria-hidden="true" />
                New {label.toLowerCase()}
              </CommandItem>
            )),
          )}
          <CommandItem value="do Publication history" onSelect={onHistory}>
            <History aria-hidden="true" />
            Publication history
          </CommandItem>
          <CommandItem value="do View website" onSelect={onWebsite}>
            <ExternalLink aria-hidden="true" />
            View website
          </CommandItem>
        </CommandGroup>
      </CommandList>
      <div className="staff-palette-foot" aria-hidden="true">
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move
        </span>
        <span>
          <Kbd>Enter</Kbd> open
        </span>
        <span>
          <Kbd>Esc</Kbd> close
        </span>
      </div>
    </CommandDialog>
  );
}
