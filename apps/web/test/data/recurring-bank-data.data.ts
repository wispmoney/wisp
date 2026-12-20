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

const SINCE_APRIL = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const SINCE_MAY = [...SINCE_APRIL.slice(1), '2026-10'];

export const everydayRecurring = () =>
  fetchedThrough('2026-10-15', [
    ...payments(
      'Example Landlord',
      'HOUSING_AND_UTILITIES',
      onDay(SINCE_MAY, 1).map((date) => [date, '-1150.00']),
    ),
    ...payments(
      'Example Gym',
      'HEALTH',
      onDay(SINCE_APRIL, 12).map((date) => [date, '-34.95']),
    ),
    ...payments(
      'Example Mobile',
      'SERVICES',
      onDay(SINCE_APRIL, 23).map((date) => [date, '-24.00']),
    ),
    ...payments(
      'Example Water',
      'HOUSING_AND_UTILITIES',
      onDay(['2025-12', '2026-03', '2026-06', '2026-09'], 30).map((date) => [date, '-61.20']),
    ),
    ...payments(
      'Example Employer',
      'INCOME',
      onDay(SINCE_MAY, 4).map((date) => [date, '3150.00']),
    ),
  ]);

export const yearlyBillOnly = () =>
  fetchedThrough(
    '2026-10-15',
    payments('Example Car Insurance', 'INSURANCE', [
      ['2025-03-02', '-480.00'],
      ['2026-03-02', '-480.00'],
    ]),
  );

export const variableBill = () =>
  fetchedThrough(
    '2026-10-15',
    payments(
      'Example Energy',
      'HOUSING_AND_UTILITIES',
      SINCE_APRIL.map((month, index) => [
        `${month}-07`,
        `-${(80 + ((index * 37) % 60)).toFixed(2)}`,
      ]),
    ),
  );
