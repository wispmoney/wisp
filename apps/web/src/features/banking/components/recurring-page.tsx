import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import {format} from 'date-fns';
import {
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Clock,
  List,
  Repeat,
} from 'lucide-react';
import type React from 'react';
import {useEffect, useRef, useState} from 'react';

import {MoneyBag} from '@/components/icons/money-bag';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Card} from '@/components/ui/card';
import {Progress} from '@/components/ui/progress';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Skeleton} from '@/components/ui/skeleton';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney, toCents} from '@/features/dashboard/utils/money';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHasRail} from '@/hooks/use-has-rail';
import {cn} from '@/utils/cn';
import {savedDataStatus} from '@/utils/query-status';

import {useGetRecurringSeries} from '../api/use-get-recurring-series';
import type {RecurringSearch} from '../types/recurring-search';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {
  formatAmount,
  formatEstimate,
  formatMonthlyEquivalent,
  formatPriceChange,
  isCounted,
} from '../utils/recurring-format';
import {
  type CalendarItem,
  MONTH_KIND_LABELS,
  type MonthEntry,
  type MonthGroup,
  calendarItems,
  laterSeries,
  monthGroups,
  seriesFlags,
} from '../utils/recurring-month';
import {BankTransactionDetailsPanel} from './bank-transaction-details-panel';
import {RecurringCalendar} from './recurring-calendar';
import {RecurringSeriesDetail} from './recurring-series-detail';
import {RecurringSeriesRow} from './recurring-series-row';

type Open = (key: string) => void;

const day = (date: string) => format(parseCalendarDate(date), 'd MMM');

