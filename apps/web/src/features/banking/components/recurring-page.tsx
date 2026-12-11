import type {BankTransactionCategory, RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import {addMonths, differenceInCalendarDays, format} from 'date-fns';
import {Check, ChevronRight, CircleAlert, Repeat} from 'lucide-react';
import type React from 'react';
import {useEffect, useId, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {DetailsRail} from '@/components/shared/details-rail';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {ReadoutCategoryIcon} from '@/features/dashboard/components/category-name';
import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney, toCents} from '@/features/dashboard/utils/money';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHasRail} from '@/hooks/use-has-rail';
import {cn} from '@/utils/cn';
import {pageScroller} from '@/utils/page-scroller';
import {savedDataStatus} from '@/utils/query-status';

import {useGetRecurringSeries} from '../api/use-get-recurring-series';
import type {RecurringSearch} from '../types/recurring-search';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';
import {
  formatAmount,
  formatPriceChange,
  isCounted,
  riseTone,
  signed,
} from '../utils/recurring-format';
import {
  type MonthItem,
  itemAmount,
  itemTotals,
  laterSeries,
  monthItems,
  nextMonthItems,
  pastSeries,
} from '../utils/recurring-month';
import {BankTransactionDetailsPanel} from './bank-transaction-details-panel';
import {type BarSegment, RecurringBar} from './recurring-bar';
import {RecurringSeriesDetail} from './recurring-series-detail';
import {SeriesTile} from './recurring-series-tile';

type Open = (key: string, row: HTMLElement) => void;
type View = 'month' | 'all';
type Ctx = {baseCurrency: string | null; selectedKey: string | null; onOpen: Open};

const VIEW_KEY = 'wisp-recurring-view';
const LATE_ID = 'recurring-late';
const DAY_HEADING =
  'flex min-h-8 items-baseline justify-between gap-3 border-b border-border/60 px-4 pt-2 pb-1 text-body-small text-muted-foreground';
const LIST = 'divide-y divide-border/60';
const ROW_GRID =
  'min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 @2xl:min-h-11 @2xl:grid-cols-[auto_minmax(0,3fr)_minmax(0,4fr)_9rem] @2xl:py-0.5';

const date = (value: string) => parseCalendarDate(value);
const day = (value: string) => format(date(value), 'd MMM');
/**
 * Opening details beside the list narrows it, and its rows can change from one line to two a frame or more later: the
 * opened row stays where it was through that reflow, for a second or until the owner scrolls or clicks.
 */
let stopKeeping: (() => void) | null = null;

function keepInPlace(row: HTMLElement) {
  stopKeeping?.();
  const top = row.getBoundingClientRect().top;
  const observer = new ResizeObserver(() => {
    const moved = row.getBoundingClientRect().top - top;
    if (row.isConnected && Math.abs(moved) > 1) (pageScroller() ?? window).scrollBy(0, moved);
  });
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const stop = () => {
    window.clearTimeout(timer);
    observer.disconnect();
    for (const event of events) window.removeEventListener(event, stop);
    stopKeeping = null;
  };
  const timer = window.setTimeout(stop, 1000);
  stopKeeping = stop;
  observer.observe(row.closest('main') ?? document.body);
  for (const event of events) window.addEventListener(event, stop, {passive: true});
}

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  });
}

/** The view picked last in this tab; This month until one is picked. */
function useView() {
  const [view, setView] = useState<View>(() =>
    sessionStorage.getItem(VIEW_KEY) === 'all' ? 'all' : 'month',
  );
  const pick = (next: View) => {
    sessionStorage.setItem(VIEW_KEY, next);
    setView(next);
  };
  return [view, pick] as const;
}

