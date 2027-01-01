import type {BankBalanceTrendPeriod, ReportScope, ScopedBankBalanceTrend} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {
  type CountedAccount,
  balanceReadings,
  lineLength,
} from '../../src/features/accounts/utils/balance-readings';
import {accountsTotal} from '../../src/features/banking/utils/account-groups';
import {ownerMonthStart} from '../../src/features/banking/utils/owner-months';
import {
  changesOf,
  lastCoveredPeriod,
  placesOf,
} from '../../src/features/banking/utils/reading-days';

type Account = Partial<BankBalanceTrendPeriod['accounts'][number]>;

const period = (
  end: string,
  total: string | null,
  accounts: Record<string, Account>,
): BankBalanceTrendPeriod => ({
  start: `${end.slice(0, 7)}-01`,
  end,
  complete: end !== '2026-11-26' && end !== '2026-10-29',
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

const trend = (...periods: BankBalanceTrendPeriod[]): ScopedBankBalanceTrend => ({
  baseCurrency: 'EUR',
  interval: 'month',
  periods,
  knownDays: null,
  scope: {
    bankAccountIds: [...new Set(periods.flatMap(({accounts}) => accounts.map(({id}) => id)))],
    from: '2026-07-01',
    through: '2026-11-26',
    heldBackBy: [],
    outOfDate: [],
    newAccounts: [],
    laterAccounts: [],
    missingDays: [],
  },
});

const withNew = (
  answer: ScopedBankBalanceTrend,
  newAccounts: ReportScope['newAccounts'],
): ScopedBankBalanceTrend => ({...answer, scope: {...answer.scope, newAccounts}});

const behind = (
  answer: ScopedBankBalanceTrend,
  bankAccountId: string,
  coveredThrough: string,
): ScopedBankBalanceTrend => ({
  ...answer,
  scope: {...answer.scope, heldBackBy: [{bankAccountId, coveredThrough}]},
});

const has = (amount: string): Account => ({balance: amount, ownBalance: amount});
const unknown: Account = {unknown: true};
const holds = (id: string, currency: string, amountNow: number | null = null): CountedAccount => ({
  id,
  currency,
  amountNow,
});
const SHOWN = [holds('one', 'EUR'), holds('two', 'EUR')];
const MIXED = [holds('one', 'EUR'), holds('two', 'USD')];

test('the total draws every known month end and compares with the first one that knows the same accounts as the last', () => {
  const {days, since} = balanceReadings(
    trend(
      period('2026-07-31', '10.00', {one: has('10.00'), two: unknown}),
      period('2026-08-31', '20.00', {one: unknown, two: has('20.00')}),
      period('2026-09-30', '30.50', {one: has('10.50'), two: has('20.00')}),
      period('2026-10-31', null, {one: unknown, two: unknown}),
      period('2026-11-26', '-5.05', {one: has('-25.05'), two: has('20.00')}),
    ),
    {counted: SHOWN, runningSince: '2026-11-01'},
  );
  expect(days.map(({date, through}) => [date, through])).toEqual([
    ['2026-07-31', 1000],
    ['2026-08-31', 2000],
    ['2026-09-30', 3050],
    ['2026-10-31', null],
    ['2026-11-26', -505],
  ]);
  expect(days.map(({isRunning}) => isRunning)).toEqual([false, false, false, false, true]);
  const ended = balanceReadings(
    trend(
      period('2026-09-30', '30.50', {one: has('30.50')}),
      period('2026-10-29', '20.00', {one: has('20.00')}),
    ),
    {counted: SHOWN, runningSince: '2026-12-01'},
  );
  expect(ended.days.map(({isRunning}) => isRunning)).toEqual([false, false]);
  expect(since).toBe('2026-09-30');
});

test('the total has nothing to compare with when no earlier month end knows the same accounts', () => {
  const {since} = balanceReadings(
    trend(
      period('2026-10-31', '10.00', {one: has('10.00'), two: unknown}),
      period('2026-11-26', '30.00', {one: has('10.00'), two: has('20.00')}),
    ),
    {counted: SHOWN},
  );
  expect(since).toBeUndefined();
});

test('a month without a total says whether an exchange rate is what it lacks', () => {
  const {days} = balanceReadings(
    trend(
      period('2026-09-30', null, {one: has('10.00'), two: {ownBalance: '99.00'}}),
      period('2026-10-31', null, {one: has('10.00'), two: unknown}),
      period('2026-11-26', '10.00', {one: has('10.00'), two: has('0.00')}),
    ),
    {counted: MIXED},
  );
  expect(days.map(({lacksRate}) => lacksRate)).toEqual([true, false, false]);
});

test('names the last day with a total and the accounts whose rate the last day lacks', () => {
  const lacksRate = {one: has('10.00'), two: {ownBalance: '99.00'}};
  const lackedBoth = {one: {ownBalance: '10.00'}, two: {ownBalance: '99.00'}};
  const known = period('2026-08-31', '10.00', {one: has('10.00'), two: has('0.00')});
  const {noRateAfter} = balanceReadings(
    trend(known, period('2026-09-30', null, lackedBoth), period('2026-10-31', null, lacksRate)),
    {counted: MIXED},
  );
  expect(noRateAfter).toEqual({date: '2026-08-31', accounts: ['two']});
  const unknownSince = trend(known, period('2026-09-30', null, {one: has('10.00'), two: unknown}));
  expect(balanceReadings(unknownSince, {counted: MIXED}).noRateAfter).toBeUndefined();
});

test('a change is counted only from the month before, when both know the same accounts', () => {
  const {days} = balanceReadings(
    trend(
      period('2026-06-30', '100.00', {one: has('100.00'), two: unknown}),
      period('2026-07-31', null, {one: unknown, two: unknown}),
      period('2026-08-31', '150.00', {one: has('150.00'), two: unknown}),
      period('2026-09-30', '140.00', {one: has('140.00'), two: unknown}),
      period('2026-10-31', '340.00', {one: has('140.00'), two: has('200.00')}),
      period('2026-11-26', '345.00', {one: has('145.00'), two: has('200.00')}),
    ),
    {counted: SHOWN},
  );
  expect([...changesOf(days)]).toEqual([
    ['2026-09-30', -1000],
    ['2026-11-26', 500],
  ]);
});

const pounds = (amount: string): Account => ({ownBalance: amount});

test('a total in the one currency of its accounts needs no exchange rate, leaves hidden accounts out and is unknown where one account is', () => {
  const months = trend(
    period('2026-09-30', null, {one: pounds('10.00'), two: pounds('4.00'), spare: has('0.00')}),
    period('2026-10-31', null, {one: pounds('10.00'), two: unknown, spare: has('0.00')}),
    period('2026-11-26', null, {
      one: pounds('10.00'),
      two: pounds('5.50'),
      spare: has('0.00'),
      hidden: {ownBalance: '99.00'},
    }),
  );
  const {days, currency, atRest} = balanceReadings(months, {
    counted: [holds('one', 'GBP', 10), holds('two', 'GBP', 5.5), holds('spare', 'EUR', 0)],
    now: {cents: 1550, currency: 'GBP'},
  });
  expect(currency).toBe('GBP');
  expect(days.map(({through, lacksRate}) => [through, lacksRate])).toEqual([
    [1400, false],
    [null, false],
    [1550, false],
  ]);
  expect(atRest).toEqual({
    cents: 1550,
    currency: 'GBP',
    change: {cents: 1400, since: '2026-09-30'},
  });
});

test("today's figure has no change beside a line in another currency", () => {
  const {days, currency, atRest} = balanceReadings(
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
    {
      counted: [holds('one', 'GBP', 10), holds('spare', 'EUR', 0)],
      now: {cents: 1000, currency: 'GBP'},
    },
  );
  expect(currency).toBe('EUR');
  expect(days.map(({through}) => through)).toEqual([1900, 1200]);
  expect(atRest).toEqual({cents: 1000, currency: 'GBP', change: undefined});
});

test("an account's line is in its own currency, starts with its history, keeps later gaps and is carried on after its last day with data", () => {
  const own = (ownBalance: string | null): Record<string, Account> => ({
    other: has('10.00'),
    mine: {ownBalance},
  });
  const months = withNew(
    trend(
      period('2026-07-31', '10.00', own(null)),
      period('2026-08-31', '10.00', own('1200.50')),
      period('2026-09-30', '10.00', own(null)),
      period('2026-10-31', '10.00', own('-40.05')),
      period('2026-11-26', '10.00', own('-40.05')),
    ),
    [{bankAccountId: 'mine', coveredFrom: '2026-08-10'}],
  );
  const mine = {counted: [holds('mine', 'GBP', -40.05)], runningSince: '2026-11-01'};
  const {days, since, currency, on} = balanceReadings(behind(months, 'mine', '2026-10-31'), mine);
  expect(currency).toBe('GBP');
  expect(days.map(({date, through, carriedFrom}) => [date, through, carriedFrom])).toEqual([
    ['2026-08-31', 120050, undefined],
    ['2026-09-30', null, undefined],
    ['2026-10-31', -4005, undefined],
    ['2026-11-26', -4005, '2026-10-31'],
  ]);
  expect(since).toBe('2026-08-31');
  expect(days.slice(-2).map((day) => on(day))).toMatchObject([
    {date: '2026-10-31', cents: -4005, noDataAfter: undefined},
    {date: '2026-10-31', cents: -4005, noDataAfter: '2026-10-31', change: undefined},
  ]);
  const linkedFrom = (coveredThrough: string) => {
    const covered = balanceReadings(behind(months, 'mine', coveredThrough), mine).days;
    return covered.slice(-2).map((day) => {
      const {from, date, isRunning} = lastCoveredPeriod(covered, day, (date) =>
        ownerMonthStart(date, 25),
      );
      return [from, date, isRunning];
    });
  };
  expect(linkedFrom('2026-10-18')).toEqual([
    ['2026-10-01', '2026-10-18', false],
    ['2026-10-01', '2026-10-18', false],
  ]);
  expect(linkedFrom('2026-11-20')).toEqual([
    ['2026-10-01', '2026-10-31', false],
    ['2026-11-01', '2026-11-20', true],
  ]);
  expect(linkedFrom('2026-07-05')).toEqual([
    ['2026-06-25', '2026-07-05', false],
    ['2026-06-25', '2026-07-05', false],
  ]);
  expect(balanceReadings(months, mine).days.some(({carriedFrom}) => carriedFrom)).toBe(false);
  const afterwards = balanceReadings(
    behind(
      trend(period('2026-10-31', null, own('-40.05')), period('2026-11-26', null, own('-40.05'))),
      'mine',
      '2026-09-12',
    ),
    {...mine, now: {cents: -4005, currency: 'GBP'}},
  );
  expect(afterwards.since).toBeUndefined();
  expect(afterwards.atRest).toEqual({cents: -4005, currency: 'GBP', noDataAfter: '2026-09-12'});
  expect(balanceReadings(months, {counted: [holds('missing', 'GBP')]}).days).toEqual([]);
});

test('a total goes on to today after the day one account stops, and a point after that day reads that day', () => {
  const amounts = (one: string) => ({one: has(one), two: has('20.00')});
  const {days, covered, on, atRest} = balanceReadings(
    behind(
      trend(
        period('2026-10-31', '30.00', amounts('10.00')),
        period('2026-11-13', '35.00', amounts('15.00')),
        {...period('2026-11-26', '90.00', amounts('70.00')), start: '2026-11-14'},
      ),
      'two',
      '2026-11-13',
    ),
    {counted: SHOWN, now: {cents: 9000, currency: 'EUR'}, runningSince: '2026-11-01'},
  );
  expect(covered).toBe(days[1]);
  expect(covered).toMatchObject({date: '2026-11-13', through: 3500, isRunning: true});
  expect(days.map(({through, carriedFrom}) => [through, carriedFrom])).toEqual([
    [3000, undefined],
    [3500, undefined],
    [9000, '2026-11-13'],
  ]);
  expect(placesOf(days, (date) => `${date.slice(0, 7)}-01`)).toEqual([0, 0.5, 1]);
  expect(placesOf(days, String)).toEqual([0, 1, 2]);
  expect(on(days[2])).toMatchObject({date: '2026-11-13', cents: 3500, noDataAfter: '2026-11-13'});
  expect(atRest).toMatchObject({cents: 9000, change: {cents: 3000, since: '2026-10-31'}});
});

test('an account whose history starts later counts as nothing until then, also without an exchange rate', () => {
  const {days, currency} = balanceReadings(
    withNew(
      trend(
        period('2026-09-30', null, {one: pounds('100.00'), two: unknown}),
        period('2026-10-31', null, {one: pounds('100.00'), two: pounds('50.00')}),
        period('2026-11-26', null, {one: pounds('110.00'), two: pounds('50.00')}),
      ),
      [{bankAccountId: 'two', coveredFrom: '2026-10-05'}],
    ),
    {counted: [holds('one', 'GBP', 110), holds('two', 'GBP', 50)]},
  );
  expect(currency).toBe('GBP');
  expect(days.map(({through}) => through)).toEqual([10000, 15000, 16000]);
});

test('an account whose data starts after the last counted day leaves the line of the others whole', () => {
  const answer = trend(
    period('2026-09-30', null, {one: pounds('100.00'), two: unknown}),
    period('2026-10-10', null, {one: pounds('110.00'), two: unknown}),
  );
  const laterAccounts = [{bankAccountId: 'two', coveredFrom: '2026-10-15'}];
  const {days} = balanceReadings(
    {...answer, scope: {...answer.scope, laterAccounts}},
    {counted: [holds('one', 'GBP', 110), holds('two', 'GBP', 50)]},
  );
  expect(days.map(({through}) => through)).toEqual([10000, 11000]);
});

test('a line whose range starts in a gap between two statements keeps the days of the gap', () => {
  const {days, since} = balanceReadings(
    trend(
      period('2026-09-30', null, {one: unknown}),
      period('2026-10-31', '20.00', {one: has('20.00')}),
      period('2026-11-26', '30.00', {one: has('30.00')}),
    ),
    {counted: [holds('one', 'EUR', 30)]},
  );
  expect(days.map(({date, through}) => [date, through])).toEqual([
    ['2026-09-30', null],
    ['2026-10-31', 2000],
    ['2026-11-26', 3000],
  ]);
  expect(since).toBe('2026-10-31');
});

const MONTH_ENDS = ['2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-26'];

type MadeAccount = {
  id: string;
  currency: string;
  isHidden: boolean;
  startsAt: number;
  cents: number[];
  gaps: boolean[];
  now: number;
};
type MadeCase = {accounts: MadeAccount[]; rate: number | null; heldBack: number};

function numbersFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

function madeCase(seed: number): MadeCase {
  const next = numbersFrom(seed);
  const currencies = [['GBP'], ['EUR'], ['EUR', 'GBP']][next(3)];
  const points = MONTH_ENDS.length;
  const heldBack = next(3);
  return {
    rate: next(2) ? 1.25 : null,
    heldBack,
    accounts: Array.from({length: 1 + next(4)}, (_, i): MadeAccount => {
      const startsAt = next(3) ? 0 : next(points);
      const isEmpty = next(4) === 0;
      const cents = MONTH_ENDS.map(() => (isEmpty ? 0 : 400 * (next(60) - 10)));
      const later = next(4) === 0 ? 0 : 400 * next(60);
      return {
        id: `account-${i}`,
        currency: currencies[next(currencies.length)],
        isHidden: next(5) === 0,
        startsAt,
        cents,
        gaps: MONTH_ENDS.map(() => next(6) === 0),
        now: heldBack ? later : cents[points - 1],
      };
    }),
  };
}

const stated = (cents: number) => (cents / 100).toFixed(2);
function inCurrency(currency: string, rate: number | null, account: MadeAccount, cents: number) {
  if (account.currency === currency || cents === 0) return cents;
  return currency === 'EUR' && rate !== null ? cents * rate : null;
}
const hasHistory = ({startsAt}: MadeAccount, at: number) => at >= startsAt;
const isUnknown = (account: MadeAccount, at: number) =>
  account.gaps[at] || (!hasHistory(account, at) && account.cents[at] !== 0);

function answerFor(made: MadeCase) {
  const lastPoint = MONTH_ENDS.length - made.heldBack;
  const answer = trend(
    ...MONTH_ENDS.slice(0, lastPoint).flatMap((end, at) => {
      if (!made.accounts.some((account) => hasHistory(account, at))) return [];
      const counted = made.accounts.filter((one) => !one.isHidden && hasHistory(one, at));
      const euros = counted.map((one) =>
        one.gaps[at] ? null : inCurrency('EUR', made.rate, one, one.cents[at]),
      );
      const total =
        counted.length === 0 || euros.includes(null)
          ? null
          : euros.reduce<number>((sum, cents) => sum + cents!, 0);
      return period(
        end,
        total === null ? null : stated(total),
        Object.fromEntries(
          made.accounts.map((one) => {
            const isKnown = hasHistory(one, at) && !one.gaps[at];
            const converted = isKnown ? inCurrency('EUR', made.rate, one, one.cents[at]) : null;
            return [
              one.id,
              {
                ownBalance: isKnown ? stated(one.cents[at]) : null,
                balance: converted === null ? null : stated(converted),
                unknown: !one.isHidden && isUnknown(one, at),
              },
            ];
          }),
        ),
      );
    }),
  );
  return withNew(
    answer,
    made.accounts.flatMap(({id, startsAt}) =>
      startsAt > 0
        ? [{bankAccountId: id, coveredFrom: `${MONTH_ENDS[startsAt].slice(0, 7)}-02`}]
        : [],
    ),
  );
}

function totalNow(accounts: MadeAccount[]) {
  const total = accountsTotal(
    accounts.map(({currency, now}) => ({
      account: {currency, currentBalanceAmount: stated(now)},
      connection: {baseCurrency: 'EUR'},
    })) as Parameters<typeof accountsTotal>[0],
  );
  return total ? {cents: Math.round(total.amount * 100), currency: total.currency} : undefined;
}

const CASES = Array.from({length: 4000}, (_, seed) => seed + 1);

test('for any mix of currencies, gaps, empty, hidden and held-back accounts, every figure is the sum of its accounts, every change compares the same accounts in one currency, and an account is named when it starts on the line with money in it', () => {
  const seen = {
    own: 0,
    converted: 0,
    unknown: 0,
    changes: 0,
    restsWithout: 0,
    laterWithoutRate: 0,
    startsInGap: 0,
    named: 0,
  };
  for (const seed of CASES) {
    const made = madeCase(seed);
    const shown = made.accounts.filter(({isHidden}) => !isHidden);
    const now = totalNow(shown);
    const answer = answerFor(made);
    const {days, currency, atRest, on, started} = balanceReadings(answer, {
      counted: shown.map(({id, currency, now: cents}) => holds(id, currency, cents / 100)),
      now,
    });
    const at = (date: string) => MONTH_ENDS.indexOf(date);
    const sumOn = (date: string) => {
      const counted = shown.filter((one) => hasHistory(one, at(date)));
      const amounts = counted.map((one) =>
        one.gaps[at(date)] ? null : inCurrency(currency!, made.rate, one, one.cents[at(date)]),
      );
      return counted.length === 0 || amounts.includes(null)
        ? null
        : amounts.reduce<number>((sum, cents) => sum + cents!, 0);
    };
    const unknownOn = (date: string) =>
      shown.flatMap((one) => (isUnknown(one, at(date)) ? [one.id] : []));
    const isStarted = ({end}: {end: string}) => shown.some((one) => hasHistory(one, at(end)));
    const readable = answer.periods.filter(isStarted).map(({end}) => end);
    expect(
      days.map(({date}) => date),
      `case ${seed}`,
    ).toEqual(readable);
    if (days[0]?.through === null) seen.startsInGap++;
    const drawn = days.flatMap(({date, through}) => (through === null ? [] : [at(date)]));
    const lastDrawn = drawn[drawn.length - 1];
    const startsWithMoney = shown.filter(
      (one) =>
        !isUnknown(one, lastDrawn) &&
        drawn.some((point) => point < one.startsAt && isUnknown(one, point)),
    );
    expect(
      started.map(({bankAccountId}) => bankAccountId),
      `case ${seed}`,
    ).toEqual(startsWithMoney.map(({id}) => id));
    if (started.length > 0) seen.named++;

    for (const day of days) {
      const {cents, change, ...reading} = on(day);
      const where = `case ${seed}, ${day.date}`;
      expect(reading, where).toEqual({date: day.date, currency});
      expect(cents, where).toBe(sumOn(day.date));
      const isLater = shown.some((one) => !hasHistory(one, at(day.date)));
      if (isLater && currency === 'GBP' && made.rate === null) seen.laterWithoutRate++;
      if (cents === null) seen.unknown++;
      if (!change) continue;
      seen.changes++;
      expect(change.cents, where).toBe(sumOn(change.since));
      expect(unknownOn(change.since), where).toEqual(unknownOn(day.date));
    }
    expect(atRest, `case ${seed}`).toMatchObject({cents: now?.cents ?? null});
    if (now) expect(atRest.currency, `case ${seed}`).toBe(now.currency);
    if (atRest.change) {
      const {since, cents} = atRest.change;
      const last = days[days.length - 1].date;
      expect(atRest.currency, `case ${seed}`).toBe(currency);
      expect(cents, `case ${seed}`).toBe(sumOn(since));
      expect([...unknownOn(since), ...unknownOn(last)], `case ${seed}`).toEqual([]);
      const isMissing = (one: MadeAccount) => one.now !== 0 && !hasHistory(one, at(last));
      expect(shown.filter(isMissing), `case ${seed}`).toEqual([]);
    } else seen.restsWithout++;
    if (currency === 'EUR') seen.converted++;
    else seen.own++;
  }
  expect(Math.min(...Object.values(seen))).toBeGreaterThan(300);
});

test('the most a sentence can say is the balance now, or a larger change among its own days', () => {
  const now = {cents: 3000, currency: 'EUR'};
  const counted = [holds('one', 'EUR', 3000)];
  const mostToSay = (...amounts: string[]) =>
    balanceReadings(
      trend(
        ...amounts.map((amount, index) =>
          period(['2026-09-30', '2026-10-31', '2026-11-26'][index], amount, {one: has(amount)}),
        ),
      ),
      {counted, now},
    ).mostToSay;
  expect(balanceReadings(undefined, {counted, now}).mostToSay).toBe(3000);
  expect(mostToSay('20.00', '25.00', '30.00')).toBe(3000);
  expect(mostToSay('20.00', '-1480.00', '30.00')).toBe(150_000);
  expect(balanceReadings(undefined, {counted}).mostToSay).toBe(0);
});

test('a line needs two known days, whichever range is loaded: days within one month are drawn by day, unless they start before the daily range', () => {
  const lengthOf = (from: string, to: string, startDay = 1) =>
    lineLength(
      {...trend(period(to, '10.00', {one: has('10.00')})), knownDays: {from, to}},
      {startDay, dailyFrom: '2026-08-27'},
    );
  expect(lengthOf('2026-11-26', '2026-11-26')).toBe('one-day');
  expect(lengthOf('2025-03-20', '2025-03-20')).toBe('one-day');
  expect(lengthOf('2026-11-02', '2026-11-20')).toBe('by-day');
  expect(lengthOf('2026-11-02', '2026-11-20', 15)).toBe('line');
  expect(lengthOf('2026-10-31', '2026-11-26')).toBe('line');
  expect(lengthOf('2026-08-26', '2026-08-31')).toBe('line');
  expect(lengthOf('2026-08-27', '2026-08-31')).toBe('by-day');
});

test('a missing exchange rate changes nothing about how many days are known', () => {
  const yesterday = period('2026-11-25', '10.00', {one: has('10.00')});
  const withoutRate = period('2026-11-26', null, {one: has('10.00'), two: {ownBalance: '5.00'}});
  const counted = [holds('one', 'EUR'), holds('two', 'USD')];
  const lengthOf = (from: string) =>
    lineLength(
      {...trend(yesterday, withoutRate), knownDays: {from, to: '2026-11-25'}},
      {startDay: 1, dailyFrom: '2026-08-27'},
    );
  expect(balanceReadings(trend(yesterday, withoutRate), {counted}).days[1].lacksRate).toBe(true);
  expect(lengthOf('2026-11-25')).toBe('one-day');
  expect(lengthOf('2026-11-02')).toBe('by-day');
  expect(lengthOf('2026-10-02')).toBe('line');
});
