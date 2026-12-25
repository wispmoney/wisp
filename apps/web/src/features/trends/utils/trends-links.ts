import {MONTH_PATTERN} from '@/utils/month';

import type {TrendsSearch, TrendsSubPageSearch} from '../types/trends-search';
import type {CalendarPeriod} from './spending-period';
import {DEFAULT_PERIOD} from './trends-period';

export function subPagePeriod(period: string): Pick<TrendsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

export const calendarSearch = (
  period: CalendarPeriod,
): Pick<TrendsSearch, 'interval' | 'period'> =>
  typeof period === 'number'
    ? {interval: 'year', period: `${period}-01-01`}
    : {period: `${period}-01`};

export function trendsSearch({period, compare, tab}: TrendsSubPageSearch): TrendsSearch {
  const known = typeof period === 'number' || (period !== undefined && MONTH_PATTERN.test(period));
  return {...(tab && {tab}), ...(known && calendarSearch(period)), ...(compare && {compare})};
}
