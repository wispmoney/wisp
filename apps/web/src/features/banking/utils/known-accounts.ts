import type {BankBalanceTrendPeriod, ReportScope} from '@wisp/contracts';

type AccountBalance = BankBalanceTrendPeriod['accounts'][number];

export const balancesOf = (
  {accounts}: Pick<BankBalanceTrendPeriod, 'accounts'>,
  shown: readonly string[],
) => accounts.filter(({id}) => shown.includes(id));

export const hasBalanceOf = (periods: BankBalanceTrendPeriod[], shown: readonly string[]) =>
  periods.some((period) => balancesOf(period, shown).some(({ownBalance}) => ownBalance !== null));

export const withoutRate = (accounts: AccountBalance[]) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

export const hasTotalOf = (periods: BankBalanceTrendPeriod[], shown: readonly string[]) =>
  periods.some((period) => {
    const accounts = balancesOf(period, shown);
    return accounts.some(({balance}) => balance !== null) && withoutRate(accounts).length === 0;
  });

export const unknownIn = (accounts: AccountBalance[]) =>
  accounts
    .flatMap(({id, unknown}) => (unknown ? [id] : []))
    .sort()
    .join();

export const knowsSameAccounts = (one: AccountBalance[], other: AccountBalance[]) =>
  unknownIn(one) === unknownIn(other);

// apps/web/docs/frontend-conventions.md, "Balance readings": an account added with money in it is named under the line.
export function startedOnLine(
  drawn: AccountBalance[][],
  {newAccounts, laterAccounts}: Pick<ReportScope, 'newAccounts' | 'laterAccounts'>,
) {
  const isUnknownAt = (accounts: AccountBalance[] | undefined, started: string) =>
    accounts?.some(({id, unknown}) => id === started && unknown) ?? false;
  return [...newAccounts, ...laterAccounts].filter(
    ({bankAccountId}) =>
      !isUnknownAt(drawn[drawn.length - 1], bankAccountId) &&
      drawn.some((accounts) => isUnknownAt(accounts, bankAccountId)),
  );
}
