import type {BankBalanceTrendPeriod, ReportScope, ScopedBankBalanceTrend} from '@wisp/contracts';

import {
  balancesOf,
  hasBalanceOf,
  knowsSameAccounts,
  withoutRate,
} from '@/features/banking/utils/known-accounts';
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
  const countedOf = (period: BankBalanceTrendPeriod) => balancesOf(period, scope.bankAccountIds);
  const lastKnown = periods.filter(({total}) => total !== null).pop();
  const days = periods.map((period) => {
    const {start, end, total} = period;
    const accounts = countedOf(period);
    const isKnown =
      total !== null &&
      lastKnown !== undefined &&
      knowsSameAccounts(accounts, countedOf(lastKnown));
    return {
      from: start,
      date: end,
      cents: isKnown ? toCents(total) : null,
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
