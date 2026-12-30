import type {BankImportSummary} from '@wisp/contracts';

export function balanceToAsk({accounts, accountsWithoutBalance}: BankImportSummary) {
  const [account] = accounts.flatMap(({id}) =>
    accountsWithoutBalance.filter((one) => one.id === id),
  );
  if (!account) return null;
  return {account, isNamed: accounts.length > 1, areMore: accountsWithoutBalance.length > 1};
}

export type AskedBalance = NonNullable<ReturnType<typeof balanceToAsk>>;
