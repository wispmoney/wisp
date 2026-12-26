import type {RecurringPriceRun, RecurringSeries} from '@wisp/contracts';
import {format} from 'date-fns';
import {type ReactNode, type RefObject, useLayoutEffect, useRef, useState} from 'react';

import {LoadingBars} from '@/components/charts/bars-frame';
import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom} from '@/components/core/figure';
import {FormMessage} from '@/components/core/form-message';
import {GivesWay} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {Identity} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {ListEnd} from '@/components/core/list-end';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {Switch} from '@/components/core/switch';
import {describeFailure} from '@/components/shared/load-failure';
import type {useListedTransactions} from '@/features/banking/api/use-listed-transactions';
import {PaymentMark, SeriesMark} from '@/features/banking/components/merchant-mark';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {
  formatAmount,
  formatRelativeDays,
  riseTone,
  signed,
} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {drawTransaction} from '@/features/transactions/components/transaction-drawing';
import {useListedAmounts} from '@/features/transactions/hooks/use-listed-amounts';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';
import {centsMoney, formatMoney, formatWholeMoney, toCents} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';
import {opensNewTab} from '@/utils/opens-new-tab';
import {scrollerOf} from '@/utils/scroller-of';

import type {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import type {SeriesUpdates} from '../api/use-update-recurring-series';
import {paidSince, paidSinceSentence} from '../utils/cancelling';
import {type PaymentPoint, chartTitle, drawingOf, pointsShown} from '../utils/payment-points';
import {monthYear, paymentsLabel, shortDay} from '../utils/words';
import {CancelledAnswers} from './cancelled-answers';
import type {PaymentChart} from './payment-chart';
import {SeriesSwitches} from './series-switches';

const FIRST_ROWS = 10;
const RISE = {warning: 'text-attention', success: 'text-positive'} as const;

const weekday = (date: string) => format(parseCalendarDate(date), 'EEE d MMM');

export type ShownPayments = ReturnType<typeof useListedTransactions> & {
  query: ReturnType<typeof useGetRecurringPayments>;
  failure: Failure | undefined;
};

export type PanelBanks = {
  of: (item: MonthItem) => string[];
  isLoading: boolean;
  isReading: boolean;
};
export type PressedPayment = {id: string; top: number};

export function RecurringSeriesDetail({
  pressedRef,
  series,
  opened,
  baseCurrency,
  asOf,
  awaited,
  payments,
  points,
  updates,
  chart: {Chart, failure: chartFailure},
  onTable,
  onOpenPayment,
}: {
  pressedRef: RefObject<PressedPayment | null>;
  series: RecurringSeries;
  opened: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  awaited: PanelBanks;
  payments: ShownPayments;
  points: PaymentPoint[];
  updates: SeriesUpdates;
  chart: {Chart: typeof PaymentChart | undefined; failure: Failure | undefined};
  onTable: () => void;
  onOpenPayment: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!pressedRef.current) return;
    const {id, top} = pressedRef.current;
    pressedRef.current = null;
    const scroller = scrollerOf(root.current!);
    if (scroller) scroller.scrollTop = top;
    root
      .current!.querySelector<HTMLElement>(`[data-transaction-id="${id}"] a`)
      ?.focus({preventScroll: true});
  }, [pressedRef]);
  const [picked, setPicked] = useState<number | null>(null);
  const charted = pointsShown(series, payments.query.data && points);
  const point = picked === null ? undefined : points[picked];
  const figure = (cents: number) => signed(series, centsMoney(cents, series.currency));
  const usual = signed(series, formatAmount(series));
  const longest = longestOf(
    [usual, ...points.map(({cents}) => figure(cents))].map((text) => ({text})),
  );

  return (
    <div ref={root} className='flex flex-col'>
      <Identity
        mark={<SeriesMark series={series} size='identity' />}
        title={series.name}
        caption={
          <HoldRoom
            as='text'
            room={
              series.direction === 'EXPENSE'
                ? [captionOf({...series, status: 'ENDED', cancellation: cancelledOn(asOf)}, asOf)]
                : []
            }
          >
            {captionOf(series, asOf)}
          </HoldRoom>
        }
        amount={
          <Figure
            size='figure'
            longest={longest}
            className={series.direction === 'INCOME' ? 'text-positive' : 'text-ink'}
          >
            {point ? figure(point.cents) : usual}
          </Figure>
        }
      />
      {paidSince(series).length > 0 && (
        <PaidSinceCancelling series={series} asOf={asOf} updates={updates} />
      )}
      {charted > 0 && (
        <ChartSection
          count={charted}
          series={series}
          payments={payments}
          chartFailure={chartFailure}
        >
          {Chart && (
            <Chart
              series={series}
              points={points}
              picked={picked}
              onPick={setPicked}
              onTable={onTable}
            />
          )}
        </ChartSection>
      )}
      <PriceHistory series={series} />
      {awaited.isLoading && isWaiting(series, asOf) ? (
        <DetailBones />
      ) : (
        <>
          <SeriesFacts
            series={series}
            opened={opened}
            baseCurrency={baseCurrency}
            asOf={asOf}
            awaited={awaited}
          />
          <SeriesSwitches series={series} asOf={asOf} updates={updates} />
          <PaymentRows
            series={series}
            payments={payments}
            onOpen={(id) => {
              pressedRef.current = {id, top: scrollerOf(root.current!)?.scrollTop ?? 0};
              onOpenPayment(id);
            }}
          />
        </>
      )}
    </div>
  );
}

