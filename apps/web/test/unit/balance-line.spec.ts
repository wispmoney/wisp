import type {BankBalanceTrend, BankBalanceTrendPeriod} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {accountBalanceLine, totalBalanceLine} from '../../src/features/accounts/utils/balance-line';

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

test('the total draws every known month end and compares with the first one that knows the same accounts as the last', () => {
  const {days, comparedWith} = totalBalanceLine(
    trend(
      period('2026-07-31', '10.00', {one: has('10.00'), two: unknown}),
      period('2026-08-31', '20.00', {one: unknown, two: has('20.00')}),
      period('2026-09-30', '30.50', {one: has('10.50'), two: has('20.00')}),
      period('2026-10-31', null, {one: unknown, two: unknown}),
      period('2026-11-26', '-5.05', {one: has('-25.05'), two: has('20.00')}),
    ),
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
  );
  expect(days.map(({lacksRate}) => lacksRate)).toEqual([true, false, false]);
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