export function RecurringHeader({
  late = 0,
  onLate,
  view,
  onView,
}: {
  late?: number;
  onLate?: () => void;
  view?: View;
  onView?: (view: View) => void;
}) {
  return (
    <header className='-mx-4 -mt-2.75 -mb-1.75 flex min-h-12 flex-wrap items-center gap-x-2 px-4'>
      <h1 className='min-w-0 truncate text-page-title'>Recurring</h1>
      {late > 0 && (
        <Button variant='quiet' className='shrink-0' onClick={onLate}>
          <CircleAlert aria-hidden='true' className='text-warning' />
          <span>
            {late}
            <span className='max-sm:sr-only'> late</span>
          </span>
        </Button>
      )}
      {view && (
        <ToggleGroup
          type='single'
          variant='segment'
          size='segment'
          value={view}
          disabled={!onView}
          onValueChange={(next) => next && onView?.(next as View)}
          aria-label='Show'
          className='ml-auto shrink-0'
        >
          <ToggleGroupItem value='month'>This month</ToggleGroupItem>
          <ToggleGroupItem value='all'>All</ToggleGroupItem>
        </ToggleGroup>
      )}
    </header>
  );
}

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
  const [view, pickView] = useView();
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
  const alone = (content: React.ReactNode, header: Parameters<typeof RecurringHeader>[0] = {}) => (
    <div className='grid grid-cols-1 gap-6'>
      <RecurringHeader {...header} />
      {content}
    </div>
  );
  if (isPending || waiting) return alone(<RecurringSkeleton view={view} asOf={asOf} />, {view});
  if (isError || !lists) {
    return alone(
      <LoadErrorState
        title="Couldn't load recurring payments"
        error={query.error}
        onRetry={() => query.refetch()}
      />,
    );
  }
  if (all.length === 0) {
    return alone(
      <StateMessage
        icon={Repeat}
        title='No recurring payments found yet'
        description='Payments to the same place on a regular rhythm show up here. Most patterns need at least three payments. A yearly payment of the same amount counts after two, unless both are everyday shopping, it goes to a person, or you pay that merchant often in between.'
      />,
    );
  }

  const close = () => onChange({series: undefined, payment: undefined});
  const ctx: Ctx = {
    baseCurrency: lists.expenses.baseCurrency,
    selectedKey: selected?.key ?? null,
    onOpen: (key, row) => {
      keepInPlace(row);
      onChange({series: key, payment: undefined});
    },
  };
  const late = monthItems(lists).filter(({kind}) => kind === 'late').length;
  const details = (pinClose: boolean) =>
    selected && (
      <SeriesPanel
        // A new series starts with its own payments and chart, not the last one's.
        key={shown?.panel ?? selected.key}
        series={selected}
        baseCurrency={ctx.baseCurrency}
        asOf={asOf}
        onClose={close}
        pinClose={pinClose}
        paymentId={search.payment ?? null}
        onPayment={(payment) => onChange({payment: payment ?? undefined})}
      />
    );

  return (
    <>
      <div className='grid min-w-0 grid-cols-1 gap-6'>
        <RecurringHeader
          late={late}
          onLate={() => {
            // Late is only in This month; it has to render before it can be scrolled to.
            flushSync(() => pickView('month'));
            scrollToSection(LATE_ID);
          }}
          view={view}
          onView={pickView}
        />
        {view === 'month' ? (
          <ThisMonth lists={lists} asOf={asOf} ctx={ctx} />
        ) : (
          <AllSeries lists={lists} asOf={asOf} ctx={ctx} />
        )}
      </div>
      {hasRail && selected && (
        <DetailsRail label='Recurring payment' onClose={close}>
          {details(true)}
        </DetailsRail>
      )}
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

function ThisMonth({lists, asOf, ctx}: {lists: RecurringSeriesLists; asOf: string; ctx: Ctx}) {
  const [showPaid, setShowPaid] = useState(false);
  const {baseCurrency} = ctx;
  const money = (cents: number) => formatMoney(cents / 100, baseCurrency);
  const items = monthItems(lists);
  const late = items.filter(({kind}) => kind === 'late');
  const paid = items.filter(({kind}) => kind === 'paid');
  const days = new Map<string, MonthItem[]>();
  for (const item of items.filter(({kind}) => kind === 'coming'))
    days.set(item.date, [...(days.get(item.date) ?? []), item]);
  const next = nextMonthItems(lists);
  const laterMonths = new Map<string, RecurringSeries[]>();
  for (const series of laterSeries(lists)) {
    const month = series.nextExpectedDate.slice(0, 7);
    laterMonths.set(month, [...(laterMonths.get(month) ?? []), series]);
  }
  const {expenses} = lists;
  const monthName = format(date(asOf), 'MMMM');
  const nextName = format(
    date(`${expenses.nextMonth.month}-01`),
    expenses.nextMonth.month.slice(0, 4) === asOf.slice(0, 4) ? 'MMMM' : 'MMMM yyyy',
  );
  const left = toCents(expenses.thisMonth.remaining);
  const dayLabel = (value: string) => {
    const ahead = differenceInCalendarDays(date(value), date(asOf));
    if (ahead === 0) return 'Today';
    if (ahead === 1) return 'Tomorrow';
    return format(date(value), 'EEEE d MMMM');
  };
  const total = (rows: MonthItem[]) => {
    const sums = itemTotals(rows);
    return [sums.out && money(-sums.out), sums.in && `+${money(sums.in)}`]
      .filter(Boolean)
      .join(' · ');
  };
  const itemRow = (item: MonthItem, detail: string, extra: Partial<RowProps> = {}) => (
    <Row
      key={item.id}
      ctx={ctx}
      series={item.series}
      detail={detail}
      amount={itemAmount(item, baseCurrency)}
      {...extra}
    />
  );

  return (
    <div className='grid grid-cols-1 gap-8 max-sm:gap-6'>
      <Summary
        label={`Left to pay in ${monthName}`}
        figure={money(left)}
        long={longFigures(lists)}
        note={monthNote(lists, asOf)}
        reserve={[noteText(monthNote(lists, asOf)), noteText(allNote(lists))]}
        lists={lists}
      >
        <RecurringBar title='Bills this month' segments={monthSegments(items, baseCurrency)} />
      </Summary>
      <div className='@container -mx-4 grid grid-cols-1 gap-2'>
        {late.length > 0 && (
          <Section id={LATE_ID} title='Late' tone='warning' total={total(late)}>
            {late.map((item) => {
              const days = differenceInCalendarDays(date(asOf), date(item.date));
              return itemRow(
                item,
                `Expected ${day(item.date)} · ${days} ${days === 1 ? 'day' : 'days'} late`,
              );
            })}
          </Section>
        )}
        {[...days].map(([on, rows]) => (
          <Section key={on} title={dayLabel(on)} total={total(rows)}>
            {rows.map((item) =>
              itemRow(item, RECURRING_CADENCE_LABELS[item.series.cadence], priceHint(item.series)),
            )}
          </Section>
        ))}
        {paid.length > 0 && (
          <section aria-label={`Paid in ${monthName}`} className='scroll-mt-16'>
            <button
              type='button'
              onClick={() => setShowPaid(!showPaid)}
              className={cn(DAY_HEADING, 'w-full text-left hover:wash-hover')}
              aria-expanded={showPaid}
            >
              <span className='flex min-w-0 items-center gap-1 font-medium'>
                <ChevronRight
                  aria-hidden='true'
                  className={cn(
                    'size-4 shrink-0 transition-transform motion-reduce:transition-none',
                    showPaid && 'rotate-90',
                  )}
                />
                <span className='truncate'>Paid in {monthName}</span>
              </span>
              <span className='shrink-0 numeric'>{total(paid)}</span>
            </button>
            {showPaid && (
              <ul className={LIST}>
                {[...paid]
                  .reverse()
                  .map((item) =>
                    itemRow(
                      item,
                      `${item.series.direction === 'INCOME' ? 'Received' : 'Paid'} ${day(item.date)}`,
                      {done: true},
                    ),
                  )}
              </ul>
            )}
          </section>
        )}
        {next.length > 0 && (
          <Section title={nextName} total={total(next)}>
            {next.map((item) =>
              itemRow(item, `${RECURRING_CADENCE_LABELS[item.series.cadence]} · ${day(item.date)}`),
            )}
          </Section>
        )}
        {[...laterMonths].map(([month, series]) => (
          <Section key={month} title={format(date(`${month}-01`), 'MMMM yyyy')}>
            {series.map((one) => (
              <Row
                key={one.key}
                ctx={ctx}
                series={one}
                detail={`${RECURRING_CADENCE_LABELS[one.cadence]} · ${day(one.nextExpectedDate)}`}
                amount={signed(one, formatAmount(one))}
                hint={
                  one.monthlyEquivalent &&
                  `${formatMoney(one.monthlyEquivalent, baseCurrency)} a month`
                }
              />
            ))}
          </Section>
        ))}
        <PastFolds lists={lists} ctx={ctx} />
      </div>
    </div>
  );
}

const UNCATEGORIZED = 'UNCATEGORIZED';
type CategoryKey = BankTransactionCategory | typeof UNCATEGORIZED;

const categoryLabel = (key: CategoryKey) =>
  key === UNCATEGORIZED ? 'Uncategorized' : BANK_TRANSACTION_CATEGORY_META[key].label;
const categoryColor = (key: CategoryKey) =>
  key === UNCATEGORIZED
    ? 'var(--color-chart-secondary)'
    : BANK_TRANSACTION_CATEGORY_META[key].color;

const MONTH_PARTS = [
  {kind: 'paid', label: 'Paid', color: 'var(--color-chart-primary)'},
  {kind: 'late', label: 'Late', color: 'var(--color-warning)'},
  {kind: 'coming', label: 'Still due', color: 'var(--color-chart-secondary)'},
] as const;

function monthSegments(items: MonthItem[], baseCurrency: string | null): BarSegment[] {
  return MONTH_PARTS.map(({kind, label, color}) => {
    const cents = itemTotals(items.filter((item) => item.kind === kind)).out;
    return {key: kind, label, color, cents, amount: formatMoney(cents / 100, baseCurrency)};
  });
}

function comingUp(bills: RecurringSeries[], asOf: string) {
  const start = asOf.slice(0, 7);
  const end = format(addMonths(date(`${start}-01`), 12), 'yyyy-MM');
  return bills
    .filter(
      ({cadence, nextExpectedDate}) =>
        (cadence === 'QUARTERLY' || cadence === 'YEARLY') &&
        nextExpectedDate >= asOf &&
        nextExpectedDate.slice(0, 7) < end,
    )
    .sort(
      (a, b) =>
        a.nextExpectedDate.localeCompare(b.nextExpectedDate) || a.name.localeCompare(b.name),
    );
}

function AllSeries({lists, asOf, ctx}: {lists: RecurringSeriesLists; asOf: string; ctx: Ctx}) {
  const {baseCurrency} = ctx;
  const money = (cents: number) => formatMoney(cents / 100, baseCurrency);
  const bills = lists.expenses.series.filter(isCounted);
  const incomes = lists.income.series.filter(isCounted);
  const monthly = (series: RecurringSeries) =>
    series.monthlyEquivalent === null ? 0 : toCents(series.monthlyEquivalent);
  const sum = (series: RecurringSeries[]) => series.reduce((cents, one) => cents + monthly(one), 0);
  const byCost = (series: RecurringSeries[]) => [...series].sort((a, b) => monthly(b) - monthly(a));
  const groups = new Map<CategoryKey, RecurringSeries[]>();
  for (const series of bills) {
    const key = series.category ?? UNCATEGORIZED;
    groups.set(key, [...(groups.get(key) ?? []), series]);
  }
  const ordered = [...groups].sort((a, b) => sum(b[1]) - sum(a[1]));
  const billsTotal = toCents(lists.expenses.monthlyTotal);
  const soon = comingUp(bills, asOf);
  const rowFor = (series: RecurringSeries) => (
    <Row
      key={series.key}
      ctx={ctx}
      series={series}
      detail={`${RECURRING_CADENCE_LABELS[series.cadence]} · next ${format(
        date(series.nextExpectedDate),
        series.nextExpectedDate.slice(0, 4) === asOf.slice(0, 4) ? 'd MMM' : 'd MMM yyyy',
      )}`}
      amount={signed(
        series,
        series.monthlyEquivalent === null ? formatAmount(series) : money(monthly(series)),
      )}
      {...(priceHint(series).hint
        ? priceHint(series)
        : {
            hint:
              series.monthlyEquivalent !== null &&
              (series.cadence !== 'MONTHLY' || series.currency !== baseCurrency)
                ? `${formatAmount(series)} each`
                : null,
          })}
    />
  );

  return (
    <div className='grid grid-cols-1 gap-8 max-sm:gap-6'>
      <Summary
        label='Monthly bills cost about'
        figure={money(billsTotal)}
        long={longFigures(lists)}
        note={allNote(lists)}
        reserve={[noteText(allNote(lists)), noteText(monthNote(lists, asOf))]}
        lists={lists}
      >
        <RecurringBar
          title='Bills by category'
          segments={ordered.map(([key, series]) => ({
            key,
            label: categoryLabel(key),
            icon: <ReadoutCategoryIcon category={key} />,
            color: categoryColor(key),
            cents: sum(series),
            amount: `${money(sum(series))} a month`,
          }))}
        />
      </Summary>
      <div className='@container -mx-4 grid grid-cols-1 gap-2'>
        {soon.length > 0 && (
          <Section title='Coming up'>
            {soon.map((one) => (
              <Row
                key={one.key}
                ctx={ctx}
                series={one}
                detail={format(date(one.nextExpectedDate), 'MMM')}
                amount={signed(one, formatAmount(one))}
              />
            ))}
          </Section>
        )}
        {ordered.map(([key, series]) => (
          <Section key={key} title={categoryLabel(key)} total={`${money(sum(series))} a month`}>
            {byCost(series).map((one) => rowFor(one))}
          </Section>
        ))}
        {incomes.length > 0 && (
          <Section title='Income' total={`+${money(sum(incomes))} a month`}>
            {byCost(incomes).map((one) => rowFor(one))}
          </Section>
        )}
        <PastFolds lists={lists} ctx={ctx} />
      </div>
    </div>
  );
}

type Note = (string | {income: string})[];

const noteText = (note: Note) =>
  note.map((part) => (typeof part === 'string' ? part : part.income)).join('');

function monthNote({expenses, income}: RecurringSeriesLists, asOf: string): Note {
  if (monthItems({expenses, income}).length === 0)
    return [`Nothing recurring is due in ${format(date(asOf), 'MMMM')}.`];
  const money = (cents: number) => formatMoney(cents / 100, expenses.baseCurrency);
  const left = toCents(expenses.thisMonth.remaining);
  const paid = toCents(expenses.thisMonth.paid);
  const incomeLeft = toCents(income.thisMonth.remaining);
  return [
    `${money(paid)} paid of ${money(left + paid)}`,
    ...(incomeLeft > 0 ? [' · ', {income: `+${money(incomeLeft)}`}, ' income to come'] : []),
  ];
}

function longFigures({expenses}: RecurringSeriesLists) {
  const money = (amount: string) => formatMoney(toCents(amount) / 100, expenses.baseCurrency);
  return (
    Math.max(money(expenses.thisMonth.remaining).length, money(expenses.monthlyTotal).length) > 10
  );
}

function allNote({expenses}: RecurringSeriesLists): Note {
  return [
    `${formatMoney((toCents(expenses.monthlyTotal) * 12) / 100, expenses.baseCurrency)} a year`,
  ];
}

/**
 * The headline over a bar and one line of figures. Both views' notes keep their room here unseen, so switching views
 * leaves the list under it in place.
 */
function Summary({
  label,
  figure,
  long,
  note,
  reserve,
  lists,
  children,
}: {
  label: string;
  figure: string;
  /** Set when either view's figure is long, so both views set their figure in one size that fits. */
  long: boolean;
  note: Note;
  /** This view's note and the other view's. */
  reserve: [string, string];
  lists: RecurringSeriesLists;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid='recurring-figure'>
      <p id={id} className='truncate text-body-small text-muted-foreground'>
        {label}
      </p>
      <p
        className={cn(
          'mt-1 numeric leading-9 font-semibold tracking-tight whitespace-nowrap',
          long ? 'text-2xl' : 'text-3xl',
        )}
      >
        {figure}
      </p>
      {children}
      <div
        data-rest={reserve[0]}
        data-other={reserve[1]}
        className='mt-1 grid text-body-small text-muted-foreground before:invisible before:col-start-1 before:row-start-1 before:content-[attr(data-rest)] after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-other)]'
      >
        <p className='col-start-1 row-start-1'>
          {note.map((part, index) =>
            typeof part === 'string' ? (
              part
            ) : (
              <span key={index} className='text-success'>
                {part.income}
              </span>
            ),
          )}
        </p>
      </div>
      <Unconverted lists={lists} />
    </section>
  );
}

function Unconverted({lists}: {lists: RecurringSeriesLists}) {
  const count = lists.expenses.unconvertedCount + lists.income.unconvertedCount;
  if (count === 0) return null;
  return (
    <p className='mt-1 text-body-small text-muted-foreground'>
      {count} more {count === 1 ? 'is' : 'are'} left out of the figures until their payments are
      converted.
    </p>
  );
}

/** A price change or a higher latest payment, in amber when it costs more; else a varying amount's range. */
function priceHint(series: RecurringSeries): Pick<RowProps, 'hint' | 'hintTone'> {
  const rise = series.priceChange !== null && Number(series.priceChange.amount) > 0;
  const tone = rise || series.flags.includes('HIGHER_THAN_USUAL') ? riseTone(series) : 'muted';
  if (series.priceChange)
    return {hint: formatPriceChange(series.priceChange, series.currency), hintTone: tone};
  if (series.flags.includes('HIGHER_THAN_USUAL'))
    return {hint: 'Higher than usual', hintTone: riseTone(series)};
  if (series.amountRange)
    return {
      hint: `${formatWholeMoney(series.amountRange.low, series.currency)}–${formatWholeMoney(series.amountRange.high, series.currency)}`,
    };
  return {hint: null};
}

function Section({
  title,
  total,
  id,
  tone,
  children,
}: {
  title: string;
  total?: string;
  id?: string;
  tone?: 'warning';
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-label={title} className='scroll-mt-16'>
      <div className={DAY_HEADING}>
        <h2 className={cn('min-w-0 truncate font-medium', tone === 'warning' && 'text-warning')}>
          {title}
        </h2>
        {total && <span className='shrink-0 numeric'>{total}</span>}
      </div>
      <ul className={LIST}>{children}</ul>
    </section>
  );
}

function PastFolds({lists, ctx}: {lists: RecurringSeriesLists; ctx: Ctx}) {
  const [open, setOpen] = useState(false);
  const {ended, hidden} = pastSeries(lists);
  if (ended.length + hidden.length === 0) return null;
  if (!open)
    return (
      <Button
        variant='quiet'
        size='sm'
        className='mt-2 w-full justify-start px-4'
        aria-expanded={false}
        onClick={() => setOpen(true)}
      >
        <ChevronRight aria-hidden='true' />
        Show{' '}
        {[
          ended.length > 0 && `${ended.length} ended`,
          hidden.length > 0 && `${hidden.length} hidden`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Button>
    );
  return (
    <>
      {(
        [
          ['Ended', ended],
          ['Hidden', hidden],
        ] as const
      ).map(
        ([title, series]) =>
          series.length > 0 && (
            <Section key={title} title={title}>
              {series.map((one) => (
                <Row
                  key={one.key}
                  ctx={ctx}
                  series={one}
                  done
                  detail={`${RECURRING_CADENCE_LABELS[one.cadence]} · last paid ${format(date(one.lastDate), 'd MMM yyyy')}`}
                  amount={signed(one, formatMoney(one.latestAmount, one.currency))}
                />
              ))}
            </Section>
          ),
      )}
    </>
  );
}

type RowProps = {
  ctx: Ctx;
  series: RecurringSeries;
  /** Under the name on narrow lists; its own column on wide ones. */
  detail: string;
  amount: string;
  hint?: string | null;
  hintTone?: 'warning' | 'success' | 'muted';
  /** Paid, ended or hidden: shown quieter. */
  done?: boolean;
};

/** Transactions' hairline row: tile, name over a detail line; on wide lists the detail becomes a column. */
function Row({ctx, series, detail, amount, hint, hintTone = 'muted', done = false}: RowProps) {
  const selected = ctx.selectedKey === series.key;
  return (
    <li data-testid={`recurring-series-${series.key}`}>
      <button
        type='button'
        onClick={(event) => ctx.onOpen(series.key, event.currentTarget)}
        aria-current={selected || undefined}
        className={cn(
          ROW_GRID,
          'grid w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
          selected ? 'wash-selection hover:wash-selection-hover' : 'hover:wash-hover',
        )}
      >
        <span className='relative'>
          <SeriesTile series={series} className={cn('@2xl:size-6', done && 'opacity-60')} />
          {done && series.status === 'ACTIVE' && !series.hidden && (
            <span className='absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-background'>
              <Check aria-hidden='true' className='size-3 text-success' />
            </span>
          )}
        </span>
        <span className='min-w-0'>
          <span className={cn('block truncate text-body', done && 'text-muted-foreground')}>
            {series.name}
          </span>
          <span className='block truncate text-body-small text-muted-foreground @2xl:hidden'>
            {detail}
          </span>
        </span>
        <span
          data-column='detail'
          className='hidden min-w-0 truncate text-body-small text-muted-foreground @2xl:block'
        >
          {detail}
        </span>
        <span className='flex min-w-0 flex-col items-end text-right'>
          <span
            className={cn(
              'numeric text-body whitespace-nowrap',
              series.direction === 'INCOME' && 'text-success',
              done && 'text-muted-foreground',
            )}
          >
            {amount}
          </span>
          {hint && (
            <span
              className={cn(
                'numeric text-body-small whitespace-nowrap @2xl:leading-4',
                {warning: 'text-warning', success: 'text-success', muted: 'text-muted-foreground'}[
                  hintTone
                ],
              )}
            >
              {hint}
            </span>
          )}
        </span>
      </button>
    </li>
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

/**
 * Rows per placeholder group: This month has a day per payment date, mostly one payment each; All has a group per
 * category of a few series. Enough groups to run past a tall screen, as the loaded list mostly does.
 */
const PLACEHOLDER_GROUPS = {month: [1, 1, 2, 1, 1, 1, 2, 1], all: [3, 2, 2, 1, 2]} as const;

function RecurringSkeleton({view, asOf}: {view: View; asOf: string}) {
  const month = view === 'month';
  return (
    <div
      role='status'
      aria-label='Loading recurring payments'
      className='grid grid-cols-1 gap-8 max-sm:gap-6'
    >
      <div aria-hidden='true' data-placeholder='summary'>
        <p className='truncate text-body-small text-muted-foreground'>
          {month ? `Left to pay in ${format(date(asOf), 'MMMM')}` : 'Monthly bills cost about'}
        </p>
        <p className='mt-1 text-3xl leading-9'>
          <TextBone className='w-[4em]' />
        </p>
        <RecurringBar title={month ? 'Bills this month' : 'Bills by category'} segments={[]} />
        <p className='mt-1 text-body-small'>
          <TextBone className='w-[16em]' />
        </p>
      </div>
      <div aria-hidden='true' className='@container -mx-4 grid grid-cols-1 gap-2'>
        {PLACEHOLDER_GROUPS[view].map((rows, group) => (
          <div key={group}>
            <p className={DAY_HEADING} data-placeholder='heading'>
              <span>
                <TextBone className={month ? 'w-[9em]' : 'w-[7em]'} />
              </span>
              <span>
                <TextBone className='w-[4em]' />
              </span>
            </p>
            <ul className={LIST}>
              {Array.from({length: rows}, (_, index) => (
                <li key={index} data-placeholder='row'>
                  <div className={cn(ROW_GRID, 'grid')}>
                    <Bone className='size-9 rounded-full @2xl:size-6' />
                    <span className='min-w-0'>
                      <span className='block text-body'>
                        <TextBone className='w-[9em]' />
                      </span>
                      <span className='block text-body-small @2xl:hidden'>
                        <TextBone className='w-[6em]' />
                      </span>
                    </span>
                    <span className='hidden text-body-small @2xl:block'>
                      <TextBone className='w-[6em]' />
                    </span>
                    <span className='text-right text-body'>
                      <TextBone className='w-[4em]' />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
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
