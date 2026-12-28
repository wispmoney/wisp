import {FailedLoad} from '@/components/core/failed-load';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {PeriodReading} from '@/features/banking/components/period-reading';
import {Comparison, DeltaBone} from '@/features/banking/components/spending-comparison';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {withoutRate} from '@/features/banking/utils/known-accounts';
import {lacksRateFor, noTotal} from '@/features/banking/utils/missing-rates';
import {type ReadingDay, sampleDay} from '@/features/banking/utils/reading-days';
import {missingDaysNotes} from '@/features/banking/utils/scope-notes';
import type {Uncompared} from '@/features/banking/utils/uncompared';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {datedRangeLabel, dayLabel, longDayLabel} from '@/utils/day-labels';

import {useBalance, useBalanceOn} from '../api/report-reads';
import {useMissingRateRooms} from '../hooks/use-missing-rate-rooms';
import {useSettledOnce} from '../hooks/use-settled-once';
import {areOfOneMoment, balanceComparison} from '../utils/balance-comparison';
import {balanceDays, balanceInterval} from '../utils/balance-days';
import type {KnownBalance} from '../utils/known-balances';
import {LeftOverRoom} from './in-and-out';
import {balanceAgainstOf} from './report-against';
import {EarlierDelta, PART, ReadingLabel, type ReadingProps} from './report-frame';

const FAILED = "Couldn't load your balance";
const LONGEST_SPANS = {
  day: sampleDay('2025-09-28'),
  week: sampleDay('2025-01-03', {from: '2024-12-28'}),
  month: sampleDay('2025-09-28', {from: '2025-09-20'}),
} as const;
const TABLES = {day: 'Day by day', week: 'Week by week', month: 'Month by month'} as const;

export function BalanceReading(figures: ReadingProps) {
  const {today, period, choice, round, fallbackCurrency, pickedDay, isRoomKnown} = figures;
  const interval = balanceInterval(period);
  const {data: known, read} = useBalance(today, choice, interval);
  const latest = known?.latest;
  const lastDay = period.end < today ? period.end : today;
  const against = balanceAgainstOf(figures, latest?.date ?? lastDay);
  const {data: asked, read: earlier} = useBalanceOn(today, choice, latest && against.day);

  const isOfOneMoment = areOfOneMoment(known, asked);
  const failure = useHeldFailure(
    {...read, data: isOfOneMoment ? known : undefined},
    {scope: round, section: {missing: false, reads: [earlier]}},
  );
  const earlierFailure = useHeldFailure(
    {...earlier, data: isOfOneMoment ? asked : undefined},
    {scope: `${round} ${against.day}`, section: {missing: false, reads: [read]}},
  );
  const comparison = balanceComparison(
    {answer: known, isRunning: read.fetchStatus === 'fetching', hasFailed: failure !== undefined},
    {
      answer: asked,
      isRunning: earlier.fetchStatus === 'fetching',
      hasFailed: earlierFailure !== undefined,
    },
    pickedDay.day,
  );
  const isSentenceKnown = useSettledOnce(comparison.is !== 'loading');
  const {accounts: named} = useReportAccounts();
  const names = useAccountNames();
  const nameOfAccount = (id: string) => names.get(id) ?? 'An account';
  const missingRate = (on: KnownBalance | undefined) =>
    lacksRateFor(
      withoutRate(on?.accounts ?? []).flatMap(
        ({id}) => named?.find((account) => account.id === id)?.currency ?? [],
      ),
    );
  const uncompared = (): Uncompared | undefined => {
    if (comparison.is === 'loading') return 'waiting';
    if (comparison.is === 'failed') return 'failed';
    if (comparison.is !== 'not-comparable') return undefined;
    const {missingDays, lacksRate, isUnknown} = comparison;
    if (missingDays) return {missingDays: missingDaysNotes(missingDays, nameOfAccount)};
    if (isUnknown) return 'no-balance';
    return lacksRate && {missingRate: missingRate(lacksRate)};
  };
  const failures = {
    current: {failure, failedTitle: FAILED},
    earlier: {failure: earlierFailure},
  };
  const compared = comparison.is === 'known' ? comparison.cents : null;
  const reading = known && balanceDays(known, period, {compared, today});
  const currency = known?.baseCurrency ?? null;
  const spanOf = ({from, date}: ReadingDay) =>
    from && from !== date ? datedRangeLabel(from, date, today) : dayLabel(date);
  const nameOf =
    interval === 'day' ? dayLabel : (date: string) => datedRangeLabel(date, date, today);

  const labelOf = (picked: ReadingDay | null) => {
    const day = picked?.date ?? latest?.date;
    return day && day < today ? `Balance on ${nameOf(day)}` : 'Balance';
  };

  const noTotalOn = (date: string) =>
    noTotal(missingRate(known?.days.find((day) => day.date === date)));
  const lacksEveryRate =
    reading?.counted?.lacksRate === true && reading.days.every(({through}) => through === null);

  const words = (day: ReadingDay | undefined) => {
    if (!reading || !isSentenceKnown) return <DeltaBone />;
    if (!latest || !day) return `No balance for ${period.name} yet`;
    if (day.lacksRate) return null;
    if (day.through === null) return `No balance known for ${longDayLabel(day.date)}`;
    return (
      <Comparison
        moreIsGood
        joins='on'
        uncompared={uncompared()}
        compared={day.compared}
        through={day.through}
        newAccounts={[]}
        currency={currency}
        names={nameOfAccount}
        against={against}
      />
    );
  };

  return (
    <PeriodReading
      view='balance'
      part={PART}
      period={period}
      reading={reading}
      currency={currency}
      fallbackCurrency={fallbackCurrency}
      pickedDay={pickedDay}
      isRoomKnown={isRoomKnown}
      zero='when-near'
      pageStep={interval === 'day' ? 7 : undefined}
      isDated={interval !== 'day'}
      nameOf={nameOf}
      linksOf={({from, date}) => ({
        only: {...periodDrill(from ?? date, date), bankAccountIds: known?.scope.bankAccountIds},
      })}
      words={{
        chart: `Balance at the end of the ${interval}`,
        spoken: (amount) => `balance ${amount}`,
        compared: against.name,
        only: (day) => `Transactions, ${spanOf(day)}`,
        longest: [LONGEST_SPANS[interval === 'day' || interval === 'week' ? interval : 'month']],
        table: {
          title: TABLES[interval === 'day' || interval === 'week' ? interval : 'month'],
          caption: `Balance at the end of each ${interval}`,
          columns: {through: 'Balance'},
          noData: 'Not known',
        },
      }}
      failed={!known && failure && <FailedLoad title={FAILED} failure={failure} />}
      above={(picked) => <ReadingLabel>{labelOf(picked)}</ReadingLabel>}
      figureRoom={<LeftOverRoom {...figures} />}
      reasonRoom={useMissingRateRooms(figures).map(noTotal)}
      hasNoChart={lacksEveryRate}
      inFigurePlace={(day) => day.lacksRate && noTotalOn(day.date)}
      delta={(day) => (
        <EarlierDelta
          figures={figures}
          {...(comparison.is === 'failed' && day?.through != null && failures[comparison.request])}
          data-testid='balance-delta'
        >
          {words(day)}
        </EarlierDelta>
      )}
    />
  );
}
