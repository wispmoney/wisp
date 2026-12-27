import type {PeriodSearch} from '@/features/banking/types/report-search';
import {
  type Calendar,
  type CalendarPeriod,
  type ShownPeriod,
  calendarPeriodOf,
  calendarSearch,
  shownPeriod,
} from '@/features/banking/utils/shown-period';
import {MONTH_PATTERN, monthDates} from '@/utils/month';

import type {TrendsSearch, TrendsSubPageSearch} from '../types/trends-search';
import {DEFAULT_PERIOD} from './trends-period';

export function subPagePeriod(period: string): Pick<TrendsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

export const cashFlowSearch = (period: CalendarPeriod): PeriodSearch & {tab: 'cash'} => ({
  tab: 'cash',
  ...calendarSearch(period),
});

export function spendingSearch(period: CalendarPeriod, startDay: number): PeriodSearch {
  if (startDay === 1) return calendarSearch(period);
  return {
    interval: 'custom',
    period: calendarSearch(period).period,
    to: monthDates(typeof period === 'number' ? `${period}-12` : period).to,
  };
}

export function tabSearch(
  tab: TrendsSearch['tab'],
  period: ShownPeriod,
  startDay: number,
): Partial<TrendsSearch> {
  const at = calendarPeriodOf(period);
  return tab === 'cash' || at === null || startDay === 1
    ? {tab}
    : {tab, ...spendingSearch(at, startDay)};
}

export function periodOnTab(search: TrendsSearch, {today, startDay}: Calendar) {
  if (search.tab !== 'cash' || !search.period?.endsWith('-01'))
    return {period: shownPeriod(search, {today, startDay}), startDay};
  const calendar = {today, startDay: 1};
  const period = shownPeriod(search, calendar);
  const at = calendarPeriodOf(period);
  return {period: at === null ? period : shownPeriod(calendarSearch(at), calendar), startDay: 1};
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
