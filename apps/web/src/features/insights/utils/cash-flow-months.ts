import {
  type ScopedBankTransactionCashFlowPeriod,
  type ScopedPeriodSpending,
  type SpendingComparison,
  USUAL_PACE_MONTHS,
} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';
import {shiftMonth} from '@/features/dashboard/utils/month';

import {type SpendingPeriod, spendingPeriod} from './spending-period';

export const MONTHS_SHOWN = 12;
const MIN_USUAL_MONTHS = 3;
const EXTREME = 2;
const ABOVE_NEXT = 1.35;

export type CashFlowMonth = {
  month: string;
  state: 'empty' | 'running' | 'part' | 'whole';
  income: number;
  spending: number;
  leftOver: number;
};

export type CashFlowHistory = ReadonlyMap<string, CashFlowMonth>;

export function cashFlowHistory(
  periods: readonly Pick<
    ScopedBankTransactionCashFlowPeriod,
    'start' | 'covered' | 'income' | 'spending'
  >[],
  today: string,
): CashFlowHistory {
  const running = today.slice(0, 7);
  return new Map(
    periods.map((period) => {
      const month = period.start.slice(0, 7);
      const known = period.income !== null && period.spending !== null;
      const income = toCents(period.income ?? '0');
      const spending = toCents(period.spending ?? '0');
      const state = () => {
        if (!known || (period.covered === 'none' && income === 0 && spending === 0)) return 'empty';
        if (month === running) return 'running';
        return period.covered === 'none' ? 'part' : period.covered;
      };
      return [month, {month, state: state(), income, spending, leftOver: income - spending}];
    }),
  );
}

export const lastMonthOf = (period: SpendingPeriod, today: string) =>
  (period.end < today ? period.end : today).slice(0, 7);

export function shownMonths(history: CashFlowHistory, last: string) {
  return Array.from({length: MONTHS_SHOWN}, (_, index): CashFlowMonth => {
    const month = shiftMonth(last, index + 1 - MONTHS_SHOWN);
    return history.get(month) ?? {month, state: 'empty', income: 0, spending: 0, leftOver: 0};
  });
}

const average = (values: number[]) =>
  Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

export function usualLeftOver(history: CashFlowHistory, month: string) {
  const months = [...history.values()]
    .filter((earlier) => earlier.state === 'whole' && earlier.month < month)
    .slice(-USUAL_PACE_MONTHS);
  return months.length < MIN_USUAL_MONTHS ? null : average(months.map(({leftOver}) => leftOver));
}

const monthsOf = (history: CashFlowHistory, at: string) =>
  [...history.values()].filter(({month}) => month.startsWith(at));

export const leftOverIn = (history: CashFlowHistory, at: string) =>
  monthsOf(history, at).reduce((sum, {leftOver}) => sum + leftOver, 0);

export function comparedLeftOver(
  history: CashFlowHistory,
  {interval, comparisons}: Pick<ScopedPeriodSpending, 'interval' | 'comparisons'>,
  comparison: SpendingComparison,
) {
  const starts = comparisons[comparison]?.periods;
  if (!starts) return null;
  const periods = starts.map((start) => start.slice(0, interval === 'month' ? 7 : 4));
  if (periods.some((at) => !hasData(history, {at}))) return null;
  return average(periods.map((at) => leftOverIn(history, at)));
}

export function lastCompletePeriod(
  history: CashFlowHistory,
  period: SpendingPeriod,
  today: string,
): SpendingPeriod | null {
  const month = period.interval === 'month';
  const isWhole = (at: string) =>
    monthsOf(history, at).filter(({state}) => state === 'whole').length === (month ? 1 : 12);
  const at: string | undefined = [
    ...new Set([...history.keys()].map((key) => key.slice(0, month ? 7 : 4))),
  ]
    .filter((earlier) => earlier <= period.at && isWhole(earlier))
    .reverse()[0];
  return at === undefined ? null : spendingPeriod(month ? at : Number(at), today);
}

export const hasData = (history: CashFlowHistory, {at}: Pick<SpendingPeriod, 'at'>) =>
  monthsOf(history, at).some(({state}) => state !== 'empty');

const RUNNING_ROOM = 0.15;

export type LeftOverScale = {
  reach: number;
  top: number;
  bottom: number;
};

export function leftOverScale(
  amounts: readonly number[],
  usual: number | null,
  running: number | null,
): LeftOverScale {
  const [first = 0, second = 0] = amounts.map(Math.abs).sort((left, right) => right - left);
  const extreme = second > 0 && first > second * EXTREME;
  const reach = extreme ? second * ABOVE_NEXT : Math.max(1, first, Math.abs(usual ?? 0));
  const drawn = [...amounts, usual ?? 0];
  const above = Math.min(reach, Math.max(0, ...drawn));
  const below = Math.max(-reach, Math.min(0, ...drawn));
  if (above === below && running === null) return {reach, top: reach, bottom: below};
  const room = Math.max(above - below, 1) * RUNNING_ROOM;
  return {
    reach,
    top: running !== null && running >= 0 ? Math.max(above, room) : above,
    bottom: running !== null && running < 0 ? Math.min(below, -room) : below,
  };
}
