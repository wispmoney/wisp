import {
  type BreakdownInterval,
  SPENDING_COMPARISONS,
  type ScopedPeriodSpending,
  type SpendingComparison,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {formatMonth, monthDates, shiftMonth} from '@/features/dashboard/utils/month';

import type {InsightsSearch} from '../types/insights-search';

export type SpendingPeriod = {
  interval: BreakdownInterval;
  at: string;
  start: string;
  end: string;
  label: string;
  running: boolean;
};

const currentAt = (interval: BreakdownInterval, today: string) =>
  today.slice(0, interval === 'month' ? 7 : 4);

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

export function insightsPeriod(at: string): InsightsSearch['period'] {
  return at.length === 4 ? Number(at) : at;
}

export function spendingComparison(
  compare: InsightsSearch['compare'],
  {interval}: SpendingPeriod,
): SpendingComparison {
  return compare === undefined || (compare === 'lastYear' && interval === 'year')
    ? 'usual'
    : compare;
}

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

export function comparisonName(period: SpendingPeriod, comparison: SpendingComparison) {
  if (comparison === 'usual') return 'usual';
  const earlier = shiftPeriod(period, comparison === 'lastYear' ? -12 : -1);
  if (period.interval === 'year') return earlier;
  return formatMonth(earlier, comparison === 'lastYear' ? 'MMMM yyyy' : 'MMMM');
}

export const formatDay = (date: string, pattern = 'd MMM') => format(parseISO(date), pattern);

export const countedDay = ({through}: ScopedPeriodSpending, {running, end}: SpendingPeriod) =>
  through && (running || through < end) ? formatDay(through) : undefined;
