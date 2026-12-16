import {type BankBalanceTrend, MAX_RANGE_PERIODS} from '@wisp/contracts';

import {toCents} from './money';

/** Whole years the history is read for by month and by year: as many as both of the API's range limits allow. */
const HISTORY_YEARS = Math.min(MAX_RANGE_PERIODS.year, Math.floor(MAX_RANGE_PERIODS.month / 12));

/** The first day of the history, so the whole of it fits in one request by month or by year. */
export function historyFrom(today: string) {
  return `${Number(today.slice(0, 4)) - HISTORY_YEARS + 1}-01-01`;
}

export type BalancePoint = {
  month: string;
  end: string;
  complete: boolean;
  /** Cents; null when an account had no exchange rate that day. */
  balance: number | null;
};

export const dayBalancePoints = (trend: BankBalanceTrend): BalancePoint[] =>
  trend.periods.map((period) => ({
    month: period.end.slice(0, 7),
    end: period.end,
    complete: period.complete,
    balance: period.total === null ? null : toCents(period.total),
  }));
