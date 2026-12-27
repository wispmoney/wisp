import {FailedLoad} from '@/components/core/failed-load';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {PeriodReading} from '@/features/banking/components/period-reading';
import {Comparison, DeltaBone} from '@/features/banking/components/spending-comparison';
import {periodDrill} from '@/features/banking/utils/drill-links';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {missingDaysNotes} from '@/features/banking/utils/scope-notes';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {datedRangeLabel, dayLabel, longDayLabel} from '@/utils/day-labels';

import {useBalance, useBalanceOn} from '../api/report-reads';
import {useSettledOnce} from '../hooks/use-settled-once';
import {balanceDays, balanceInterval} from '../utils/balance-days';
import {
  type KnownBalance,
  comparedBalance,
  holdSameAccounts,
  withoutRate,
} from '../utils/known-balances';
import {LeftOverRoom} from './in-and-out';
import {balanceAgainstOf} from './report-against';
import {EarlierDelta, PART, ReadingLabel, type ReadingProps} from './report-frame';

const TABLES = {day: 'Day by day', week: 'Week by week', month: 'Month by month'} as const;

export function BalanceReading(figures: ReadingProps) {
  const {today, period, choice, round, fallbackCurrency, pickedDay, isRoomKnown} = figures;
  const interval = balanceInterval(period);
  const {data: known, read} = useBalance(today, choice, interval);
  const failure = useHeldFailure(read, {scope: round, section: {missing: !known, reads: []}});
  const latest = known?.latest;
  const lastDay = period.end < today ? period.end : today;
  const against = balanceAgainstOf(figures, latest?.date ?? lastDay);
  const {data: asked, read: earlier} = useBalanceOn(today, choice, latest && against.day);

  const before = known && asked && holdSameAccounts(known, asked) ? asked : undefined;
  const earlierFailure = useHeldFailure(
    {...earlier, data: before},
    {scope: `${round} ${against.day}`},
  );
  const {accounts: named} = useReportAccounts();
  const names = useAccountNames();

  const compared = known && before ? comparedBalance(known, before) : null;
  const missingDays = [known, before]
    .map((of) => of?.scope.missingDays ?? [])
    .find((days) => days.length > 0);
  const waits = !before && !missingDays;
  const isSentenceKnown = useSettledOnce(
    known !== undefined && (!waits || earlierFailure !== undefined),
  );
  const nameOfAccount = (id: string) => names.get(id) ?? 'An account';
  const uncompared = () => {
    if (waits) return earlierFailure ? 'failed' : 'waiting';
    if (missingDays) return {missingDays: missingDaysNotes(missingDays, nameOfAccount)};
    return before?.latest?.lacksRate ? {missingRate: missingRate(before.latest)} : undefined;
  };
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

  const missingRate = (on: KnownBalance | undefined) => {
    const currencies = new Set(
      withoutRate(on?.accounts ?? []).flatMap(
        ({id}) => named?.find((account) => account.id === id)?.currency ?? [],
      ),
    );
    const of = currencies.size > 0 ? ` for ${[...currencies].join(' and ')}` : '';
    return `because an exchange rate${of} is missing`;
  };
  const noTotalOn = (date: string) =>
    `No total, ${missingRate(known?.days.find((day) => day.date === date))}`;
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
        table: {
          title: TABLES[interval === 'day' || interval === 'week' ? interval : 'month'],
          caption: `Balance at the end of each ${interval}`,
          columns: {through: 'Balance'},
        },
      }}
      failed={
        failure && <FailedLoad showsCode title="Couldn't load your balance" failure={failure} />
      }
      above={(picked) => <ReadingLabel>{labelOf(picked)}</ReadingLabel>}
      figureRoom={<LeftOverRoom {...figures} />}
      hasNoChart={lacksEveryRate}
      inFigurePlace={(day) => day.lacksRate && noTotalOn(day.date)}
      delta={(day) => (
        <EarlierDelta
          figures={figures}
          failure={waits && day?.through != null ? earlierFailure : undefined}
          data-testid='balance-delta'
        >
          {words(day)}
        </EarlierDelta>
      )}
    />
  );
}
