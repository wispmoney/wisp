import {Link} from '@tanstack/react-router';
import type {BankTransaction, RecurringPriceRun, RecurringSeries} from '@wisp/contracts';
import {differenceInCalendarMonths, format} from 'date-fns';
import {Repeat} from 'lucide-react';
import {useState} from 'react';

import {LoadMore} from '@/components/shared/load-more';
import {
  PropertyHeader,
  PropertyList,
  PropertyRow,
  PropertyTitle,
} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {TextAction} from '@/components/shared/text-action';
import {Skeleton} from '@/components/ui/skeleton';
import {ChartTable} from '@/features/dashboard/components/chart-table';
import {
  PanelBarChart,
  type PanelChartNote,
  PanelChartTitle,
} from '@/features/dashboard/components/panel-bar-chart';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {categoryLabel} from '@/features/dashboard/utils/format';
import {formatMoney, formatWholeMoney, toCents} from '@/features/dashboard/utils/money';
import {MerchantPanelButtons} from '@/features/merchants/components/merchant-detail';
import {cn} from '@/utils/cn';

import {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {formatBankTransactionCompactDate, formatBankTransactionDate} from '../utils/formatters';
import {
  chartMonth,
  formatAmount,
  formatRelativeDays,
  riseTone,
  signed,
} from '../utils/recurring-format';
import {SeriesTile} from './recurring-series-tile';
import {TransactionListRow} from './transaction-list-row';

/** Payments listed in the panel; the rest are in Transactions. */
/** Payments in a varying amount's chart: the latest twelve, enough to see how much it moves. */
/** Payments listed at first, and how many more each Load more adds. */
const LISTED = 10;
const CHART_SIZE = 12;

const weekday = (date: string) => format(parseCalendarDate(date), 'EEE d MMM');
const monthYear = (date: string) => format(parseCalendarDate(date), 'MMM yyyy');

const TONE_CLASS = {success: 'text-success', warning: 'text-warning'} as const;

export function RecurringSeriesDetail({
  series,
  baseCurrency,
  asOf,
  onClose,
  onOpenPayment,
}: {
  series: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  onClose: () => void;
  /** Opens one of the series' payments in place of these details. */
  onOpenPayment: (transactionId: string) => void;
}) {
  const {update, isPending: busy, saving} = useUpdateRecurringSeries();
  const query = useGetRecurringPayments(series.key);
  const transactions = query.data?.pages.flatMap((page) => page.transactions) ?? [];
  const total = query.data?.pages[query.data.pages.length - 1].total ?? series.transactionCount;
  // The chart reads the latest twelve from the same pages, so they load more at a time than the list shows.
  const [listed, setListed] = useState({key: series.key, count: LISTED});
  const listedCount = listed.key === series.key ? listed.count : LISTED;
  const listMore = {
    hasNextPage: listedCount < transactions.length || query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
    error: query.error,
    fetchNextPage: async () => {
      if (listedCount + LISTED > transactions.length && query.hasNextPage) {
        const next = await query.fetchNextPage();
        if (next.isError) return;
      }
      setListed({key: series.key, count: listedCount + LISTED});
    },
  };
  const income = series.direction === 'INCOME';
  const variable = series.amountKind === 'VARIABLE';
  const ended = series.status === 'ENDED';
  const late = series.flags.includes('LATE');
  const nextLabel = late ? 'Expected' : 'Next payment';
  const yearly = series.monthlyEquivalent !== null ? Number(series.monthlyEquivalent) * 12 : null;
  const category = categoryLabel(series.category ?? '');
  const {continuation} = series;
  // A switch shows the state being saved, and goes back if saving fails.
  const hidden = saving?.kind === 'hidden' ? saving.hidden : series.hidden;
  const linked = saving?.kind === 'linked' ? saving.linked : !!continuation?.linked;
  const points = variable && query.data ? chartPoints(series, transactions) : [];
  const [inspected, setInspected] = useState<number | null>(null);
  const shown = inspected === null ? undefined : points[inspected];
  const figure = (amount: number) => signed(series, formatMoney(amount, series.currency));
  const headline = signed(series, formatAmount(series));
  // The headline keeps one size while a bar takes it over.
  const widest = Math.max(headline.length, ...points.map(({amount}) => figure(amount).length));

  return (
    <section
      aria-label='Recurring payment details'
      className='@container relative grid grid-cols-1 gap-6'
      aria-busy={busy || undefined}
    >
      <MerchantPanelButtons backLabel='' onClose={onClose} closeLabel='Close details' />
      <PropertyHeader
        kind={{icon: Repeat, label: 'Recurring payment'}}
        amount={shown ? figure(shown.amount) : headline}
        longAmount={widest > 12}
        amountTestId='series-amount'
        amountClassName={cn(income && 'text-success')}
        tile={<SeriesTile series={series} className='size-7' />}
        title={<PropertyTitle>{series.name}</PropertyTitle>}
        caption={[RECURRING_CADENCE_LABELS[series.cadence], category, ended && 'Ended']
          .filter(Boolean)
          .join(' · ')}
      />

      {variable ? (
        <PaymentChart
          series={series}
          points={points}
          note={shown && {when: `On ${formatBankTransactionCompactDate(shown.date)}`}}
          onInspect={setInspected}
        />
      ) : (
        <PriceHistory series={series} />
      )}

      <div className='grid grid-cols-1'>
        <PropertyList>
          <PropertyRow label={ended ? 'Latest payment' : nextLabel}>
            {ended ? (
              <span className='truncate'>{weekday(series.lastDate)}</span>
            ) : (
              <span className={cn('truncate', late && 'text-warning')}>
                {weekday(series.nextExpectedDate)}
                <span className={cn(!late && 'text-muted-foreground')}>
                  {' · '}
                  {formatRelativeDays(series.nextExpectedDate, asOf)}
                </span>
              </span>
            )}
          </PropertyRow>
          {variable ? (
            <PropertyRow label='Usually'>
              <span className='truncate numeric'>
                {formatWholeMoney(series.typicalAmount, series.currency)}
              </span>
            </PropertyRow>
          ) : (
            <PropertyRow label={income ? 'Amount' : 'Price'}>
              <span className='truncate numeric'>
                {formatMoney(series.typicalAmount, series.currency)}
              </span>
            </PropertyRow>
          )}
          {series.flags.includes('HIGHER_THAN_USUAL') && !ended && (
            <PropertyRow label='Latest payment'>
              <span className={cn('flex min-w-0', TONE_CLASS[riseTone(series)])}>
                <span className='numeric whitespace-nowrap'>
                  {formatMoney(series.latestAmount, series.currency)}
                </span>
                <span className='truncate'>{'\u00a0· higher than usual'}</span>
              </span>
            </PropertyRow>
          )}
          {yearly !== null && (
            <PropertyRow label='Per year'>
              <span className='truncate numeric'>
                {variable && 'about '}
                {formatWholeMoney(yearly, baseCurrency)}
              </span>
            </PropertyRow>
          )}
          <PropertyRow label='Payments'>
            <span className='truncate'>
              {series.transactionCount}
              <span className='text-muted-foreground'> since {monthYear(series.firstDate)}</span>
            </span>
          </PropertyRow>
        </PropertyList>
        {/* Saving leaves the switches focusable, so focus stays on one when its change opens another series. */}
        <SwitchRow
          flush
          label={
            income
              ? 'Hide from recurring income and totals'
              : 'Hide from recurring bills and totals'
          }
          checked={hidden}
          onCheckedChange={(next) =>
            !busy && void update({kind: 'hidden', key: series.key, hidden: next})
          }
        />
        {continuation && (
          <SwitchRow
            flush
            label={`Count ${continuation.previousName} as the same payment`}
            checked={linked}
            onCheckedChange={(next) =>
              !busy &&
              void update({
                kind: 'linked',
                key: series.key,
                linked: next,
                previousName: continuation.previousName,
              })
            }
          />
        )}
      </div>

      <section aria-labelledby='series-payments-heading'>
        <div className='flex min-h-7 items-center justify-between gap-3'>
          <h3 id='series-payments-heading' className='text-card-title'>
            Payments
          </h3>
          <TextAction asChild className='-my-1 -mr-2 max-sm:-my-3 pointer-coarse:-my-3'>
            <Link to='/transactions' search={{recurringSeriesKey: series.key}}>
              All {total}
            </Link>
          </TextAction>
        </div>
        {query.isPending && (
          <Skeleton className='mt-1 h-40 rounded-lg' aria-label='Loading payments' />
        )}
        {!query.data && query.isError && (
          <LoadErrorState
            size='section'
            className='mt-1'
            title="Couldn't load payments"
            error={query.error}
            onRetry={() => query.refetch()}
          />
        )}
        {query.data && (
          <ul
            aria-label={`Payments ${series.direction === 'INCOME' ? 'from' : 'to'} ${series.name}`}
            className='-mx-4 mt-1 divide-y divide-border/60'
            // A payment opens inside the panel; a link opened in a new tab still goes to Transactions. Caught on the way
            // down, so the link's own navigation sees the click already handled.
            onClickCapture={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              const id =
                event.target instanceof Element &&
                event.target.closest('li')?.getAttribute('data-transaction-id');
              if (!id) return;
              event.preventDefault();
              onOpenPayment(id);
            }}
          >
            {transactions.slice(0, listedCount).map((transaction) => (
              <li key={transaction.id} data-transaction-id={transaction.id}>
                <TransactionListRow
                  transaction={transaction}
                  flush
                  link={{
                    to: '/transactions',
                    search: {recurringSeriesKey: series.key, transactionId: transaction.id},
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        {query.data && <LoadMore query={listMore} />}
      </section>
    </section>
  );
}

/** A fixed price's runs, newest first, with what each changed by; nothing while the price never changed. */
function PriceHistory({series}: {series: RecurringSeries}) {
  const runs = series.priceHistory;
  if (!runs || runs.length < 2) return null;
  const newest = [...runs].reverse();
  const period = (run: RecurringPriceRun, latest: boolean) => {
    if (latest && series.status !== 'ENDED') return `Since ${monthYear(run.from)}`;
    return monthYear(run.from) === monthYear(run.to)
      ? monthYear(run.from)
      : `${monthYear(run.from)} to ${monthYear(run.to)}`;
  };
  return (
    <section aria-labelledby='price-history-heading'>
      <h3 id='price-history-heading' className='text-card-title'>
        {series.direction === 'INCOME' ? 'Amount history' : 'Price history'}
      </h3>
      {/* One grid for every run, so prices and changes line up in columns. */}
      <ol className='mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3'>
        {newest.map((run, index) => {
          const before = newest[index + 1];
          const change = before ? toCents(run.amount) - toCents(before.amount) : 0;
          return (
            <li
              key={run.from}
              className='col-span-3 grid min-h-11 grid-cols-subgrid items-center border-b border-border/60 py-1.5'
            >
              {/* A large price leaves its dates less room; they wrap rather than lose the period. */}
              <span className='text-body-small text-muted-foreground'>
                {period(run, index === 0)} · {run.count} {run.count === 1 ? 'payment' : 'payments'}
              </span>
              <span className='text-right numeric text-body whitespace-nowrap'>
                {formatMoney(run.amount, series.currency)}
              </span>
              <span
                className={cn(
                  'text-right numeric text-body-small whitespace-nowrap',
                  'text-muted-foreground',
                  change > 0 && TONE_CLASS[riseTone(series)],
                )}
              >
                {change !== 0 &&
                  `${change > 0 ? '+' : '−'}${formatMoney(Math.abs(change) / 100, series.currency)}`}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

type PaymentPoint = {date: string; month: string; amount: number; index: number};

/** A varying amount's latest payments, oldest first, as the chart draws them. */
function chartPoints(series: RecurringSeries, transactions: BankTransaction[]): PaymentPoint[] {
  return (
    transactions
      .slice(0, CHART_SIZE)
      .reverse()
      .flatMap((tx) => {
        const date = tx.bookingDate ?? tx.transactionDate;
        return date
          ? [{date, month: chartMonth(date, series), amount: Math.abs(Number(tx.amount))}]
          : [];
      })
      // The list comes in payment-date order; the bars run by the booking date detection reads.
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((point, index) => ({...point, index}))
  );
}

/** A varying amount's latest payments as bars on one scale; the list below holds the exact values. */
function PaymentChart({
  series,
  points,
  note,
  onInspect,
}: {
  series: RecurringSeries;
  points: PaymentPoint[];
  note: PanelChartNote | undefined;
  onInspect: (index: number | null) => void;
}) {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  // Over more than a year a month name comes round again, so it carries its year.
  const monthFormat =
    differenceInCalendarMonths(
      parseCalendarDate(`${last.month}-01`),
      parseCalendarDate(`${first.month}-01`),
    ) >= 12
      ? 'MMM yy'
      : 'MMM';
  // Each labelled bar names the month it pays, once: a second payment in a month leaves its bar unlabelled.
  // The chart is panel-wide at most, so labels are spaced to fit there, counted back from the latest.
  const every = Math.ceil(points.length / (monthFormat === 'MMM' ? 6 : 4));
  const labelled = points.filter(({index}) => (points.length - 1 - index) % every === 0);
  const ticks = labelled
    .filter((point, at) => at === 0 || labelled[at - 1].month !== point.month)
    .map(({index}) => index);
  const amounts = points.map(({amount}) => amount);

  return (
    <section aria-labelledby='payment-chart-heading' className='grid grid-cols-1 gap-2'>
      <PanelChartTitle
        id='payment-chart-heading'
        title={`Last ${points.length} payments`}
        note={note}
      />
      <PanelBarChart
        rows={points.map(({amount}) => ({amount}))}
        series={[{key: 'amount', tone: series.direction === 'INCOME' ? 'in' : 'out'}]}
        currency={series.currency}
        label={`${points.length} payments from ${formatBankTransactionCompactDate(first.date)} to ${formatBankTransactionCompactDate(last.date)}, between ${formatMoney(Math.min(...amounts), series.currency)} and ${formatMoney(Math.max(...amounts), series.currency)}. The dashed line marks the usual amount, ${formatWholeMoney(series.typicalAmount, series.currency)}. The table below lists every payment.`}
        xLabel={(index) => format(parseCalendarDate(`${points[index].month}-01`), monthFormat)}
        xTicks={ticks}
        usual={Number(series.typicalAmount)}
        onInspect={onInspect}
      />
      <ChartTable
        caption={`Last ${points.length} payments`}
        columns={['Date', 'Amount']}
        rows={points.map(({date, amount, index}) => ({
          key: String(index),
          cells: [
            formatBankTransactionDate(date),
            signed(series, formatMoney(amount, series.currency)),
          ],
        }))}
      />
    </section>
  );
}
