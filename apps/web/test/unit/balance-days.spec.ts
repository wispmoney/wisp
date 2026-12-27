import type {BankBalanceTrendPeriod, ScopedBankBalanceTrend} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {shownPeriod} from '../../src/features/banking/utils/shown-period';
import type {TrendsSearch} from '../../src/features/trends/types/trends-search';
import {
  balanceDays,
  balanceInterval,
  comparedBalance,
  earlierBalanceDays,
} from '../../src/features/trends/utils/balance-days';
import {reportScope} from '../data/report-scope.data';

const at = (
  start: string,
  end: string,
  total: string | null,
  unknownBalances = 0,
): BankBalanceTrendPeriod => ({start, end, complete: true, total, unknownBalances, accounts: []});

const trend = (
  interval: ScopedBankBalanceTrend['interval'],
  periods: BankBalanceTrendPeriod[],
): ScopedBankBalanceTrend => ({
  baseCurrency: 'EUR',
  interval,
  periods,
  scope: reportScope(periods[0]?.start ?? null, periods[periods.length - 1]?.end ?? null),
});

const TODAY = '2026-11-05';
const periodOf = (search: TrendsSearch, startDay = 1) =>
  shownPeriod(search, {today: TODAY, startDay});

test('the line has day ends for up to 92 days, week ends for up to 104 weeks, else month ends, and a year has month ends', () => {
  const own = (period: string, to: string) =>
    balanceInterval(periodOf({interval: 'custom', period, to}));
  expect(balanceInterval(periodOf({}))).toBe('day');
  expect(balanceInterval(periodOf({interval: 'quarter', period: '2026-07-01'}))).toBe('day');
  expect(balanceInterval(periodOf({interval: 'year', period: '2026-01-01'}))).toBe('month');
  expect(own('2026-07-01', '2026-09-30')).toBe('day');
  expect(own('2026-07-01', '2026-10-01')).toBe('week');
  expect(own('2024-10-07', '2026-10-04')).toBe('week');
  expect(own('2024-10-06', '2026-10-03')).toBe('month');
});

const covered = (...days: [date: string, known: boolean][]) =>
  days.map(([date, known]) => ({date, known}));

test('a balance stands on every day that knows the same accounts as the last one, and on no other', () => {
  const {days, counted} = balanceDays(
    trend('day', [
      at('2026-10-01', '2026-10-01', '100.00', 1),
      at('2026-10-02', '2026-10-02', null),
      at('2026-10-03', '2026-10-03', '300.00'),
      at('2026-10-04', '2026-10-04', '250.50'),
    ]),
    covered(
      ['2026-09-30', true],
      ['2026-10-01', true],
      ['2026-10-02', true],
      ['2026-10-03', true],
      ['2026-10-04', true],
      ['2026-10-05', false],
    ),
    20_000,
  );
  expect(days.map(({through}) => through)).toEqual([null, null, null, 30_000, 25_050, null]);
  expect(days.map(({known}) => known)).toEqual([false, false, false, true, true, false]);
  expect(counted).toMatchObject({date: '2026-10-04', compared: 20_000});
});

test('days no data covers have no balance, and a month end stands for all its days', () => {
  const {days} = balanceDays(
    trend('month', [
      at('2026-08-01', '2026-08-31', '100.00'),
      at('2026-09-01', '2026-09-30', '200.00'),
      at('2026-10-01', '2026-10-31', '300.00'),
    ]),
    covered(['2026-08-31', true], ['2026-09-30', false], ['2026-10-31', true]),
    null,
  );
  expect(days.map(({from, date, through}) => [from, date, through])).toEqual([
    ['2026-08-01', '2026-08-31', 10_000],
    ['2026-09-01', '2026-09-30', null],
    ['2026-10-01', '2026-10-31', 30_000],
  ]);
});

test('an earlier balance is compared only when both know the same accounts', () => {
  const now = trend('day', [at('2026-11-05', '2026-11-05', '500.00', 1)]);
  const before = (total: string | null, unknown: number) =>
    trend('day', [at('2026-10-31', '2026-10-31', total, unknown)]);
  expect(comparedBalance(now, before('400.00', 1))).toBe(40_000);
  expect(comparedBalance(now, before('400.00', 2))).toBeNull();
  expect(comparedBalance(now, before(null, 1))).toBeNull();
  expect(comparedBalance(now, trend('day', []))).toBeNull();
});

test('a balance is compared with the end of the period before, or the same day or period end a year before', () => {
  const days = (search: TrendsSearch, through: string, startDay = 1) =>
    earlierBalanceDays(periodOf(search, startDay), through, {today: TODAY, startDay});
  expect(days({}, TODAY)).toEqual({previous: '2026-10-31', lastYear: '2025-11-05'});
  expect(days({period: '2026-02-01'}, '2026-02-28')).toEqual({
    previous: '2026-01-31',
    lastYear: '2025-02-28',
  });
  expect(days({period: '2025-02-01'}, '2025-02-28')).toEqual({
    previous: '2025-01-31',
    lastYear: '2024-02-29',
  });
  expect(days({period: '2026-02-25'}, '2026-03-24', 25)).toEqual({
    previous: '2026-02-24',
    lastYear: '2025-03-24',
  });
  expect(days({interval: 'year', period: '2025-01-01'}, '2025-12-31')).toEqual({
    previous: '2024-12-31',
    lastYear: undefined,
  });
  expect(days({interval: 'year', period: '2026-01-01'}, TODAY)).toEqual({
    previous: '2025-12-31',
    lastYear: '2025-11-05',
  });
});
