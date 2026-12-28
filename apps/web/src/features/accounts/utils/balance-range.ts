import {type BalanceTrendInterval, MAX_DAYS_BEHIND, MAX_RANGE_PERIODS} from '@wisp/contracts';
import {addDays, addMonths, format, parseISO} from 'date-fns';

import {monthsAfter, ownerMonthStart} from '@/features/banking/utils/owner-months';
import {daysAfter} from '@/utils/day-labels';

export const BALANCE_RANGES = ['3m', '1y', 'all'] as const;
export type BalanceRange = (typeof BALANCE_RANGES)[number];

export const isOutOfDate = (coveredThrough: string, today: string) =>
  coveredThrough < daysAfter(today, -MAX_DAYS_BEHIND);

export function trendWindow(
  range: BalanceRange,
  today: string,
  monthStartDay: number,
): {interval: Extract<BalanceTrendInterval, 'day' | 'month'>; from: string} {
  const date = parseISO(today);
  if (range === '3m')
    return {interval: 'day', from: format(addDays(addMonths(date, -3), 1), 'yyyy-MM-dd')};
  const months = range === 'all' ? MAX_RANGE_PERIODS.month : 12;
  return {
    interval: 'month',
    from: monthsAfter(ownerMonthStart(today, monthStartDay), 1 - months, monthStartDay),
  };
}
