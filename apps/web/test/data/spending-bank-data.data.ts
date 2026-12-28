import type {
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {USUAL_SPENDING, cashFlowBankData, monthsBetween, paid} from './home-bank-data.data';

export const TRIP = {name: 'Lisbon trip', color: 'teal'} as const;

type Tag = {name: string; color: 'teal'};
export const tagged = (row: TestBankTransactionInput, ...tags: Tag[]) => ({...row, tags});
export const exampleTag = (index: number): Tag => ({
  name: `Example tag ${index + 1}`,
  color: 'teal',
});

export function withRows(data: TestBankDataRequest, ...rows: TestBankTransactionInput[]) {
  data.accounts[0].transactions!.push(...rows);
  return data;
}

export const withTripInMarch = (data = cashFlowBankData()) =>
  withRows(data, tagged(paid('2026-03-16', '-40.00', 'Example Taxi', 'TRAVEL'), TRIP));

export const manyMarkets = () =>
  withRows(
    cashFlowBankData(),
    ...Array.from({length: 120}, (_, index) =>
      paid(
        `2026-0${(index % 9) + 1}-15`,
        `-${index + 1}.00`,
        `Example Market ${String(index + 1).padStart(3, '0')}`,
        'GROCERIES',
      ),
    ),
  );

const monthly = (
  from: string,
  through: string,
  day: number,
  amount: string,
  payee: string,
  category: BankTransactionCategory,
) =>
  monthsBetween(from, through).map((month) =>
    paid(`${month}-${String(day).padStart(2, '0')}`, amount, payee, category),
  );

export const MOBILE = 'Example Mobile';
export const STREAMING = 'Example Streaming and Television';
export const GYM = 'Example Gym';

export function periodListsBankData() {
  const data = cashFlowBankData({
    spending: () => ({HOUSING_AND_UTILITIES: 1200}),
  });
  return withRows(
    data,
    ...monthly('2025-09', '2026-02', 14, '-12.50', MOBILE, 'HOUSING_AND_UTILITIES'),
    ...monthly('2026-03', '2026-10', 14, '-15.00', MOBILE, 'HOUSING_AND_UTILITIES'),
    ...monthly('2025-09', '2026-02', 2, '-12.00', STREAMING, 'ENTERTAINMENT'),
    ...monthly('2026-03', '2026-11', 2, '-9.00', STREAMING, 'ENTERTAINMENT'),
    ...monthly('2026-03', '2026-10', 20, '-30.50', GYM, 'HEALTH'),
    tagged(
      {
        ...paid('2026-03-20', '-240.40', 'Example Desk', 'SHOPPING'),
        instructedAmount: '260.00',
        instructedCurrency: 'USD',
      },
      TRIP,
    ),
    tagged(paid('2026-03-22', '-200.00', 'Example Watch', 'NEEDS_REVIEW'), exampleTag(1)),
    {
      amount: '-150.00',
      bookingDate: '2026-03-24',
      counterpartyName: 'Example Lamp',
      description: 'Example Lamp',
      categoryStatus: 'PENDING',
    },
    paid('2026-06-12', '-1500.00', 'Example Airline', 'TRAVEL'),
  );
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const shopName = (index: number) =>
  `Example ${index < 26 ? LETTERS[index] : `${LETTERS[Math.floor(index / 26) - 1]}${LETTERS[index % 26]}`} Shop`;
export const SHOP_COUNT = 214;

export function shopsBankData(): TestBankDataRequest {
  const shop = (index: number, date: string, euros: number) =>
    paid(date, (-euros).toFixed(2), shopName(index), index === 0 ? 'GROCERIES' : 'SHOPPING');
  const history = monthsBetween('2026-04', '2026-09').flatMap((month) => [
    shop(0, `${month}-01`, month === '2026-09' ? 500 : 260),
    shop(2, `${month}-01`, 350),
  ]);
  const october = Array.from({length: SHOP_COUNT}, (_, index) =>
    shop(index, '2026-10-10', index < 10 ? 400 - index * 20 : 1),
  );
  return {
    bankName: 'Example Bank',
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        balance: '5000.00',
        transactionsFetchedThrough: '2026-11-05',
        transactions: [...history, ...october],
      },
    ],
  };
}

export function tagSpendingBankData() {
  const data = cashFlowBankData({
    spending: (month) => {
      if (month === '2026-11') return {HOUSING_AND_UTILITIES: 960};
      return {...USUAL_SPENDING};
    },
  });
  return withRows(
    data,
    ...monthsBetween('2026-05', '2026-09').map((month) =>
      tagged(paid(`${month}-03`, '-90.00', 'Example Hotel', 'TRAVEL'), TRIP),
    ),
    tagged(paid('2026-11-03', '-240.00', 'Example Hotel', 'TRAVEL'), TRIP),
    ...Array.from({length: 11}, (_, index) =>
      tagged(
        paid(
          index === 0 ? '2026-10-03' : '2026-10-16',
          (index === 0 ? -90 : -(12 - index) * 10).toFixed(2),
          `Example Tagged ${LETTERS[index]}`,
          'SHOPPING',
        ),
        index === 0 ? TRIP : exampleTag(index),
      ),
    ),
    tagged(paid('2026-10-18', '40.00', 'Example Return', 'REFUND'), exampleTag(11)),
  );
}
