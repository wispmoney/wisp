import type {PeriodSearch} from '@/features/banking/types/report-search';
import {type CalendarPeriod, calendarSearch} from '@/features/banking/utils/shown-period';
import {MONTH_PATTERN, monthDates} from '@/utils/month';

import type {TrendsSearch, TrendsSubPageSearch} from '../types/trends-search';
import {DEFAULT_PERIOD} from './trends-period';

export function subPagePeriod(period: string): Pick<TrendsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

export function spendingSearch(period: CalendarPeriod, startDay: number): PeriodSearch {
  if (startDay === 1) return calendarSearch(period);
  return {
    interval: 'custom',
    period: calendarSearch(period).period,
    to: monthDates(typeof period === 'number' ? `${period}-12` : period).to,
  };
}

export function trendsSearch(
  {period, compare}: TrendsSubPageSearch,
  startDay: number,
): TrendsSearch {
  const kept = compare && {compare};
  if (period === undefined || (typeof period === 'string' && !MONTH_PATTERN.test(period)))
    return {...kept};
  return {...spendingSearch(period, startDay), ...kept};
}
