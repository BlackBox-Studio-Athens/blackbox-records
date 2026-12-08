import { useCallback, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { DraftProblemContext } from '../fields/draft-problems';
import { Check, ChevronDown, Minus, TriangleAlert } from 'lucide-react';
import type { ContentValidation } from '../publication/content-validation';
import { cn } from '../ui/utils';
import { at } from './collection-cards';
import { sectionState, type CardState, type SectionState, type SectionWord } from './record-state';

export type EditorCard = {
  id: string;
  title: string;
  /** Stored field paths this card edits; validation messages under them belong to the card. */
  paths: readonly string[];
  /** One plain-language line describing the stored values. */
  summary: string;
  content: ReactNode;
};

/** The record page shows one word per section row; the stacked cards keep their marks. */
export type RecordSections = {
  /** Sections whose saved values are not on the website yet. */
  changed: ReadonlySet<string>;
  /** Publish was pressed, so blank required sections read as Needs attention in full colour. */
  publishPressed: boolean;
  /** A new entry that was never saved; its sections stay quiet until Publish is pressed. */
  blank: boolean;
  /** Receives the release artist's name, which the release fields resolve, for the title line. */
  onArtist?(name: string): void;
};

const stateText: Record<CardState, string> = {
  done: 'Done',
  missing: 'Required, missing',
  optional: 'Optional',
  problem: 'Needs attention',
};

const wordText: Record<SectionWord, string> = {
  changed: 'Changed',
  attention: 'Needs attention',
};

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);

/**
 * A card with validation messages is a problem once anything in it is filled, and required-and-missing while
 * it is still empty. Without messages it is done when filled and optional when empty.
 */
export function cardState(
  paths: readonly string[],
  data: Record<string, unknown>,
  validation: Pick<ContentValidation, 'byPath'>,
): CardState {
  const filled = paths.some((path) => !isEmpty(at(data, path)));
  const failing = Object.keys(validation.byPath).some((key) =>
    paths.some((path) => key === path || key.startsWith(`${path}.`)),
  );
  if (failing) return filled ? 'problem' : 'missing';
  return filled ? 'done' : 'optional';
}

function StateMark({ state }: { state: CardState }) {
  const base = 'inline-flex size-5 shrink-0 items-center justify-center rounded-full';
  if (state === 'done')
    return (
      <span aria-hidden="true" className={cn(base, 'bg-[oklch(0.3_0.06_150)] text-[oklch(0.88_0.1_150)]')}>
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  if (state === 'missing')
    return <span aria-hidden="true" className={cn(base, 'border-[1.5px] border-dashed border-input')} />;
  if (state === 'optional')
    return (
      <span aria-hidden="true" className={cn(base, 'bg-secondary text-muted-foreground')}>
        <Minus className="size-3" />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cn(base, 'bg-[oklch(0.32_0.08_25)] text-xs font-bold text-[oklch(0.88_0.08_25)]')}
    >
      !
    </span>
  );
}

/**
 * An editor as an ordered stack of task cards. Each card is a native `<details>` in one exclusive group,
 * so at most one is open, Enter and Space toggle it, and the shared focus-first-invalid step can open it.
 * Every card body stays mounted; cards hold no draft values, only the messages fields report about them.
 * With `record`, the cards render as the record page's section rows.
 */
export default function EditorCards({
  name,
  cards,
  data,
  validation,
  record,
}: {
  /** Groups the cards so opening one closes the other. */
  name: string;
  cards: readonly EditorCard[];
  data: Record<string, unknown>;
  validation: Pick<ContentValidation, 'byPath'>;
  record?: RecordSections | undefined;
}) {
  if (record)
    return (
      <div className="rec-sections col-span-full" data-editor-cards={name}>
        {cards.map((card) => (
          <Card
            key={card.id}
            name={name}
            card={card}
            stored={cardState(card.paths, data, validation)}
            record={record}
          />
        ))}
      </div>
    );
  return (
    <div className="col-span-full grid min-w-0 gap-2.5" data-editor-cards={name}>
      {cards.map((card) => (
        <Card key={card.id} name={name} card={card} stored={cardState(card.paths, data, validation)} />
      ))}
    </div>
  );
}

