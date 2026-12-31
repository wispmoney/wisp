import {expect, test} from 'vitest';

import type {CategoryBar} from '../../src/features/trends/utils/category-figures';
import {
  categoryPeriod,
  datesUnsaid,
  periodChoices,
} from '../../src/features/trends/utils/category-periods';

const TODAY = '2026-11-20';

test('only the month itself is This month: days chosen from its first to its last keep their own place and address', () => {
  const lastDay = {today: '2026-11-30', startDay: 1};
  const days = {interval: 'custom', period: '2026-11-01', to: '2026-11-30'} as const;
  const [chosen, month] = [days, {period: '2026-11-01'}].map((search) =>
    categoryPeriod(search, lastDay),
  );
  expect(month.key).toBe('month');
  expect([chosen.key, chosen.opened?.query]).toEqual(['opened', days]);
});

test('the label dates a period only when neither its tab nor its months under the chart tell its first day', () => {
  const dates = (
    search: Parameters<typeof categoryPeriod>[0],
    {startDay = 1, from, months = 12}: {startDay?: number; from?: string; months?: number} = {},
  ) => {
    const period = categoryPeriod(search, {today: TODAY, startDay});
    const bars = Array.from<CategoryBar>({length: months});
    const figures = {from: from ?? period.start, by: 'month' as const, bars};
    return datesUnsaid(figures, TODAY, period, {today: TODAY, startDay});
  };
  expect(dates({})).toBeUndefined();
  expect(dates({span: 'month'}, {months: 0})).toBeUndefined();
  expect(dates({interval: 'year', period: '2026-01-01'})).toBeUndefined();
  expect(dates({interval: 'custom', period: '2026-10-01', to: TODAY}, {months: 0})).toBeUndefined();
  expect(dates({span: '6m'}, {from: '2026-11-01', months: 0})).toBe('1 – 20 Nov');
  expect(dates({span: 'all'}, {from: '2024-12-01', months: 24})).toBe('1 Dec 2024 – 20 Nov 2026');
  const salary = {startDay: 25};
  expect(dates({span: 'month'}, {...salary, months: 0})).toBe('25 Oct – 20 Nov');
  expect(dates({interval: 'year', period: TODAY}, salary)).toBe('25 Jan – 20 Nov');
  expect(dates({span: '6m'}, {...salary, months: 6})).toBe('25 May – 20 Nov');
  expect(dates({interval: 'week', period: TODAY}, {...salary, months: 0})).toBeUndefined();
});

test.each([
  {years: 1, first: '2026-02-01', old: 2026, shown: ['All', '2026'], earlier: 0},
  {
    years: 5,
    first: '2022-02-01',
    old: 2022,
    shown: ['All', '2026', '2025', '2024', '2023', '2022'],
    earlier: 0,
  },
  {
    years: 6,
    first: '2021-02-01',
    old: 2021,
    shown: ['All', '2026', '2025', '2024', '2023'],
    earlier: 2,
  },
  {
    years: 32,
    first: '1995-02-01',
    old: 1995,
    shown: ['20 years', '2026', '2025', '2024', '2023'],
    earlier: 28,
  },
])(
  'with $years years of data the newest are beside each other and the others are under Earlier',
  ({first, old, shown, earlier}) => {
    for (const startDay of [1, 25]) {
      const calendar = {today: TODAY, startDay};
      const chosen = {interval: 'year', period: `${old}-02-01`} as const;
      const offered = periodChoices(categoryPeriod(chosen, calendar), first, calendar);
      const spans = ['This month', '6 months', '12 months'];
      expect(offered.shown.map(({label}) => label)).toEqual([...spans, ...shown]);
      expect(offered.earlier).toHaveLength(earlier);
      expect([...offered.shown, ...offered.earlier].pop()!.label).toBe(String(old));
      const {key} = categoryPeriod(chosen, calendar);
      expect([...offered.shown, ...offered.earlier].filter((one) => one.key === key)).toHaveLength(
        1,
      );
      const quarter = {interval: 'quarter', period: '2026-07-25'} as const;
      const [own, ...others] = periodChoices(
        categoryPeriod(quarter, calendar),
        first,
        calendar,
      ).shown;
      expect(own.key).toBe('opened');
      expect(others).toEqual(offered.shown);
    }
  },
);

test('the button says 20 years only when data starts before the years the charts reach', () => {
  const calendar = {today: TODAY, startDay: 1};
  const longest = (first: string) =>
    periodChoices(categoryPeriod({}, calendar), first, calendar).shown.find(
      ({key}) => key === 'all',
    );
  expect(longest('2007-01-01')).toMatchObject({label: 'All'});
  expect(longest('2006-12-31')).toMatchObject({label: '20 years', spokenLabel: 'Last 20 years'});
});
