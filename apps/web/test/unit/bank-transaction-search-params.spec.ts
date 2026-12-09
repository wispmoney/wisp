// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {appendBankTransactionFilterParams} from '../../src/features/banking/api/bank-transaction-filter-params';
import {bankTransactionSearchParamsSchema} from '../../src/features/banking/types/bank-transaction';

test('transaction list links keep the category filters the list knows, in their order, and drop the rest', () => {
  expect(
    bankTransactionSearchParamsSchema.parse({
      categories: ['UNCATEGORIZED', 'RETIRED_CATEGORY', 'SHOPPING'],
    }),
  ).toMatchObject({categories: ['UNCATEGORIZED', 'SHOPPING']});
});

test('an amount range in a link reaches the list request as the same bounds', () => {
  const {amount} = bankTransactionSearchParamsSchema.parse({amount: {min: 10, max: 99.5}});
  expect(amount).toEqual({min: 10, max: 99.5});
  expect(
    decodeURIComponent(
      appendBankTransactionFilterParams(new URLSearchParams(), {amount}).toString(),
    ),
  ).toBe('filter[amount][min]=10&filter[amount][max]=99.5');
});

for (const [name, amount] of [
  ['a lowest amount above the highest', {min: 100, max: 10}],
  ['a negative amount', {min: -5}],
  ['an amount that is not a number', {max: 'ten'}],
] as const) {
  test(`a link with ${name} lists every amount`, () => {
    expect(bankTransactionSearchParamsSchema.parse({amount}).amount).toBeUndefined();
  });
}

test("an older link's name for the uncategorized rows opens the same list", () => {
  const filters = bankTransactionSearchParamsSchema.parse({needsAttention: true, search: 'bakery'});
  expect(filters).toEqual({uncategorized: true, search: 'bakery'});
  expect(
    decodeURIComponent(
      appendBankTransactionFilterParams(new URLSearchParams(), filters).toString(),
    ),
  ).toBe('filter[uncategorized]=true&filter[search]=bakery');
});
