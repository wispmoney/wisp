import type {
  BankTransactionCategory,
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {paid} from './home-bank-data.data';

export const payments = (
  name: string,
  category: BankTransactionCategory,
  dated: Array<[date: string, amount: string]>,
  fields: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput[] =>
  dated.map(([date, amount]) => ({...paid(date, amount, name, category), ...fields}));

export const onDay = (months: string[], day: number) =>
  months.map((month) => `${month}-${String(day).padStart(2, '0')}`);

export const fetchedThrough = (
  day: string,
  transactions: TestBankTransactionInput[],
  account: Omit<TestBankAccountInput, 'transactions' | 'transactionsFetchedThrough'> = {},
): TestBankDataRequest => ({
  bankName: 'Example Bank',
  syncedAt: `${day}T09:00:00.000Z`,
  accounts: [
    {name: 'Example Account Holder', ...account, transactionsFetchedThrough: day, transactions},
  ],
});
