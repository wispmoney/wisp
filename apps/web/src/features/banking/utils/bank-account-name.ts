import type {BankAccount, BankTransaction} from '@wisp/contracts';

import {areAmountsHidden} from '@/utils/hidden-amounts';

import {formatBankingWords} from './formatters';

const ACCOUNT_NUMBER = /^(?=(?:\D*\d){6})[\dA-Z .-]{8,42}$/i;

const withoutNumber = (name: string) =>
  areAmountsHidden() && ACCOUNT_NUMBER.test(name) ? endOf(name) : name;

// Enable Banking: an account's name from the bank is often just the holder's name.
export function accountName(
  account: Pick<BankAccount, 'alias' | 'details' | 'name' | 'cashAccountType'>,
) {
  return withoutNumber(
    account.alias ||
      account.details ||
      account.name ||
      formatAccountType(account.cashAccountType) ||
      'Bank account',
  );
}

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
  return type === accountName(account) ? null : type;
};
const DETAILS = [bankOf, ({currency}: NamedAccount) => currency, typeOf, lastDigits];
const nameKey = (account: NamedAccount) => accountName(account).trim().toLowerCase();

export function accountNames(accounts: readonly NamedAccount[]) {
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
      accountName(account).trim(),
      ...DETAILS.filter((detail) => detail !== bankOf).map(shown),
    ]
      .filter(Boolean)
      .join(SEPARATOR);
  };
  return new Map(accounts.map((account) => [account.id, tellApart(account)]));
}

export function transactionAccountName(
  transaction: Pick<
    BankTransaction,
    'bankAccountAlias' | 'bankAccountDetails' | 'bankAccountName' | 'bankAccountType'
  >,
) {
  return accountName({
    alias: transaction.bankAccountAlias,
    details: transaction.bankAccountDetails,
    name: transaction.bankAccountName,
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
  return maskedIdentifier && /[0-9A-Za-z]/.test(maskedIdentifier) ? endOf(maskedIdentifier) : null;
}

const endOf = (number: string) => `••${number.replace(/[^0-9A-Za-z]/g, '').slice(-4)}`;

export function formatAccountType(value: string | null) {
  if (!value) return null;
  const normalized = value.toUpperCase();
  if (normalized === 'CACC') return 'Current account';
  if (normalized === 'SVGS') return 'Savings';
  if (normalized === 'CARD') return 'Card';
  return formatBankingWords(value);
}
