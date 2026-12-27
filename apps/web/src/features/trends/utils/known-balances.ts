import type {BankBalanceTrendPeriod, ReportScope, ScopedBankBalanceTrend} from '@wisp/contracts';

import {toCents} from '@/utils/money';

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
  unknownAccounts: number;
};

export function knownBalances({
  baseCurrency,
  interval,
  periods,
  scope,
}: ScopedBankBalanceTrend): KnownBalances {
  const unknownAccounts = periods[periods.length - 1]?.unknownBalances ?? 0;
  const days = periods.map(({start, end, total, unknownBalances, accounts}) => {
    const missing = scope.missingDays
      .filter(({from, to}) => from <= end && end <= to)
      .map(({bankAccountId}) => bankAccountId);
    const counted = accounts
      .filter(({id}) => scope.bankAccountIds.includes(id))
      .map((account) =>
        missing.includes(account.id) ? {id: account.id, balance: null, ownBalance: null} : account,
      );
    const isKnown = total !== null && missing.length === 0 && unknownBalances === unknownAccounts;
    return {
      from: start,
      date: end,
      cents: isKnown ? toCents(total) : null,
      lacksRate: total === null && withoutRate(counted).length > 0,
      accounts: counted,
    };
  });
  return {baseCurrency, interval, scope, days, latest: days[days.length - 1], unknownAccounts};
}

export const withoutRate = (accounts: AccountBalance[]) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

export function countSameAccounts(now: KnownBalances, before: KnownBalances) {
  const [ours, theirs] = [now, before].map(({scope}) => [...scope.bankAccountIds].sort().join());
  return ours === theirs;
}

export function comparedBalance(now: KnownBalances, before: KnownBalances) {
  const hasGap = now.scope.missingDays.length > 0 || before.scope.missingDays.length > 0;
  if (hasGap || !now.latest || !countSameAccounts(now, before)) return null;
  return now.unknownAccounts === before.unknownAccounts ? (before.latest?.cents ?? null) : null;
}
