import {
  BANK_CONNECTION_ERROR_COPY,
  type BankAccount,
  type ErrorCopy,
  INVALID_REQUEST_CODE,
} from '@wisp/contracts';

import {errorCode} from '@/utils/api';
import {saveFailureText} from '@/utils/save-failure';

import {AccountGoneError} from '../api/use-set-account-balance';

export const ADD_BALANCE = 'Add balance';
export const BALANCE_HELP = 'Earlier balances are worked out from your transactions.';

export function balanceLabel(accountName: string) {
  return `Balance of ${accountName} today`;
}

export type BalanceAction = 'add' | 'edit' | null;

export function balanceActionOf(account: Pick<BankAccount, 'currentBalanceAmount'>): BalanceAction {
  return account.currentBalanceAmount === null ? 'add' : 'edit';
}

export const INVALID_BALANCE: ErrorCopy = {
  title: 'Enter an amount',
  description: 'Use digits with at most two decimals, such as 1250.00 or -40.50.',
};

export function parseBalanceAmount(text: string): string | null {
  const [, sign, whole, fraction] =
    /^([-−]?)(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(text.replace(/\s/g, '')) ?? [];
  if (whole === undefined) return null;
  return `${sign ? '-' : ''}${whole}${fraction === undefined ? '' : `.${fraction}`}`;
}

const inOneLine = ({title, description}: ErrorCopy) => `${title}. ${description}`;

export const WRONG_BALANCE = inOneLine(INVALID_BALANCE);
export const BALANCE_SAVE_FAILED = "Couldn't save the balance. Try again.";

export type BalanceFailure = {kind: 'wrong' | 'refused' | 'failed'; text: string};

export function balanceFailure(error: unknown): BalanceFailure {
  if (errorCode(error, [INVALID_REQUEST_CODE])) return {kind: 'wrong', text: WRONG_BALANCE};
  if (
    error instanceof AccountGoneError ||
    errorCode(error, ['bank_account_not_found', 'balance_from_bank'])
  )
    return {kind: 'refused', text: inOneLine(describeBalanceFailure(error))};
  return {kind: 'failed', text: saveFailureText(error, BALANCE_SAVE_FAILED)};
}

export function describeBalanceFailure(error: unknown): ErrorCopy {
  if (error instanceof AccountGoneError) return BANK_CONNECTION_ERROR_COPY.bank_account_not_found;
  const refusal = errorCode(error, ['bank_account_not_found', 'balance_from_bank']);
  if (refusal) return BANK_CONNECTION_ERROR_COPY[refusal];
  if (errorCode(error, [INVALID_REQUEST_CODE])) return INVALID_BALANCE;
  return {title: "Couldn't save the balance", description: 'Try again in a moment.'};
}
