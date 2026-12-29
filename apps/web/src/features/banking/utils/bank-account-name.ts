import type {BankAccount, BankTransaction} from '@wisp/contracts';

import {endOfNumber, realText, withoutAccountNumbers} from '@/utils/account-numbers';

import {formatBankingWords} from './formatters';

type NameSources = Pick<BankAccount, 'alias' | 'details' | 'name' | 'cashAccountType'>;

// Enable Banking: an account's name from the bank is often just the holder's name.
export const realAccountName = (account: NameSources) =>
  realText(account.alias)?.trim() ||
  realText(account.details)?.trim() ||
  realText(account.name)?.trim() ||
  formatAccountType(account.cashAccountType) ||
  'Bank account';

export const nameFromBank = (account: NameSources) => realAccountName({...account, alias: null});

export function aliasOf(typed: string, account: NameSources) {
  const name = typed.trim();
  return name === '' || name === nameFromBank(account) ? null : name;
}

export const accountName = (account: NameSources) =>
  withoutAccountNumbers(realAccountName(account));

const SEPARATOR = ' · ';

type NamedAccount = Pick<
  BankAccount,
  | 'id'
  | 'alias'
  | 'details'
  | 'name'
  | 'cashAccountType'
  | 'bankName'
  | 'currency'
  | 'maskedIdentifier'
>;

const bankOf = ({bankName}: NamedAccount) => bankName?.trim();
const typeOf = (account: Omit<NamedAccount, 'id' | 'bankName' | 'currency'>) => {
  const type = formatAccountType(account.cashAccountType);
  return type === realAccountName(account) ? null : type;
};
const DETAILS = [bankOf, ({currency}: NamedAccount) => currency, typeOf, lastDigits];
const nameKey = (account: NamedAccount) => realAccountName(account).toLowerCase();

export function realAccountNames(accounts: readonly NamedAccount[]) {
  const tellApart = (account: NamedAccount) => {
    let alike = accounts.filter((other) => nameKey(other) === nameKey(account));
    const needed = DETAILS.filter((detail) => {
      const same = alike.filter((other) => detail(other) === detail(account));
      const differs = same.length < alike.length;
      alike = same;
      return differs;
    });
    const shown = (detail: (typeof DETAILS)[number]) => needed.includes(detail) && detail(account);
    return [
      shown(bankOf),
      realAccountName(account),
      ...DETAILS.filter((detail) => detail !== bankOf).map(shown),
    ]
      .filter(Boolean)
      .join(SEPARATOR);
  };
  return new Map(accounts.map((account) => [account.id, tellApart(account)]));
}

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
  return besideName(name, [typeOf(account), lastDigits(account)]);
}

export function besideName(name: string, details: readonly (string | null | undefined | false)[]) {
  const told = name.split(SEPARATOR);
  return details.filter((detail) => detail && !told.includes(detail)).join(SEPARATOR);
}

export function lastDigits({maskedIdentifier}: Pick<BankAccount, 'maskedIdentifier'>) {
  return maskedIdentifier && /[0-9A-Za-z]/.test(maskedIdentifier)
    ? endOfNumber(maskedIdentifier)
    : null;
}

export function formatAccountType(value: string | null) {
  if (!value?.trim()) return null;
  const normalized = value.toUpperCase();
  if (normalized === 'CACC') return 'Current account';
  if (normalized === 'SVGS') return 'Savings';
  if (normalized === 'CARD') return 'Card';
  return formatBankingWords(value);
}
