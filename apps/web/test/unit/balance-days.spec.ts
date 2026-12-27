import type {BankBalanceTrendPeriod, ScopedBankBalanceTrend} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {shownPeriod} from '../../src/features/banking/utils/shown-period';
import type {TrendsSearch} from '../../src/features/trends/types/trends-search';
import {
  balanceDays,
  balanceInterval,
  earlierBalanceDays,
} from '../../src/features/trends/utils/balance-days';
import {
  comparedBalance,
  holdSameAccounts,
  knownBalances,
} from '../../src/features/trends/utils/known-balances';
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

type Gap = {from: string; to: string};
const missing = (of: ScopedBankBalanceTrend, ...gaps: Gap[]): ScopedBankBalanceTrend => ({
  ...of,
  scope: {...of.scope, missingDays: gaps.map((gap) => ({bankAccountId: 'one', ...gap}))},
});
const FIVE = {start: '2026-09-30', end: '2026-10-05'};

test('a balance stands on every day that knows the same accounts as the last one, and on no other', () => {
  const {days, counted} = balanceDays(
    knownBalances(
      trend('day', [
        at('2026-10-01', '2026-10-01', '100.00', 1),
        at('2026-10-02', '2026-10-02', null),
        at('2026-10-03', '2026-10-03', '300.00'),
        at('2026-10-04', '2026-10-04', '250.50'),
      ]),
    ),
    FIVE,
    {compared: 20_000, today: TODAY},
  );
  expect(days.map(({through}) => through)).toEqual([null, null, null, 30_000, 25_050, null]);
  expect(days.map(({known}) => known)).toEqual([false, false, false, true, true, false]);
  expect(counted).toMatchObject({date: '2026-10-04', compared: 20_000});
});

const BOTH = [
  {id: 'one', balance: '900.00', ownBalance: '1000.00'},
  {id: 'two', balance: '100.00', ownBalance: '100.00'},
];
const ofBoth = (of: ScopedBankBalanceTrend, bankAccountIds = ['one', 'two']) => ({
  ...of,
  periods: of.periods.map((period) => ({...period, accounts: BOTH})),
  scope: {...of.scope, bankAccountIds},
});

test('on a day missing for one account neither the total nor that account has an amount, and a month end stands for all its days', () => {
  const known = knownBalances(
    missing(
      ofBoth(
        trend('month', [
          at('2026-08-01', '2026-08-31', '100.00'),
          at('2026-09-01', '2026-09-30', '200.00'),
          at('2026-10-01', '2026-10-31', '300.00'),
        ]),
      ),
      {from: '2026-09-29', to: '2026-10-02'},
    ),
  );
  expect(known.days.map(({from, date, cents}) => [from, date, cents])).toEqual([
    ['2026-08-01', '2026-08-31', 10_000],
    ['2026-09-01', '2026-09-30', null],
    ['2026-10-01', '2026-10-31', 30_000],
  ]);
  expect(known.days.map(({accounts}) => accounts.map(({ownBalance}) => ownBalance))).toEqual([
    ['1000.00', '100.00'],
    [null, '100.00'],
    ['1000.00', '100.00'],
  ]);
  const {days} = balanceDays(
    known,
    {start: '2026-08-01', end: '2026-10-31'},
    {compared: null, today: TODAY},
  );
  expect(days.map(({through}) => through)).toEqual([10_000, null, 30_000]);
});

test('an account the report leaves out has no amount, and a rate missing for it alone explains nothing', () => {
  const {latest} = knownBalances({
    ...trend('day', [
      {
        ...at('2026-11-05', '2026-11-05', null),
        accounts: [
          {id: 'one', balance: null, ownBalance: '1000.00'},
          {id: 'two', balance: '100.00', ownBalance: '100.00'},
        ],
      },
    ]),
    scope: reportScope('2026-11-05', '2026-11-05', ['two']),
  });
  expect(latest).toMatchObject({lacksRate: false, accounts: [{id: 'two'}]});
});

const compared = (now: ScopedBankBalanceTrend, before: ScopedBankBalanceTrend) =>
  comparedBalance(knownBalances(now), knownBalances(before));

test('an earlier balance is compared only when it knows as many accounts', () => {
  const now = trend('day', [at('2026-11-05', '2026-11-05', '500.00', 1)]);
  const before = (total: string | null, unknown: number) =>
    trend('day', [at('2026-10-31', '2026-10-31', total, unknown)]);
  expect(compared(now, before('400.00', 1))).toBe(40_000);
  expect(compared(now, before('400.00', 2))).toBeNull();
  expect(compared(now, before(null, 1))).toBeNull();
  expect(compared(now, trend('day', []))).toBeNull();
});

test('two answers hold the same accounts when their balances do, whatever the report names', () => {
  const both = ofBoth(trend('day', [at('2026-11-05', '2026-11-05', '1000.00')]));
  const [period] = both.periods;
  const of = (...ids: string[]) =>
    knownBalances({
      ...both,
      periods: [{...period, accounts: ids.map((id) => ({...BOTH[0], id}))}],
    });
  expect(holdSameAccounts(of('one', 'two'), of('two', 'one'))).toBe(true);
  expect(holdSameAccounts(of('one', 'two'), of('one'))).toBe(false);
  expect(holdSameAccounts(of('one'), knownBalances({...both, periods: []}))).toBe(true);
});

test('a balance is compared with none in a gap, and none with a gap of its own', () => {
  const now = trend('day', [at('2026-11-05', '2026-11-05', '500.00')]);
  const before = trend('day', [at('2026-10-31', '2026-10-31', '400.00')]);
  const gap = {from: '2026-10-31', to: '2026-10-31'};
  expect(compared(now, before)).toBe(40_000);
  expect(compared(now, missing(before, gap))).toBeNull();
  expect(compared(missing(now, gap), before)).toBeNull();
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
