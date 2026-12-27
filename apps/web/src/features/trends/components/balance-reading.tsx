import {FailedLoad} from '@/components/core/failed-load';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {PeriodReading} from '@/features/banking/components/period-reading';
import {Comparison, DeltaBone} from '@/features/banking/components/spending-comparison';
import {periodDrill} from '@/features/banking/utils/drill-links';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {datedRangeLabel, dayLabel, longDayLabel} from '@/utils/day-labels';

import {useBalance, useBalanceOn} from '../api/report-reads';
import {
  accountsWithoutRate,
  balanceAccounts,
  balanceDays,
  balanceInterval,
  balanceOn,
  comparedBalance,
  lastBalance,
} from '../utils/balance-days';
import {LeftOverRoom} from './in-and-out';
import {balanceAgainstOf} from './report-against';
import {EarlierDelta, PART, ReadingLabel, type ReadingProps} from './report-frame';

const TABLES = {day: 'Day by day', week: 'Week by week', month: 'Month by month'} as const;

export function BalanceReading(figures: ReadingProps) {
  const {today, period, choice, round, fallbackCurrency, pickedDay, isRoomKnown} = figures;
  const {accounts} = choice;
  const interval = balanceInterval(period);
  const {data: trend, read} = useBalance(today, choice, interval);
  const failure = useHeldFailure(read, {scope: round, section: {missing: !trend, reads: []}});
  const latest = trend && lastBalance(trend);
  const lastDay = period.end < today ? period.end : today;
  const against = balanceAgainstOf(figures, latest?.end ?? lastDay);
  const {data: before, read: earlier} = useBalanceOn(today, choice, latest && against.day);

  const earlierFailure = useHeldFailure(earlier, {scope: `${round} ${against.day}`});
  const {accounts: known} = useReportAccounts();
  const names = useAccountNames();

  const compared = trend && before ? comparedBalance(trend, before) : null;
  const missingDays = [trend, before]
    .map((of) => of?.scope.missingDays ?? [])
    .find((days) => days.length > 0);
  const waits = !before && !missingDays;
  const asked = earlierFailure ? 'failed' : 'waiting';
  const reading = trend && balanceDays(trend, period, {compared, today});
  const linked = trend && balanceAccounts(trend, accounts);
  const currency = trend?.baseCurrency ?? null;
  const spanOf = ({from, date}: ReadingDay) =>
    from && from !== date ? datedRangeLabel(from, date, today) : dayLabel(date);
  const nameOf =
    interval === 'day' ? dayLabel : (date: string) => datedRangeLabel(date, date, today);

  const labelOf = (picked: ReadingDay | null) => {
    const day = picked?.date ?? latest?.end;
    return day && day < today ? `Balance on ${nameOf(day)}` : 'Balance';
  };

  const withoutRate = (date: string) => {
    const on = trend && balanceOn(trend, date);
    const currencies = new Set(
      (on ? accountsWithoutRate(on) : []).flatMap(
        ({id}) => known?.find((account) => account.id === id)?.currency ?? [],
      ),
    );
    const named = currencies.size > 0 ? ` for ${[...currencies].join(' and ')}` : '';
    return `No total, because an exchange rate${named} is missing`;
  };
  const lacksEveryRate =
    reading?.counted?.lacksRate === true && reading.days.every(({through}) => through === null);

  const words = (day: ReadingDay | undefined) => {
    if (!reading) return <DeltaBone />;
    if (!latest || !day) return `No balance for ${period.name} yet`;
    if (lacksEveryRate) return null;
    if (day.lacksRate) return withoutRate(day.date);
    if (day.through === null) return `No balance known for ${longDayLabel(day.date)}`;
    return (
      <Comparison
        moreIsGood
        joins='on'
        progress={waits ? asked : undefined}
        comparison={missingDays ? 'missing-days' : 'compared'}
        compared={day.compared}
        through={day.through}
        missingDays={missingDays ?? []}
        newAccounts={[]}
        currency={currency}
        names={(id) => names.get(id) ?? 'An account'}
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
        only: {...periodDrill(from ?? date, date), ...(linked && {bankAccountIds: linked})},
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
      above={(picked) => (
        <ReadingLabel pace={figures.pace} accounts={accounts} countsPayments={false}>
          {labelOf(picked)}
        </ReadingLabel>
      )}
      figureRoom={<LeftOverRoom {...figures} />}
      inChartPlace={lacksEveryRate && <p>{withoutRate(reading.counted!.date)}</p>}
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
