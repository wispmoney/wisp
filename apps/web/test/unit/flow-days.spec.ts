import type {ScopedSpendingPace} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {flowDays} from '../../src/features/trends/utils/flow-days';
import {april} from '../data/spending-pace.data';

type Money = Record<number, [income: number | null, spending: number | null]>;

function withFlows(pace: ScopedSpendingPace, money: Money): ScopedSpendingPace {
  const days = Object.entries(money).map(([day, [income, spending]]) => ({
    day: Number(day),
    income,
    spending,
  }));
  return {
    ...pace,
    daily: pace.daily.map(({day, cumulative}) => ({
      day,
      cumulative,
      spending: `${days.find((one) => one.day === day)?.spending ?? 0}`,
    })),
    incomeDays: days
      .filter(({income}) => income !== null)
      .map(({day, income}) => ({day, income: `${income}`})),
    categories: [
      {
        category: 'SHOPPING',
        spending: '0',
        days: days
          .filter(({spending}) => spending !== null)
          .map(({day, spending}) => ({day, spending: `${spending}`})),
      },
    ],
  };
}

const daysLong = (length: number) =>
  Array.from({length}, (_, index) => ({day: index + 1, spending: '0', cumulative: '0'}));

const year = (start: string, end: string, length: number, money: Money) =>
  withFlows(
    {...april(30), interval: 'year', start, end, daysInMonth: 365, daily: daysLong(length)},
    money,
  );

const APRIL: Money = {1: [0, 1200], 25: [3000, 50]};
const MARCH = withFlows(
  {...april(30), start: '2026-03-01', end: '2026-03-31', daily: daysLong(31)},
  {1: [10, 0], 29: [20, 5], 31: [40, 0]},
);

test('income and left over add up day by day, through days without transactions', () => {
  const read = (flow: 'income' | 'left-over') =>
    flowDays(withFlows(april(30), APRIL), {flow, against: 'previous', today: '2026-05-01'}).days;
  const income = read('income');
  expect(income[0]).toMatchObject({only: 0, through: 0});
  expect(income[24]).toMatchObject({only: 300_000, through: 300_000});
  expect(income[29]).toMatchObject({only: 0, through: 300_000});
  const left = read('left-over');
  expect(left[0]).toMatchObject({only: -120_000, through: -120_000});
  expect(left[23].through).toBe(-120_000);
  expect(left[23].only).toBe(0);
  expect(left[29].through).toBe(175_000);
});

test('a day has nothing when no money moved for the flow, and not when it cancels out or a payment without an amount may be on it', () => {
  const nothingOn = (flow: 'income' | 'left-over', missingBaseAmount = 0) =>
    flowDays(
      {
        ...withFlows(april(30), {3: [40, 40], 5: [null, 20], 7: [0, null], 8: [null, 0]}),
        excluded: {missingBaseAmount},
      },
      {flow, against: 'previous', today: '2026-05-01'},
    ).days.map(({hasNothing}) => hasNothing);
  const income = nothingOn('income');
  expect([2, 4, 5, 6, 7].map((day) => income[day])).toEqual([false, true, true, false, true]);
  const left = nothingOn('left-over');
  expect([2, 4, 5, 6, 7].map((day) => left[day])).toEqual([false, false, true, false, false]);
  for (const flow of ['income', 'left-over'] as const)
    expect(nothingOn(flow, 1)).not.toContain(true);
});

test('a finished period ends on the whole period before, and its earlier days and a running one on the same day', () => {
  const compared = (through: number, today: string) =>
    flowDays(withFlows(april(through), APRIL), {
      flow: 'left-over',
      earlier: MARCH,
      against: 'previous',
      today,
    }).days.map((day) => day.compared);
  const finished = compared(30, '2026-05-01');
  expect([finished[0], finished[27], finished[28], finished[29]]).toEqual([
    1_000, 1_000, 2_500, 6_500,
  ]);
  expect(compared(30, '2026-04-30')[29]).toBe(2_500);
});

test('a running year is compared through the same date, also past a leap day', () => {
  const {counted} = flowDays(year('2025-01-01', '2025-12-31', 60, {}), {
    flow: 'income',
    earlier: year('2024-01-01', '2024-12-31', 366, {60: [100, 0], 61: [10, 0], 62: [1, 0]}),
    against: 'previous',
    today: '2025-03-01',
  });
  expect(counted).toMatchObject({date: '2025-03-01', compared: 11_000});
});

test('the usual amount is known for the last counted day only', () => {
  const {days, comparison} = flowDays(withFlows(april(20), {}), {
    flow: 'income',
    usual: {income: 7_000, spending: 1_000},
    against: 'usual',
    today: '2026-04-20',
  });
  expect(comparison).toBe('compared');
  expect(days[19].compared).toBe(7_000);
  expect(days[18].compared).toBeNull();
});

test('a change is small or not against the whole income, and what is left over against the larger of in and out', () => {
  const whole = (flow: 'income' | 'left-over', income: number, spending: number) =>
    flowDays(withFlows(april(20), {}), {
      flow,
      usual: {income, spending},
      against: 'usual',
      today: '2026-04-20',
    }).comparedWhole;
  expect(whole('income', 300_000, 900_000)).toBe(300_000);
  expect(whole('left-over', 300_000, 300_100)).toBe(300_100);
  expect(whole('left-over', 300_000, 1_000)).toBe(300_000);
  const {comparedWhole} = flowDays(withFlows(april(30), APRIL), {
    flow: 'left-over',
    earlier: {...MARCH, income: '70.00', spending: '5.00'},
    against: 'previous',
    today: '2026-05-01',
  });
  expect(comparedWhole).toBe(7_000);
});

test('days no data covers have no amount, and what came before them still counts after', () => {
  const {days} = flowDays(withFlows({...april(30), uncovered: [{from: 2, to: 4}]}, APRIL), {
    flow: 'left-over',
    against: 'usual',
    today: '2026-05-01',
  });
  expect(days[2]).toMatchObject({known: false, through: null, only: null});
  expect(days[4].through).toBe(-120_000);
});
