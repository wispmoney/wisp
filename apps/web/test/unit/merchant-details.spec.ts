import type {MerchantGroup, ScopedMerchantGroupPeriod} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {
  hasPeriods,
  merchantFacts,
  merchantTotal,
  statementNames,
} from '@/features/merchants/utils/merchant-facts';
import {
  openingInterval,
  periodBars,
  periodSeries,
  periodTotal,
  periodsWindow,
} from '@/features/merchants/utils/merchant-periods';

const merchant = (overrides: Partial<MerchantGroup> = {}): MerchantGroup => ({
  id: `b_${'0'.repeat(32)}`,
  name: 'Example Shop',
  kind: 'BRAND',
  logoUrl: null,
  mainCategory: null,
  baseCurrency: 'EUR',
  spent: '90.40',
  paid: '100.40',
  received: '0.00',
  refunded: '10.00',
  count: 12,
  paymentCount: 9,
  averagePayment: '11.16',
  firstDate: '2025-10-20',
  lastDate: '2026-10-14',
  firstPaymentDate: '2025-10-20',
  lastPaymentDate: '2026-10-14',
  firstCountedDate: '2025-10-20',
  lastCountedDate: '2026-10-14',
  excluded: {missingBaseAmount: 2, leftOutOrHidden: 0},
  variants: [],
  ...overrides,
});

const labels = (one: MerchantGroup) => merchantFacts(one).map(({label}) => label);

test('a merchant with payments, refunds, income and uncounted transactions lists every fact', () => {
  expect(
    merchantFacts(
      merchant({received: '1200.00', excluded: {missingBaseAmount: 1, leftOutOrHidden: 1}}),
    ).map(({label, value}) => `${label}: ${value}`),
  ).toEqual([
    'Average: €11.16',
    'How often: About monthly',
    'First payment: 20 Oct 2025',
    'Latest payment: 14 Oct 2026',
    'Refunded: €10.00',
    'Received: +€1,200.00',
    'Not in totals: 2 transactions',
  ]);
});

test('how often shows from three payments on', () => {
  const days = {firstCountedDate: '2026-10-13', lastCountedDate: '2026-10-14'};
  expect(labels(merchant({paymentCount: 2, ...days}))).not.toContain('How often');
  expect(labels(merchant({paymentCount: 3, ...days}))).toContain('How often');
});

test('one payment has one date and no rhythm, refunds alone have no dates', () => {
  const none = {missingBaseAmount: 0, leftOutOrHidden: 0};
  const one = {firstCountedDate: '2026-10-05', lastCountedDate: '2026-10-05', excluded: none};
  expect(
    labels(merchant({...one, count: 1, paymentCount: 1, refunded: '0.00', averagePayment: '8.00'})),
  ).toEqual(['Average', 'Paid on']);
  const refund = merchant({
    ...one,
    count: 1,
    paymentCount: 0,
    averagePayment: null,
    spent: '-10.00',
  });
  expect(labels(refund)).toEqual([]);
  expect(merchantTotal(refund)).toMatchObject({
    text: '+€10.00',
    isIncome: true,
    caption: 'Refunded since Oct 2026',
  });
});

test('the total says what it is, and a merchant outside every total says how many transactions there are', () => {
  expect(merchantTotal(merchant({paymentCount: 1234, count: 1236}))).toEqual({
    text: '€90.40',
    isIncome: false,
    caption: 'Spent across 1,234 payments since Oct 2025',
    scope: 'All accounts and categories, all time',
  });
  const uncounted = merchant({
    count: 3,
    paymentCount: 0,
    refunded: '0.00',
    averagePayment: null,
    firstCountedDate: null,
    lastCountedDate: null,
    excluded: {missingBaseAmount: 0, leftOutOrHidden: 3},
  });
  expect(merchantTotal(uncounted)).toMatchObject({
    text: '3 transactions',
    caption: 'Not in totals\u00a0· since Oct 2025',
  });
  expect(labels(uncounted)).toEqual([]);
  const unconverted = {missingBaseAmount: 3, leftOutOrHidden: 0};
  expect(labels({...uncounted, excluded: unconverted})).toEqual([]);
  expect(hasPeriods(uncounted)).toBe(false);
  const excluded = {missingBaseAmount: 0, leftOutOrHidden: 0};
  expect([2, 3].map((count) => hasPeriods(merchant({count, excluded})))).toEqual([false, true]);
});

test('a merchant opens on months, or on years when its last transaction is older, and on neither past ten years', () => {
  const calendar = {today: '2026-10-18', startDay: 1};
  expect(
    ['2026-10-14', '2025-11-01', '2025-10-31', '2017-01-01', '2016-12-31', null].map((lastDate) =>
      openingInterval({lastDate}, calendar),
    ),
  ).toEqual(['month', 'month', 'year', 'year', undefined, undefined]);
});

