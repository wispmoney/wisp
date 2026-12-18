import type {BankBalanceTrend} from '@wisp/contracts';

import type {BalancePoint} from '@/features/dashboard/utils/history';

export function accountBalancePoints(trend: BankBalanceTrend, accountId: string): BalancePoint[] {
  const points = trend.periods.map((period) => {
    const balance = period.accounts.find(({id}) => id === accountId)?.ownBalance ?? null;
    return {
      month: period.end.slice(0, 7),
      end: period.end,
      complete: period.complete,
      balance: balance === null ? null : Math.round(Number(balance) * 100),
    };
  });
  const first = points.findIndex((point) => point.balance !== null);
  return first === -1 ? [] : points.slice(first);
}
