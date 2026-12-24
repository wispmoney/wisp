import {MONTH_PATTERN} from '@/utils/month';

import type {InsightsSearch, InsightsSubPageSearch} from '../types/trends-search';
import {DEFAULT_PERIOD} from './trends-period';

export function periodSearch(period: string): Pick<InsightsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

export function insightsSearch({period, compare, tab}: InsightsSubPageSearch): InsightsSearch {
  const known = typeof period === 'number' || (period !== undefined && MONTH_PATTERN.test(period));
  return {...(tab && {tab}), ...(known && {period}), ...(compare && {compare})};
}
