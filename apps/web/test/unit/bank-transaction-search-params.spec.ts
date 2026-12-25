import {defaultParseSearch, defaultStringifySearch} from '@tanstack/react-router';
import {bankTransactionFilterQuerySchema} from '@wisp/contracts';
import {afterEach, expect, test} from 'vitest';

import {appendBankTransactionFilterParams} from '../../src/features/banking/api/bank-transaction-filter-params';
import type {BankTransactionSearchParams} from '../../src/features/banking/types/bank-transaction';
import {periodDrill} from '../../src/features/banking/utils/drill-links';
import {readBankTransactionSearch} from '../../src/features/banking/utils/transaction-address';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const TAG_ID = '00000000-0000-4000-8000-000000000002';
const MERCHANT_ID = `b_${'0'.repeat(32)}`;
const VERSION_1_ID = '00000000-0000-1000-8000-000000000001';
const SERIES_KEY = 'a'.repeat(32);

const openAddress = (address: string) => readBankTransactionSearch(defaultParseSearch(address));
const openLink = (search: Record<string, unknown>) => openAddress(defaultStringifySearch(search));
const requestFor = (filters: BankTransactionSearchParams) =>
  decodeURIComponent(appendBankTransactionFilterParams(new URLSearchParams(), filters).toString());

const EVERY_FILTER: BankTransactionSearchParams = {
  date: {from: '2026-11-01', to: '2026-11-30'},
  bankAccountIds: [ACCOUNT_ID],
  categories: ['UNCATEGORIZED', 'SHOPPING'],
  categorySources: ['MANUAL'],
  cashFlows: ['SPENDING'],
  baseAmount: 'MISSING',
  amount: {min: '10', max: '99.5'},
  categoryStatuses: ['FAILED'],
  recurringSeriesKey: SERIES_KEY,
  merchantGroup: MERCHANT_ID,
  incomeSource: 'INCOME:example employer',
  tagIds: [TAG_ID],
  uncategorized: true,
  waiting: true,
  search: '2026',
};

test('a link the app writes opens with every filter, the open transaction and the order it was written with', () => {
  const search: BankTransactionSearchParams = {
    ...EVERY_FILTER,
    transactionId: ACCOUNT_ID,
    oneByOne: true,
    sort: {by: 'amount', order: 'ASC'},
  };
  expect(openLink(search)).toEqual(search);
});

for (const [name, broken, rest] of [
  ['date', {date: 'yesterday'}, {}],
  ['date that does not exist', {date: {from: '2026-02-30'}}, {}],
  ['account', {bankAccountIds: ['abc']}, {}],
  ['account id of a version the API refuses', {bankAccountIds: [VERSION_1_ID]}, {}],
  [
    'account among good ones',
    {bankAccountIds: [ACCOUNT_ID, 'abc']},
    {bankAccountIds: [ACCOUNT_ID]},
  ],
  ['category among good ones', {categories: ['RETIRED', 'SHOPPING']}, {categories: ['SHOPPING']}],
  ['category source', {categorySources: ['NOPE']}, {}],
  ['cash flow', {cashFlows: ['SPENDING', 'NOPE']}, {cashFlows: ['SPENDING']}],
  ['category status', {categoryStatuses: 'NOPE'}, {}],
  ['tag', {tagIds: [7]}, {}],
  ['currency total', {baseAmount: 'NOPE'}, {}],
  ['amount', {amount: 'ten'}, {}],
  ['negative amount', {amount: {min: '-5'}}, {}],
  ['search longer than the list takes', {search: 'a'.repeat(1001)}, {}],
  ['recurring payment', {recurringSeriesKey: 'NOPE'}, {}],
  ['merchant', {merchantGroup: 'NOPE'}, {}],
  ['income source', {incomeSource: 'a'.repeat(1001)}, {}],
  ['uncategorized flag', {uncategorized: 'yes'}, {}],
  ['waiting flag', {waiting: 'yes'}, {}],
  ['open transaction', {transactionId: 7}, {}],
  ['categorize flag', {oneByOne: 'yes'}, {}],
  ['order', {sort: {by: 'mood', order: 'ASC'}}, {}],
] as const) {
  test(`a link with a broken ${name} opens with the rest of its filters`, () => {
    expect(openLink({baseAmount: 'MISSING', search: 'bakery', ...broken})).toEqual({
      ...(!('baseAmount' in broken) && {baseAmount: 'MISSING'}),
      ...(!('search' in broken) && {search: 'bakery'}),
      ...rest,
    });
  });
}