function closeOnEscape(event: KeyboardEvent<HTMLDetailsElement>) {
  if (event.key !== 'Escape' || !event.currentTarget.open) return;
  event.preventDefault();
  event.currentTarget.open = false;
  event.currentTarget.querySelector('summary')?.focus();
}

// Opening a section brings its row to the top of the view, so its fields start on screen. A field focused inside it
// (Publish opens the first invalid section) has already been scrolled into view and stays there.
function scrollOpened(event: SyntheticEvent<HTMLDetailsElement>) {
  const section = event.currentTarget;
  const focused = document.activeElement;
  if (!section.open || (focused && section.contains(focused) && focused.tagName !== 'SUMMARY')) return;
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  requestAnimationFrame(() => section.scrollIntoView({ block: 'start', behavior }));
}

/** One record section row: name, summary, one state word, and the fields below it when open. */
export function RecordSection({
  name,
  id,
  title,
  summary,
  state,
  stored,
  children,
}: {
  name: string;
  id: string;
  title: string;
  summary: string;
  state?: SectionState | null;
  stored?: CardState;
  children: ReactNode;
}) {
  return (
    <details
      name={name}
      data-editor-card={id}
      data-state={stored}
      className="rec-section"
      onKeyDown={closeOnEscape}
      onToggle={scrollOpened}
    >
      <summary className="rec-row [&::-webkit-details-marker]:hidden">
        <span className="rec-row-name">{title}</span>
        {state && <span className="sr-only">, {wordText[state.word]}, </span>}
        <span className="rec-row-summary">{summary}</span>
        <span
          className="rec-row-state"
          aria-hidden="true"
          data-state={state?.word}
          data-quiet={state?.quiet || undefined}
        >
          {state?.word === 'attention' && !state.quiet && <TriangleAlert />}
          {state && wordText[state.word]}
        </span>
        <ChevronDown aria-hidden="true" className="rec-row-chevron" />
      </summary>
      <div className="rec-body grid min-w-0 gap-6 @2xl:grid-cols-2">{children}</div>
    </details>
  );
}

/** One card. Typed text a field cannot store yet turns the card into a problem with that field's message. */
function Card({
  name,
  card,
  stored,
  record,
}: {
  name: string;
  card: EditorCard;
  stored: CardState;
  record?: RecordSections;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const report = useCallback(
    (key: string, message: string) =>
      setDrafts((current) => {
        if ((current[key] ?? '') === message) return current;
        const next = { ...current };
        if (message) next[key] = message;
        else delete next[key];
        return next;
      }),
    [],
  );
  const draftMessage = Object.values(drafts)[0];
  const state: CardState = draftMessage ? 'problem' : stored;
  const summary = draftMessage ?? card.summary;
  const content = <DraftProblemContext.Provider value={report}>{card.content}</DraftProblemContext.Provider>;
  if (record)
    return (
      <RecordSection
        name={name}
        id={card.id}
        title={card.title}
        summary={summary}
        stored={state}
        state={sectionState(state, record.changed.has(card.id), record.publishPressed, record.blank)}
      >
        {content}
      </RecordSection>
    );
  return (
    <details
      name={name}
      data-editor-card={card.id}
      data-state={state}
      className={cn(
        'group min-w-0 rounded-lg border border-border bg-card open:border-primary',
        state === 'problem' && 'open:border-destructive',
      )}
      onKeyDown={closeOnEscape}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-lg px-3.5 py-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <StateMark state={state} />
        <span className="shrink-0 font-semibold">{card.title}</span>
        <span className="sr-only">, {stateText[state]}, </span>
        <span
          className={cn(
            'ml-auto min-w-0 truncate text-right text-sm text-muted-foreground',
            state === 'missing' && 'text-[var(--warning,oklch(0.84_0.13_85))]',
            state === 'problem' && 'text-destructive',
          )}
        >
          {summary}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="grid min-w-0 gap-6 border-t border-border px-3.5 pt-4 pb-5 @2xl:grid-cols-2">{content}</div>
    </details>
  );
}