const cancelledOn = (day: string) => ({on: day, paidSince: [], answered: []});

function captionOf({cadence, category, status, cancellation}: RecurringSeries, asOf: string) {
  const ended = cancellation ? `Cancelled ${shortDay(cancellation.on, asOf)}` : 'Ended';
  return [
    RECURRING_CADENCE_LABELS[cadence],
    categoryLabel(category ?? ''),
    status === 'ENDED' && ended,
  ]
    .filter(Boolean)
    .join(' · ');
}

function PaidSinceCancelling({
  series,
  asOf,
  updates,
}: {
  series: RecurringSeries;
  asOf: string;
  updates: SeriesUpdates;
}) {
  return (
    <div data-paid-since='' className='pb-3'>
      <FormMessage
        message={{
          kind: 'warning',
          title: 'Money was still taken',
          text: (
            <GivesWay failure={updates.failures.answer.inPlace} announced={false}>
              {paidSinceSentence(series, asOf)}
            </GivesWay>
          ),
          action: <CancelledAnswers series={series} updates={updates} />,
        }}
      />
    </div>
  );
}

function ChartSection({
  count,
  series,
  payments: {query, failure},
  chartFailure,
  children,
}: {
  count: number;
  series: RecurringSeries;
  payments: ShownPayments;
  chartFailure: Failure | undefined;
  children: ReactNode;
}) {
  const isDrawn = Boolean(query.data && children);
  const isLoading = !failure && !chartFailure;
  return (
    <PropertyGroup title={chartTitle(count)} data-payment-chart=''>
      {isDrawn ? (
        children
      ) : (
        <div className='grid *:col-start-1 *:row-start-1'>
          <div aria-hidden={!isLoading} className={cn(!isLoading && 'invisible')}>
            <LoadingBars {...drawingOf(series)} count={count} />
          </div>
          {failure && (
            <p className='py-3 text-detail text-ink-quiet'>
              The chart appears once the payments load
            </p>
          )}
          {!failure && chartFailure && (
            <FailedLoad titleAs='h3' title="Couldn't load the chart" failure={chartFailure} />
          )}
          {isLoading && (
            <p role='status' className='sr-only'>
              Loading payments chart
            </p>
          )}
        </div>
      )}
    </PropertyGroup>
  );
}

