import {MONTH_PATTERN, formatMonth, shiftMonth} from '@/features/dashboard/utils/month';

export const CATEGORY_PERIOD_PATTERN = /^(month|6m|12m|all|(19|20)\d{2}(-(0[1-9]|1[0-2]))?)$/;

export const DEFAULT_PERIOD = '12m';

const SPANS = [
  {value: 'month', label: 'This month', months: 1},
  {value: '6m', label: '6 months', months: 6},
  {value: '12m', label: '12 months', months: 12},
] as const;

export type PeriodOption = {value: string; label: string};

/** The spans a category's page offers; a past month it was opened with stands first. */
export function periodOptions(
  firstMonth: string,
  thisMonth: string,
  shown?: string,
): PeriodOption[] {
  const years: PeriodOption[] = [];
  for (let year = Number(thisMonth.slice(0, 4)); year >= Number(firstMonth.slice(0, 4)); year--)
    years.push({value: String(year), label: String(year)});
  const month =
    shown && MONTH_PATTERN.test(shown) ? [{value: shown, label: formatMonth(shown)}] : [];
  return [...month, ...SPANS, ...years, {value: 'all', label: 'All'}];
}

/**
 * The months a period covers, `YYYY-MM` inclusive, cut to the history; a year without history is the default. The
 * running month reads as `month`, however the address names it.
 */
export function periodMonths(asked: string | undefined, firstMonth: string, thisMonth: string) {
  const period = asked === thisMonth ? 'month' : asked;
  if (period && MONTH_PATTERN.test(period) && period < thisMonth)
    return {period, from: period, to: period};
  const chosen = periodOptions(firstMonth, thisMonth).some((option) => option.value === period)
    ? period!
    : DEFAULT_PERIOD;
  const later = (a: string, b: string) => (a > b ? a : b);
  const span = SPANS.find((option) => option.value === chosen);
  if (span)
    return {
      period: chosen,
      from: later(shiftMonth(thisMonth, 1 - span.months), firstMonth),
      to: thisMonth,
    };
  if (chosen === 'all') return {period: chosen, from: firstMonth, to: thisMonth};
  const to = `${chosen}-12`;
  return {
    period: chosen,
    from: later(`${chosen}-01`, firstMonth),
    to: to < thisMonth ? to : thisMonth,
  };
}

/** The calendar month or year a period of {@link periodMonths} is, as Insights reads it; null for a span of months. */
export function calendarPeriod(period: string, thisMonth: string) {
  const at = period === 'month' ? thisMonth : period;
  if (MONTH_PATTERN.test(at)) return {interval: 'month', start: `${at}-01`} as const;
  return /^\d{4}$/.test(at) ? ({interval: 'year', start: `${at}-01-01`} as const) : null;
}

export function formatPeriodSpan(from: string, to: string) {
  return from === to ? formatMonth(from) : `${formatMonth(from)} – ${formatMonth(to)}`;
}
