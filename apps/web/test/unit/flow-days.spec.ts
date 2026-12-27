import type {ScopedSpendingPace} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {type DayFlows, flowDays} from '../../src/features/trends/utils/flow-days';
import {april} from '../data/spending-pace.data';

const flows = (days: Record<string, [income: number, spending: number]>): DayFlows =>
  new Map(Object.entries(days).map(([date, [income, spending]]) => [date, {income, spending}]));

const APRIL = flows({'2026-04-01': [0, 120_000], '2026-04-25': [300_000, 5_000]});
const MARCH = {
  start: '2026-03-01',
  end: '2026-03-31',
  flows: flows({'2026-03-01': [1_000, 0], '2026-03-29': [2_000, 500], '2026-03-31': [4_000, 0]}),
};

test('income and left over add up day by day, through days without transactions', () => {
  const read = (flow: 'income' | 'left-over') =>
    flowDays(april(30), {flow, flows: APRIL, against: 'previous', today: '2026-05-01'}).days;
  const income = read('income');
  expect(income[0]).toMatchObject({only: 0, through: 0});
  expect(income[24]).toMatchObject({only: 300_000, through: 300_000});
  expect(income[29]).toMatchObject({only: 0, through: 300_000});
  const left = read('left-over');
  expect(left[0]).toMatchObject({only: -120_000, through: -120_000});
  expect(left[23].through).toBe(-120_000);
  expect(left[29].through).toBe(175_000);
});

test('a finished period ends on the whole period before, and its earlier days and a running one on the same day', () => {
  const compared = (through: number, today: string) =>
    flowDays(april(through), {
      flow: 'left-over',
      flows: APRIL,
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
  const year: ScopedSpendingPace = {
    ...april(30),
    interval: 'year',
    start: '2025-01-01',
    end: '2025-12-31',
    daysInMonth: 365,
    daily: Array.from({length: 60}, (_, index) => ({
      day: index + 1,
      spending: '0.00',
      cumulative: '0.00',
    })),
  };
  const {counted} = flowDays(year, {
    flow: 'income',
    flows: flows({}),
    earlier: {
      start: '2024-01-01',
      end: '2024-12-31',
      flows: flows({'2024-02-29': [100, 0], '2024-03-01': [10, 0], '2024-03-02': [1, 0]}),
    },
    against: 'previous',
    today: '2025-03-01',
  });
  expect(counted).toMatchObject({date: '2025-03-01', compared: 110});
});

test('the usual amount is known for the last counted day only', () => {
  const {days, comparison} = flowDays(april(20), {
    flow: 'income',
    flows: APRIL,
    usual: 7_000,
    against: 'usual',
    today: '2026-04-20',
  });
  expect(comparison).toBe('compared');
  expect(days[19].compared).toBe(7_000);
  expect(days[18].compared).toBeNull();
});

test('days no data covers have no amount, and what came before them still counts after', () => {
  const pace = {...april(30), uncovered: [{from: 2, to: 4}]};
  const {days} = flowDays(pace, {
    flow: 'left-over',
    flows: APRIL,
    against: 'usual',
    today: '2026-05-01',
  });
  expect(days[2]).toMatchObject({known: false, through: null, only: null});
  expect(days[4].through).toBe(-120_000);
});