function PriceHistory({series}: {series: RecurringSeries}) {
  const runs = series.priceHistory;
  if (!runs || runs.length < 2) return null;
  const newest = [...runs].reverse();
  const period = ({from, to}: RecurringPriceRun, goesOn: boolean) => {
    const [first, last] = [monthYear(from), monthYear(to)];
    if (goesOn) return `Since ${first}`;
    return first === last ? first : `${first} to ${last}`;
  };
  return (
    <PropertyGroup
      title={series.direction === 'INCOME' ? 'Amount history' : 'Price history'}
      data-price-history=''
    >
      {newest.map((run, index) => {
        const before = newest[index + 1];
        const change = before ? toCents(run.amount) - toCents(before.amount) : 0;
        return (
          <PropertyRow
            key={run.from}
            label={
              <>
                <HoldRoom
                  as='text'
                  room={index === 0 ? [true, false].map((goesOn) => period(run, goesOn)) : []}
                >
                  {period(run, index === 0 && series.status !== 'ENDED')}
                </HoldRoom>
                <span className='block text-detail'>{paymentsLabel(run.count)}</span>
              </>
            }
            value={
              <span className='block text-right tabular-nums'>
                {formatMoney(run.amount, series.currency)}
                {change !== 0 && (
                  <span
                    className={cn(
                      'block text-detail',
                      change > 0 ? RISE[riseTone(series)] : 'text-ink-quiet',
                    )}
                  >
                    {change > 0 ? '+' : '−'}
                    {centsMoney(Math.abs(change), series.currency)}
                  </span>
                )}
              </span>
            }
          />
        );
      })}
    </PropertyGroup>
  );
}

function DetailBones() {
  return (
    <div role='status' aria-label='Loading details'>
      <div aria-hidden>
        <PropertyGroup>
          {['w-20', 'w-12', 'w-16', 'w-20'].map((width, index) => (
            <PropertyRow key={index} loading label={<WordBone className={width} />} />
          ))}
        </PropertyGroup>
        <PropertyGroup>
          {['w-48', 'w-32'].map((width) => (
            <Switch key={width} loading label={<WordBone className={width} />} waitsFor='Loading' />
          ))}
        </PropertyGroup>
        <PropertyGroup title={<WordBone className='w-20' />}>
          <RowBones count={FIRST_ROWS} />
        </PropertyGroup>
      </div>
    </div>
  );
}

const isWaiting = ({nextExpectedDate, flags, status}: RecurringSeries, asOf: string) =>
  status === 'ACTIVE' && nextExpectedDate < asOf && !flags.includes('LATE');

type FactsProps = {
  series: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  awaited: PanelBanks;
};

function SeriesFacts({opened, ...now}: FactsProps & {opened: RecurringSeries}) {
  return (
    <PropertyGroup data-facts=''>
      <HoldRoom room={[<FactRows key='opened' {...now} series={opened} />]}>
        <FactRows {...now} />
      </HoldRoom>
    </PropertyGroup>
  );
}

function FactRows({series, baseCurrency, asOf, awaited}: FactsProps) {
  const {currency, typicalAmount, monthlyEquivalent, flags} = series;
  const isVariable = series.amountKind === 'VARIABLE';
  const price = series.direction === 'INCOME' ? 'Amount' : 'Price';
  return (
    <>
      <WhenDue series={series} asOf={asOf} awaited={awaited} />
      {isVariable ? (
        <PropertyRow label='Usually' value={formatWholeMoney(typicalAmount, currency)} />
      ) : (
        <PropertyRow label={price} value={formatMoney(typicalAmount, currency)} />
      )}
      {flags.includes('HIGHER_THAN_USUAL') && (
        <PropertyRow
          label='Latest payment'
          value={
            <span className={RISE[riseTone(series)]}>
              {formatMoney(series.latestAmount, currency)} · higher than usual
            </span>
          }
        />
      )}
      {monthlyEquivalent !== null && (
        <PropertyRow
          label='Per year'
          value={`${isVariable ? 'about ' : ''}${formatWholeMoney(Number(monthlyEquivalent) * 12, baseCurrency)}`}
        />
      )}
      <PropertyRow
        label='Payments'
        value={
          <>
            {series.transactionCount}
            <span className='text-ink-quiet'> since {monthYear(series.firstDate)}</span>
          </>
        }
      />
    </>
  );
}

