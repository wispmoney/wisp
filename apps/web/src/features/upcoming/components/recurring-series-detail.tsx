import type {RecurringPriceRun, RecurringSeries} from '@wisp/contracts';
import {format} from 'date-fns';
import {type ReactNode, type RefObject, useEffect, useRef, useState} from 'react';

import {LoadingBars, TableButton} from '@/components/charts/bars-frame';
import {ChartStage} from '@/components/charts/chart-stage';
import {FailedLoad} from '@/components/core/failed-load';
import {Figure} from '@/components/core/figure';
import {GivesWay} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {Identity, IdentityBones} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {OpenMessage} from '@/components/core/open-message';
import {PropertyGroup, PropertyRow, SteadyPropertyRow} from '@/components/core/property-row';
import {RowBones} from '@/components/core/row-bones';
import {Switch} from '@/components/core/switch';
import {FIRST_PANEL_ROWS, type PanelPaymentsRead} from '@/features/banking/api/use-panel-payments';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {PanelPayments} from '@/features/banking/components/panel-payments';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {
  formatAmount,
  formatEstimate,
  formatRelativeDays,
  riseTone,
  signed,
} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import type {Failure} from '@/hooks/use-held-failure';
import {withoutIbans} from '@/utils/account-numbers';
import {toCents} from '@/utils/cents';
import {cn} from '@/utils/cn';
import {countLabel} from '@/utils/count-label';
import {dayLabelSeenFrom} from '@/utils/day-labels';
import {DOT, dotted} from '@/utils/dotted';
import {longestOf} from '@/utils/figure-text';
import {unlessHidden} from '@/utils/hidden-amounts';
import {centsMoney, formatMoney, formatWholeMoney} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';
import {opensNewTab} from '@/utils/opens-new-tab';
import {scrollerOf} from '@/utils/scroller-of';

import type {SeriesUpdates} from '../api/use-update-recurring-series';
import {paidSince, paidSinceSentence} from '../utils/cancelling';
import {type PaymentPoint, chartTitle, drawingOf, pointsShown} from '../utils/payment-points';
import {monthYear, seriesWords} from '../utils/words';
import {CancelledAnswers} from './cancelled-answers';
import type {PaymentChart} from './payment-chart';
import {SeriesSwitches} from './series-switches';

const RISE = {negative: 'text-negative', positive: 'text-positive'} as const;

const weekday = (date: string) => format(parseCalendarDate(date), 'EEE d MMM');

