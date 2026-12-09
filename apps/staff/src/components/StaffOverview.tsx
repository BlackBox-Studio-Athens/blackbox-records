import { useEffect, useRef, useState } from 'react';
import {
  Check as CheckMark,
  ClipboardCheck,
  Clock,
  RefreshCw,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import type { Check, RecentlyDoneItem } from '../lib/backend/editorial-api';
import { createInternalAnalyticsApi, type StaffStatsReport } from '../lib/backend/internal-analytics-api';
import { onStaffPop, writeStaffLocation } from '../lib/staff-navigation';
import { readStaffQuery, useStaffRead } from '../lib/staff-query';
import { useStaffTodo } from '../lib/staff-todo-query';
import type { ItemCheckRun } from './overview-item-check';
import { Button } from './ui/button';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from './ui/item';
import { Skeleton } from './ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import {
  figureChange,
  formatFigure,
  formatReadTime,
  overviewFigures,
  overviewLocation,
  overviewRanges,
  parseOverviewRange,
  periodSentence,
  shortDate,
  type Figure,
  type OverviewRange,
} from './stats/stats-overview';
import {
  collectionName,
  doneText,
  doneWhen,
  listSentence,
  overviewTodo,
  rowDetail,
  rowHref,
  rowKey,
  rowTitle,
  sourceNames,
  type TodoRow,
} from './overview-todo';

type Panel<T> = { status: 'loading' | 'ready' | 'error'; data: T | null; hasLoaded: boolean };
type StatsSource = 'visits' | 'store' | 'search';
const statsSources: StatsSource[] = ['visits', 'store', 'search'];
const periodNames: Record<OverviewRange, string> = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days' };

/** One Check again or Publish again run on a named publication check, shown in its row. */
type CheckAgain = { kind: 'checking' } | ItemCheckRun;
type Stopped = NonNullable<Extract<ItemCheckRun, { kind: 'said' }>['again']>;
const itemCheck = () => import('./overview-item-check');

/** One independent read: its own loading and error; superseded responses never replace newer ones. */
function usePanel<T>(key: readonly unknown[], read: () => Promise<T>) {
  const [panel, setPanel] = useState<Panel<T>>({ status: 'loading', data: null, hasLoaded: false });
  const request = useRef(0);
  const serialized = JSON.stringify(key);
  const load = async () => {
    const id = ++request.current;
    setPanel((state) => ({ ...state, status: 'loading' }));
    try {
      const data = await readStaffQuery(JSON.parse(serialized) as unknown[], read);
      if (request.current === id) setPanel({ status: 'ready', data, hasLoaded: true });
    } catch {
      if (request.current === id) setPanel((state) => ({ ...state, status: 'error' }));
    }
  };
  useEffect(() => {
    setPanel({ status: 'loading', data: null, hasLoaded: false });
    void load();
    return () => {
      request.current++;
    };
  }, [serialized]);
  return { panel, load };
}

const rowIcons: Record<TodoRow['kind'], LucideIcon> = {
  check: TriangleAlert,
  ship: Truck,
  'needs-review': TriangleAlert,
  waiting: Clock,
  changes: ClipboardCheck,
};
const rowAreas: Record<TodoRow['kind'], string> = {
  check: 'warn',
  ship: 'orders',
  'needs-review': 'orders',
  waiting: 'orders',
  changes: 'link',
};

/** A difference belongs to one stopped update; a later read that names another update shows the row afresh. */
function currentRun(run: CheckAgain | undefined, check: Check): CheckAgain | undefined {
  const operationId = check.kind === 'item' ? check.operationId : undefined;
  return run?.kind === 'said' && run.again && run.again.value.operationId !== operationId ? undefined : run;
}

const checkAgainText = (run: CheckAgain | undefined) => run && (run.kind === 'checking' ? 'Checking…' : run.text);

