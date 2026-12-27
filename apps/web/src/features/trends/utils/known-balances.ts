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
  const countedOf = ({accounts, unknownBalances}: BankBalanceTrendPeriod): Balances => ({
    accounts: accounts.filter(({id}) => scope.bankAccountIds.includes(id)),
    unknownAccounts: unknownBalances,
  });
  const lastPeriod = periods[periods.length - 1];
  const days = periods.map((period) => {
    const {start, end, total} = period;
    const balances = countedOf(period);
    const missing = scope.missingDays
      .filter(({from, to}) => from <= end && end <= to)
      .map(({bankAccountId}) => bankAccountId);
    const counted = balances.accounts.map((account) =>
      missing.includes(account.id) ? {id: account.id, balance: null, ownBalance: null} : account,
    );
    const isKnown =
      total !== null && missing.length === 0 && knowsSameAccounts(balances, countedOf(lastPeriod));
    return {
      from: start,
      date: end,
      cents: isKnown ? toCents(total) : null,
      lacksRate: total === null && withoutRate(counted).length > 0,
      accounts: counted,
      unknownAccounts: balances.unknownAccounts,
    };
  });
  return {baseCurrency, interval, scope, days, latest: days[days.length - 1]};
}

export const withoutRate = (accounts: AccountBalance[]) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

type Balances = Pick<KnownBalance, 'accounts' | 'unknownAccounts'>;

const knownIn = ({accounts}: Balances) =>
  accounts
    .flatMap(({id, ownBalance}) => (ownBalance === null ? [] : [id]))
    .sort()
    .join();

export const knowsSameAccounts = (one: Balances, other: Balances) =>
  one.unknownAccounts === other.unknownAccounts &&
  (one.unknownAccounts === 0 || knownIn(one) === knownIn(other));
