import type {CashFlowInterval, MerchantGroup, ScopedMerchantGroupPeriod} from '@wisp/contracts';
import {format} from 'date-fns';

import type {BarSeries, BarState, PeriodBar} from '@/components/charts/period-bar';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {datedRangeLabel, daysAfter} from '@/utils/day-labels';
import {formatMoney, toCents} from '@/utils/money';
import {formatMonth, monthDates, parseCalendarDate} from '@/utils/month';

import {receivesOnly} from './merchant-format';

export type MerchantInterval = Exclude<CashFlowInterval, 'quarter'>;

const PERIODS_SHOWN = {week: 26, month: 12, year: 10} as const;
const WEEKS_ON_PHONES = 13;

export const periodsShown = (interval: MerchantInterval, wide: boolean) =>
  interval === 'week' && !wide ? WEEKS_ON_PHONES : PERIODS_SHOWN[interval];

export const SPENT = {label: 'Spent', tone: 'out'} as const satisfies BarSeries;
const RECEIVED = {label: 'Received', tone: 'in'} as const satisfies BarSeries;

export function periodSeries(merchant: MerchantGroup): [BarSeries] | [BarSeries, BarSeries] {
  if (receivesOnly(merchant)) return [RECEIVED];
  return toCents(merchant.received) > 0 ? [SPENT, RECEIVED] : [SPENT];
}

function lastDayOf(start: string, interval: MerchantInterval) {
  if (interval === 'week') return daysAfter(start, 6);
  return interval === 'month' ? monthDates(start.slice(0, 7)).to : `${start.slice(0, 4)}-12-31`;
}

function namesOf(start: string, interval: MerchantInterval, today: string) {
  const month = start.slice(0, 7);
  if (interval === 'year') return {tick: start.slice(0, 4), name: start.slice(0, 4)};
  if (interval === 'month') return {tick: formatMonth(month, 'MMM'), name: formatMonth(month)};
  return {
    tick: format(parseCalendarDate(start), 'd MMM'),
    name: datedRangeLabel(start, lastDayOf(start, interval), today),
  };
}

export function periodBars(
  merchant: MerchantGroup,
  periods: readonly ScopedMerchantGroupPeriod[],
  interval: MerchantInterval,
  today: string,
): PeriodBar[] {
  const series = periodSeries(merchant);
  return periods.map(({start, end, complete, spent, received, count}) => {
    const named = {key: start, ...namesOf(start, interval, today)};
    if (spent === null || received === null) return {...named, state: 'no-data'};
    const unfinished: BarState = lastDayOf(start, interval) >= today ? 'so-far' : 'partly-covered';
    return {
      ...named,
      state: complete ? 'complete' : unfinished,
      values: series.map(({tone}) => toCents(tone === 'in' ? received : spent)),
      transactions: count,
      link: {
        to: '/transactions',
        search: {merchantGroup: merchant.id, ...periodDrill(start, end)},
      },
    };
  });
}

export function periodTotal(merchant: MerchantGroup, period: ScopedMerchantGroupPeriod) {
  const {spent, received} = period;
  if (spent === null || received === null) return {text: '—', isIncome: false, verb: 'No data'};
  const isIncome = receivesOnly(merchant) || (toCents(spent) <= 0 && toCents(received) > 0);
  const text = formatMoney(isIncome ? received : spent, merchant.baseCurrency);
  return {text: isIncome ? `+${text}` : text, isIncome, verb: isIncome ? 'Received' : 'Spent'};
}
