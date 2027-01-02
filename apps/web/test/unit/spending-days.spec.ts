import {expect, test} from 'vitest';

import {spendingDays} from '../../src/features/banking/utils/spending-days';
import {april} from '../data/spending-pace.data';

test('a finished period’s last day is compared with whole periods, and its earlier days with the same day', () => {
  for (const [against, whole] of [
    ['usual', 4_500],
    ['previous', 13_000],
  ] as const) {
    const {days, counted} = spendingDays(april(30), {against, today: '2026-05-01'});
    expect(counted?.compared).toBe(whole);
    expect(days[28].compared).toBe(2_900);
  }
});

test('a day is empty only without any payment: not after a full refund, nor while a payment without an amount may be on it', () => {
  const emptyDays = (missingBaseAmount: number) =>
    spendingDays(
      {
        ...april(3),
        daily: april(3).daily.map((day) => ({...day, spending: day.day === 1 ? '1.00' : '0.00'})),
        categories: [
          {
            category: 'SHOPPING',
            spending: '1.00',
            days: [
              {day: 1, spending: '1.00'},
              {day: 2, spending: '0.00'},
            ],
          },
        ],
        excluded: {missingBaseAmount},
      },
      {against: 'previous', today: '2026-04-04'},
    ).days.map(({hasNothing}) => hasNothing);
  expect(emptyDays(0)).toEqual([false, false, true]);
  expect(emptyDays(1)).toEqual([false, false, false]);
});

test('a period that still runs or whose data stops early is compared with the same day', () => {
  const comparedAtEnd = (through: number, today: string) =>
    spendingDays(april(through), {against: 'previous', today}).counted?.compared;
  expect(comparedAtEnd(30, '2026-04-30')).toBe(3_000);
  expect(comparedAtEnd(29, '2026-05-01')).toBe(2_900);
});

test('a period whose last day lacks an account still has its known total, without a comparison or an amount for that day', () => {
  const pace = april(30);
  const missingDays = [{bankAccountId: 'example', from: pace.start, to: pace.end}];
  const {days, counted, comparison} = spendingDays(
    {...pace, uncovered: [{from: 1, to: 30}], scope: {...pace.scope, missingDays}},
    {against: 'previous', today: '2026-05-01'},
  );
  expect(comparison).toBe('missing-days');
  expect(counted).toMatchObject({
    known: true,
    through: 3_000,
    only: null,
    hasNothing: false,
    compared: null,
  });
  expect(days.slice(0, -1).every(({known, through}) => !known && through === null)).toBe(true);
});

const RUNNING = [
  {today: '2026-04-01', through: 1, known: [100]},
  {today: '2026-04-03', through: 3, known: [100, 200, 300]},
];

test('a running period’s axis has every day of the period, each with the comparison by then and the last with the whole one, while its days end at the last one counted', () => {
  for (const {today, through, known} of RUNNING)
    for (const [against, whole] of [
      ['usual', 4_500],
      ['previous', 13_000],
    ] as const) {
      const {days, axis} = spendingDays(april(through), {against, today});
      expect(days.map((day) => day.through)).toEqual(known);
      expect(axis).toHaveLength(30);
      expect(axis?.[0]).toEqual({date: '2026-04-01', compared: 100});
      expect(axis?.[28]).toEqual({date: '2026-04-29', compared: 2_900});
      expect(axis?.[29]).toEqual({date: '2026-04-30', compared: whole});
    }
});

test('a running period without enough history has its whole axis without a comparison, its last day compares by then, and a finished period has no axis of its own', () => {
  const {axis} = spendingDays({...april(2), usual: null}, {against: 'usual', today: '2026-04-02'});
  expect(axis).toHaveLength(30);
  expect(axis?.every(({compared}) => compared === null)).toBe(true);
  expect(spendingDays(april(30), {against: 'usual', today: '2026-04-30'}).axis?.[29].compared).toBe(
    3_000,
  );
  expect(spendingDays(april(30), {against: 'usual', today: '2026-05-01'}).axis).toBeUndefined();
});
