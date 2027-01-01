import type {BankBalanceTrendPeriod, ReportScope, ScopedBankBalanceTrend} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {balanceReadings} from '../../src/features/accounts/utils/balance-readings';
import {changesOf} from '../../src/features/banking/utils/reading-days';
import {balanceComparison} from '../../src/features/trends/utils/balance-comparison';
import {knownBalances} from '../../src/features/trends/utils/known-balances';
import {reportScope} from '../data/report-scope.data';

const NOT_YET = Symbol('not yet');

type Day = {
  date: string;
  total: string | null;
  own: Record<string, string | null | typeof NOT_YET>;
};

function trendOf(
  days: Day[],
  scope: Partial<ReportScope> = {},
  baseCurrency = 'EUR',
): ScopedBankBalanceTrend {
  const periods = days.map(({date, total, own}): BankBalanceTrendPeriod => {
    const accounts = Object.entries(own).map(([id, amount]) => {
      const known = amount === NOT_YET ? null : amount;
      return {id, balance: known, ownBalance: known, unknown: known === null};
    });
    return {
      start: date,
      end: date,
      complete: true,
      total,
      unknownBalances: accounts.filter(({unknown}) => unknown).length,
      accounts,
    };
  });
  return {
    baseCurrency,
    interval: 'day',
    periods,
    knownDays: null,
    scope: {
      ...reportScope(days[0].date, days[days.length - 1].date, Object.keys(days[0].own)),
      ...scope,
    },
  };
}

function onBothPages(trend: ScopedBankBalanceTrend) {
  const counted = trend.scope.bankAccountIds.map((id) => ({id, currency: 'EUR', amountNow: 1}));
  const accounts = balanceReadings(trend, {counted});
  const trends = knownBalances(trend);
  const idsOf = (started: ReportScope['newAccounts']) =>
    started.map(({bankAccountId}) => bankAccountId);
  return {
    accounts: {
      line: accounts.days.map(({through}) => through),
      started: idsOf(accounts.started),
    },
    trends: {line: trends.days.map(({cents}) => cents), started: idsOf(trends.started)},
  };
}

const started = (bankAccountId: string, coveredFrom: string) => ({bankAccountId, coveredFrom});
const SAVINGS = started('savings', '2026-12-28');

const ADDED = trendOf(
  [
    {date: '2026-12-26', total: '90.00', own: {everyday: '90.00', savings: NOT_YET}},
    {date: '2026-12-27', total: '100.00', own: {everyday: '100.00', savings: NOT_YET}},
    {date: '2026-12-28', total: '1000.00', own: {everyday: '100.00', savings: '900.00'}},
    {date: '2026-12-29', total: '1005.00', own: {everyday: '105.00', savings: '900.00'}},
  ],
  {newAccounts: [SAVINGS]},
);

test.each<[string, ScopedBankBalanceTrend, {line: (number | null)[]; started: string[]}]>([
  [
    'an account with money in it is added',
    ADDED,
    {line: [9000, 10_000, 100_000, 100_500], started: ['savings']},
  ],
  [
    'an older account has a day missing',
    trendOf(
      [
        {date: '2026-12-26', total: '90.00', own: {everyday: '90.00', savings: NOT_YET}},
        {date: '2026-12-27', total: null, own: {everyday: null, savings: NOT_YET}},
        {date: '2026-12-28', total: '1000.00', own: {everyday: '100.00', savings: '900.00'}},
      ],
      {
        newAccounts: [SAVINGS],
        missingDays: [{bankAccountId: 'everyday', from: '2026-12-27', to: '2026-12-27'}],
      },
    ),
    {line: [9000, null, 100_000], started: ['savings']},
  ],
  [
    'the range starts on the first day of the new account',
    trendOf([
      {date: '2026-12-28', total: '1000.00', own: {everyday: '100.00', savings: '900.00'}},
      {date: '2026-12-29', total: '1005.00', own: {everyday: '105.00', savings: '900.00'}},
    ]),
    {line: [100_000, 100_500], started: []},
  ],
  [
    'every account starts on the same day inside the range',
    trendOf(
      [{date: '2026-12-28', total: '1000.00', own: {everyday: '100.00', savings: '900.00'}}],
      {from: '2026-12-01', newAccounts: [started('everyday', '2026-12-28'), SAVINGS]},
    ),
    {line: [100_000], started: []},
  ],
  [
    'two accounts start on different days and a third after the last counted day',
    trendOf(
      [
        {date: '2026-12-26', total: '1.00', own: {a: '1.00', b: NOT_YET, c: NOT_YET}},
        {date: '2026-12-27', total: '3.00', own: {a: '1.00', b: '2.00', c: NOT_YET}},
        {date: '2026-12-28', total: '7.00', own: {a: '1.00', b: '2.00', c: '4.00'}},
      ],
      {newAccounts: [started('b', '2026-12-27')], laterAccounts: [started('c', '2026-12-28')]},
    ),
    {line: [100, 300, 700], started: ['b', 'c']},
  ],
])('both pages draw the same days and name the same accounts when %s', (_when, trend, expected) => {
  expect(onBothPages(trend)).toEqual({accounts: expected, trends: expected});
});

test('an account that starts at zero is not named', () => {
  const [before, ...after] = trendOf([
    {date: '2026-12-27', total: '100.00', own: {everyday: '100.00', savings: NOT_YET}},
    {date: '2026-12-28', total: '100.00', own: {everyday: '100.00', savings: '0.00'}},
  ]).periods;
  const accounts = before.accounts.map((account) => ({...account, unknown: false}));
  const trend = {...ADDED, periods: [{...before, unknownBalances: 0, accounts}, ...after]};
  const expected = {line: [10_000, 10_000], started: []};
  expect(onBothPages(trend)).toEqual({accounts: expected, trends: expected});
});

test('the money an added account brings is in no change', () => {
  const {days, atRest} = balanceReadings(ADDED, {
    counted: [
      {id: 'everyday', currency: 'EUR', amountNow: 105},
      {id: 'savings', currency: 'EUR', amountNow: 900},
    ],
    now: {cents: 100_500, currency: 'EUR'},
  });
  expect([...changesOf(days)]).toEqual([
    ['2026-12-27', 1000],
    ['2026-12-29', 500],
  ]);
  expect(atRest.change).toEqual({cents: 100_000, since: '2026-12-28'});

  const asked = (trend: ScopedBankBalanceTrend) => ({
    answer: knownBalances(trend),
    isRunning: false,
    hasFailed: false,
  });
  const before = asked(
    trendOf([{date: '2026-11-30', total: '80.00', own: {everyday: '80.00', savings: NOT_YET}}]),
  );
  const comparedOn = (day: string) => balanceComparison(asked(ADDED), before, day);
  expect(comparedOn('2026-12-27')).toEqual({is: 'known', cents: 8000});
  expect(comparedOn('2026-12-28')).toEqual({is: 'not-comparable'});
});
