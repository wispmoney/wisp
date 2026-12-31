import type {ScopedBankBalanceTrend} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {
  type Asked,
  type BalanceComparison,
  balanceComparison,
} from '../../src/features/trends/utils/balance-comparison';
import {knownBalances} from '../../src/features/trends/utils/known-balances';
import {reportScope} from '../data/report-scope.data';

type Amounts = Record<string, string | null>;

const trendOf = (
  date: string,
  amounts: Amounts,
  {total = '400.00', gaps = []}: {total?: string | null; gaps?: string[]} = {},
): ScopedBankBalanceTrend => ({
  baseCurrency: 'EUR',
  interval: 'day',
  periods: [
    {
      start: date,
      end: date,
      complete: true,
      total,
      unknownBalances: Object.values(amounts).filter((amount) => amount === null).length,
      accounts: Object.entries(amounts).map(([id, amount]) => ({
        id,
        balance: total === null && !Object.values(amounts).includes(null) ? null : amount,
        ownBalance: amount,
        unknown: amount === null,
      })),
    },
  ],
  knownDays: total === null ? null : {from: date, to: date},
  scope: {
    ...reportScope(date, date, Object.keys(amounts)),
    missingDays: gaps.map((bankAccountId) => ({bankAccountId, from: date, to: date})),
  },
});

const NOW = '2026-11-05';
const BEFORE = '2026-10-31';
const ONE = {one: '400.00'};
const BOTH = {one: '300.00', two: '100.00'};
const emptyOf = (trend: ScopedBankBalanceTrend) => ({...trend, periods: []});

const asked = (trend?: ScopedBankBalanceTrend, state: Partial<Asked> = {}): Asked => ({
  answer: trend && knownBalances(trend),
  isRunning: false,
  hasFailed: false,
  ...state,
});
const RUNNING = {isRunning: true};
const FAILED = {hasFailed: true};

const requestsOn = (date: string) => ({
  loading: asked(undefined, RUNNING),
  'failed without an answer': asked(undefined, FAILED),
  'failed with an answer without the new account': asked(trendOf(date, ONE), FAILED),
  'loading again with an answer without the new account': asked(trendOf(date, ONE), RUNNING),
  answered: asked(trendOf(date, BOTH)),
  'answered without balances': asked(emptyOf(trendOf(date, BOTH))),
});
type Request = keyof ReturnType<typeof requestsOn>;

const KNOWN = {is: 'known', cents: 40_000} as const;
const not = {is: 'not-comparable'} as const;
const [loading, none] = [{is: 'loading'}, {is: 'no-balance'}] as const;
const nowFailed = {is: 'failed', request: 'current'} as const;
const failed = {is: 'failed', request: 'earlier'} as const;

const earlierIn: Request[] = [
  'loading',
  'failed without an answer',
  'failed with an answer without the new account',
  'loading again with an answer without the new account',
  'answered',
  'answered without balances',
];

test.each<[Request, BalanceComparison[]]>([
  ['loading', [loading, loading, loading, loading, loading, loading]],
  ['failed without an answer', [nowFailed, nowFailed, nowFailed, nowFailed, nowFailed, nowFailed]],
  [
    'failed with an answer without the new account',
    [loading, failed, KNOWN, KNOWN, nowFailed, not],
  ],
  [
    'loading again with an answer without the new account',
    [loading, failed, KNOWN, KNOWN, loading, not],
  ],
  ['answered', [loading, failed, failed, loading, KNOWN, not]],
  ['answered without balances', [none, none, none, none, none, none]],
])(
  'a balance whose request is %s has one comparison for every earlier request',
  (now, expected) => {
    const of = Object.fromEntries(earlierIn.map((earlier, i) => [earlier, expected[i]]));
    const found = earlierIn.map((earlier) => [
      earlier,
      balanceComparison(requestsOn(NOW)[now], requestsOn(BEFORE)[earlier]),
    ]);
    expect(Object.fromEntries(found)).toEqual(of);
  },
);

test.each<[string, ScopedBankBalanceTrend['interval'], [string, string][], string]>([
  [
    'month',
    'day',
    [
      ['2026-01-10', '2026-01-10'],
      ['2026-01-15', '2026-01-15'],
      ['2026-01-31', '2026-01-31'],
    ],
    '2026-01-10',
  ],
  [
    'year',
    'month',
    [
      ['2025-01-01', '2025-01-31'],
      ['2025-02-01', '2025-02-28'],
      ['2025-03-01', '2025-12-31'],
    ],
    '2025-01-31',
  ],
])(
  'in a %s that ends without a known balance, a picked known day is compared, and without one the last known day',
  (_what, interval, [picked, lastKnown, unknown], day) => {
    const on = ([start, end]: [string, string], amounts: Amounts, total: string | null) => ({
      ...trendOf(end, amounts, {total}).periods[0],
      start,
    });
    const now = asked({
      ...trendOf(unknown[1], {one: null}),
      interval,
      periods: [
        on(picked, ONE, '900.00'),
        on(lastKnown, ONE, '910.00'),
        on(unknown, {one: null}, null),
      ],
    });
    const before = asked(trendOf('2024-12-31', ONE, {total: '880.00'}));
    const compared = {is: 'known', cents: 88_000};
    expect(balanceComparison(now, before, day)).toEqual(compared);
    expect(balanceComparison(now, before)).toEqual(compared);
  },
);

