import {
  type BalanceTrendInterval,
  type BankBalanceTrendPeriod,
  MAX_RANGE_PERIODS,
  type ScopedBankBalanceTrend,
  type SpendingComparison,
} from '@wisp/contracts';
import {differenceInCalendarWeeks, format, parseISO, subYears} from 'date-fns';

import type {ReadingDay, ReadingDays} from '@/features/banking/utils/reading-days';
import {daysIn} from '@/features/banking/utils/report-period';
import {
  type Calendar,
  type ShownPeriod,
  comparedPeriod,
} from '@/features/banking/utils/shown-period';
import {datedRangeLabel, daysAfter, daysBetween} from '@/utils/day-labels';
import {toCents} from '@/utils/money';

export function balanceInterval({interval, start, end}: ShownPeriod): BalanceTrendInterval {
  if (interval === 'year') return 'month';
  if (daysIn({from: start, to: end}) <= MAX_RANGE_PERIODS.day) return 'day';
  const weeks = differenceInCalendarWeeks(parseISO(end), parseISO(start), {weekStartsOn: 1}) + 1;
  return weeks <= MAX_RANGE_PERIODS.week ? 'week' : 'month';
}

export const lastBalance = ({
  periods,
}: ScopedBankBalanceTrend): BankBalanceTrendPeriod | undefined => periods[periods.length - 1];

const isMissing = ({scope}: ScopedBankBalanceTrend, date: string) =>
  scope.missingDays.some(({from, to}) => from <= date && date <= to);

export const balanceOn = ({periods}: ScopedBankBalanceTrend, date: string | undefined) =>
  periods.find(({end}) => end === date);

export function comparedBalance(now: ScopedBankBalanceTrend, before: ScopedBankBalanceTrend) {
  const [latest, earlier] = [lastBalance(now), lastBalance(before)];
  if (!latest || !earlier || earlier.total === null) return null;
  if (now.scope.missingDays.length > 0 || before.scope.missingDays.length > 0) return null;
  return latest.unknownBalances === earlier.unknownBalances ? toCents(earlier.total) : null;
}

export const accountsWithoutRate = ({accounts}: BankBalanceTrendPeriod) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

export function balanceAccounts(
  {periods, scope}: ScopedBankBalanceTrend,
  chosen: string[] | undefined,
): string[] | undefined {
  const {bankAccountIds} = scope;
  const isUncounted = ({id}: {id: string}) => !bankAccountIds.includes(id);
  const hasUncounted = periods.some(({accounts}) => accounts.some(isUncounted));
  return chosen || hasUncounted ? bankAccountIds : undefined;
}

function lastDrawnDay(
  {scope}: ScopedBankBalanceTrend,
  {end}: Pick<ShownPeriod, 'end'>,
  latest: string,
  today: string,
) {
  const {bankAccountIds, outOfDate, heldBackBy} = scope;
  const isCoveredLater = heldBackBy.length < bankAccountIds.length - outOfDate.length;
  const ended = end < today ? end : daysAfter(today, -1);
  return isCoveredLater || ended < latest ? latest : ended;
}

export function balanceDays(
  trend: ScopedBankBalanceTrend,
  period: Pick<ShownPeriod, 'start' | 'end'>,
  {compared, today}: {compared: number | null; today: string},
): Pick<ReadingDays, 'days' | 'counted'> {
  const latest = lastBalance(trend);
  if (!latest) return {days: [], counted: null};
  const pointOn = (date: string, from?: string): ReadingDay => {
    const on = balanceOn(trend, date);
    const total = on?.unknownBalances === latest.unknownBalances ? on.total : null;
    const known = total !== null && !isMissing(trend, date);
    const cents = known ? toCents(total) : null;
    return {
      date,
      from,
      known,
      through: cents,
      only: null,
      compared: known ? compared : null,
      lacksRate: on?.total === null && accountsWithoutRate(on).length > 0,
    };
  };
  const days =
    trend.interval === 'day'
      ? daysBetween(period.start, lastDrawnDay(trend, period, latest.end, today)).map((date) =>
          pointOn(date),
        )
      : trend.periods.map(({start, end}) => pointOn(end, start));
  return {days, counted: days.find(({date}) => date === latest.end) ?? null};
}

export function earlierBalanceDays(
  period: ShownPeriod,
  through: string,
  calendar: Calendar,
): {previous: string; lastYear?: string} {
  const previous = daysAfter(period.start, -1);
  const isWholeOne =
    through === period.end && (period.interval === 'month' || period.interval === 'quarter');
  const lastYear = isWholeOne
    ? comparedPeriod(period, 'lastYear', calendar).end
    : format(subYears(parseISO(through), 1), 'yyyy-MM-dd');
  return {previous, lastYear: lastYear === previous ? undefined : lastYear};
}

const NAMES = {previous: 'End of the period before', lastYear: 'A year before'} as const;

export const balanceChoices = (period: ShownPeriod, through: string, calendar: Calendar) => {
  const days = earlierBalanceDays(period, through, calendar);
  return (['previous', 'lastYear'] as const)
    .filter((value) => days[value] !== undefined)
    .map((value) => ({value, label: NAMES[value]}));
};

export function balanceAgainst(
  period: ShownPeriod,
  through: string,
  compare: SpendingComparison | undefined,
  calendar: Calendar,
) {
  const {previous, lastYear} = earlierBalanceDays(period, through, calendar);
  const isYearBefore = compare === 'lastYear' && lastYear !== undefined;
  const day = isYearBefore ? lastYear : previous;
  const name = datedRangeLabel(day, day, through);
  return {value: isYearBefore ? 'lastYear' : 'previous', day, name, title: name} as const;
}
