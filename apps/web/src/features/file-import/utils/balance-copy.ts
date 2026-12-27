import {
  BANK_CONNECTION_ERROR_COPY,
  type BankAccount,
  type BankImportSummary,
  type ErrorCopy,
  INVALID_REQUEST_CODE,
} from '@wisp/contracts';

import {errorCode} from '@/utils/api';

import {AccountGoneError} from '../api/use-set-account-balance';

export const ADD_BALANCE = 'Add balance';
export const BALANCE_HELP = 'Earlier balances are worked out from your transactions.';

export function balanceLabel(accountName: string) {
  return `Balance of ${accountName} today`;
}

export function balanceToAsk({accounts, accountsWithoutBalance}: BankImportSummary) {
  const [account] = accounts.flatMap(({id}) =>
    accountsWithoutBalance.filter((one) => one.id === id),
  );
  if (!account) return null;
  return {account, isNamed: accounts.length > 1, areMore: accountsWithoutBalance.length > 1};
}

export type AskedBalance = NonNullable<ReturnType<typeof balanceToAsk>>;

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

export type BalanceFailure = {kind: 'wrong' | 'refused' | 'failed'; said: string; away?: ErrorCopy};

export function describeBalanceFailure(error: unknown) {
  if (errorCode(error, [INVALID_REQUEST_CODE]))
    return {kind: 'wrong', copy: INVALID_BALANCE} as const;
  const refusal =
    error instanceof AccountGoneError
      ? 'bank_account_not_found'
      : errorCode(error, ['bank_account_not_found', 'balance_from_bank']);
  if (refusal) return {kind: 'refused', copy: BANK_CONNECTION_ERROR_COPY[refusal]} as const;
  return {
    kind: 'failed',
    copy: {title: "Couldn't save the balance", description: 'Try again in a moment.'},
  } as const;
}

export function balanceFailure(error: unknown): BalanceFailure {
  const {kind, copy} = describeBalanceFailure(error);
  if (kind === 'refused') return {kind, said: inOneLine(copy), away: copy};
  return {kind, said: kind === 'wrong' ? WRONG_BALANCE : BALANCE_SAVE_FAILED};
}
