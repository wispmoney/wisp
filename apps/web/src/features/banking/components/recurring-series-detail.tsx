import {Link} from '@tanstack/react-router';
import type {BankTransaction, RecurringSeries} from '@wisp/contracts';
import {differenceInCalendarMonths, format} from 'date-fns';
import {CircleAlert, CircleCheck, Clock, Link2, Link2Off, Repeat, RepeatOff} from 'lucide-react';
import {Fragment, useLayoutEffect, useRef, useState} from 'react';
import {Bar, BarChart, Cell, XAxis, type XAxisTickContentProps} from 'recharts';

import {LoadMore} from '@/components/shared/load-more';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Badge} from '@/components/ui/badge';
import {ChartContainer, ChartTooltip} from '@/components/ui/chart';
import {Skeleton} from '@/components/ui/skeleton';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney} from '@/features/dashboard/utils/money';
import {MerchantPanelButtons} from '@/features/merchants/components/merchant-detail';
import {cn} from '@/utils/cn';

import {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {RECURRING_CADENCE_LABELS} from '../types/recurring-series';
import {formatBankTransactionCompactDate} from '../utils/formatters';
import {
  formatAmount,
  formatMonthlyEquivalent,
  formatPriceChange,
  formatRelativeDays,
  isPast,
  paidMonth,
} from '../utils/recurring-format';
import {type PaymentPeriod, paymentPeriods} from '../utils/recurring-periods';
import {SeriesTile} from './recurring-series-tile';
import {TransactionListRow} from './transaction-list-row';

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
  const {continuation} = series;
  const isIncome = series.direction === 'INCOME';
  const monthly = formatMonthlyEquivalent(series, baseCurrency);
  const yearly = series.monthlyEquivalent !== null ? Number(series.monthlyEquivalent) * 12 : null;
  const variable = series.amountKind === 'VARIABLE';
  const state = [
    RECURRING_CADENCE_LABELS[series.cadence],
    series.hidden && 'Hidden',
    series.status === 'ENDED' && 'Ended',
    monthly,
  ].filter(Boolean);

  return (
    <section
      aria-label='Recurring payment details'
      className='@container relative grid grid-cols-1 gap-5'
      aria-busy={busy || undefined}
    >
      <MerchantPanelButtons backLabel='' onClose={onClose} closeLabel='Close details' />
      <header className='grid justify-items-center gap-2 text-center'>
        <SeriesTile series={series} className='size-14' />
        <h2 className='mt-1 max-w-full px-10 text-section-title leading-snug wrap-anywhere'>
          {series.name}
        </h2>
        <p
          className={cn(
            'max-w-full numeric text-3xl leading-tight font-medium tracking-tight wrap-anywhere',
            isIncome && 'text-success',
          )}
        >
          {isIncome && '+'}
          {formatAmount(series)}
        </p>
        <p className='flex flex-wrap justify-center gap-x-1.5 text-body-small text-muted-foreground'>
          {state.map((part, index) => (
            <Fragment key={index}>
              {index > 0 && <span aria-hidden>·</span>}
              <span className={cn(part === monthly && 'numeric')}>{part}</span>
            </Fragment>
          ))}
        </p>
        <Badges series={series} />
      </header>

      <dl className='grid grid-cols-1 overflow-hidden rounded-lg border bg-card @xs:grid-cols-2 [&>div+div]:border-t @xs:[&>div:nth-child(2)]:border-t-0 @xs:[&>div:nth-child(even)]:border-l'>
        <Fact
          label={
            isPast(series)
              ? 'Last paid'
              : `Next · ${formatRelativeDays(series.nextExpectedDate, asOf)}`
          }
          value={
            isPast(series)
              ? formatBankTransactionCompactDate(series.lastDate)
              : format(parseCalendarDate(series.nextExpectedDate), 'EEE d MMM')
          }
        />
        {/* A varying series' range is a badge above, where it can wrap; a fact holds one amount. */}
        {/* Estimates are whole amounts, and their "about" sits in the label, so the largest still fits a phone. */}
        <Fact
          label={variable ? 'Usually about' : 'Price'}
          value={
            variable
              ? formatWholeMoney(series.typicalAmount, series.currency)
              : formatMoney(series.typicalAmount, series.currency)
          }
          numeric
        />
        {/* A yearly total is whole amounts too; they also keep large totals on one line. */}
        <Fact
          label={variable ? 'A year, about' : 'A year'}
          value={yearly === null ? '—' : formatWholeMoney(yearly, baseCurrency)}
          numeric
        />
        <Fact
          label={`Since ${format(parseCalendarDate(series.firstDate), 'MMM yyyy')}`}
          value={`${series.transactionCount} ${series.transactionCount === 1 ? 'payment' : 'payments'}`}
        />
      </dl>

      <div className={GROUP}>
        {continuation && (
          <button
            type='button'
            // Stays focusable while saving, so focus is still here when the series changes.
            aria-disabled={busy}
            onClick={() =>
              !busy &&
              void update({
                kind: 'linked',
                key: series.key,
                linked: !continuation.linked,
                previousName: continuation.previousName,
              })
            }
            className={ACTION_ROW}
          >
            {continuation.linked ? (
              <Link2Off aria-hidden className='size-5 shrink-0 text-muted-foreground' />
            ) : (
              <Link2 aria-hidden className='size-5 shrink-0 text-muted-foreground' />
            )}
            <span className='min-w-0 flex-1'>
              <span className='block font-medium'>
                {continuation.linked ? 'Unlink earlier payments' : 'Link earlier payments'}
              </span>
              <span className='mt-0.5 block text-body-small wrap-anywhere text-muted-foreground'>
                {saving?.kind === 'linked' ? (
                  'Saving…'
                ) : (
                  <>
                    {continuation.linked ? 'Joined with ' : 'Kept apart from '}
                    <span className='text-foreground'>{continuation.previousName}</span>,{' '}
                    <span className='whitespace-nowrap'>
                      {monthRange(continuation.previousFirstDate, continuation.previousLastDate)}
                    </span>
                  </>
                )}
              </span>
            </span>
          </button>
        )}
        <button
          type='button'
          aria-disabled={busy}
          onClick={() =>
            !busy && void update({kind: 'hidden', key: series.key, hidden: !series.hidden})
          }
          className={ACTION_ROW}
        >
          {series.hidden ? (
            <Repeat aria-hidden className='size-5 shrink-0 text-muted-foreground' />
          ) : (
            <RepeatOff aria-hidden className='size-5 shrink-0 text-muted-foreground' />
          )}
          <span className='min-w-0 flex-1'>
            <span className='block font-medium'>
              {series.hidden ? 'Count as recurring again' : 'Not recurring'}
            </span>
            <span className='mt-0.5 block text-body-small text-muted-foreground'>
              {saving?.kind === 'hidden' && 'Saving…'}
              {saving?.kind !== 'hidden' &&
                (series.hidden
                  ? 'Put it back in your bills and totals'
                  : 'Leave it out of your bills and totals')}
            </span>
          </span>
        </button>
      </div>

      <PaymentHistory series={series} asOf={asOf} onOpenPayment={onOpenPayment} />
    </section>
  );
}

