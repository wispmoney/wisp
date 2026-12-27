import {expect, test} from 'vitest';

import {fitsMonthStart} from '@/features/banking/api/report-scope';

const answer = (starts: string[], from: string | null = starts[0]) => ({
  scope: {from},
  periods: starts.map((start) => ({start})),
});

test('an answer fits a month start only when every period in it starts there', () => {
  const months = {period: undefined, listed: 'month'} as const;
  const from30 = answer(['2026-04-30', '2026-05-30', '2026-06-30']);
  expect(fitsMonthStart(from30, months, 30)).toBe(true);
  expect(fitsMonthStart(from30, months, 31)).toBe(false);
  const from31 = answer(['2026-02-28', '2026-03-31', '2026-04-30']);
  expect(fitsMonthStart(from31, months, 31)).toBe(true);
  expect(fitsMonthStart(from31, months, 30)).toBe(false);
  expect(fitsMonthStart(answer(['2025-01-30', '2026-01-30']), {listed: 'year'}, 31)).toBe(false);
});

test('a period is checked by its own length and the periods in it by theirs', () => {
  const year = answer(['2026-01-25', '2026-02-25']);
  expect(fitsMonthStart(year, {period: 'year', listed: 'month'}, 25)).toBe(true);
  expect(fitsMonthStart(year, {period: 'year', listed: 'month'}, 1)).toBe(false);
  expect(fitsMonthStart({scope: {from: '2026-04-30'}}, {period: 'month'}, 30)).toBe(true);
  expect(fitsMonthStart({scope: {from: '2026-04-29'}}, {period: 'month'}, 30)).toBe(false);
});

test('days, weeks, chosen dates and an answer without a first day fit every month start', () => {
  expect(fitsMonthStart(answer(['2026-04-12', '2026-04-13']), {listed: 'day'}, 25)).toBe(true);
  expect(fitsMonthStart(answer(['2026-04-13', '2026-04-20']), {listed: 'week'}, 25)).toBe(true);
  expect(fitsMonthStart({scope: {from: '2026-04-12'}}, {period: 'custom'}, 25)).toBe(true);
  expect(fitsMonthStart({scope: {from: null}}, {}, 25)).toBe(true);
});
