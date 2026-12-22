import {expect, test} from 'vitest';

import {
  DATE_FILTER_PRESETS,
  coversSameDays,
  findDateFilterPreset,
} from '../../src/features/banking/utils/date-filter-presets';

const rangesOn = (today: string) =>
  Object.fromEntries(
    DATE_FILTER_PRESETS.map(({label, getRange}) => {
      const {from, to} = getRange(today);
      return [label, `${from} to ${to}`];
    }),
  );

test('each ready-made range covers its days, with weeks from Monday and running periods ending today', () => {
  expect(rangesOn('2026-11-11')).toEqual({
    'This week': '2026-11-09 to 2026-11-11',
    'Last week': '2026-11-02 to 2026-11-08',
    'This month': '2026-11-01 to 2026-11-11',
    'Last month': '2026-10-01 to 2026-10-31',
    'Last 30 days': '2026-10-13 to 2026-11-11',
    'This year': '2026-01-01 to 2026-11-11',
    'Last year': '2025-01-01 to 2025-12-31',
    'Last 365 days': '2025-11-12 to 2026-11-11',
  });
  expect(Object.keys(rangesOn('2026-11-11'))).toEqual([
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
  const ranges = rangesOn('2026-11-15');
  expect(ranges['This week']).toBe('2026-11-09 to 2026-11-15');
  expect(ranges['Last week']).toBe('2026-11-02 to 2026-11-08');
});

test('in January, last month and last year reach into the year before', () => {
  const ranges = rangesOn('2027-01-05');
  expect(ranges['Last month']).toBe('2026-12-01 to 2026-12-31');
  expect(ranges['Last year']).toBe('2026-01-01 to 2026-12-31');
});

test('a range is named by the first ready-made range covering exactly its days, and by none otherwise', () => {
  const today = '2026-11-11';
  const named = (from: string, to: string, on = today) =>
    findDateFilterPreset({from, to}, on)?.label;
  expect(named('2026-10-01', '2026-10-31')).toBe('Last month');
  expect(named('2026-10-13', '2026-11-11')).toBe('Last 30 days');
  expect(named('2026-10-02', '2026-10-31')).toBeUndefined();
  expect(findDateFilterPreset({from: '2026-10-01'}, today)).toBeUndefined();
  expect(findDateFilterPreset(undefined, today)).toBeUndefined();
  const april = '2026-04-30';
  const sameDays = DATE_FILTER_PRESETS.filter((preset) =>
    coversSameDays({from: '2026-04-01', to: april}, preset.getRange(april)),
  ).map((preset) => preset.label);
  expect(sameDays).toEqual(['This month', 'Last 30 days']);
  const mondayTheFirst = '2026-06-01';
  expect(named(mondayTheFirst, mondayTheFirst, mondayTheFirst)).toBe('This week');
});
