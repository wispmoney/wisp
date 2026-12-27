import {type BankBalanceTrend, MAX_RANGE_PERIODS} from '@wisp/contracts';

import {toCents} from './money';

export const HISTORY_YEARS = Math.min(
  MAX_RANGE_PERIODS.year,
  Math.floor(MAX_RANGE_PERIODS.month / 12),
);

export function historyFrom(today: string) {
  return `${Number(today.slice(0, 4)) - HISTORY_YEARS + 1}-01-01`;
}

export type BalancePoint = {
  month: string;
  end: string;
  complete: boolean;
  balance: number | null;
};

export const dayBalancePoints = (trend: BankBalanceTrend): BalancePoint[] =>
  trend.periods.map((period) => ({
    month: period.end.slice(0, 7),
    end: period.end,
    complete: period.complete,
    balance: period.total === null ? null : toCents(period.total),
  }));
