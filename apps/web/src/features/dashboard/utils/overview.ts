import {
  type BankBalanceTrend,
  type BankTransactionCashFlow,
  MAX_RANGE_PERIODS,
} from '@wisp/contracts';

import {toCents} from './money';

/** Whole years the history is read for by month and by year: as many as both of the API's range limits allow. */
const HISTORY_YEARS = Math.min(MAX_RANGE_PERIODS.year, Math.floor(MAX_RANGE_PERIODS.month / 12));

/** The first day of the history, so the whole of it fits in one request by month or by year. */
export function historyFrom(today: string) {
  return `${Number(today.slice(0, 4)) - HISTORY_YEARS + 1}-01-01`;
}

export type MonthPoint = {
  month: string;
  end: string;
  complete: boolean;
  /** Cents; null when an account had no exchange rate that day. */
  balance: number | null;
  income: number;
  spending: number;
  kept: number;
};

export type Overview = {
  today: string;
  currency: string | null;
  months: MonthPoint[];
};

export function buildOverview({
  today,
  trend,
  flow,
}: {
  today: string;
  trend: BankBalanceTrend;
  flow: BankTransactionCashFlow;
}): Overview {
  const flowByMonth = new Map(flow.periods.map((period) => [period.start.slice(0, 7), period]));
  const months: MonthPoint[] = trend.periods.map((period) => {
    const month = period.start.slice(0, 7);
    const flowPeriod = flowByMonth.get(month);
    const income = flowPeriod ? toCents(flowPeriod.income) : 0;
    const spending = flowPeriod ? toCents(flowPeriod.spending) : 0;
    return {
      month,
      end: period.end,
      complete: period.complete,
      balance: period.total === null ? null : toCents(period.total),
      income,
      spending,
      kept: income - spending,
    };
  });

  return {
    today,
    currency: trend.baseCurrency ?? flow.baseCurrency,
    months,
  };
}

export type BalancePoint = {
  month: string;
  end: string;
  complete: boolean;
  /** Cents; null when an account had no exchange rate that day. */
  balance: number | null;
  /** Cents kept in the month; months only. */
  kept?: number;
};

export const dayBalancePoints = (trend: BankBalanceTrend): BalancePoint[] =>
  trend.periods.map((period) => ({
    month: period.end.slice(0, 7),
    end: period.end,
    complete: period.complete,
    balance: period.total === null ? null : toCents(period.total),
  }));
