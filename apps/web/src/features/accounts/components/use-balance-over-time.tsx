import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {Tabs} from '@/components/core/tabs';
import {useGetBankBalanceTrend} from '@/features/banking/api/use-get-bank-balance-trend';
import {type LineWords, ReadingLine} from '@/features/banking/components/reading-line';
import {Comparison, DELTA, DeltaBone} from '@/features/banking/components/spending-comparison';
import {useReadDay} from '@/features/banking/hooks/use-read-day';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {type ReadingDay, sampleDay} from '@/features/banking/utils/reading-days';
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
  account?: {id: string; coveredThrough?: string | null; isAskedAlone: boolean};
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
  account,
  isWaiting = false,
}: BalanceOverTime) {
  useFocusOpener();
  const today = useLocalDate();
  const {interval, from} = trendWindow(range, today, useMonthStartDay());
  const asksAlone = account?.isAskedAlone ?? false;
  const alone = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: !isWaiting && asksAlone,
    onlyAccount: account?.id,
  });
  const isAnsweredAlone = asksAlone && alone.data?.scope.through !== null;
  const together = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: !isWaiting && !isAnsweredAlone,
  });
  const read = isAnsweredAlone ? alone : together;
  const accepted = useFiguresCurrencyAccepted();
  const trend = account || accepted(read.data?.baseCurrency) ? read.data : undefined;
  const failure = useHeldFailure(read, {scope: `${range} ${today}`});
  const readings = balanceReadings(trend, {
    counted,
    now,
    coveredThrough: account?.coveredThrough,
  });
  const {currency, days, since} = readings;
  const readDay = useReadDay(days, null, pickedDay, {picksRest: true});
  const day = readDay.isRead ? days.find(({date}) => date === readDay.day?.date) : undefined;
  const reading = day ? readings.on(day) : readings.atRest;
  const isKnownAtAll = days.some(({known}) => known);

  const dateLabel = (date: string) => datedRangeLabel(date, date, today);
  const soFar = (day: ReadingDay) => (day.isRunning ? ' so far' : '');
  const spanOf = (day: ReadingDay) =>
    datedRangeLabel(day.from ?? day.date, day.date, today) + soFar(day);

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
  const noDataAfter = (day: ReadingDay) =>
    day.carriedOn ? `No data after ${dateLabel(account!.coveredThrough!)}` : undefined;
  const deltaWords = () => {
    if (!trend) return failure ? null : <DeltaBone />;
    if (day?.carriedOn) return noDataAfter(day);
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

  const longestIn = (year: string) => sampleDay(`${year}-09-28`, {from: `${year}-09-20`});
  const only = (day: ReadingDay) => `Transactions, ${spanOf(day)}`;
  const words: LineWords = {
    chart: `${subject} at the end of each ${interval}`,
    spoken: (amount) => `${subject.toLowerCase()} ${amount}`,
    compared: since ? `on ${dateLabel(since)}` : '',
    only,
    longest: [
      {day: longestIn('2025'), only},
      {day: {...longestIn(today.slice(0, 4)), isRunning: true}, only},
    ],
    row: (day) => dateLabel(day.date) + soFar(day),
    tableTitles: ['Day by day', 'Month by month'],
    noChart: account && 'No balance known yet',
    table: {
      title: interval === 'day' ? 'Day by day' : 'Month by month',
      caption: `${subject} at the end of each ${interval}`,
      columns: {through: 'Balance', change: 'Change'},
      noData: 'Not known',
      whyNoChange: noDataAfter,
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
      isRunning={days[days.length - 1]?.isRunning}
      nameOf={dateLabel}
      zero='when-near'
      pageStep={interval === 'day' ? 7 : undefined}
      hasNoChart={!isKnownAtAll}
    />
  );
  const drawn =
    failure && !trend ? (
      <HoldRoom room={[chart(true)]}>
        <FailedLoad title={FAILED} failure={failure} />
      </HoldRoom>
    ) : (
      chart(!trend)
    );

  return {
    scope: days.length > 0 ? trend?.scope : undefined,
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
      </>
    ),
  };
}
