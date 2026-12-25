import {MONTH_PATTERN} from '@/utils/month';

import type {TrendsSearch, TrendsSubPageSearch} from '../types/trends-search';
import {DEFAULT_PERIOD} from './trends-period';

export function periodSearch(period: string): Pick<TrendsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

export function trendsSearch({period, compare, tab}: TrendsSubPageSearch): TrendsSearch {
  const known = typeof period === 'number' || (period !== undefined && MONTH_PATTERN.test(period));
  return {...(tab && {tab}), ...(known && {period}), ...(compare && {compare})};
}