const GROUP = 'divide-y overflow-hidden rounded-lg border bg-card';
const ACTION_ROW =
  'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-disabled:opacity-50';

/** "Apr–Aug 2026", or "Nov 2025–Feb 2026" across a new year. */
function monthRange(first: string, last: string) {
  const [from, to] = [parseCalendarDate(first), parseCalendarDate(last)];
  if (format(from, 'yyyy-MM') === format(to, 'yyyy-MM')) return format(to, 'MMM yyyy');
  return from.getFullYear() === to.getFullYear()
    ? `${format(from, 'MMM')}–${format(to, 'MMM yyyy')}`
    : `${format(from, 'MMM yyyy')}–${format(to, 'MMM yyyy')}`;
}

function Badges({series}: {series: RecurringSeries}) {
  const items: React.ReactNode[] = [];
  if (series.flags.includes('HIGHER_THAN_USUAL'))
    items.push(
      <Badge key='high' variant='warning'>
        Last payment {formatMoney(series.latestAmount, series.currency)}, pricier than usual
      </Badge>,
    );
  if (series.priceChange)
    items.push(
      <Badge
        key='price'
        // A rise is worth a look, as the list's Pricier flag says; a drop is just news.
        variant={Number(series.priceChange.amount) > 0 ? 'warning' : 'secondary'}
        className='numeric'
      >
        Price {formatPriceChange(series.priceChange, series.currency)}
      </Badge>,
    );
  if (items.length === 0) return null;
  return <div className='mt-1 flex flex-wrap justify-center gap-2'>{items}</div>;
}

