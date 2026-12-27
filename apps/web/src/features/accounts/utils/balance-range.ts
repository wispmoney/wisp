import {type BalanceTrendInterval, MAX_RANGE_PERIODS} from '@wisp/contracts';
import {addDays, addMonths, format, parseISO} from 'date-fns';

export const BALANCE_RANGES = ['3m', '1y', 'all'] as const;
export type BalanceRange = (typeof BALANCE_RANGES)[number];

export function trendWindow(
  range: BalanceRange,
  today: string,
): {interval: Extract<BalanceTrendInterval, 'day' | 'month'>; from: string} {
  const date = parseISO(today);
  if (range === '3m')
    return {interval: 'day', from: format(addDays(addMonths(date, -3), 1), 'yyyy-MM-dd')};
  const months = range === 'all' ? MAX_RANGE_PERIODS.month : 12;
  return {interval: 'month', from: format(addMonths(date, 1 - months), 'yyyy-MM-01')};
}