export default function StaffOverview({ base }: { base: string }) {
  const [range, setRange] = useState<OverviewRange>('7d');
  const [checkRuns, setCheckRuns] = useState<Record<string, CheckAgain>>({});
  const stopChecks = useRef(new Map<string, () => void>());
  useEffect(() => {
    const follow = () => setRange(parseOverviewRange(window.location.search));
    follow();
    const stopFollowing = onStaffPop(follow);
    const watchers = stopChecks.current;
    return () => {
      stopFollowing();
      for (const stop of watchers.values()) stop();
    };
  }, []);

  const todoRead = useStaffTodo(base);
  const todo = overviewTodo(todoRead.lastAvailableData, todoRead.data, !!todoRead.error);
  const recentlyDone = todoRead.lastAvailableData?.recentlyDone;

  const analytics = useRef(createInternalAnalyticsApi({ backendBaseUrl: base })).current;
  const readSource = (source: StatsSource) => () =>
    analytics.readStatsReport({ source, range, compare: 'true' }) as Promise<StaffStatsReport>;
  const stats = {
    visits: usePanel(['overview-stats', base, 'visits', range], readSource('visits')),
    store: usePanel(['overview-stats', base, 'store', range], readSource('store')),
    search: usePanel(['overview-stats', base, 'search', range], readSource('search')),
  };
  useStaffRead(['overview', base, range], () => Promise.all(statsSources.map((source) => stats[source].load())));

  const figures = overviewFigures(
    Object.fromEntries(statsSources.map((source) => [source, stats[source].panel.data])),
    range,
  );
  const failedStats = statsSources.filter((source) => stats[source].panel.status === 'error');
  const retryFigures = () => failedStats.forEach((source) => void stats[source].load());
  const changeRange = (next: OverviewRange) => {
    setRange(next);
    writeStaffLocation(overviewLocation(next), { push: true });
  };

  const rows = todo.rows;
  const checkKeys = rows.flatMap((row) => (row.kind === 'check' ? [rowKey(row)] : [])).join(' ');
  useEffect(() => {
    if (todo.mode === 'loading') return;
    const listed = new Set(checkKeys.split(' '));
    for (const [key, stop] of stopChecks.current)
      if (!listed.has(key)) {
        stop();
        stopChecks.current.delete(key);
      }
    // A result for a row that left the list must not reappear on a later failure.
    setCheckRuns((runs) =>
      Object.keys(runs).every((key) => listed.has(key))
        ? runs
        : Object.fromEntries(Object.entries(runs).filter(([key]) => listed.has(key))),
    );
  }, [checkKeys, todo.mode]);

  const setRun = (key: string, run: CheckAgain) => setCheckRuns((runs) => ({ ...runs, [key]: run }));

  /** Check again, or Publish again when a verify offered it. The work loads on first click. */
  function checkAgain(check: Check, again?: Stopped) {
    const key = rowKey({ kind: 'check', check });
    stopChecks.current.get(key)?.();
    if (!again) setRun(key, { kind: 'checking' });
    void itemCheck().then(
      (module) =>
        module.runItemCheck(
          base,
          check,
          todoRead,
          again,
          (run) => setRun(key, run),
          (stop) => stopChecks.current.set(key, stop),
        ),
      () => setRun(key, { kind: 'said', text: 'Still not confirmed. Check again later.' }),
    );
  }

  const failedSources = todo.failed.map((source) => sourceNames[source]);
  const todoNotes = (
    <>
      {todo.unconfirmed.length > 0 && (
        <p className="overview-note" role="status">
          Count unconfirmed for {listSentence(todo.unconfirmed.map((source) => sourceNames[source]))}.
          {todo.unconfirmed.includes('changes') && (
            <a href="/review/" className="overview-link">
              Open Review changes
            </a>
          )}
        </p>
      )}
      {failedSources.length > 0 && (
        <p className="overview-note" role="alert">
          {listSentence(failedSources).replace(/^./, (first) => first.toUpperCase())} could not be read just now.
          <Button variant="outline" size="sm" onClick={() => void todoRead.refresh()}>
            <RefreshCw aria-hidden="true" />
            Retry
          </Button>
        </p>
      )}
    </>
  );

  if (todo.mode === 'quiet')
    return (
      <div className="staff-page overview overview-quiet">
        <div className="overview-quiet-head">
          <CheckMark aria-hidden="true" className="overview-ok" />
          <div>
            <h1 className="staff-page-title overview-title">Nothing needs you right now.</h1>
            <p className="overview-muted">No orders to ship, no unpublished changes, every publish confirmed.</p>
          </div>
        </div>
        <section aria-labelledby="overview-how" className="overview-how">
          <div className="overview-how-head">
            <div>
              <h2 id="overview-how">How the label is doing</h2>
              <p className="overview-small">{periodSentence(range)}</p>
            </div>
            <div className="overview-period">
              <ToggleGroup
                type="single"
                value={range}
                onValueChange={(value) => value && changeRange(value as OverviewRange)}
                aria-label="Period"
                className="overview-toggle"
              >
                {overviewRanges.map(([key, label]) => (
                  <ToggleGroupItem key={key} value={key}>
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <Button variant="outline" asChild>
                <a href={`/stats/?range=${range}`}>More</a>
              </Button>
            </div>
          </div>
          {failedStats.length === statsSources.length ? (
            <FiguresUnavailable onRetry={retryFigures} />
          ) : (
            <dl className="overview-figures">
              {figures.map((figure) => (
                <div key={figure.key}>
                  <dt>{figure.label}</dt>
                  <dd>
                    <FigureValue figure={figure} panel={stats[figure.source].panel} large />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {failedStats.length > 0 && failedStats.length < statsSources.length && (
            <FiguresUnavailable onRetry={retryFigures} partial />
          )}
          <ReadTimeLine stats={stats} />
        </section>
        {todoNotes}
        <RecentlyDone read={recentlyDone} />
      </div>
    );

  return (
    <div className="staff-page overview">
      <div className="overview-head">
        <h1 className="staff-page-title overview-title">To do</h1>
        {todo.mode !== 'busy' && (
          <span className="overview-muted">{todo.mode === 'loading' ? 'Reading…' : 'Count unconfirmed'}</span>
        )}
      </div>
      {todo.mode === 'loading' ? (
        <div className="overview-todo-list" aria-busy="true" aria-label="Reading to do">
          {[0, 1, 2].map((row) => (
            <div key={row} className="overview-todo-skeleton">
              <Skeleton className="size-5 rounded-sm" />
              <div className="flex grow flex-col gap-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-3 w-14" />
            </div>
          ))}
        </div>
      ) : (
        rows.length > 0 && (
          <ItemGroup className="overview-todo-list" aria-label="To do">
            {rows.map((row) => (
              <TodoItem
                key={rowKey(row)}
                row={row}
                run={row.kind === 'check' ? currentRun(checkRuns[rowKey(row)], row.check) : undefined}
                onCheckAgain={checkAgain}
              />
            ))}
          </ItemGroup>
        )
      )}
      {todoNotes}
      <section aria-labelledby="overview-figures-heading" className="overview-figline">
        <div className="overview-figline-head">
          <h2 id="overview-figures-heading">{periodNames[range]}</h2>
          <a href={`/stats/?range=${range}`} className="overview-link">
            Open Stats
          </a>
        </div>
        {statsSources.every((source) => !stats[source].panel.hasLoaded && stats[source].panel.status === 'loading') ? (
          <Skeleton className="h-5 w-[min(560px,100%)]" aria-label="Reading figures" />
        ) : failedStats.length === statsSources.length ? (
          <FiguresUnavailable onRetry={retryFigures} />
        ) : (
          <>
            <p className="overview-figline-text">
              {figures.map((figure, index) => (
                <span key={figure.key}>
                  {index > 0 && ' · '}
                  {figure.label} <FigureValue figure={figure} panel={stats[figure.source].panel} />
                </span>
              ))}
            </p>
            {failedStats.length > 0 && <FiguresUnavailable onRetry={retryFigures} partial />}
          </>
        )}
      </section>
    </div>
  );
}

function TodoItem({
  row,
  run,
  onCheckAgain,
}: {
  row: TodoRow;
  run: CheckAgain | undefined;
  onCheckAgain: (check: Check, again?: Stopped) => void;
}) {
  const Icon = rowIcons[row.kind];
  const busy = run?.kind === 'checking' || (run?.kind === 'said' && run.busy);
  const again = run?.kind === 'said' ? run.again : undefined;
  return (
    <Item asChild size="sm" className="overview-todo" data-kind={row.kind}>
      <div role="listitem">
        <a className="overview-todo-open" href={rowHref(row)}>
          <ItemMedia className="overview-todo-icon" data-area={rowAreas[row.kind]}>
            <Icon aria-hidden="true" />
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="overview-todo-title">{rowTitle(row)}</ItemTitle>
            <ItemDescription className="overview-todo-detail">{checkAgainText(run) ?? rowDetail(row)}</ItemDescription>
          </ItemContent>
          {/* Only a check names its collection; the other rows say their area in the sentence. */}
          {row.kind === 'check' && <span className="overview-todo-source">{collectionName(row.check.collection)}</span>}
        </a>
        {row.kind === 'check' && (
          <ItemActions>
            <Button
              variant="outline"
              size="sm"
              className="overview-check-again"
              // One button keeps focus while it checks or turns into Publish again; the status line says the result.
              aria-disabled={busy || undefined}
              onClick={() => !busy && onCheckAgain(row.check, again)}
            >
              {!again && <RefreshCw aria-hidden="true" className={busy ? 'staff-spin' : undefined} />}
              {again ? 'Publish again' : 'Check again'}
            </Button>
            <span role="status" className="sr-only">
              {checkAgainText(run)}
            </span>
          </ItemActions>
        )}
      </div>
    </Item>
  );
}

function FigureValue({
  figure,
  panel,
  large = false,
}: {
  figure: Figure;
  panel: Panel<StaffStatsReport>;
  large?: boolean;
}) {
  if (figure.value === null)
    return (
      <span className="overview-muted">
        {!panel.hasLoaded && panel.status === 'loading'
          ? 'reading…'
          : panel.status === 'error' && !panel.data
            ? 'not available'
            : panel.data?.status === 'not_configured'
              ? 'not connected'
              : 'no figures yet'}
      </span>
    );
  const change = figureChange(figure);
  return large ? (
    <>
      <a href={figure.href} className="overview-figure-value">
        {formatFigure(figure)}
      </a>
      <span className="overview-muted">{change?.text ?? 'No comparison'}</span>
    </>
  ) : (
    <>
      <a href={figure.href} className="overview-figure-link">
        <strong>{formatFigure(figure)}</strong> {change?.text ?? ''}
      </a>
    </>
  );
}

function FiguresUnavailable({ onRetry, partial = false }: { onRetry: () => void; partial?: boolean }) {
  return (
    <p className="overview-note" role="status">
      {partial ? 'Some figures could not be read just now.' : 'Figures could not be read just now.'}
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw aria-hidden="true" />
        Retry
      </Button>
    </p>
  );
}

function ReadTimeLine({ stats }: { stats: Record<StatsSource, { panel: Panel<StaffStatsReport> }> }) {
  const readTimes = statsSources
    .map((source) => stats[source].panel.data?.generatedAt)
    .filter((value): value is string => !!value)
    .sort();
  const search = stats.search.panel.data;
  if (!readTimes.length) return null;
  return (
    <p className="overview-small">
      Read {formatReadTime(readTimes.at(-1)!)}. Visits and Store use UTC days.
      {search?.status === 'ok' && search.latestDate ? ` Google data runs to ${shortDate(search.latestDate)}.` : ''}
    </p>
  );
}

function RecentlyDone({
  read,
}: {
  read: { kind: 'ready'; value: RecentlyDoneItem[] } | { kind: 'unavailable' } | undefined;
}) {
  if (read?.kind !== 'ready' || !read.value.length) return null;
  return (
    <section aria-labelledby="overview-recent" className="overview-recent">
      <h2 id="overview-recent">Recently done</h2>
      <ol>
        {read.value.map((item) => (
          <li key={`${item.kind}:${item.finishedAt}`}>
            <span className="overview-ok-dot" aria-hidden="true" />
            <span className="grow">{doneText(item)}</span>
            <span className="overview-small">{doneWhen(item.finishedAt)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
