import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {Tabs} from '@/components/core/tabs';
import {useGetBankBalanceTrend} from '@/features/banking/api/use-get-bank-balance-trend';
import {type LineWords, ReadingLine} from '@/features/banking/components/reading-line';
import {Comparison, DELTA, DeltaBone} from '@/features/banking/components/spending-comparison';
import {useReadDay} from '@/features/banking/hooks/use-read-day';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {POINT_TABLES, balancesLineRoom, transactionsIn} from '@/features/banking/utils/line-room';
import {currenciesOf, lacksRateFor, lineStopsAfter} from '@/features/banking/utils/missing-rates';
import {ownerMonthStart} from '@/features/banking/utils/owner-months';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {ROOM_CENTS} from '@/features/banking/utils/spending-days';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {useFocusOpener} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {datedRangeLabel} from '@/utils/day-labels';

import {type BalanceRange, trendWindow} from '../utils/balance-range';
import {type BalanceNow, type CountedAccount, balanceReadings} from '../utils/balance-readings';
import {TotalNotes} from './total-notes';

const WHY_IT_STOPS =
  'min-h-control content-center py-2 font-text text-control text-pretty wrap-anywhere text-ink-quiet';

const RANGES = [
  {value: '3m', label: '3M', spokenLabel: '3M, 3 months'},
  {value: '1y', label: '1Y', spokenLabel: '1Y, 1 year'},
  {value: 'all', label: 'All', spokenLabel: 'All time'},
] satisfies {value: BalanceRange; label: string; spokenLabel: string}[];

const FAILED = "Couldn't load your earlier balances";
const LONGEST_DATE = '28 Sep 2025';

type BalanceOverTime = {
  part: string;
  subject: 'Total balance' | 'Balance';
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  pickedDay: PickedDay;
  now: BalanceNow | undefined;
  counted: CountedAccount[];
  withoutRate?: string[];
  onlyAccount?: string;
  isWaiting?: boolean;
};

export function useBalanceOverTime({
  part,
  subject,
  range,
  onRange,
  pickedDay,
  now,
  counted,
  withoutRate = [],
  onlyAccount,
  isWaiting = false,
}: BalanceOverTime) {
  useFocusOpener();
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const {interval, from} = trendWindow(range, today, startDay);
  const read = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: !isWaiting,
    onlyAccount,
  });
  const accepted = useFiguresCurrencyAccepted();
  const trend = onlyAccount || accepted(read.data?.baseCurrency) ? read.data : undefined;
  const failure = useHeldFailure(read, {scope: `${range} ${today}`});
  const lastCovered = onlyAccount && trend?.scope.outOfDate[0]?.coveredThrough;
  const readings = balanceReadings(trend, {counted, now, coveredThrough: lastCovered});
  const {currency, days, since, noRateAfter} = readings;
  const lastWithTotal = noRateAfter && days.find(({date}) => date === noRateAfter.date);
  const readDay = useReadDay(days, lastWithTotal ?? null, pickedDay, {picksRest: true});
  const day = readDay.isRead ? days.find(({date}) => date === readDay.day?.date) : undefined;
  const reading = day ? readings.on(day) : readings.atRest;
  const isKnownAtAll = days.some(({known}) => known);

  const dateLabel = (date: string) => datedRangeLabel(date, date, today);
  const soFar = (day: ReadingDay) => (day.isRunning ? ' so far' : '');

  const comparison = (through: number, compared: number, since: string, unit: string) => (
    <Comparison
      moreIsGood
      joins='on'
      compared={compared}
      through={through}
      newAccounts={[]}
      currency={unit}
      names={String}
      against={{value: 'previous', name: since, title: since}}
    />
  );
  const deltaWords = () => {
    if (!trend) return failure ? null : <DeltaBone />;
    if (reading.noDataAfter) return `No data after ${dateLabel(reading.noDataAfter)}`;
    if (day?.lacksRate) return null;
    if (day && !day.known) return `No balance known for ${dateLabel(day.date)}`;
    const {cents, change} = reading;
    if (cents === null || !change || !reading.currency) return null;
    return comparison(cents, change.cents, dateLabel(change.since), reading.currency);
  };
  const roomCurrency = currency ?? now?.currency ?? 'EUR';
  const delta = (
    <HoldRoom
      room={[
        <p key='comparison' className={DELTA}>
          {comparison(0, ROOM_CENTS, LONGEST_DATE, roomCurrency)}
        </p>,
      ]}
    >
      <p className={DELTA}>{deltaWords()}</p>
    </HoldRoom>
  );

  const words: LineWords = {
    chart: `${subject} at the end of each ${interval}`,
    spoken: (amount) => `${subject.toLowerCase()} ${amount}`,
    compared: since ? `on ${dateLabel(since)}` : '',
    only: transactionsIn(today),
    ...balancesLineRoom({today, startDay}),
    row: (day) => dateLabel(day.date) + soFar(day),
    noChart: onlyAccount && 'No balance known yet',
    table: {
      title: POINT_TABLES[interval],
      caption: `${subject} at the end of each ${interval}`,
      columns: {through: 'Balance', change: 'Change'},
      noData: 'Not known',
    },
  };
  const chart = (isLoading: boolean): ReactNode => (
    <ReadingLine
      name='balance-chart'
      part={part}
      read={readDay}
      pickedDay={pickedDay}
      isLoading={isLoading}
      currency={currency}
      fallbackCurrency={roomCurrency}
      words={words}
      linksOf={({from, date}) => {
        const rows = {
          ...periodDrill(from ?? date, date),
          bankAccountIds: counted.map(({id}) => id),
        };
        return {only: rows, through: rows};
      }}
      isDated={interval !== 'day'}
      periodStart={interval === 'day' ? undefined : (date) => ownerMonthStart(date, startDay)}
      isRunning={days[days.length - 1]?.isRunning}
      nameOf={dateLabel}
      zero='when-near'
      pageStep={interval === 'day' ? 7 : undefined}
      hasNoChart={!isKnownAtAll}
    />
  );
  const whyItStops = noRateAfter && (
    <p className={WHY_IT_STOPS}>
      {lineStopsAfter(
        dateLabel(noRateAfter.date),
        lacksRateFor(currenciesOf(counted, noRateAfter.accounts)),
      )}
    </p>
  );
  const missing =
    withoutRate.length > 0 &&
    (!trend || whyItStops) &&
    lineStopsAfter(LONGEST_DATE, lacksRateFor(withoutRate));
  const drawn =
    failure && !trend ? (
      <HoldRoom room={[chart(true)]}>
        <FailedLoad title={FAILED} failure={failure} />
      </HoldRoom>
    ) : (
      chart(!trend)
    );

  return {
    day,
    days,
    reading,
    label: reading.date ? `${subject} on ${dateLabel(reading.date)}` : subject,
    isPicked: readDay.isPicked,
    isLoading: !trend && !failure,
    delta,
    line: (
      <>
        {drawn}
        <Tabs
          label='Balance range'
          value={range}
          onValueChange={(next) => {
            pickedDay.read(undefined);
            onRange(next as BalanceRange);
          }}
          items={RANGES}
        />
        <HoldRoom
          room={[
            missing && (
              <p key='missing' className={WHY_IT_STOPS}>
                {missing}
              </p>
            ),
          ]}
        >
          {whyItStops}
        </HoldRoom>
        {!onlyAccount && <TotalNotes scope={trend?.scope} />}
      </>
    ),
  };
}
