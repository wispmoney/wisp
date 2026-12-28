import type {BankBalanceTrend, BankBalanceTrendPeriod} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {accountBalanceLine, totalBalanceLine} from '../../src/features/accounts/utils/balance-line';
import {changesOf} from '../../src/features/banking/utils/reading-days';

type Account = Partial<BankBalanceTrendPeriod['accounts'][number]>;

const period = (
  end: string,
  total: string | null,
  accounts: Record<string, Account>,
): BankBalanceTrendPeriod => ({
  start: `${end.slice(0, 7)}-01`,
  end,
  complete: end !== '2026-11-26',
  total,
  unknownBalances: Object.values(accounts).filter(({unknown}) => unknown).length,
  accounts: Object.entries(accounts).map(([id, account]) => ({
    id,
    balance: null,
    ownBalance: null,
    unknown: false,
    ...account,
  })),
});

const trend = (...periods: BankBalanceTrendPeriod[]): BankBalanceTrend => ({
  baseCurrency: 'EUR',
  interval: 'month',
  periods,
});

const has = (amount: string): Account => ({balance: amount, ownBalance: amount});
const unknown: Account = {unknown: true};
const SHOWN = [
  {id: 'one', currency: 'EUR'},
  {id: 'two', currency: 'EUR'},
];

test('the total draws every known month end and compares with the first one that knows the same accounts as the last', () => {
  const {days, comparedWith} = totalBalanceLine(
    trend(
      period('2026-07-31', '10.00', {one: has('10.00'), two: unknown}),
      period('2026-08-31', '20.00', {one: unknown, two: has('20.00')}),
      period('2026-09-30', '30.50', {one: has('10.50'), two: has('20.00')}),
      period('2026-10-31', null, {one: unknown, two: unknown}),
      period('2026-11-26', '-5.05', {one: has('-25.05'), two: has('20.00')}),
    ),
    SHOWN,
  );
  expect(days.map(({date, through}) => [date, through])).toEqual([
    ['2026-07-31', 1000],
    ['2026-08-31', 2000],
    ['2026-09-30', 3050],
    ['2026-10-31', null],
    ['2026-11-26', -505],
  ]);
  expect(days.map(({isRunning}) => isRunning)).toEqual([false, false, false, false, true]);
  expect(comparedWith?.date).toBe('2026-09-30');
});

test('the total has nothing to compare with when no earlier month end knows the same accounts', () => {
  const {comparedWith} = totalBalanceLine(
    trend(
      period('2026-10-31', '10.00', {one: has('10.00'), two: unknown}),
      period('2026-11-26', '30.00', {one: has('10.00'), two: has('20.00')}),
    ),
    SHOWN,
  );
  expect(comparedWith).toBeUndefined();
});

test('a month without a total says whether an exchange rate is what it lacks', () => {
  const {days} = totalBalanceLine(
    trend(
      period('2026-09-30', null, {one: has('10.00'), two: {ownBalance: '99.00'}}),
      period('2026-10-31', null, {one: has('10.00'), two: unknown}),
      period('2026-11-26', '10.00', {one: has('10.00'), two: has('0.00')}),
    ),
    SHOWN,
  );
  expect(days.map(({lacksRate}) => lacksRate)).toEqual([true, false, false]);
});

test('a change is counted only from the month before, when both know the same accounts', () => {
  const {days} = totalBalanceLine(
    trend(
      period('2026-06-30', '100.00', {one: has('100.00'), two: unknown}),
      period('2026-07-31', null, {one: unknown, two: unknown}),
      period('2026-08-31', '150.00', {one: has('150.00'), two: unknown}),
      period('2026-09-30', '140.00', {one: has('140.00'), two: unknown}),
      period('2026-10-31', '340.00', {one: has('140.00'), two: has('200.00')}),
      period('2026-11-26', '345.00', {one: has('145.00'), two: has('200.00')}),
    ),
    SHOWN,
  );
  expect([...changesOf(days)]).toEqual([
    ['2026-09-30', -1000],
    ['2026-11-26', 500],
  ]);
});

const POUNDS = [
  {id: 'one', currency: 'GBP'},
  {id: 'two', currency: 'GBP'},
  {id: 'spare', currency: 'EUR'},
];
const pounds = (amount: string): Account => ({ownBalance: amount});

test('a total that rests in the one currency of its accounts has its line in that currency, without a rate too and without hidden accounts', () => {
  const months = trend(
    period('2026-10-31', null, {one: pounds('10.00'), two: unknown, spare: has('0.00')}),
    period('2026-11-26', null, {
      one: pounds('10.00'),
      two: pounds('5.50'),
      spare: has('0.00'),
      hidden: {ownBalance: '99.00'},
    }),
  );
  const {days, currency} = totalBalanceLine(months, POUNDS, 'GBP');
  expect(currency).toBe('GBP');
  expect(days.map(({through, lacksRate}) => [through, lacksRate])).toEqual([
    [1000, false],
    [1550, false],
  ]);
});

test('a line whose accounts held another currency before stays in the main one', () => {
  const {days, currency} = totalBalanceLine(
    trend(
      period('2026-10-31', '19.00', {
        one: {balance: '12.00', ownBalance: '10.00'},
        spare: has('7.00'),
      }),
      period('2026-11-26', '12.00', {
        one: {balance: '12.00', ownBalance: '10.00'},
        spare: has('0.00'),
      }),
    ),
    POUNDS,
    'GBP',
  );
  expect(currency).toBe('EUR');
  expect(days.map(({through}) => through)).toEqual([1900, 1200]);
});

test("an account's line is in its own currency, starts with its history, keeps later gaps and is carried on after its last day with data", () => {
  const own = (ownBalance: string | null): Record<string, Account> => ({
    other: has('10.00'),
    mine: {ownBalance},
  });
  const months = trend(
    period('2026-07-31', '10.00', own(null)),
    period('2026-08-31', '10.00', own('1200.50')),
    period('2026-09-30', '10.00', own(null)),
    period('2026-10-31', '10.00', own('-40.05')),
    period('2026-11-26', '10.00', own('-40.05')),
  );
  const {days, comparedWith} = accountBalanceLine(months, 'mine', '2026-10-31');
  expect(days.map(({date, through, carriedOn}) => [date, through, carriedOn])).toEqual([
    ['2026-08-31', 120050, false],
    ['2026-09-30', null, false],
    ['2026-10-31', -4005, false],
    ['2026-11-26', -4005, true],
  ]);
  expect(comparedWith?.date).toBe('2026-08-31');
  expect(accountBalanceLine(months, 'mine').days.some(({carriedOn}) => carriedOn)).toBe(false);
  expect(accountBalanceLine(months, 'missing')).toEqual({days: [], comparedWith: undefined});
});
