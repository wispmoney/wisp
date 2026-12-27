import {
  type BalanceTrendInterval,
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
import {datedLabel, daysAfter} from '@/utils/day-labels';
import {toCents} from '@/utils/money';

export function balanceInterval({interval, start, end}: ShownPeriod): BalanceTrendInterval {
  if (interval === 'year') return 'month';
  if (daysIn({from: start, to: end}) <= MAX_RANGE_PERIODS.day) return 'day';
  const weeks = differenceInCalendarWeeks(parseISO(end), parseISO(start), {weekStartsOn: 1}) + 1;
  return weeks <= MAX_RANGE_PERIODS.week ? 'week' : 'month';
}

export const lastBalance = ({periods}: ScopedBankBalanceTrend) => periods[periods.length - 1];

export function comparedBalance(now: ScopedBankBalanceTrend, before: ScopedBankBalanceTrend) {
  const [latest, earlier] = [lastBalance(now), lastBalance(before)];
  if (!latest || !earlier || latest.total === null || earlier.total === null) return null;
  return latest.unknownBalances === earlier.unknownBalances ? toCents(earlier.total) : null;
}

export function balanceDays(
  trend: ScopedBankBalanceTrend,
  covered: Pick<ReadingDay, 'date' | 'known'>[],
  compared: number | null,
): Pick<ReadingDays, 'days' | 'counted'> {
  const latest = lastBalance(trend);
  const isUncovered = (date: string) => covered.some((day) => day.date === date && !day.known);
  const pointOn = (date: string, from?: string, total: string | null = null): ReadingDay => {
    const known = total !== null && !isUncovered(date);
    const cents = known ? toCents(total) : null;
    return {date, from, known, through: cents, only: null, compared: known ? compared : null};
  };
  const comparable = trend.periods.map(({start, end, total, unknownBalances}) => ({
    from: start,
    date: end,
    total: unknownBalances === latest?.unknownBalances ? total : null,
  }));
  const days =
    trend.interval === 'day'
      ? covered.map(({date}) =>
          pointOn(date, undefined, comparable.find((day) => day.date === date)?.total),
        )
      : comparable.map(({date, from, total}) => pointOn(date, from, total));
  return {days, counted: days.find(({date}) => date === latest?.end) ?? null};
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
  const name = datedLabel(day, through);
  return {value: isYearBefore ? 'lastYear' : 'previous', day, name, title: name} as const;
}
