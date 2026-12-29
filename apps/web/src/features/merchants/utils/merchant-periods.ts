import type {CashFlowInterval, MerchantGroup, ScopedMerchantGroupPeriod} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import type {BarSeries, BarState, PeriodBar} from '@/components/charts/period-bar';
import {categoryColour} from '@/features/banking/utils/bank-transaction-category-meta';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {monthsAfter} from '@/features/banking/utils/owner-months';
import {MONTHS_IN, periodAround} from '@/features/banking/utils/report-period';
import {type Calendar, shownPeriod} from '@/features/banking/utils/shown-period';
import {daysAfter} from '@/utils/day-labels';
import {formatMoney, toCents} from '@/utils/money';

import {receivesOnly} from './merchant-format';

export type MerchantInterval = Exclude<CashFlowInterval, 'quarter'>;

const PERIODS_SHOWN = {week: 26, month: 12, year: 10} as const;
const WEEKS_ON_PHONES = 13;
const TICKS = {week: 'd MMM', month: 'MMM', year: 'yyyy'} as const;

export const periodsShown = (interval: MerchantInterval, wide: boolean) =>
  interval === 'week' && !wide ? WEEKS_ON_PHONES : PERIODS_SHOWN[interval];

export function periodsWindow(interval: MerchantInterval, {today, startDay}: Calendar) {
  const {from} = periodAround(interval, today, startDay);
  const back = PERIODS_SHOWN[interval] - 1;
  const first =
    interval === 'week'
      ? daysAfter(from, -7 * back)
      : monthsAfter(from, -MONTHS_IN[interval] * back, startDay);
  return {from: first, to: today};
}

export const openingInterval = (
  {lastCountedDate}: Pick<MerchantGroup, 'lastCountedDate'>,
  calendar: Calendar,
) =>
  (['month', 'year'] as const).find(
    (interval) =>
      lastCountedDate !== null && lastCountedDate >= periodsWindow(interval, calendar).from,
  );

export const SPENT = {label: 'Spent', tone: 'out'} as const satisfies BarSeries;
const RECEIVED = {label: 'Received', tone: 'in'} as const satisfies BarSeries;

export function periodSeries(merchant: MerchantGroup): [BarSeries] | [BarSeries, BarSeries] {
  if (receivesOnly(merchant)) return [RECEIVED];
  if (toCents(merchant.received) > 0) return [SPENT, RECEIVED];
  return [{...SPENT, colour: categoryColour(merchant.mainCategory)}];
}

export function periodBars(
  merchant: MerchantGroup,
  periods: readonly ScopedMerchantGroupPeriod[],
  interval: MerchantInterval,
  calendar: Calendar,
): PeriodBar[] {
  const series = periodSeries(merchant);
  return periods.map(({start, end, complete, spent, received, count}) => {
    const {name, isRunning} = shownPeriod({interval, period: start}, calendar);
    const named = {key: start, tick: format(parseISO(start), TICKS[interval]), name};
    if (spent === null || received === null) return {...named, state: 'no-data'};
    const unfinished: BarState = isRunning ? 'so-far' : 'partly-covered';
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
  return {
    text: isIncome ? `+${text}` : text,
    isIncome,
    verb: isIncome ? 'Received' : 'Spent',
  };
}
