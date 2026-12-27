import type {BankBalanceTrendPeriod, ReportScope, ScopedBankBalanceTrend} from '@wisp/contracts';

import {toCents} from '@/utils/money';

type AccountBalance = BankBalanceTrendPeriod['accounts'][number];

export type KnownBalance = {
  from: string;
  date: string;
  cents: number | null;
  lacksRate: boolean;
  accounts: AccountBalance[];
  unknownAccounts: number;
};

export type KnownBalances = Pick<ScopedBankBalanceTrend, 'baseCurrency' | 'interval'> & {
  scope: ReportScope;
  days: KnownBalance[];
  latest: KnownBalance | undefined;
};

export function knownBalances({
  baseCurrency,
  interval,
  periods,
  scope,
}: ScopedBankBalanceTrend): KnownBalances {
  const latestUnknown = periods[periods.length - 1]?.unknownBalances;
  const days = periods.map(({start, end, total, unknownBalances, accounts}) => {
    const missing = scope.missingDays
      .filter(({from, to}) => from <= end && end <= to)
      .map(({bankAccountId}) => bankAccountId);
    const counted = accounts
      .filter(({id}) => scope.bankAccountIds.includes(id))
      .map((account) =>
        missing.includes(account.id) ? {id: account.id, balance: null, ownBalance: null} : account,
      );
    const isKnown = total !== null && missing.length === 0 && unknownBalances === latestUnknown;
    return {
      from: start,
      date: end,
      cents: isKnown ? toCents(total) : null,
      lacksRate: total === null && withoutRate(counted).length > 0,
      accounts: counted,
      unknownAccounts: unknownBalances,
    };
  });
  return {baseCurrency, interval, scope, days, latest: days[days.length - 1]};
}

export const withoutRate = (accounts: AccountBalance[]) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

const accountsIn = ({accounts}: KnownBalance) =>
  accounts
    .map(({id}) => id)
    .sort()
    .join();

export const holdSameAccounts = ({latest}: KnownBalances, {latest: before}: KnownBalances) =>
  !latest || !before || accountsIn(latest) === accountsIn(before);

export function comparedBalance(now: KnownBalances, before: KnownBalances) {
  const hasGap = now.scope.missingDays.length > 0 || before.scope.missingDays.length > 0;
  if (hasGap || !now.latest || !before.latest) return null;
  return now.latest.unknownAccounts === before.latest.unknownAccounts ? before.latest.cents : null;
}