test('an address that asks for the amounts in totals opens with its other filters', () => {
  expect(openLink({baseAmount: 'PRESENT', cashFlows: ['INCOME']})).toEqual({cashFlows: ['INCOME']});
});

test('a range with one broken end keeps the other, and one with its lowest amount above the highest is dropped', () => {
  expect(openLink({date: {from: 'garbled', to: '2026-11-30'}})).toEqual({date: {to: '2026-11-30'}});
  expect(openLink({date: {from: '2026-11-01', to: null}})).toEqual({date: {from: '2026-11-01'}});
  expect(openLink({amount: {min: 'ten', max: '50'}})).toEqual({amount: {max: '50'}});
  expect(openLink({amount: {min: '100', max: '10'}, search: 'bakery'})).toEqual({search: 'bakery'});
});

test('an address with parameters the list does not know opens with the filters it knows', () => {
  expect(
    openLink({
      search: 'bakery',
      view: 'compact',
      bookingDate: {from: '2026-11-01'},
      financialEventTypes: ['OWN_TRANSFER'],
    }),
  ).toEqual({search: 'bakery'});
});

test('a typed address with a plain value in any filter opens the list filtered to that one value', () => {
  for (const [address, filters] of [
    [`?bankAccountIds=${ACCOUNT_ID}`, {bankAccountIds: [ACCOUNT_ID]}],
    ['?categories=GROCERIES', {categories: ['GROCERIES']}],
    ['?categorySources=MANUAL', {categorySources: ['MANUAL']}],
    ['?cashFlows=SPENDING', {cashFlows: ['SPENDING']}],
    ['?categoryStatuses=FAILED', {categoryStatuses: ['FAILED']}],
    [`?tagIds=${TAG_ID}`, {tagIds: [TAG_ID]}],
    ['?search=2026', {search: '2026'}],
  ] as const) {
    expect(openAddress(address), address).toEqual(filters);
  }
});

test('an older link with its amounts as numbers, and one naming the uncategorized rows its own way, open the same lists', () => {
  expect(openLink({amount: {min: 10, max: 99.5}})).toEqual({amount: {min: '10', max: '99.5'}});
  expect(openLink({needsAttention: true, search: 'bakery'})).toEqual({
    uncategorized: true,
    search: 'bakery',
  });
});

test('every internal movement in a link opens as one filter', () => {
  expect(openLink({cashFlows: ['SPENDING', 'CURRENCY_EXCHANGE', 'OWN_TRANSFER']})).toEqual({
    cashFlows: ['SPENDING', 'INTERNAL'],
  });
});

test('the list request carries every filter of the address as the API reads it', () => {
  const request: Record<string, unknown> = {};
  for (const [name, value] of new URLSearchParams(requestFor(EVERY_FILTER))) {
    const [key, end] = [...name.matchAll(/\[(\w*)\]/g)].map(([, part]) => part);
    if (end) request[key] = {...(request[key] as object | undefined), [end]: value};
    else if (end === '') request[key] = [...((request[key] as string[] | undefined) ?? []), value];
    else request[key] = value;
  }
  expect(bankTransactionFilterQuerySchema.parse(request)).toEqual(EVERY_FILTER);
});

const machineTimeZone = process.env.TZ;
afterEach(() => {
  if (machineTimeZone === undefined) delete process.env.TZ;
  else process.env.TZ = machineTimeZone;
});

for (const [timeZone, startOfNovember, oneOffset] of [
  ['America/New_York', '2026-11-01T04:00:00.000Z', '2026-11-01T00:00:00-04:00'],
  ['Asia/Tokyo', '2026-10-31T15:00:00.000Z', '2026-11-01T00:00:00+09:00'],
] as const) {
  test(`in ${timeZone}, a link holds plain days that open as the same days, and an older link's moment opens as its day there`, () => {
    process.env.TZ = timeZone;
    expect(new Date(startOfNovember).getHours()).toBe(0);
    const address = defaultStringifySearch(periodDrill('2026-11-01', '2026-11-30'));
    expect(decodeURIComponent(address)).toBe('?date={"from":"2026-11-01","to":"2026-11-30"}');
    expect(requestFor(openAddress(address))).toBe(
      'filter[date][from]=2026-11-01&filter[date][to]=2026-11-30',
    );
    for (const from of [startOfNovember, oneOffset]) {
      expect(openLink({date: {from}})).toEqual({date: {from: '2026-11-01'}});
    }
  });
}
