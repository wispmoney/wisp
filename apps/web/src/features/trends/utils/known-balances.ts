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
};

export function knownBalances({
  baseCurrency,
  interval,
  periods,
  scope,
}: ScopedBankBalanceTrend): KnownBalances {
  const countedOf = ({accounts}: BankBalanceTrendPeriod) =>
    accounts.filter(({id}) => scope.bankAccountIds.includes(id));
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
  return {baseCurrency, interval, scope, days, latest: days[days.length - 1]};
}

export const withoutRate = (accounts: AccountBalance[]) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

const unknownIn = (accounts: AccountBalance[]) =>
  accounts
    .flatMap(({id, unknown}) => (unknown ? [id] : []))
    .sort()
    .join();

export const knowsSameAccounts = (one: AccountBalance[], other: AccountBalance[]) =>
  unknownIn(one) === unknownIn(other);
