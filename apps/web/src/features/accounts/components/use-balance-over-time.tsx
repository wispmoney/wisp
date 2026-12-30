import type {ScopedBankBalanceTrend} from '@wisp/contracts';
import {type ReactNode, useMemo} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {Tabs} from '@/components/core/tabs';
import {useGetBankBalanceTrend} from '@/features/banking/api/use-get-bank-balance-trend';
import {type LineWords, ReadingLine} from '@/features/banking/components/reading-line';
import {DELTA, DeltaBone} from '@/features/banking/components/spending-comparison';
import {TooFewPoints} from '@/features/banking/components/too-few-points';
import {useWholeHistory} from '@/features/banking/hooks/use-has-line';
import {useReadDay} from '@/features/banking/hooks/use-read-day';
import {type BalanceRange, RANGE_TABS, trendWindow} from '@/features/banking/utils/balance-range';
import {POINT_TABLES, balancesLineRoom, transactionsIn} from '@/features/banking/utils/line-room';
import {currenciesOf, lacksRateFor, lineStopsAfter} from '@/features/banking/utils/missing-rates';
import {ownerMonthStart} from '@/features/banking/utils/owner-months';
import {soFar} from '@/features/banking/utils/shown-period';
import {balanceDrill} from '@/features/banking/utils/spending-days';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';
import {useFocusOpener} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {datedRangeLabel} from '@/utils/day-labels';

import {
  type BalanceNow,
  type CountedAccount,
  balanceReadings,
  lineLength,
  mayBeShort,
} from '../utils/balance-readings';
import {
  BalanceChange,
  BalanceChangeRoom,
  LONGEST_DATE,
  NoBalance,
  USUAL_CENTS,
} from './balance-change';
import {TotalNotes} from './total-notes';

const WHY_IT_STOPS =
  'min-h-control content-center py-2 font-text text-control text-pretty wrap-anywhere text-ink-quiet';

const ONE_DAY = 'The line starts once Wisp knows your balance on a second day.';
const FAILED = "Couldn't load your earlier balances";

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
  isKnownFromToday?: boolean;
  isNeverCompared?: boolean;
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
  isKnownFromToday = false,
  isNeverCompared = false,
}: BalanceOverTime) {
  useFocusOpener();
  const today = useLocalDate();
  const startDay = useMonthStartDay();
  const accepted = useFiguresCurrencyAccepted();
  const trendIn = ({data}: {data: ScopedBankBalanceTrend | undefined}) =>
    onlyAccount || accepted(data?.baseCurrency) ? data : undefined;
  const chosen = trendWindow(range, today, startDay);
  const inRange = useGetBankBalanceTrend(chosen.interval, chosen.from, today, today, {
    enabled: !isWaiting,
    onlyAccount,
    carriesOn: true,
  });
  const chosenTrend = trendIn(inRange);
  const isAsked = chosenTrend !== undefined && mayBeShort(chosenTrend, counted, startDay);
  const whole = useWholeHistory({isAsked, onlyAccount});
  const lengthOf = () => {
    const {byMonth, byDay} = whole;
    if (!isAsked) return 'line';
    if (byMonth.data && byDay.data) return lineLength(byMonth.data, byDay.data, counted);
    return byMonth.isLoading || byDay.isLoading ? undefined : 'line';
  };
  const length = lengthOf();
  const isByDay = length === 'by-day';
  const {interval, from} = isByDay ? trendWindow('3m', today, startDay) : chosen;
  const byDay = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: isByDay,
    onlyAccount,
    carriesOn: true,
  });
  const read = isByDay ? byDay : inRange;
  const trend = length && trendIn(read);
  const isOneDay = trend ? length === 'one-day' : isKnownFromToday;
  const failure = useHeldFailure(read, {scope: `${range} ${today}`});
  const periodStart = useMemo(
    () => (interval === 'day' ? undefined : (date: string) => ownerMonthStart(date, startDay)),
    [interval, startDay],
  );
  const readings = balanceReadings(trend, {
    counted,
    now,
    runningSince: periodStart?.(today) ?? today,
  });
  const {currency, days, covered, since, noRateAfter} = readings;
  const lastWithTotal = noRateAfter && days.find(({date}) => date === noRateAfter.date);
  const readDay = useReadDay(days, lastWithTotal ?? covered ?? null, pickedDay, {picksRest: true});
  const day = readDay.isRead ? days.find(({date}) => date === readDay.day?.date) : undefined;
  const reading = day ? readings.on(day) : readings.atRest;
  const isKnownAtAll = days.some(({known}) => known);

  const dateLabel = (date: string) => datedRangeLabel(date, date, today);

  const deltaWords = () => {
    if (!trend) return failure ? null : <DeltaBone isBalance />;
    if (reading.noDataAfter) return `No data after ${dateLabel(reading.noDataAfter)}`;
    if (day?.lacksRate) return null;
    if (day && !day.known) return <NoBalance date={dateLabel(day.date)} />;
    const {cents, change} = reading;
    if (cents === null || !change || !reading.currency) return null;
    return (
      <BalanceChange
        through={cents}
        compared={change.cents}
        since={dateLabel(change.since)}
        currency={reading.currency}
      />
    );
  };
  const roomCurrency = currency ?? now?.currency ?? 'EUR';
  const mayCompare =
    !isNeverCompared ||
    since !== undefined ||
    days.some(({known, lacksRate, carriedFrom}) => carriedFrom || !(known || lacksRate));
  const delta = !isOneDay && mayCompare && (
    <HoldRoom
      room={[
        <BalanceChangeRoom
          key='comparison'
          most={Math.max(USUAL_CENTS, readings.mostToSay)}
          currency={roomCurrency}
        />,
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
      linksOf={(day) => {
        const rows = balanceDrill(day, trend, onlyAccount ? [onlyAccount] : undefined);
        return {only: rows, through: rows};
      }}
      isDated={interval !== 'day'}
      periodStart={periodStart}
      isRunning={covered?.isRunning}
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
    line: isOneDay ? (
      <>
        <TooFewPoints>{ONE_DAY}</TooFewPoints>
        {!onlyAccount && <TotalNotes scope={trend?.scope} />}
      </>
    ) : (
      <>
        {drawn}
        {!isByDay && (
          <div data-stands>
            <Tabs
              label='Balance range'
              value={range}
              onValueChange={(next) => {
                pickedDay.read(undefined);
                onRange(next as BalanceRange);
              }}
              items={RANGE_TABS}
            />
          </div>
        )}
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
