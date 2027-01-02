import type {BankBalanceTrendPeriod, ReportScope, ScopedBankBalanceTrend} from '@wisp/contracts';

import {balancesOf, hasBalanceOf, withoutRate} from '@/features/banking/utils/known-accounts';
import {toCents} from '@/utils/cents';

type AccountBalance = BankBalanceTrendPeriod['accounts'][number];

export type KnownBalance = {
  from: string;
  date: string;
  cents: number | null;
  lacksRate: boolean;
  accounts: AccountBalance[];
};

export type KnownBalances = Pick<ScopedBankBalanceTrend, 'baseCurrency' | 'interval'> & {
  scope: ReportScope;
  days: KnownBalance[];
  latest: KnownBalance | undefined;
  hasBalance: boolean;
};

export function knownBalances({
  baseCurrency,
  interval,
  periods,
  scope,
}: ScopedBankBalanceTrend): KnownBalances {
  const days = periods.map((period) => {
    const {start, end, total} = period;
    const accounts = balancesOf(period, scope.bankAccountIds);
    return {
      from: start,
      date: end,
      cents: total === null ? null : toCents(total),
      lacksRate: total === null && withoutRate(accounts).length > 0,
      accounts,
    };
  });
  return {
    baseCurrency,
    interval,
    scope,
    days,
    latest: days[days.length - 1],
    hasBalance: hasBalanceOf(periods, scope.bankAccountIds),
  };
}