function Fact({label, value, numeric = false}: {label: string; value: string; numeric?: boolean}) {
  return (
    <div data-testid='recurring-fact' className='min-w-0 px-4 py-3'>
      <dt className='truncate text-label text-muted-foreground'>{label}</dt>
      <dd
        className={cn(
          'mt-0.5 text-body font-medium',
          numeric ? 'numeric whitespace-nowrap' : 'wrap-anywhere',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** Payments shown in the chart: the latest twelve, enough to see a price rise or a spike. */
const CHART_SIZE = 12;

function PaymentHistory({
  series,
  asOf,
  onOpenPayment,
}: {
  series: RecurringSeries;
  asOf: string;
  onOpenPayment: (transactionId: string) => void;
}) {
  const query = useGetRecurringPayments(series.key);
  const {data, isPending, error, refetch} = query;

  const transactions = data?.pages.flatMap((page) => page.transactions) ?? [];
  const total = data?.pages[data.pages.length - 1].total ?? series.transactionCount;
  const paymentList = () => {
    if (isPending) return <Skeleton className='h-40 rounded-lg' aria-label='Loading payments' />;
    if (!data)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load payments"
          error={error}
          onRetry={refetch}
        />
      );
    return (
      <>
        <ul
          aria-label={`Payments to ${series.name}`}
          className='divide-y overflow-hidden rounded-lg border bg-card'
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
          {transactions.map((transaction) => (
            <li key={transaction.id} data-transaction-id={transaction.id}>
              <TransactionListRow
                transaction={transaction}
                link={{
                  to: '/transactions',
                  search: {recurringSeriesKey: series.key, transactionId: transaction.id},
                }}
              />
            </li>
          ))}
        </ul>
        <LoadMore query={query} />
      </>
    );
  };
  const periods = data ? paymentPeriods(series, transactions, asOf) : null;
  return (
    <>
      {periods && <PaymentStatus series={series} periods={periods} />}
      {data && <PaymentChart series={series} transactions={transactions.slice(0, CHART_SIZE)} />}
      <section aria-label='Payments' className='grid grid-cols-1 gap-2'>
        <header className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pl-1'>
          <h3 className='text-card-title'>{total === 1 ? '1 payment' : `${total} payments`}</h3>
          <TextAction asChild className='-mr-2'>
            <Link to='/transactions' search={{recurringSeriesKey: series.key}}>
              Open in Transactions
            </Link>
          </TextAction>
        </header>
        {paymentList()}
      </section>
    </>
  );
}

const dayMonth = (date: string) => format(parseCalendarDate(date), 'd MMM');

/** Last, this and next period at a glance: paid, late or still to come. */
function PaymentStatus({series, periods}: {series: RecurringSeries; periods: PaymentPeriod[]}) {
  const income = series.direction === 'INCOME';
  const words = (period: PaymentPeriod) => {
    const {state, paid, due, late} = period;
    const total = paid.length + due.length;
    if (state === 'late')
      return {
        status: 'Late',
        detail:
          total === 1
            ? `${income ? 'Expected' : 'Due'} ${dayMonth(due[0])}`
            : `${late} of ${total} late`,
      };
    if (state === 'due') {
      let detail = due.length === 1 ? dayMonth(due[0]) : `${due.length} payments`;
      if (paid.length > 0) detail = `${paid.length} of ${total} ${income ? 'received' : 'paid'}`;
      return {status: income ? 'To come' : 'To pay', detail};
    }
    if (state === 'paid')
      return {
        status: income ? 'Received' : 'Paid',
        detail: paid.length === 1 ? dayMonth(paid[0]) : `${paid.length} payments`,
      };
    return {status: state === 'before' ? 'Not started' : 'No payment', detail: ''};
  };
  return (
    <ol
      aria-label='Payment status'
      className='grid grid-cols-3 divide-x overflow-hidden rounded-lg border bg-card'
    >
      {periods.map((period) => {
        const {status, detail} = words(period);
        const Icon = {paid: CircleCheck, late: CircleAlert, due: Clock, none: null, before: null}[
          period.state
        ];
        return (
          <li
            key={period.label}
            aria-current={period.current ? 'date' : undefined}
            className={cn('min-w-0 px-3 py-3', period.current && 'wash-hover')}
          >
            <p
              className={cn(
                'truncate text-label',
                period.current ? 'font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              {period.label}
            </p>
            <p
              className={cn(
                'mt-1 flex items-center gap-1.5 text-body font-medium',
                period.state === 'late' && 'text-warning',
                (period.state === 'none' || period.state === 'before') && 'text-muted-foreground',
              )}
            >
              {Icon && (
                <Icon
                  aria-hidden
                  className={cn(
                    'size-4 shrink-0',
                    period.state === 'paid' && 'text-success',
                    period.state === 'due' && 'text-muted-foreground',
                  )}
                />
              )}
              <span className='min-w-0 wrap-anywhere'>{status}</span>
            </p>
            {detail && (
              <p className='mt-0.5 text-body-small wrap-anywhere text-muted-foreground'>{detail}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The latest payments as bars on one scale; the list below holds the exact values. */
function PaymentChart({
  series,
  transactions,
}: {
  series: RecurringSeries;
  transactions: BankTransaction[];
}) {
  const points = [...transactions]
    .reverse()
    .flatMap((tx) => {
      const date = tx.bookingDate ?? tx.transactionDate;
      return date
        ? [{date, month: paidMonth(date, series), amount: Math.abs(Number(tx.amount))}]
        : [];
    })
    // The list comes in payment-date order; the bars run by the booking date detection reads.
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((point, index) => ({...point, index}));
  if (points.length < 2) return null;
  const unusualIndex = series.flags.includes('HIGHER_THAN_USUAL') ? points.length - 1 : -1;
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

  return (
    <section aria-label='Payment history' className='grid grid-cols-1 gap-2'>
      <h3 className='px-1 text-card-title'>Last {points.length} payments</h3>
      <div className='rounded-lg border bg-card px-2 pt-3 pb-2'>
        <ChartContainer
          className='aspect-auto h-32 w-full'
          config={{amount: {color: 'var(--color-chart-primary)'}}}
          role='img'
          aria-label={`${points.length} payments from ${formatBankTransactionCompactDate(first.date)} to ${formatBankTransactionCompactDate(last.date)}, between ${formatMoney(Math.min(...points.map((p) => p.amount)), series.currency)} and ${formatMoney(Math.max(...points.map((p) => p.amount)), series.currency)}.`}
        >
          <BarChart
            data={points}
            margin={{left: 0, right: 0, top: 4, bottom: 0}}
            barCategoryGap='22%'
          >
            <XAxis
              dataKey='index'
              ticks={ticks}
              interval={0}
              tickLine={false}
              axisLine={false}
              tick={({x, y, payload, width}: XAxisTickContentProps) => (
                <EdgeLabel
                  x={Number(x)}
                  y={Number(y)}
                  width={Number(width)}
                  label={format(
                    parseCalendarDate(`${points[Number(payload.value)].month}-01`),
                    monthFormat,
                  )}
                />
              )}
            />
            <ChartTooltip
              cursor={{fill: 'var(--color-foreground)', fillOpacity: 0.05}}
              content={({active, payload}) => {
                const point = payload?.[0]?.payload as (typeof points)[number] | undefined;
                if (!active || !point) return null;
                return (
                  <div className='grid gap-0.5 rounded-md border bg-card p-2 text-body-small shadow-sm'>
                    <span className='text-muted-foreground'>
                      {formatBankTransactionCompactDate(point.date)}
                    </span>
                    <span className='numeric font-semibold'>
                      {formatMoney(point.amount, series.currency)}
                    </span>
                  </div>
                );
              }}
            />
            <Bar dataKey='amount' isAnimationActive={false}>
              {points.map((point, index) => (
                <Cell
                  key={`${point.date}-${index}`}
                  fill={index === unusualIndex ? 'var(--color-warning)' : 'var(--color-amount)'}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      </div>
    </section>
  );
}

/**
 * A month label centred on its bar, moved inward only as far as needed: the chart cuts off what passes its edges.
 */
function EdgeLabel({x, y, width, label}: {x: number; y: number; width: number; label: string}) {
  const ref = useRef<SVGTextElement>(null);
  const [textWidth, setTextWidth] = useState(0);
  useLayoutEffect(() => setTextWidth(ref.current?.getComputedTextLength() ?? 0), [label]);
  const left = Math.max(0, Math.min(x - textWidth / 2, width - textWidth));
  return (
    <text
      ref={ref}
      x={left}
      y={y}
      dy='0.71em'
      className='recharts-cartesian-axis-tick-value fill-muted-foreground'
    >
      {label}
    </text>
  );
}
