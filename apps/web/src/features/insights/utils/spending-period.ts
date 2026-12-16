import {
  type BreakdownInterval,
  type PeriodSpending,
  SPENDING_COMPARISONS,
  type SpendingComparison,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {formatMonth, monthDates, shiftMonth} from '@/features/dashboard/utils/month';

import type {InsightsSearch} from '../types/insights-search';

/** The calendar month or year Insights shows. */
export type SpendingPeriod = {
  interval: BreakdownInterval;
  /** `YYYY-MM` or `YYYY`. */
  at: string;
  start: string;
  end: string;
  label: string;
  /** Today is in it, so it is still filling. */
  running: boolean;
};

const currentAt = (interval: BreakdownInterval, today: string) =>
  today.slice(0, interval === 'month' ? 7 : 4);

/** The address's period; the running one in place of one that has not begun. */
export function spendingPeriod(asked: InsightsSearch['period'], today: string): SpendingPeriod {
  const interval = typeof asked === 'number' ? 'year' : 'month';
  const current = currentAt(interval, today);
  const at = asked === undefined || String(asked) > current ? current : String(asked);
  const {from: start, to: end} =
    interval === 'month' ? monthDates(at) : {from: `${at}-01-01`, to: `${at}-12-31`};
  return {
    interval,
    at,
    start,
    end,
    label: interval === 'month' ? formatMonth(at) : at,
    running: at === current,
  };
}

export function shiftPeriod({interval, at}: SpendingPeriod, steps: number) {
  return interval === 'month' ? shiftMonth(at, steps) : String(Number(at) + steps);
}

/** A chosen period as Insights' address keeps it, the running month included: a year as a number. */
export function insightsPeriod(at: string): InsightsSearch['period'] {
  return at.length === 4 ? Number(at) : at;
}

/** What the address compares with; a year has no same month last year, so it goes by its usual. */
export function spendingComparison(
  compare: InsightsSearch['compare'],
  {interval}: SpendingPeriod,
): SpendingComparison {
  return compare === undefined || (compare === 'lastYear' && interval === 'year')
    ? 'usual'
    : compare;
}

/** What a period can be compared with, named for choosing: a year has no same month last year. */
export function comparisonOptions({interval}: SpendingPeriod) {
  const labels: Record<SpendingComparison, string> = {
    usual: `Usual ${interval}`,
    previous: `Previous ${interval}`,
    lastYear: 'Same month last year',
  };
  return SPENDING_COMPARISONS.filter((value) => interval === 'month' || value !== 'lastYear').map(
    (value) => ({value, label: labels[value]}),
  );
}

/** The comparison as it follows "than": "usual", "October", "October 2025" or "2025". */
export function comparisonName(period: SpendingPeriod, comparison: SpendingComparison) {
  if (comparison === 'usual') return 'usual';
  const earlier = shiftPeriod(period, comparison === 'lastYear' ? -12 : -1);
  if (period.interval === 'year') return earlier;
  return formatMonth(earlier, comparison === 'lastYear' ? 'MMMM yyyy' : 'MMMM');
}

export const formatDay = (date: string, pattern = 'd MMM') => format(parseISO(date), pattern);

/** The last counted day, while it stands in for the period's own end. */
export const countedDay = ({through}: PeriodSpending, {running, end}: SpendingPeriod) =>
  through && (running || through < end) ? formatDay(through) : undefined;