function WhenDue({series, asOf, awaited}: Omit<FactsProps, 'baseCurrency'>) {
  const {nextExpectedDate: date, lastDate, status, flags} = series;
  const relative = formatRelativeDays(date, asOf);
  if (status === 'ENDED') return <PropertyRow label='Latest payment' value={weekday(lastDate)} />;
  if (flags.includes('LATE'))
    return (
      <PropertyRow
        label='Expected'
        value={
          <span className='text-attention'>
            {weekday(date)} · {relative}
          </span>
        }
      />
    );
  if (isWaiting(series, asOf)) {
    const banks = awaited.of({id: series.key, series, date, kind: 'coming', cents: null});
    return (
      <PropertyRow
        label='Expected'
        value={
          <>
            {weekday(date)}
            {banks.length > 0 && (
              <span className='block text-ink-quiet'>{noDataYet(banks)[0].text}</span>
            )}
          </>
        }
      />
    );
  }
  return (
    <PropertyRow
      label='Next payment'
      value={
        <>
          {weekday(date)}
          <span className='text-ink-quiet'> · {relative}</span>
        </>
      }
    />
  );
}

function PaymentRows({
  series,
  payments: {query, listed, more, failure},
  onOpen,
}: {
  series: RecurringSeries;
  payments: ShownPayments;
  onOpen: (id: string) => void;
}) {
  const isIncome = series.direction === 'INCOME';
  const pages = query.data?.pages;
  const total = pages?.[pages.length - 1].total ?? series.transactionCount;
  const {items, longest} = useListedAmounts(listed);
  return (
    <PropertyGroup
      title='Payments'
      action={
        <TextLink to='/transactions' search={{recurringSeriesKey: series.key}}>
          All {total.toLocaleString()}
        </TextLink>
      }
    >
      {!query.data && !failure && (
        <div role='status' aria-label='Loading payments'>
          <RowBones count={Math.min(FIRST_ROWS, total)} />
        </div>
      )}
      {failure && (
        <FailedLoad titleAs='h3' showsCode title="Couldn't load payments" failure={failure} />
      )}
      {query.data && (
        <>
          <FigureRoom as='column' longest={longest}>
            <ul
              aria-label={`Payments ${isIncome ? 'from' : 'to'} ${series.name}`}
              className='flex flex-col'
            >
              {items.map(({transaction, second}) => (
                <li
                  key={transaction.id}
                  data-transaction-id={transaction.id}
                  className='@container/rows min-h-row'
                >
                  <RowLink
                    look='list'
                    to='/transactions'
                    search={{recurringSeriesKey: series.key, transactionId: transaction.id}}
                    onClick={(event) => {
                      if (opensNewTab(event)) return;
                      event.preventDefault();
                      onOpen(transaction.id);
                    }}
                    leading={<PaymentMark transaction={transaction} />}
                    {...drawTransaction({
                      transaction,
                      account: null,
                      isAccountAwaited: false,
                      second,
                      dateInDetail: formatBankTransactionCompactDate(transaction.date),
                    })}
                  />
                </li>
              ))}
            </ul>
          </FigureRoom>
          <ListEnd
            pages={more}
            loaded={listed.length}
            total={total}
            pageSize={FIRST_ROWS}
            noun='payments'
            failure={more.isFetchNextPageError ? describeFailure(more.error).description : null}
          />
        </>
      )}
    </PropertyGroup>
  );
}