test('a picked day is compared by its own missing days, not by those of the last known one', () => {
  const [first, last] = ['2026-11-04', NOW].map((day) => trendOf(day, {a: '1', b: null}));
  const missing = {bankAccountId: 'b', from: NOW, to: NOW};
  const now = asked({
    ...last,
    periods: [...first.periods, ...last.periods],
    scope: {...last.scope, missingDays: [missing]},
  });
  const before = asked(trendOf(BEFORE, {a: '1', b: null}));
  expect(balanceComparison(now, before, '2026-11-04')).toEqual(KNOWN);
  expect(balanceComparison(now, before)).toEqual({...not, missing: {days: [missing], on: NOW}});
});

test('two answered balances of different accounts are not compared, and wait for nothing', () => {
  expect(balanceComparison(asked(trendOf(NOW, BOTH)), asked(trendOf(BEFORE, ONE)))).toEqual(not);
});

test.each<[string, Amounts, Amounts, BalanceComparison]>([
  ['the same account unknown on both days', {a: '1', b: null}, {b: null, a: '1'}, KNOWN],
  ['another account unknown on each day', {a: '1', b: null}, {a: null, b: '1'}, not],
  ['one more account unknown before', {a: '1', b: '1'}, {a: '1', b: null}, not],
])('with %s', (_what, now, before, expected) => {
  expect(balanceComparison(asked(trendOf(NOW, now)), asked(trendOf(BEFORE, before)))).toEqual(
    expected,
  );
});

test('an account that starts at zero keeps the balances comparable, also beside one that is unknown on both days', () => {
  const now = trendOf(NOW, {...ONE, zero: '0.00', later: null});
  const before = trendOf(BEFORE, {...ONE, zero: null, later: null});
  const [period] = before.periods;
  const accounts = period.accounts.map((account) =>
    account.id === 'zero' ? {...account, unknown: false} : account,
  );
  const known = {...before, periods: [{...period, unknownBalances: 1, accounts}]};
  expect(balanceComparison(asked(now), asked(known))).toEqual(KNOWN);
});

test('days without data and a missing exchange rate say why the balances are not compared', () => {
  const now = asked(trendOf(NOW, BOTH));
  const before = asked(trendOf(BEFORE, BOTH));
  const gapNow = trendOf(NOW, {...BOTH, one: null}, {total: null, gaps: ['one']});
  const gapBefore = trendOf(BEFORE, {...BOTH, two: null}, {total: null, gaps: ['one', 'two']});
  expect(balanceComparison(asked(gapNow), asked(undefined, RUNNING))).toEqual({
    ...not,
    missing: {days: gapNow.scope.missingDays, on: NOW},
  });
  expect(balanceComparison(now, asked(gapBefore))).toEqual({
    ...not,
    missing: {days: gapBefore.scope.missingDays.slice(1), on: BEFORE},
  });
  expect(balanceComparison(now, asked(trendOf(BEFORE, BOTH, {total: null})))).toMatchObject({
    ...not,
    lacksRate: {date: BEFORE},
  });
  const unknownBefore = trendOf(BEFORE, {...BOTH, two: null}, {total: null});
  expect(balanceComparison(now, asked(unknownBefore))).toEqual({...not, isUnknown: true});
  expect(balanceComparison(now, before)).toEqual(KNOWN);
});

test('balances known on both days are compared, whatever days are missing around them', () => {
  const now = asked(trendOf(NOW, BOTH, {gaps: ['one']}));
  expect(balanceComparison(now, asked(trendOf(BEFORE, BOTH, {gaps: ['two']})))).toEqual(KNOWN);
});

test('compares two days when an account outside the total has a balance of its own on the earlier one', () => {
  const withKept = (date: string, ownBalance: string | null) => {
    const trend = trendOf(date, ONE);
    const kept = {id: 'kept', balance: ownBalance, ownBalance, unknown: false};
    return {
      ...trend,
      periods: trend.periods.map((period) => ({...period, accounts: [...period.accounts, kept]})),
    };
  };

  expect(balanceComparison(asked(withKept(NOW, null)), asked(withKept(BEFORE, '500.00')))).toEqual(
    KNOWN,
  );
});
