import {expect, test} from '@playwright/test';
import {defaultParseSearch, defaultStringifySearch} from '@tanstack/react-router';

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

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const TAG_ID = '00000000-0000-4000-8000-000000000002';
const openAddress = (address: string) =>
  bankTransactionSearchParamsSchema.parse(defaultParseSearch(address));

test('a typed address with a plain value in any list filter opens the list filtered to that one value', () => {
  for (const [address, filters] of [
    [`?bankAccountIds=${ACCOUNT_ID}`, {bankAccountIds: [ACCOUNT_ID]}],
    ['?categories=GROCERIES', {categories: ['GROCERIES']}],
    ['?categorySources=MANUAL', {categorySources: ['MANUAL']}],
    ['?cashFlows=SPENDING', {cashFlows: ['SPENDING']}],
    ['?categoryStatuses=FAILED', {categoryStatuses: ['FAILED']}],
    [`?tagIds=${TAG_ID}`, {tagIds: [TAG_ID]}],
  ] as const) {
    expect(openAddress(address), address).toEqual(filters);
  }
});

test('a typed address keeps the list values the list knows and drops the rest', () => {
  expect(
    openAddress(
      `?cashFlows=${encodeURIComponent('["SPENDING","NOPE"]')}&bankAccountIds=abc&tagIds=${encodeURIComponent('[7]')}`,
    ),
  ).toEqual({cashFlows: ['SPENDING'], bankAccountIds: [], tagIds: []});
  expect(openAddress(`?cashFlows=${encodeURIComponent('["NOPE"]')}`)).toEqual({cashFlows: []});
});

test('a link the app writes opens the same filters, with every internal movement as one', () => {
  const written = defaultStringifySearch({
    bankAccountIds: [ACCOUNT_ID],
    cashFlows: ['SPENDING', 'CURRENCY_EXCHANGE', 'OWN_TRANSFER'],
    categoryStatuses: ['CATEGORIZING'],
  });
  expect(openAddress(written)).toEqual({
    bankAccountIds: [ACCOUNT_ID],
    cashFlows: ['SPENDING', 'INTERNAL'],
    categoryStatuses: ['CATEGORIZING'],
  });
});
