// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {pickedRowsTotal} from '../../src/utils/picked-rows-total';

const row = (amount: string, currency = 'EUR', amountInBaseCurrency: string | null = amount) => ({
  amount,
  currency,
  amountInBaseCurrency,
  leftOutOfTotals: false,
  bankAccountHidden: false,
  cashFlowTreatment: 'EXPENSE' as const,
});

test('picked rows in one currency add up to the cent in it, skipping rows that count in no total', () => {
  expect(
    pickedRowsTotal(
      [
        row('-1.10', 'USD'),
        row('-2.20', 'USD'),
        {...row('-50.00', 'USD'), leftOutOfTotals: true},
        {...row('-60.00', 'USD'), bankAccountHidden: true},
        {...row('-70.00', 'USD'), cashFlowTreatment: 'INTERNAL' as const},
      ],
      'EUR',
    ),
  ).toEqual({amount: -3.3, currency: 'USD'});
});

test('picked rows in several currencies add up in the reporting currency', () => {
  expect(pickedRowsTotal([row('-10.00', 'EUR'), row('-20.00', 'USD', '-18.40')], 'EUR')).toEqual({
    amount: -28.4,
    currency: 'EUR',
  });
});

test('picked rows in several currencies have no total while one has no reporting-currency amount or there is no reporting currency', () => {
  const mixed = [row('-10.00', 'EUR'), row('-20.00', 'USD', null)];
  expect(pickedRowsTotal(mixed, 'EUR')).toBeNull();
  expect(pickedRowsTotal([row('-10.00', 'EUR'), row('-20.00', 'USD', '-18.40')], null)).toBeNull();
});

test('picked rows that all count in no total have no total', () => {
  expect(pickedRowsTotal([{...row('-5.00'), leftOutOfTotals: true}], 'EUR')).toBeNull();
});
