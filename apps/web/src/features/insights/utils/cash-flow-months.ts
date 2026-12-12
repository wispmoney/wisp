import {
  type BankTransactionCashFlowPeriod,
  type PeriodSpending,
  type SpendingComparison,
  USUAL_PACE_MONTHS,
} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';
import {shiftMonth} from '@/features/dashboard/utils/month';

import {type SpendingPeriod, spendingPeriod} from './spending-period';

export const MONTHS_SHOWN = 12;
/** A usual line over fewer complete months than this would say little. */
const MIN_USUAL_MONTHS = 3;
/** One month this many times the next biggest would flatten every other bar. */
const EXTREME = 2;
/** Where the scale stops then, over the next biggest. */
const ABOVE_NEXT = 1.35;

export type CashFlowMonth = {
  /** `YYYY-MM`. */
  month: string;
  /** `empty` has no data; `part` has data for only some of its days. */
  state: 'empty' | 'running' | 'part' | 'whole';
  /** Cents. */
  income: number;
  spending: number;
  leftOver: number;
};

export type CashFlowHistory = ReadonlyMap<string, CashFlowMonth>;

export function cashFlowHistory(
  periods: readonly BankTransactionCashFlowPeriod[],
  today: string,
): CashFlowHistory {
  const running = today.slice(0, 7);
  return new Map(
    periods.map((period) => {
      const month = period.start.slice(0, 7);
      const income = toCents(period.income);
      const spending = toCents(period.spending);
      const state = () => {
        if (month === running) return 'running';
        if (period.covered !== 'none') return period.covered;
        return income === 0 && spending === 0 ? 'empty' : 'part';
      };
      return [month, {month, state: state(), income, spending, leftOver: income - spending}];
    }),
  );
}

/** The last month of a period that has begun. */
export const lastMonthOf = (period: SpendingPeriod, today: string) =>
  (period.end < today ? period.end : today).slice(0, 7);

/** The 12 months through `last`, those without data empty. */
export function shownMonths(history: CashFlowHistory, last: string, today: string) {
  return Array.from({length: MONTHS_SHOWN}, (_, index): CashFlowMonth => {
    const month = shiftMonth(last, index + 1 - MONTHS_SHOWN);
    const state = month === today.slice(0, 7) ? 'running' : 'empty';
    return history.get(month) ?? {month, state, income: 0, spending: 0, leftOver: 0};
  });
}

const average = (values: number[]) =>
  Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

/** Left over in a usual month before `month`, in cents: the average of the months the usual pace takes. */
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

/** What was left over in the periods a comparison averages, in cents; null without that comparison. */
export function comparedLeftOver(
  history: CashFlowHistory,
  {interval, comparisons}: PeriodSpending,
  comparison: SpendingComparison,
) {
  const starts = comparisons[comparison]?.periods;
  if (!starts) return null;
  const periods = starts.map((start) => start.slice(0, interval === 'month' ? 7 : 4));
  // The history goes back 20 years at most.
  if (periods.some((at) => !hasData(history, {at}))) return null;
  return average(periods.map((at) => leftOverIn(history, at)));
}

/** The period when it has ended and the data covers it whole, else the newest such one before it; null without one. */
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

/** The share of the plot a running month's outline needs. */
const RUNNING_ROOM = 0.15;

export type LeftOverScale = {
  /** The biggest amount drawn whole, in cents; a bar past it is cut. */
  reach: number;
  /** Cents at the plot's top and bottom; zero lies between them. */
  top: number;
  bottom: number;
};

/**
 * A scale around zero that holds every bar, except one month that would flatten the others. A usual past it, which such
 * a month can make, is drawn at the edge: every bar still ends on its true side of it. A running month has no height
 * of its own, only room for its outline on its side of zero.
 */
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
