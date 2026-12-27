import {InlineAction} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {PeriodReading} from '@/features/banking/components/period-reading';
import {Comparison, DELTA, DeltaBone} from '@/features/banking/components/spending-comparison';
import {periodDrill} from '@/features/banking/utils/drill-links';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {chosenAccounts, spendingDays} from '@/features/banking/utils/spending-days';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {datedRangeLabel, dayLabel, longDayLabel} from '@/utils/day-labels';

import {useBalance, useBalanceOn} from '../api/report-reads';
import {balanceDays, balanceInterval, comparedBalance, lastBalance} from '../utils/balance-days';
import {balanceAgainstOf} from './report-against';
import {PART, ReadingLabel, type ReadingProps, ReportDelta} from './report-frame';

const TABLES = {day: 'Day by day', week: 'Week by week', month: 'Month by month'} as const;

export function BalanceReading(figures: ReadingProps) {
  const {today, period, choice, round, pace, fallbackCurrency, pickedDay, isRoomKnown} = figures;
  const {accounts} = choice;
  const interval = balanceInterval(period);
  const {data: trend, read} = useBalance(today, choice, interval);
  const failure = useHeldFailure(read, {scope: round, section: {missing: !trend, reads: []}});
  const latest = trend && lastBalance(trend);
  const lastDay = period.end < today ? period.end : today;
  const against = balanceAgainstOf(figures, latest?.end ?? lastDay);
  const {data: before, read: earlier} = useBalanceOn(today, choice, latest && against.day);
  const {accounts: known} = useReportAccounts();

  const compared = trend && before ? comparedBalance(trend, before) : null;
  const isMissingDays = (pace?.scope.missingDays.length ?? 0) > 0;
  const covered = pace
    ? spendingDays(pace, {against: 'previous', today}).days
    : (trend?.periods ?? []).map(({end}) => ({date: end, known: true}));
  const reading = trend && balanceDays(trend, covered, isMissingDays ? null : compared);
  const currency = trend?.baseCurrency ?? null;
  const spanOf = ({from, date}: ReadingDay) =>
    from && from !== date ? datedRangeLabel(from, date, today) : dayLabel(date);
  const nameOf =
    interval === 'day' ? dayLabel : (date: string) => datedRangeLabel(date, date, today);

  const labelOf = (picked: ReadingDay | null) => {
    const day = picked?.date ?? latest?.end;
    return day && day < today ? `Balance on ${nameOf(day)}` : 'Balance';
  };

  const rateless = (latest?.accounts ?? []).filter(
    ({balance, ownBalance}) => balance === null && ownBalance !== null,
  );
  const withoutRate = () => {
    const currencies = new Set(
      rateless.flatMap(({id}) => known?.find((account) => account.id === id)?.currency ?? []),
    );
    const named = currencies.size > 0 ? ` for ${[...currencies].join(' and ')}` : '';
    return `No total, because an exchange rate${named} is missing`;
  };

  const words = (day: ReadingDay | undefined) => {
    if (!reading) return <DeltaBone />;
    if (!latest || !day) return `No balance for ${period.name} yet`;
    if (latest.total === null && rateless.length > 0) return withoutRate();
    if (day.through === null) return `No balance known for ${longDayLabel(day.date)}`;
    const other = against.choice ?? against.name;
    if (earlier.isError && !before)
      return (
        <span>
          {"Couldn't compare with "}
          {other}
          <InlineAction onClick={() => void earlier.refetch()}>Try again</InlineAction>
        </span>
      );
    if (!before) return <DeltaBone />;
    return (
      <Comparison
        moreIsGood
        joins='on'
        comparison={isMissingDays ? 'missing-days' : 'compared'}
        compared={day.compared}
        through={day.through}
        missingDays={pace?.scope.missingDays ?? []}
        newAccounts={[]}
        currency={currency}
        names={figures.notes.names}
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
        only: {...periodDrill(from ?? date, date), ...(trend && chosenAccounts(trend, accounts))},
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
      above={(picked) => <ReadingLabel accounts={accounts}>{labelOf(picked)}</ReadingLabel>}
      delta={(day) => (
        <ReportDelta figures={figures}>
          <p data-testid='balance-delta' className={DELTA}>
            {words(day)}
          </p>
        </ReportDelta>
      )}
    />
  );
}
