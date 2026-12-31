import {
  type BankAccount,
  type BankTransaction,
  accountTypeBesideName,
  lastDigits,
  maskIbans,
  realAccountName,
} from '@wisp/contracts';

import {realText, withoutAccountNumbers} from '@/utils/account-numbers';
import {dotted} from '@/utils/dotted';

type NameSources = Parameters<typeof realAccountName>[0];

export const nameFromBank = (account: NameSources) => realAccountName({...account, alias: null});

export function aliasOf(typed: string, account: NameSources) {
  const name = typed.trim();
  return name === '' || name === nameFromBank(account) ? null : name;
}

export const accountName = (account: NameSources) =>
  withoutAccountNumbers(realAccountName(account));

export const accountNames = (names: ReadonlyMap<string, string>, areHidden: boolean) =>
  areHidden
    ? new Map([...names].map(([id, name]) => [id, withoutAccountNumbers(name)] as const))
    : names;

export function transactionAccountName(
  transaction: Pick<
    BankTransaction,
    'bankAccountAlias' | 'bankAccountDetails' | 'bankAccountName' | 'bankAccountType'
  >,
) {
  return accountName({
    alias: realText(transaction.bankAccountAlias),
    details: realText(transaction.bankAccountDetails),
    name: realText(transaction.bankAccountName),
    cashAccountType: transaction.bankAccountType,
  });
}

export function accountSubline(
  account: Pick<BankAccount, 'alias' | 'details' | 'name' | 'cashAccountType' | 'maskedIdentifier'>,
  name = accountName(account),
) {
  return besideName(name, [accountTypeBesideName(account), lastDigits(account)]);
}

const partsOf = (name: string) => name.split(/\s· /);

export function besideName(name: string, details: readonly (string | null | undefined | false)[]) {
  const alreadyShown = [...partsOf(name), ...partsOf(maskIbans(name))];
  return dotted(details.filter((detail) => detail && !alreadyShown.includes(detail)));
}
