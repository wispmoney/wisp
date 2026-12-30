import {type BalanceTrendInterval, MAX_RANGE_PERIODS} from '@wisp/contracts';
import {addDays, addMonths, format, parseISO} from 'date-fns';

import {monthsAfter, ownerMonthStart} from '@/features/banking/utils/owner-months';

export type BalanceRange = '3m' | '1y' | 'all';

export const RANGE_TABS = [
  {value: '3m', label: '3M', spokenLabel: '3M, 3 months'},
  {value: '1y', label: '1Y', spokenLabel: '1Y, 1 year'},
  {value: 'all', label: 'All', spokenLabel: 'All time'},
] satisfies {value: BalanceRange; label: string; spokenLabel: string}[];

const LONGEST_YEARS = Math.floor(MAX_RANGE_PERIODS.month / 12);

export const rangeTabs = (firstKnownDay: string | undefined, longestFrom: string) =>
  firstKnownDay === undefined || firstKnownDay >= longestFrom
    ? RANGE_TABS
    : RANGE_TABS.map((tab) =>
        tab.value === 'all'
          ? {
              ...tab,
              label: `${LONGEST_YEARS}Y`,
              spokenLabel: `${LONGEST_YEARS}Y, ${LONGEST_YEARS} years`,
            }
          : tab,
      );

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
