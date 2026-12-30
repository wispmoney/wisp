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

test('a month split at the last covered day fits as one month', () => {
  const {scope, periods} = answer(['2026-09-01', '2026-10-01', '2026-10-17', '2026-11-01']);
  const split = {scope: {...scope, through: '2026-10-16'}, periods};
  expect(fitsMonthStart(split, {listed: 'month'}, 1)).toBe(true);
  expect(fitsMonthStart(split, {listed: 'month'}, 17)).toBe(false);
  expect(fitsMonthStart({scope, periods}, {listed: 'month'}, 1)).toBe(false);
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

test.for([
  {listed: 'week', startDay: 1, starts: ['2026-06-10', '2026-06-15', '2026-06-22']},
  {listed: 'week', startDay: 25, starts: ['2026-06-10', '2026-06-15', '2026-06-22']},
  {listed: 'month', startDay: 1, starts: ['2026-06-10', '2026-07-01', '2026-08-01']},
  {listed: 'month', startDay: 25, starts: ['2026-06-10', '2026-06-25', '2026-07-25']},
  {listed: 'quarter', startDay: 1, starts: ['2026-06-10', '2026-07-01', '2026-10-01']},
  {listed: 'quarter', startDay: 25, starts: ['2026-06-10', '2026-07-25', '2026-10-25']},
  {listed: 'year', startDay: 1, starts: ['2025-12-01', '2026-01-01']},
  {listed: 'year', startDay: 25, starts: ['2025-12-01', '2026-01-25']},
] as const)(
  'chosen dates listed by $listed from day $startDay may cut the first period, and no other',
  ({listed, startDay, starts}) => {
    const chosen = {period: 'custom', listed} as const;
    const [cut, whole, ...later] = starts;
    expect(fitsMonthStart(answer([...starts]), chosen, startDay)).toBe(true);
    expect(fitsMonthStart(answer([whole, cut, ...later], whole), chosen, startDay)).toBe(false);
    expect(fitsMonthStart(answer([...starts], '2025-11-30'), chosen, startDay)).toBe(false);
    expect(fitsMonthStart(answer([...starts]), {listed}, startDay)).toBe(false);
  },
);

test('a week or month chosen as the period may be listed in longer ones', () => {
  const week = answer(['2026-10-05']);
  expect(fitsMonthStart(week, {period: 'week', listed: 'month'}, 1)).toBe(true);
  const month = answer(['2026-09-25']);
  expect(fitsMonthStart(month, {period: 'month', listed: 'year'}, 25)).toBe(true);
  expect(fitsMonthStart(month, {period: 'month', listed: 'year'}, 1)).toBe(false);
});