export function RecurringPage({
  asOf,
  search,
  onChange,
}: {
  asOf: string;
  search: RecurringSearch;
  onChange: (next: Partial<RecurringSearch>) => void;
}) {
  const query = useGetRecurringSeries(asOf);
  const {isPending, isError} = savedDataStatus(query);
  const lists = query.data;
  const hasRail = useHasRail();
  const all = lists ? [...lists.expenses.series, ...lists.income.series] : [];
  const [shown, setShown] = useState<{
    panel: string;
    series: RecurringSeries;
    /** Keys listed when it was shown: the series it became is one that was not. */
    known: Set<string>;
  } | null>(null);
  const opened = all.find(({key}) => key === search.series);
  // Linking or unlinking gives the series a new key; the panel stays open on the series it became.
  const relinked =
    search.series && !opened && shown
      ? (all.find(({key}) => key === shown.series.key) ??
        relinkedSeries(shown.series, all, shown.known))
      : null;
  const selected = opened ?? relinked ?? undefined;
  if (selected && selected !== shown?.series) {
    setShown({
      panel: relinked && shown ? shown.panel : selected.key,
      series: selected,
      known: new Set(all.map(({key}) => key)),
    });
  }
  // A list restored from storage or kept from before a change may not hold the series yet.
  const settled = !!lists && query.isFetchedAfterMount && query.fetchStatus === 'idle';
  useEffect(() => {
    if (settled && search.series && search.series !== selected?.key)
      onChange(selected ? {series: selected.key} : {series: undefined, payment: undefined});
  }, [settled, selected, search.series, onChange]);

  const accepted = useFiguresCurrencyAccepted();
  // Lists read mid-conversion or in another currency wait for their refetch; empty ones have nothing to label.
  const waiting =
    !!lists &&
    [lists.expenses, lists.income].some(
      (list) => list.series.length > 0 && !accepted(list.baseCurrency),
    );
  if (isPending || waiting) return <RecurringSkeleton />;
  if (isError || !lists) {
    return (
      <LoadErrorState
        title="Couldn't load recurring payments"
        error={query.error}
        onRetry={() => query.refetch()}
      />
    );
  }
  if (all.length === 0) {
    return (
      <StateMessage
        icon={Repeat}
        title='No recurring payments found yet'
        description='Payments to the same place on a regular rhythm show up here. Most patterns need at least three payments. A yearly payment of the same amount counts after two, unless both are everyday shopping, it goes to a person, or you pay that payee often in between.'
      />
    );
  }

  const open: Open = (key) => onChange({series: key, payment: undefined});
  const close = () => onChange({series: undefined, payment: undefined});
  const selectedKey = selected?.key ?? null;
  const baseCurrency = lists.expenses.baseCurrency;
  const later = laterSeries(lists);
  const ended = all.filter((series) => !series.hidden && series.status === 'ENDED');
  const hidden = all.filter((series) => series.hidden);
  const details = (pinClose: boolean) =>
    selected && (
      <SeriesPanel
        // A new series starts with its own payments and chart, not the last one's.
        key={shown?.panel ?? selected.key}
        series={selected}
        baseCurrency={baseCurrency}
        asOf={asOf}
        onClose={close}
        pinClose={pinClose}
        paymentId={search.payment ?? null}
        onPayment={(payment) => onChange({payment: payment ?? undefined})}
      />
    );

  return (
    <>
      <div className='grid min-w-0 grid-cols-1 gap-3'>
        <MonthFigures lists={lists} />
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h2 className='text-section-title'>
            {format(parseCalendarDate(`${lists.expenses.thisMonth.month}-01`), 'MMMM')}
          </h2>
          <ToggleGroup
            type='single'
            variant='segment'
            size='segment'
            value={search.view ?? 'list'}
            onValueChange={(next) => {
              if (next) onChange({view: next === 'calendar' ? 'calendar' : undefined});
            }}
            aria-label='Show this month as'
          >
            {(
              [
                ['list', 'List', List],
                ['calendar', 'Calendar', CalendarDays],
              ] as const
            ).map(([value, label, Icon]) => (
              <ToggleGroupItem key={value} value={value}>
                <Icon aria-hidden />
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <ThisMonth
          lists={lists}
          asOf={asOf}
          calendar={search.view === 'calendar'}
          selectedKey={selectedKey}
          onOpen={open}
        />
        {later.length > 0 && (
          <section aria-label='Later'>
            <Card className='overflow-hidden'>
              <h2 className='px-4 pt-3 pb-1 text-card-title'>Later</h2>
              <SeriesList
                series={later}
                baseCurrency={baseCurrency}
                asOf={asOf}
                selectedKey={selectedKey}
                onOpen={open}
              />
            </Card>
          </section>
        )}
        {(
          [
            ['Ended', ended],
            ['Hidden', hidden],
          ] as const
        ).map(
          ([title, series]) =>
            series.length > 0 && (
              <Folded
                key={title}
                title={title}
                series={series}
                baseCurrency={baseCurrency}
                asOf={asOf}
                selectedKey={selectedKey}
                onOpen={open}
              />
            ),
        )}
      </div>
      {hasRail && selected && <DetailsRail onClose={close}>{details(true)}</DetailsRail>}
      {!hasRail && (
        <ResponsiveDialog
          open={!!selected}
          onOpenChange={(next) => {
            if (!next) close();
          }}
        >
          <ResponsiveDialogContent
            dismiss='own'
            ownScroll
            aria-label='Recurring payment'
            className='flex h-[min(90dvh,--spacing(224))] max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-h-[90vh] sm:max-w-xl'
          >
            <ResponsiveDialogTitle className='sr-only'>
              {selected?.name ?? 'Recurring payment'}
            </ResponsiveDialogTitle>
            {details(false)}
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      )}
    </>
  );
}

/**
 * An amount in the base currency where the API gave one, otherwise the series' own. A varying amount still due is an
 * estimate: "about €63".
 */
function entryAmount(
  series: RecurringSeries,
  cents: number | null,
  estimate: boolean,
  baseCurrency: string | null,
) {
  if (cents === null) return formatAmount(series);
  return estimate && series.amountKind === 'VARIABLE'
    ? formatEstimate(cents / 100, baseCurrency)
    : formatMoney(cents / 100, baseCurrency);
}

const GROUPS = {
  late: {title: 'Late', icon: Clock, single: 'expected', counted: 'late', since: 'since'},
  coming: {
    title: 'Coming up',
    icon: CalendarClock,
    single: 'next',
    counted: 'to come',
    since: 'next',
  },
  paid: {title: 'Paid', icon: CircleCheck, single: 'paid', counted: 'paid', since: 'last'},
} as const;

const HEADINGS = {...GROUPS, income: {title: 'Income', icon: MoneyBag}} as const;

function ThisMonth({
  lists,
  asOf,
  calendar,
  selectedKey,
  onOpen,
}: {
  lists: RecurringSeriesLists;
  asOf: string;
  calendar: boolean;
  selectedKey: string | null;
  onOpen: Open;
}) {
  const baseCurrency = lists.expenses.baseCurrency;
  const groups = monthGroups(lists).filter(({entries}) => entries.length > 0);
  const monthView = () => {
    if (calendar)
      return (
        <RecurringCalendar
          asOf={asOf}
          items={calendarItems(lists)}
          formatItemAmount={({series, cents, kind}: CalendarItem) =>
            entryAmount(series, cents, kind !== 'paid', baseCurrency)
          }
          rowFor={(item) => (
            <RecurringSeriesRow
              series={item.series}
              detail={`${RECURRING_CADENCE_LABELS[item.series.cadence]} · ${MONTH_KIND_LABELS[item.kind]} ${day(item.date)}`}
              amount={entryAmount(item.series, item.cents, item.kind !== 'paid', baseCurrency)}
              flags={[]}
              selected={item.series.key === selectedKey}
              onOpen={onOpen}
            />
          )}
          selectedKey={selectedKey}
          onOpen={onOpen}
        />
      );
    if (groups.length === 0)
      return (
        <p className='text-body-small text-muted-foreground'>
          Nothing recurring is due in {format(parseCalendarDate(asOf), 'MMMM')}.
        </p>
      );
    return groups.map((group) => (
      <MonthGroupCard
        key={group.id}
        group={group}
        baseCurrency={baseCurrency}
        selectedKey={selectedKey}
        onOpen={onOpen}
      />
    ));
  };
  return monthView();
}

function MonthFigures({lists}: {lists: RecurringSeriesLists}) {
  const {expenses, income} = lists;
  const currency = expenses.baseCurrency;
  const monthName = format(parseCalendarDate(`${expenses.thisMonth.month}-01`), 'MMMM');
  const money = (cents: number) => formatMoney(cents / 100, currency);
  const lateCents = (list: RecurringSeriesLists['expenses']) =>
    list.series
      .flatMap(({thisMonth}) => thisMonth?.due ?? [])
      .reduce((sum, due) => sum + (due.late && due.amount !== null ? toCents(due.amount) : 0), 0);
  // A late payment without a base-currency amount is counted, not summed.
  const lateUnconverted = (list: RecurringSeriesLists['expenses']) =>
    list.series.reduce(
      (count, {thisMonth}) =>
        count + (thisMonth?.due.filter((due) => due.late && due.amount === null).length ?? 0),
      0,
    );
  // A payment still due without a base-currency amount adds nothing to the totals, yet the month is not done.
  const dueCount = (list: RecurringSeriesLists['expenses']) =>
    list.series.reduce((count, {thisMonth}) => count + (thisMonth?.due.length ?? 0), 0);
  const paidCount = (list: RecurringSeriesLists['expenses']) =>
    list.series.reduce((count, {thisMonth}) => count + (thisMonth?.paid.length ?? 0), 0);
  const rows = [
    {
      id: 'bills',
      label: `Bills in ${monthName}`,
      paid: toCents(expenses.thisMonth.paid),
      remaining: toCents(expenses.thisMonth.remaining),
      late: lateCents(expenses),
      lateUnconverted: lateUnconverted(expenses),
      due: dueCount(expenses),
      arrived: paidCount(expenses),
      shorthand: false,
      sign: '',
      done: 'paid',
      toCome: 'to pay',
      allDone: 'All paid',
      tone: 'text-foreground',
      figure: 'text-foreground',
      lateFigure: 'text-warning',
      bar: 'chart',
    },
    {
      id: 'income',
      label: `Income in ${monthName}`,
      paid: toCents(income.thisMonth.paid),
      remaining: toCents(income.thisMonth.remaining),
      late: lateCents(income),
      lateUnconverted: lateUnconverted(income),
      due: dueCount(income),
      arrived: paidCount(income),
      shorthand: true,
      sign: '+',
      done: 'received',
      toCome: 'to come',
      allDone: 'All received',
      tone: 'text-success',
      figure: 'text-success',
      lateFigure: 'text-success',
      bar: 'success',
    },
  ] as const;
  const shownRows = rows.filter(
    ({paid, remaining, due, arrived}) => paid + remaining > 0 || due + arrived > 0,
  );
  const usual = toCents(expenses.monthlyTotal) > 0;
  const usualIncome = toCents(income.monthlyTotal) > 0;
  const unconverted = expenses.unconvertedCount + income.unconvertedCount;
  if (shownRows.length === 0 && !usual && !usualIncome && unconverted === 0) return null;

  return (
    <Card className='grid grid-cols-1 gap-4 p-4' data-testid='recurring-summary'>
      {shownRows.map((row) => {
        const total = row.paid + row.remaining;
        const late =
          row.late > 0 ? (
            <>
              <Figure className={row.lateFigure}>
                {row.sign}
                {money(row.late)}
              </Figure>{' '}
              <span className='text-warning'>
                {row.lateUnconverted > 0 && `and ${row.lateUnconverted} more `}late
              </span>
            </>
          ) : (
            row.lateUnconverted > 0 && (
              <span className='text-warning'>{row.lateUnconverted} late</span>
            )
          );
        return (
          <section key={row.id} aria-label={row.label} className='grid grid-cols-1 gap-2'>
            <h2 className='text-body-small text-muted-foreground'>{row.label}</h2>
            {row.shorthand && row.arrived === 0 ? (
              <>
                <p className='text-body-small text-muted-foreground'>
                  {total > 0 ? (
                    <>
                      <Figure
                        className={cn('text-xl font-semibold tracking-tight sm:text-2xl', row.tone)}
                      >
                        {row.sign}
                        {money(total)}
                      </Figure>{' '}
                      {row.toCome}
                    </>
                  ) : (
                    `${row.due} still ${row.toCome}`
                  )}
                </p>
                {late && <p className='text-body-small'>{late}</p>}
              </>
            ) : (
              <>
                <p className='text-body-small text-muted-foreground'>
                  <Figure
                    className={cn('text-xl font-semibold tracking-tight sm:text-2xl', row.tone)}
                  >
                    {row.sign}
                    {money(row.paid)}
                  </Figure>{' '}
                  {row.done} of{' '}
                  <Figure className={row.figure}>
                    {row.sign}
                    {money(total)}
                  </Figure>
                </p>
                {total > 0 && (
                  <Progress
                    value={row.paid}
                    max={total}
                    aria-label={`${Math.round((row.paid / total) * 100)}% ${row.done}`}
                    size='sm'
                    tone={row.bar}
                  />
                )}
                <p className='text-body-small text-muted-foreground'>
                  {row.due === 0 && row.allDone}
                  {row.due > 0 && row.remaining === 0 && (
                    <>
                      {row.due} still {row.toCome}
                      {late && <> · {late}</>}
                    </>
                  )}
                  {row.remaining > 0 && (
                    <>
                      <Figure className={row.figure}>
                        {row.sign}
                        {money(row.remaining)}
                      </Figure>{' '}
                      {row.toCome}
                      {late && <> · {late}</>}
                    </>
                  )}
                </p>
              </>
            )}
          </section>
        );
      })}
      {/* A varying bill counts at what it cost this month, so the total is an estimate. */}
      {(usual || usualIncome) && (
        <div className='grid gap-0.5 border-t pt-3 text-body-small text-muted-foreground'>
          {usual && (
            <p>
              About <Figure>{formatWholeMoney(expenses.monthlyTotal, currency)}</Figure> a month in
              bills ·{' '}
              <Figure>{formatWholeMoney(Number(expenses.monthlyTotal) * 12, currency)}</Figure> a
              year
            </p>
          )}
          {usualIncome && (
            <p>
              About{' '}
              <Figure className='text-success'>
                +{formatWholeMoney(income.monthlyTotal, currency)}
              </Figure>{' '}
              a month in income
            </p>
          )}
        </div>
      )}
      {unconverted > 0 && (
        <p className='text-body-small text-muted-foreground'>
          {unconverted} more {unconverted === 1 ? 'is' : 'are'} left out of the figures until their
          payments are converted.
        </p>
      )}
    </Card>
  );
}

/** An amount inside a sentence: the sentence may wrap, the amount stays whole. */
function Figure({children, className}: {children: React.ReactNode; className?: string}) {
  return <span className={cn('numeric whitespace-nowrap', className)}>{children}</span>;
}

function entryDetail({series, date, count, kind, paidCount}: MonthEntry, id: MonthGroup['id']) {
  const rhythm = RECURRING_CADENCE_LABELS[series.cadence];
  if (id === 'income') {
    if (kind === 'paid')
      return `${rhythm} · ${count === 1 ? 'received' : `${count} received, last`} ${day(date)}`;
    const state = kind === 'late' ? 'late since' : 'next';
    return `${rhythm} · ${paidCount > 0 ? `${paidCount} received, ` : ''}${state} ${day(date)}`;
  }
  const {single, counted, since} = GROUPS[id];
  if (count === 1) return `${rhythm} · ${single} ${day(date)}`;
  return `${rhythm} · ${count} ${counted}, ${since} ${day(date)}`;
}

function MonthGroupCard({
  group,
  baseCurrency,
  selectedKey,
  onOpen,
}: {
  group: MonthGroup;
  baseCurrency: string | null;
  selectedKey: string | null;
  onOpen: Open;
}) {
  const {title, icon: Icon} = HEADINGS[group.id];
  return (
    <section aria-label={title}>
      <Card className='overflow-hidden'>
        <h2
          className={cn(
            'flex items-center justify-between gap-3 px-4 pt-3 pb-1 text-card-title',
            group.id === 'late' && 'text-warning',
          )}
        >
          <span className='inline-flex items-center gap-2'>
            <Icon aria-hidden className='size-4' />
            {title}
          </span>
          <span
            className={cn(
              'numeric font-medium',
              group.id === 'income' ? 'text-success' : 'text-muted-foreground',
            )}
          >
            {group.id === 'income' && '+'}
            {formatMoney(group.cents / 100, baseCurrency)}
          </span>
        </h2>
        <ul className='divide-y divide-border/60'>
          {group.entries.map((entry) => (
            <li key={entry.series.key} data-testid={`recurring-series-${entry.series.key}`}>
              <RecurringSeriesRow
                series={entry.series}
                detail={entryDetail(entry, group.id)}
                amount={entryAmount(entry.series, entry.cents, entry.kind !== 'paid', baseCurrency)}
                hint={
                  entry.series.currency !== baseCurrency &&
                  entry.cents !== null &&
                  !entry.series.priceChange &&
                  !entry.series.amountRange
                    ? formatAmount(entry.series)
                    : seriesHint(entry.series, baseCurrency)
                }
                flags={seriesFlags(entry.series).filter(
                  (flag) => flag === 'pricier' || (group.id === 'income' && flag === 'late'),
                )}
                selected={entry.series.key === selectedKey}
                onOpen={onOpen}
              />
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function SeriesList({
  series,
  baseCurrency,
  asOf,
  selectedKey,
  muted = false,
  onOpen,
}: {
  series: RecurringSeries[];
  baseCurrency: string | null;
  asOf: string;
  selectedKey: string | null;
  muted?: boolean;
  onOpen: Open;
}) {
  return (
    <ul className='divide-y divide-border/60'>
      {series.map((entry) => (
        <li key={entry.key} data-testid={`recurring-series-${entry.key}`}>
          <ListRow
            series={entry}
            baseCurrency={baseCurrency}
            asOf={asOf}
            selected={entry.key === selectedKey}
            muted={muted}
            onOpen={onOpen}
          />
        </li>
      ))}
    </ul>
  );
}

function Folded({
  title,
  series,
  ...list
}: {
  title: string;
  series: RecurringSeries[];
  baseCurrency: string | null;
  asOf: string;
  selectedKey: string | null;
  onOpen: Open;
}) {
  return (
    <section aria-label={title}>
      <Card className='overflow-hidden'>
        <details className='group'>
          <summary className='flex min-h-13 cursor-pointer list-none items-center gap-2 px-4 py-3 text-body-small text-primary select-none hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden'>
            <ChevronRight
              aria-hidden
              className='size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none'
            />
            {title} ({series.length})
          </summary>
          <div className='border-t'>
            <SeriesList series={series} muted {...list} />
          </div>
        </details>
      </Card>
    </section>
  );
}

function ListRow({
  series,
  baseCurrency,
  asOf,
  selected,
  muted,
  onOpen,
}: {
  series: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  selected: boolean;
  muted: boolean;
  onOpen: Open;
}) {
  const rhythm = RECURRING_CADENCE_LABELS[series.cadence];
  const when = !isCounted(series)
    ? `last paid ${day(series.lastDate)}`
    : `${series.nextExpectedDate < asOf ? 'expected' : 'next'} ${format(
        parseCalendarDate(series.nextExpectedDate),
        series.nextExpectedDate.slice(0, 4) === asOf.slice(0, 4) ? 'd MMM' : 'd MMM yyyy',
      )}`;
  const hint = seriesHint(series, baseCurrency);
  return (
    <RecurringSeriesRow
      series={series}
      detail={`${rhythm} · ${when}`}
      amount={formatAmount(series)}
      hint={hint}
      flags={seriesFlags(series).filter((flag) => flag !== 'ended')}
      selected={selected}
      muted={muted}
      onOpen={onOpen}
    />
  );
}

function seriesHint(series: RecurringSeries, baseCurrency: string | null) {
  if (series.priceChange) return formatPriceChange(series.priceChange, series.currency);
  if (series.amountRange)
    return `${formatMoney(series.amountRange.low, series.currency)}–${formatMoney(series.amountRange.high, series.currency)}`;
  return formatMonthlyEquivalent(series, baseCurrency);
}

/**
 * The open series beside the page, from the top of the window to the bottom, as on Transactions. Escape closes it
 * unless something inside handled it first.
 */
function DetailsRail({onClose, children}: {onClose: () => void; children: React.ReactNode}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <aside
      aria-label='Recurring payment'
      // Toasts move clear of it (index.css).
      data-side-sheet=''
      data-state='open'
      className='fixed inset-y-0 right-0 z-40 flex w-80 animate-in flex-col border-l bg-card duration-200 slide-in-from-right motion-reduce:animate-none xl:w-104'
    >
      {children}
    </aside>
  );
}

/**
 * A series' details, or one of its payments opened from them with Back to return. The details stay mounted under the
 * payment, so Back returns to the same scroll and the same row.
 */
function SeriesPanel({
  series,
  baseCurrency,
  asOf,
  onClose,
  pinClose,
  paymentId,
  onPayment,
}: {
  series: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  onClose: () => void;
  pinClose: boolean;
  paymentId: string | null;
  onPayment: (transactionId: string | null) => void;
}) {
  const returnTo = useRef<{id: string; scrollTop: number} | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const viewport = () =>
    listRef.current?.closest<HTMLElement>('[data-radix-scroll-area-viewport]') ?? null;
  const openPayment = (id: string) => {
    returnTo.current = {id, scrollTop: viewport()?.scrollTop ?? 0};
    onPayment(id);
  };
  useEffect(() => {
    if (paymentId || !returnTo.current) return;
    // Safari resets a hidden scroll area to the top, so the list's place is put back before the row takes focus.
    const area = viewport();
    if (area) area.scrollTop = returnTo.current.scrollTop;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-transaction-id="${returnTo.current.id}"] a`)
      ?.focus({preventScroll: true});
    returnTo.current = null;
  }, [paymentId]);
  return (
    <>
      {/* Radix wraps content in a display:table div that grows to its widest row; keep it at the panel's width. */}
      <ScrollArea
        type='auto'
        hidden={paymentId !== null}
        className='min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block'
      >
        {/* On phones a toast sits above where the tab bar is; the last actions scroll clear of it. */}
        <div
          ref={listRef}
          className='px-4 pt-6 pb-6 max-md:pb-[calc(--spacing(36)+env(safe-area-inset-bottom))]'
        >
          <RecurringSeriesDetail
            series={series}
            baseCurrency={baseCurrency}
            asOf={asOf}
            onClose={onClose}
            onOpenPayment={openPayment}
          />
        </div>
      </ScrollArea>
      {paymentId && (
        <BankTransactionDetailsPanel
          transactionId={paymentId}
          onClose={onClose}
          pinClose={pinClose}
          focusOnOpen
          back={{
            label: 'recurring payment',
            onBack: () => onPayment(null),
          }}
          onOpenTransaction={onPayment}
        />
      )}
    </>
  );
}

function RecurringSkeleton() {
  return (
    <div aria-busy='true' aria-label='Loading recurring payments' className='grid gap-3'>
      <Skeleton className='h-8 w-60' />
      <Skeleton className='h-28' />
      <div className='grid gap-px overflow-hidden rounded-lg border'>
        <Skeleton className='h-15 rounded-none' />
        <Skeleton className='h-15 rounded-none' />
        <Skeleton className='h-15 rounded-none' />
      </div>
    </div>
  );
}

/** The series a link or unlink turned `series` into: the same earlier history, with `linked` flipped. */
function relinkedSeries(series: RecurringSeries, all: RecurringSeries[], known: Set<string>) {
  const before = series.continuation;
  if (!before) return null;
  const matches = all.filter(
    (other) =>
      other.continuation?.linked === !before.linked &&
      other.continuation.previousName === before.previousName &&
      other.continuation.previousFirstDate === before.previousFirstDate &&
      other.continuation.previousLastDate === before.previousLastDate &&
      other.currency === series.currency &&
      other.direction === series.direction,
  );
  const fresh = matches.filter(({key}) => !known.has(key));
  // Still two bills that could each be the one it became: closing beats opening the wrong one.
  return fresh.length === 1 ? fresh[0] : null;
}