type PanelBanks = {
  of: (item: MonthItem) => string[];
  isLoading: boolean;
  isReading: boolean;
};
export type PressedPayment = {id: string; order: string[]; top: number};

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
  payments: PanelPaymentsRead;
  points: PaymentPoint[];
  updates: SeriesUpdates;
  chart: {Chart: typeof PaymentChart | undefined; failure: Failure | undefined};
  onTable: () => void;
  onOpenPayment: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const main = useKnownCurrency();
  const {loaded} = payments;
  const isReading = payments.query.isFetching;
  const returnedTo = useRef<HTMLElement>(null);
  useEffect(() => {
    const pressed = pressedRef.current;
    if (!pressed) return;
    const {id, order, top} = pressed;
    const rowOf = (listed: string) =>
      root.current!.querySelector<HTMLElement>(`[data-transaction-id="${listed}"] a`);
    const at = order.indexOf(id);
    const nearest = [...order.slice(at + 1), ...order.slice(0, at).reverse()];
    const row = rowOf(id) ?? (isReading ? null : nearest.map(rowOf).find(Boolean)) ?? null;
    if (row !== returnedTo.current) {
      const scroller = scrollerOf(root.current!);
      if (scroller) scroller.scrollTop = top;
      row?.focus({preventScroll: true});
      returnedTo.current = row;
    }
    const forget = () => (pressedRef.current = null);
    const moves = ['keydown', 'pointerdown', 'wheel'];
    for (const move of moves) document.addEventListener(move, forget, true);
    return () => {
      for (const move of moves) document.removeEventListener(move, forget, true);
    };
  }, [pressedRef, loaded, isReading]);
  const [picked, setPicked] = useState<number | null>(null);
  const charted = pointsShown(series, payments.query.data && points);
  const [pointed, setPointed] = useState<number | null>(null);
  const read = pointed ?? picked;
  const point = read === null ? undefined : points[read];
  const figure = (cents: number) => signed(series, centsMoney(cents, series.currency));
  const usual = signed(series, formatAmount(series));
  const longest = longestOf(
    [usual, ...points.map(({cents}) => figure(cents))].map((text) => ({text})),
  );

  return (
    <div ref={root} className='flex flex-col'>
      <Identity
        mark={<SeriesMark series={series} size='identity' />}
        title={withoutIbans(series.name)}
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
          onTable={Chart && onTable}
        >
          {Chart && (
            <Chart
              series={series}
              points={points}
              picked={picked}
              onPick={setPicked}
              onPoint={setPointed}
            />
          )}
        </ChartSection>
      )}
      <PriceHistory series={series} />
      {awaited.isLoading && isWaiting(series, asOf) ? (
        <DetailBones series={series} baseCurrency={baseCurrency} asOf={asOf} awaited={awaited} />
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
          <PanelPayments
            withoutRecurring
            title={seriesWords(series.direction).title}
            noun={seriesWords(series.direction).rows}
            label={`${seriesWords(series.direction).title} ${series.direction === 'INCOME' ? 'from' : 'to'} ${withoutIbans(series.name)}`}
            count={series.transactionCount}
            main={main}
            payments={payments}
            linkToAll={{to: '/transactions', search: {recurringSeriesKey: series.key}}}
            linkTo={(id) => ({
              to: '/transactions',
              search: {recurringSeriesKey: series.key, transactionId: id},
            })}
            onPress={(id, event) => {
              if (opensNewTab(event)) return;
              event.preventDefault();
              pressedRef.current = {
                id,
                order: payments.listed.map((payment) => payment.id),
                top: scrollerOf(root.current!)?.scrollTop ?? 0,
              };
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
  const ended = cancellation ? `Cancelled ${dayLabelSeenFrom(cancellation.on, asOf)}` : 'Ended';
  return dotted([
    RECURRING_CADENCE_LABELS[cadence],
    categoryLabel(category ?? ''),
    status === 'ENDED' && ended,
  ]);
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
      <OpenMessage
        kind='warning'
        title='Money was still taken'
        detail={
          <GivesWay failure={updates.failures.answer.inPlace}>
            {paidSinceSentence(series, asOf)}
          </GivesWay>
        }
        action={<CancelledAnswers series={series} updates={updates} />}
      />
    </div>
  );
}

function ChartSection({
  count,
  series,
  payments: {query, failure},
  chartFailure,
  onTable,
  children,
}: {
  count: number;
  series: RecurringSeries;
  payments: PanelPaymentsRead;
  chartFailure: Failure | undefined;
  onTable: (() => void) | undefined;
  children: ReactNode;
}) {
  const instead = failure ? (
    <p className='py-3 text-detail text-ink-quiet'>The chart appears once they load</p>
  ) : (
    chartFailure && (
      <FailedLoad titleAs='h3' title="Couldn't load the chart" failure={chartFailure} />
    )
  );
  return (
    <PropertyGroup
      title={chartTitle(count)}
      action={<TableButton by='payment' onTable={query.data && !instead ? onTable : undefined} />}
      showsAction={!instead}
      data-payment-chart=''
    >
      <ChartStage
        loading={<LoadingBars tableInHeading {...drawingOf(series)} count={count} />}
        loadingLabel='Loading payments chart'
        instead={instead}
      >
        {query.data && children}
      </ChartStage>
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
                <span className='block text-detail'>
                  {countLabel(run.count, series.direction === 'INCOME' ? 'transaction' : 'payment')}
                </span>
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
                    {unlessHidden(
                      `${change > 0 ? '+' : '−'}${centsMoney(Math.abs(change), series.currency)}`,
                      change > 0 ? 'More than before' : 'Less than before',
                    )}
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

function DetailBones(facts: FactsProps) {
  return (
    <div role='status' aria-label='Loading details'>
      <div aria-hidden>
        <PropertyGroup>
          <FactRows {...facts} loading />
        </PropertyGroup>
        <PropertyGroup>
          {['w-48', 'w-32'].map((width) => (
            <Switch key={width} loading label={<WordBone className={width} />} waitsFor='Loading' />
          ))}
        </PropertyGroup>
        <PropertyGroup title={<WordBone className='w-20' />}>
          <RowBones count={FIRST_PANEL_ROWS} />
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

function FactRows({
  series,
  baseCurrency,
  asOf,
  awaited,
  loading = false,
}: FactsProps & {loading?: boolean}) {
  const {currency, typicalAmount, yearlyEquivalent, flags} = series;
  const isVariable = series.amountKind === 'VARIABLE';
  const yearly = isVariable ? formatEstimate : formatWholeMoney;
  const price = series.direction === 'INCOME' ? 'Amount' : 'Price';
  const words = seriesWords(series.direction);
  return (
    <>
      <WhenDue series={series} asOf={asOf} awaited={awaited} loading={loading} />
      {isVariable ? (
        <Fact loading={loading} label='Usually' value={formatWholeMoney(typicalAmount, currency)} />
      ) : (
        <Fact loading={loading} label={price} value={formatMoney(typicalAmount, currency)} />
      )}
      {flags.includes('HIGHER_THAN_USUAL') && (
        <Fact
          loading={loading}
          label={words.latest}
          value={
            <span className={RISE[riseTone(series)]}>
              {unlessHidden(
                `${formatMoney(series.latestAmount, currency)}${DOT}higher than usual`,
                'Higher than usual',
              )}
            </span>
          }
        />
      )}
      {yearlyEquivalent !== null && (
        <Fact loading={loading} label='Per year' value={yearly(yearlyEquivalent, baseCurrency)} />
      )}
      <Fact
        loading={loading}
        label={words.title}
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

const A_BANK = 'Example Bank';

function Fact({label, value, loading}: {label: string; value: ReactNode; loading: boolean}) {
  return (
    <SteadyPropertyRow
      label={label}
      value={value}
      longest={loading ? value : undefined}
      loading={loading}
    />
  );
}

function WhenDue({
  series,
  asOf,
  awaited,
  loading,
}: Omit<FactsProps, 'baseCurrency'> & {loading: boolean}) {
  const {nextExpectedDate: date, lastDate, status, flags} = series;
  const relative = formatRelativeDays(date, asOf);
  if (status === 'ENDED')
    return (
      <Fact
        loading={loading}
        label={seriesWords(series.direction).latest}
        value={weekday(lastDate)}
      />
    );
  if (flags.includes('LATE'))
    return (
      <Fact
        loading={loading}
        label='Expected'
        value={
          <span className='text-attention'>
            {weekday(date)}
            {DOT}
            {relative}
          </span>
        }
      />
    );
  if (isWaiting(series, asOf)) {
    const banks = loading
      ? [A_BANK]
      : awaited.of({id: series.key, series, date, kind: 'coming', cents: null});
    return (
      <Fact
        loading={loading}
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
    <Fact
      loading={loading}
      label={seriesWords(series.direction).next}
      value={
        <>
          {weekday(date)}
          <span className='text-ink-quiet'>
            {DOT}
            {relative}
          </span>
        </>
      }
    />
  );
}

export function RecurringBones() {
  return (
    <div role='status' aria-label='Loading details'>
      <div aria-hidden>
        <IdentityBones />
        <PropertyGroup>
          {['w-24', 'w-32', 'w-20'].map((width) => (
            <PropertyRow key={width} loading label={<WordBone className={width} />} />
          ))}
        </PropertyGroup>
        <PropertyGroup title={<WordBone className='w-20' />}>
          <RowBones count={FIRST_PANEL_ROWS} />
        </PropertyGroup>
      </div>
    </div>
  );
}
