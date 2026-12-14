import {MONTH_PATTERN} from '@/features/dashboard/utils/month';

import type {InsightsSearch, InsightsSubPageSearch} from '../types/insights-search';
import {DEFAULT_PERIOD} from './insights-period';

/**
 * A category page's period as the address keeps it: left out when it is the default, and a year as a number, so the
 * address reads `?period=2025` rather than a quoted string.
 */
export function periodSearch(period: string): Pick<InsightsSubPageSearch, 'period'> {
  if (period === DEFAULT_PERIOD) return {};
  return {period: /^\d+$/.test(period) ? Number(period) : period};
}

/** Insights over a sub-page's period. Insights has only months and years, so any other span opens its running month. */
export function insightsSearch({period, compare, tab}: InsightsSubPageSearch): InsightsSearch {
  const known = typeof period === 'number' || (period !== undefined && MONTH_PATTERN.test(period));
  return {...(tab && {tab}), ...(known && {period}), ...(compare && {compare})};
}
