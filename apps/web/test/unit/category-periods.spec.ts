import {expect, test} from 'vitest';

import {categoryPeriod, datesShown} from '../../src/features/trends/utils/category-periods';

const TODAY = '2026-11-20';
const CALENDAR = {today: TODAY, startDay: 1};

test('only the month itself is This month: days chosen from its first to its last keep their own place and address', () => {
  const lastDay = {today: '2026-11-30', startDay: 1};
  const days = {interval: 'custom', period: '2026-11-01', to: '2026-11-30'} as const;
  const [chosen, month] = [days, {period: '2026-11-01'}].map((search) =>
    categoryPeriod(search, lastDay),
  );
  expect(month.key).toBe('month');
  expect([chosen.key, chosen.opened?.query]).toEqual(['opened', days]);
});

test('an opened period keeps its own name, and a span is dated to its last day', () => {
  const dates = (search: Parameters<typeof categoryPeriod>[0], through: string) => {
    const period = categoryPeriod(search, CALENDAR);
    return datesShown(period.start, through, period, TODAY);
  };
  expect(dates({}, TODAY)).toBe('1 Dec 2025 – 20 Nov 2026');
  expect(dates({span: '6m'}, TODAY)).toBe('1 Jun – 20 Nov');
  expect(dates({period: '2026-10-01'}, '2026-10-31')).toBe('October 2026');
  expect(dates({interval: 'quarter', period: '2026-07-01'}, '2026-09-30')).toBe('1 Jul – 30 Sep');
  expect(dates({interval: 'year', period: '2026-01-01'}, TODAY)).toBe('2026');
  const days = (period: string, to: string) => dates({interval: 'custom', period, to}, to);
  expect(days('2026-10-01', '2026-10-31')).toBe('1 – 31 Oct');
  expect(days('2026-10-01', TODAY)).toBe('1 Oct – 20 Nov');
  expect(dates({interval: 'week', period: '2026-06-01'}, '2026-06-07')).toBe('1 – 7 Jun');
});

test('a period that does not start with a calendar month keeps its whole name while it runs, and a span ends on its last day', () => {
  const calendar = {today: TODAY, startDay: 25};
  const dates = (search: Parameters<typeof categoryPeriod>[0]) => {
    const period = categoryPeriod(search, calendar);
    return datesShown(period.start, TODAY, period, TODAY);
  };
  expect(dates({span: 'month'})).toBe('25 Oct – 24 Nov');
  expect(dates({interval: 'year', period: TODAY})).toBe('25 Jan 2026 – 24 Jan 2027');
  expect(dates({interval: 'week', period: TODAY})).toBe('16 – 22 Nov');
  expect(dates({span: '6m'})).toBe('25 May – 20 Nov');
});
