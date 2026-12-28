import type {BankBalanceTrendPeriod} from '@wisp/contracts';

type AccountBalance = BankBalanceTrendPeriod['accounts'][number];

export const withoutRate = (accounts: AccountBalance[]) =>
  accounts.filter(({balance, ownBalance}) => balance === null && ownBalance !== null);

export const unknownIn = (accounts: AccountBalance[]) =>
  accounts
    .flatMap(({id, unknown}) => (unknown ? [id] : []))
    .sort()
    .join();

export const knowsSameAccounts = (one: AccountBalance[], other: AccountBalance[]) =>
  unknownIn(one) === unknownIn(other);
