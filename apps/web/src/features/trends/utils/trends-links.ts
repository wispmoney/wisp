import {MONTH_PATTERN} from '@/utils/month';

import type {TrendsSearch, TrendsSubPageSearch} from '../types/trends-search';
import {lastDayOf} from './shown-period';
import type {CalendarPeriod} from './spending-period';
import {DEFAULT_PERIOD} from './trends-period';

export function subPagePeriod(period: string): Pick<TrendsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

type PeriodSearch = Pick<TrendsSearch, 'interval' | 'period' | 'to'>;

export const cashFlowSearch = (period: CalendarPeriod): PeriodSearch & {tab: 'cash'} => ({
  tab: 'cash',
  ...(typeof period === 'number'
    ? {interval: 'year', period: `${period}-01-01`}
    : {period: `${period}-01`}),
});

export function spendingSearch(period: CalendarPeriod, startDay: number): PeriodSearch {
  const isYear = typeof period === 'number';
  const from = isYear ? `${period}-01-01` : `${period}-01`;
  if (startDay !== 1)
    return {interval: 'custom', period: from, to: isYear ? `${period}-12-31` : lastDayOf(period)};
  return isYear ? {interval: 'year', period: from} : {period: from};
}

export function trendsSearch(
  {period, compare, tab}: TrendsSubPageSearch,
  startDay: number,
): TrendsSearch {
  const kept = compare && {compare};
  if (period === undefined || (typeof period === 'string' && !MONTH_PATTERN.test(period)))
    return {...(tab && {tab}), ...kept};
  return {...(tab ? cashFlowSearch(period) : spendingSearch(period, startDay)), ...kept};
}
