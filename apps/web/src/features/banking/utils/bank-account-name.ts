import type {BankAccount, BankTransaction} from '@wisp/contracts';

import {formatBankingWords} from './formatters';

// Enable Banking: an account's name from the bank is often just the holder's name.
export function accountName(
  account: Pick<BankAccount, 'alias' | 'details' | 'name' | 'cashAccountType'>,
) {
  return (
    account.alias ||
    account.details ||
    account.name ||
    formatAccountType(account.cashAccountType) ||
    'Bank account'
  );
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
) {
  const type = formatAccountType(account.cashAccountType);
  const digits = account.maskedIdentifier?.replace(/[^0-9A-Za-z]/g, '').slice(-4);
  return [type !== accountName(account) && type, digits && `••${digits}`]
    .filter(Boolean)
    .join(' · ');
}

export function formatAccountType(value: string | null) {
  if (!value) return null;
  const normalized = value.toUpperCase();
  if (normalized === 'CACC') return 'Current account';
  if (normalized === 'SVGS') return 'Savings';
  if (normalized === 'CARD') return 'Card';
  return formatBankingWords(value);
}