test('statement names come most used first with a count of payments and refunds together, and without an amount where none counts', () => {
  const name = {spent: '0.00', received: '0.00', counted: 0, lastDate: null};
  const names = statementNames(
    merchant({
      variants: [
        {...name, key: 'a', name: 'Shop A', count: 1, counted: 1, received: '5.00'},
        {...name, key: 'b', name: 'Shop B', count: 4},
        {...name, key: 'c', name: 'Shop C', count: 2, counted: 2, spent: '15.00'},
      ],
    }),
  );
  expect(names.map(({name, count, amount}) => [name, count, amount])).toEqual([
    ['Shop B', '4 transactions', null],
    ['Shop C', '2 transactions', '€15.00'],
    ['Shop A', '1 transaction', '+€5.00'],
  ]);
});

const period = (overrides: Partial<ScopedMerchantGroupPeriod>): ScopedMerchantGroupPeriod => ({
  start: '2026-10-01',
  end: '2026-10-31',
  complete: true,
  spent: '20.00',
  received: '0.00',
  count: 2,
  ...overrides,
});

const CALENDAR = {today: '2026-10-18', startDay: 1};

test('a period is a bar in cents that opens its transactions, and says when it runs, misses days or is unknown', () => {
  const both = merchant({received: '30.00'});
  const bars = periodBars(
    both,
    [
      period({start: '2026-08-01', end: '2026-08-31', spent: null, received: null}),
      period({start: '2026-09-01', end: '2026-09-20', complete: false, spent: '-4.00'}),
      period({end: '2026-10-18', complete: false, received: '30.00'}),
    ],
    'month',
    CALENDAR,
  );
  expect(bars.map(({name, state}) => [name, state])).toEqual([
    ['August 2026', 'no-data'],
    ['September 2026', 'partly-covered'],
    ['October 2026', 'so-far'],
  ]);
  expect(bars[1]).toMatchObject({values: [-400, 0], transactions: 2});
  expect(bars[2]).toMatchObject({
    values: [2000, 3000],
    link: {
      to: '/transactions',
      search: {merchantGroup: both.id, date: {from: '2026-10-01', to: '2026-10-18'}},
    },
  });
  expect(periodBars(both, [period({start: '2026-10-12'})], 'week', CALENDAR)[0].name).toBe(
    '12 – 18 Oct',
  );
});

test('months and years run from the owner’s start day, and a month too short for it starts on its last day', () => {
  const calendar = {today: '2026-10-30', startDay: 31};
  expect(periodsWindow('month', calendar)).toEqual({from: '2025-10-31', to: '2026-10-30'});
  expect(periodsWindow('year', calendar)).toEqual({from: '2017-01-31', to: '2026-10-30'});
  expect(periodsWindow('week', calendar)).toEqual({from: '2026-05-04', to: '2026-10-30'});
  const bars = periodBars(
    merchant(),
    [
      period({start: '2025-12-31', end: '2026-01-30'}),
      period({start: '2026-02-28', end: '2026-03-30'}),
      period({start: '2026-09-30', end: '2026-10-29', complete: false}),
    ],
    'month',
    calendar,
  );
  expect(bars.map(({tick, name, state}) => [tick, name, state])).toEqual([
    ['Dec', '31 Dec 2025 – 30 Jan 2026', 'complete'],
    ['Feb', '28 Feb – 30 Mar', 'complete'],
    ['Sep', '30 Sep – 30 Oct', 'so-far'],
  ]);
  const [year] = periodBars(merchant(), [period({start: '2026-01-31'})], 'year', calendar);
  expect([year.tick, year.name]).toEqual(['2026', '31 Jan 2026 – 30 Jan 2027']);
});

test('the total shows what was received in a period without spending', () => {
  const received = period({spent: '0.00', received: '30.00'});
  expect(periodTotal(merchant(), received)).toEqual({
    text: '+€30.00',
    isIncome: true,
    verb: 'Received',
  });
  expect(periodTotal(merchant(), period({received: '30.00'})).text).toBe('€20.00');
  expect(periodTotal(merchant(), period({spent: null, received: null})).text).toBe('—');
});

test('bars take the category colour, except beside money received', () => {
  const groceries = {mainCategory: 'GROCERIES'} as const;
  expect(periodSeries(merchant(groceries))).toEqual([
    {label: 'Spent', tone: 'out', colour: 'var(--color-category-groceries)'},
  ]);
  for (const mainCategory of [null, 'NEEDS_REVIEW'] as const)
    expect(periodSeries(merchant({mainCategory}))[0].colour).toBeUndefined();
  expect(periodSeries(merchant({...groceries, received: '30.00'}))).toEqual([
    {label: 'Spent', tone: 'out'},
    {label: 'Received', tone: 'in'},
  ]);
  expect(periodSeries(merchant({...groceries, paymentCount: 0, received: '30.00'}))).toEqual([
    {label: 'Received', tone: 'in'},
  ]);
});
