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
import {useFocusOpener} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {datedRangeLabel} from '@/utils/day-labels';

import {type BalanceLineDay, accountBalanceLine, totalBalanceLine} from '../utils/balance-line';
import {type BalanceRange, trendWindow} from '../utils/balance-range';

const RANGES = [
  {value: '3m', label: '3M', spokenLabel: '3M, 3 months'},
  {value: '1y', label: '1Y', spokenLabel: '1Y, 1 year'},
  {value: 'all', label: 'All', spokenLabel: 'All time'},
] satisfies {value: BalanceRange; label: string; spokenLabel: string}[];

const FAILED = "Couldn't load your earlier balances";
const NO_DAYS: BalanceLineDay[] = [];
const NO_ACCOUNTS: {id: string; currency: string}[] = [];
const LONGEST_DATE = '28 Sep 2025';

type BalanceOverTime = {
  part: string;
  subject: 'Total balance' | 'Balance';
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  pickedDay: PickedDay;
  now: {cents: number | null; currency: string} | undefined;
  account?: {id: string; coveredThrough?: string | null; isAskedAlone: boolean};
  shown?: {id: string; currency: string}[];
  isWaiting?: boolean;
};

export function useBalanceOverTime({
  part,
  subject,
  range,
  onRange,
  pickedDay,
  now,
  account,
  shown = NO_ACCOUNTS,
  isWaiting = false,
}: BalanceOverTime) {
  useFocusOpener();
  const today = useLocalDate();
  const {interval, from} = trendWindow(range, today);
  const read = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: !isWaiting,
    onlyAccount: account?.isAskedAlone ? account.id : undefined,
  });
  const accepted = useFiguresCurrencyAccepted();
  const trend = account || accepted(read.data?.baseCurrency) ? read.data : undefined;
  const failure = useHeldFailure(read, {scope: `${range} ${today}`});
  const line =
    trend &&
    (account
      ? {...accountBalanceLine(trend, account.id, account.coveredThrough), currency: now!.currency}
      : totalBalanceLine(trend, shown, now?.currency));
  const currency = line?.currency ?? (account ? now!.currency : null);
  const days = line?.days ?? NO_DAYS;
  const readDay = useReadDay(days, null, pickedDay, {picksRest: true});
  const day = days.find(({date}) => date === readDay.day?.date);
  const isKnownAtAll = days.some(({known}) => known);

  const dateLabel = (date: string) => datedRangeLabel(date, date, today);
  const soFar = (day: ReadingDay) => (day.isRunning ? ' so far' : '');
  const spanOf = (day: ReadingDay) =>
    datedRangeLabel(day.from ?? day.date, day.date, today) + soFar(day);

  const comparison = (
    one: Pick<ReadingDay, 'through' | 'compared'>,
    date: string,
    unit: string,
  ) => (
    <Comparison
      moreIsGood
      joins='on'
      compared={one.compared}
      through={one.through}
      newAccounts={[]}
      currency={unit}
      names={String}
      against={{value: 'previous', name: date, title: date}}
    />
  );
  const noDataAfter = (day: ReadingDay) =>
    day.carriedOn ? `No data after ${dateLabel(account!.coveredThrough!)}` : undefined;
  const onScreen = (day: BalanceLineDay) => {
    const isToday = !readDay.isRead && !day.unknownAccounts && now?.currency === currency;
    return {...day, through: (isToday ? now?.cents : null) ?? day.through};
  };
  const deltaWords = () => {
    if (failure && !line) return null;
    if (!line) return <DeltaBone />;
    if (!day) return null;
    if (readDay.isRead && day.carriedOn) return noDataAfter(day);
    if (day.lacksRate) return null;
    if (!day.known) return readDay.isRead && `No balance known for ${dateLabel(day.date)}`;
    return (
      line.comparedWith &&
      day.compared !== null &&
      currency &&
      comparison(onScreen(day), dateLabel(line.comparedWith.date), currency)
    );
  };
  const roomCurrency = currency ?? now?.currency ?? 'EUR';
  const delta = (
    <HoldRoom
      room={[
        <p key='comparison' className={DELTA}>
          {comparison({through: 0, compared: ROOM_CENTS}, LONGEST_DATE, roomCurrency)}
        </p>,
      ]}
    >
      <p className={DELTA}>{deltaWords()}</p>
    </HoldRoom>
  );

  const longestIn = (year: string) =>
    sampleDay(`${year}-09-28`, interval === 'month' ? {from: `${year}-09-20`} : {});
  const words: LineWords = {
    chart: `${subject} at the end of each ${interval}`,
    spoken: (amount) => `${subject.toLowerCase()} ${amount}`,
    compared: line?.comparedWith ? `on ${dateLabel(line.comparedWith.date)}` : '',
    only: (day) => `Transactions, ${spanOf(day)}`,
    longest: [longestIn('2025'), {...longestIn(today.slice(0, 4)), isRunning: true}],
    row: (day) => dateLabel(day.date) + soFar(day),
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
          bankAccountIds: account ? [account.id] : shown.map(({id}) => id),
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
    failure && !line ? (
      <HoldRoom room={[chart(true)]}>
        <FailedLoad title={FAILED} failure={failure} />
      </HoldRoom>
    ) : (
      chart(!line)
    );

  return {
    day: readDay.isRead ? day : undefined,
    days,
    currency,
    label: readDay.isRead && day ? `${subject} on ${dateLabel(day.date)}` : subject,
    isPicked: readDay.isPicked,
    isLoading: !line && !failure,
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
