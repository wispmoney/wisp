import {expect, test} from 'vitest';

import type {CategoryBar} from '../../src/features/trends/utils/category-figures';
import {categoryPeriod, datesUnsaid} from '../../src/features/trends/utils/category-periods';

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
