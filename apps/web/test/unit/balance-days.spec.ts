import type {BankBalanceTrendPeriod, ScopedBankBalanceTrend} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {shownPeriod} from '../../src/features/banking/utils/shown-period';
import type {TrendsSearch} from '../../src/features/trends/types/trends-search';
import {
  balanceDays,
  balanceInterval,
  earlierBalanceDays,
} from '../../src/features/trends/utils/balance-days';
import {knownBalances} from '../../src/features/trends/utils/known-balances';
import {reportScope} from '../data/report-scope.data';

const at = (
  start: string,
  end: string,
  total: string | null,
  unknownBalances = 0,
): BankBalanceTrendPeriod => ({
  start,
  end,
  complete: true,
  total,
  unknownBalances,
  accounts: ['one', 'two']
    .slice(0, unknownBalances)
    .map((id) => ({id, balance: null, ownBalance: null, unknown: true})),
});

const trend = (
  interval: ScopedBankBalanceTrend['interval'],
  periods: BankBalanceTrendPeriod[],
): ScopedBankBalanceTrend => ({
  baseCurrency: 'EUR',
  interval,
  periods,
  knownDays: null,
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

const FIVE = {start: '2026-09-30', end: '2026-10-05'};

test('a balance stands on every day that knows the same accounts as the last one, and on no other', () => {
  const coveredThrough = '2026-10-04';
  const answer = trend('day', [
    at('2026-10-01', '2026-10-01', '100.00', 1),
    at('2026-10-02', '2026-10-02', null),
    at('2026-10-03', '2026-10-03', '300.00'),
    at('2026-10-04', '2026-10-04', '250.50'),
  ]);
  const scope = {
    ...answer.scope,
    bankAccountIds: ['one'],
    heldBackBy: [{bankAccountId: 'one', coveredThrough}],
  };
  const {days, counted} = balanceDays(knownBalances({...answer, scope}), FIVE, {
    compared: 20_000,
    today: TODAY,
    startDay: 1,
  });
  expect(days.map(({through}) => through)).toEqual([null, null, null, 30_000, 25_050, null]);
  expect(days.map(({known}) => known)).toEqual([false, false, false, true, true, false]);
  expect(counted).toMatchObject({date: '2026-10-04', compared: 20_000});
});

const BOTH = [
  {id: 'one', balance: '900.00', ownBalance: '1000.00', unknown: false},
  {id: 'two', balance: '100.00', ownBalance: '100.00', unknown: false},
];
const ofBoth = (of: ScopedBankBalanceTrend, bankAccountIds = ['one', 'two']) => ({
  ...of,
  periods: of.periods.map((period) => ({...period, accounts: BOTH})),
  scope: {...of.scope, bankAccountIds},
});

test('a day that knows as many accounts as the last one, but another one, has no total', () => {
  const [one, two] = BOTH;
  const day = (date: string, accounts: BankBalanceTrendPeriod['accounts']) => ({
    ...at(date, date, '100.00', 1),
    accounts,
  });
  const {days} = knownBalances({
    ...trend('day', [
      day('2026-10-04', [one, {id: 'two', balance: null, ownBalance: null, unknown: true}]),
      day('2026-10-05', [{id: 'one', balance: null, ownBalance: null, unknown: true}, two]),
    ]),
    scope: reportScope('2026-10-04', '2026-10-05', ['one', 'two']),
  });
  expect(days.map(({cents}) => cents)).toEqual([null, 10_000]);
});

test('a month end unknown for one account has no total, one the answer knows has it also among missing days, and each stands for all its days', () => {
  const both = ofBoth(
    trend('month', [
      at('2026-08-01', '2026-08-31', '100.00'),
      at('2026-09-01', '2026-09-30', null),
      at('2026-10-01', '2026-10-31', '300.00'),
    ]),
  );
  const [august, september, october] = both.periods;
  const [one, two] = BOTH;
  const accounts = [{...one, balance: null, ownBalance: null, unknown: true}, two];
  const known = knownBalances({
    ...both,
    periods: [august, {...september, unknownBalances: 1, accounts}, october],
    scope: {
      ...both.scope,
      missingDays: [{bankAccountId: 'one', from: '2026-08-31', to: '2026-10-02'}],
    },
  });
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
    {compared: null, today: TODAY, startDay: 1},
  );
  expect(days.map(({through}) => through)).toEqual([10_000, null, 30_000]);
});

test.each<{name: string; totals: (string | null)[]; expected: (number | null)[]}>([
  {name: 'ends', totals: ['100.00', '200.00', null], expected: [10_000, 20_000, null]},
  {name: 'starts', totals: [null, '200.00', '300.00'], expected: [null, 20_000, 30_000]},
  {name: 'starts and ends', totals: [null, null, null], expected: [null, null, null]},
])(
  'a period that $name on days without a balance keeps every balance it knows',
  ({totals, expected}) => {
    const months = trend(
      'month',
      totals.map((total, i) => at(`2026-0${i + 1}-01`, `2026-0${i + 1}-28`, total, total ? 0 : 1)),
    );
    const known = knownBalances({
      ...months,
      scope: {...months.scope, bankAccountIds: ['one']},
    });
    const {days} = balanceDays(
      known,
      {start: '2026-01-01', end: '2026-03-28'},
      {compared: null, today: TODAY, startDay: 1},
    );
    expect(days.map(({through}) => through)).toEqual(expected);
  },
);

test('an account the report leaves out has no amount, and a rate missing for it alone explains nothing', () => {
  const {latest} = knownBalances({
    ...trend('day', [
      {
        ...at('2026-11-05', '2026-11-05', null),
        accounts: [
          {id: 'one', balance: null, ownBalance: '1000.00', unknown: false},
          {id: 'two', balance: '100.00', ownBalance: '100.00', unknown: false},
        ],
      },
    ]),
    scope: reportScope('2026-11-05', '2026-11-05', ['two']),
  });
  expect(latest).toMatchObject({lacksRate: false, accounts: [{id: 'two'}]});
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

test('a period has a balance only when an account it counts has one', () => {
  const [one, two] = BOTH;
  const days = trend('day', [at('2026-10-04', '2026-10-04', null)]);
  const withRows = (accounts: BankBalanceTrendPeriod['accounts'], counted: string[]) =>
    knownBalances({
      ...days,
      periods: days.periods.map((period) => ({...period, accounts})),
      scope: reportScope('2026-10-04', '2026-10-04', counted),
    }).hasBalance;
  const unknown = {id: 'one', balance: null, ownBalance: null, unknown: true};
  expect(withRows([one, two], ['two'])).toBe(true);
  expect(withRows([{...one, balance: null}], ['one'])).toBe(true);
  expect(withRows([unknown, two], ['one'])).toBe(false);
  expect(withRows([two], ['one'])).toBe(false);
});

test('a running period’s balance has the coming days, week ends or month ends on its axis, which always ends on the period’s last day, and a finished one has no axis', () => {
  const axisOf = (
    search: TrendsSearch,
    answer: ScopedBankBalanceTrend,
    {today = TODAY, startDay = 1} = {},
  ) =>
    balanceDays(knownBalances(answer), shownPeriod(search, {today, startDay}), {
      compared: null,
      today,
      startDay,
    }).axis?.map(({date}) => date);
  const month = axisOf({}, trend('day', [at('2026-11-01', '2026-11-01', '100.00')]));
  expect(month).toHaveLength(30);
  expect(month?.[29]).toBe('2026-11-30');

  const months = (today: string) =>
    trend('month', [at('2026-09-25', '2026-10-24', '100.00'), at('2026-10-25', today, '200.00')]);
  expect(axisOf({interval: 'year', period: TODAY}, months(TODAY), {startDay: 25})).toEqual([
    '2026-10-24',
    TODAY,
    '2026-12-24',
    '2027-01-24',
  ]);
  for (const [today, ends] of [
    ['2026-12-04', ['2026-12-04', '2026-12-31']],
    ['2026-12-31', ['2026-12-31']],
  ] as const)
    expect(
      axisOf(
        {interval: 'year', period: '2026-01-01'},
        trend('month', [at('2026-12-01', today, '100.00')]),
        {today},
      ),
    ).toEqual(ends);

  for (const [to, ends] of [
    ['2026-11-07', [TODAY, '2026-11-07']],
    ['2026-11-18', [TODAY, '2026-11-15', '2026-11-18']],
  ] as const)
    expect(
      axisOf(
        {interval: 'custom', period: '2026-07-01', to},
        trend('week', [at('2026-11-02', TODAY, '100.00')]),
      ),
    ).toEqual(ends);

  expect(
    axisOf({period: '2026-10-01'}, trend('day', [at('2026-10-01', '2026-10-01', '100.00')])),
  ).toBeUndefined();
});
