// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import {format} from 'date-fns';

import {
  DATE_FILTER_PRESETS,
  coversSameDays,
  findDateFilterPreset,
} from '../../src/features/banking/utils/date-filter-presets';

const day = (date: Date) => format(date, 'yyyy-MM-dd');
const rangesOn = (today: Date) =>
  Object.fromEntries(
    DATE_FILTER_PRESETS.map(({label, getRange}) => {
      const {from, to} = getRange(today);
      return [label, `${day(from)} to ${day(to)}`];
    }),
  );

test('each ready-made range covers its days, with weeks from Monday and running periods ending today', () => {
  // A Wednesday.
  expect(rangesOn(new Date(2026, 10, 11))).toEqual({
    'This week': '2026-11-09 to 2026-11-11',
    'Last week': '2026-11-02 to 2026-11-08',
    'This month': '2026-11-01 to 2026-11-11',
    'Last month': '2026-10-01 to 2026-10-31',
    'Last 30 days': '2026-10-13 to 2026-11-11',
    'This year': '2026-01-01 to 2026-11-11',
    'Last year': '2025-01-01 to 2025-12-31',
    'Last 365 days': '2025-11-12 to 2026-11-11',
  });
  expect(Object.keys(rangesOn(new Date(2026, 10, 11)))).toEqual([
    'This week',
    'Last week',
    'This month',
    'Last month',
    'Last 30 days',
    'This year',
    'Last year',
    'Last 365 days',
  ]);
});

test('on a Sunday the week runs from the Monday before, and last week is the seven days before that', () => {
  const ranges = rangesOn(new Date(2026, 10, 15));
  expect(ranges['This week']).toBe('2026-11-09 to 2026-11-15');
  expect(ranges['Last week']).toBe('2026-11-02 to 2026-11-08');
});

test('in January, last month and last year reach into the year before', () => {
  const ranges = rangesOn(new Date(2027, 0, 5));
  expect(ranges['Last month']).toBe('2026-12-01 to 2026-12-31');
  expect(ranges['Last year']).toBe('2026-01-01 to 2026-12-31');
});

test('a range is named by the first ready-made range covering exactly its days, and by none otherwise', () => {
  const today = new Date(2026, 10, 11);
  const named = (from: Date, to: Date, on = today) => findDateFilterPreset({from, to}, on)?.label;
  expect(named(new Date(2026, 9, 1), new Date(2026, 9, 31))).toBe('Last month');
  // A time of day on either end names the same days.
  expect(named(new Date(2026, 9, 13, 15, 30), new Date(2026, 10, 11, 9))).toBe('Last 30 days');
  expect(named(new Date(2026, 9, 2), new Date(2026, 9, 31))).toBeUndefined();
  expect(findDateFilterPreset({from: new Date(2026, 9, 1)}, today)).toBeUndefined();
  expect(findDateFilterPreset(undefined, today)).toBeUndefined();
  // On the last day of a 30-day month two ranges cover the same days, and both count as in force.
  const april = new Date(2026, 3, 30);
  const sameDays = DATE_FILTER_PRESETS.filter((preset) =>
    coversSameDays({from: new Date(2026, 3, 1), to: april}, preset.getRange(april)),
  ).map((preset) => preset.label);
  expect(sameDays).toEqual(['This month', 'Last 30 days']);
  // Monday the 1st: the week and the month so far are the same day.
  const mondayTheFirst = new Date(2026, 5, 1);
  expect(named(mondayTheFirst, mondayTheFirst, mondayTheFirst)).toBe('This week');
});
