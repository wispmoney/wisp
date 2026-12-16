// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {PeriodSpending} from '@wisp/contracts';

import {
  biggestChange,
  rowChange,
  totalChange,
} from '../../src/features/insights/utils/spending-changes';

const spendingOf = (usual: string | null, previous: string): PeriodSpending => ({
  baseCurrency: 'EUR',
  interval: 'month',
  start: '2026-10-01',
  end: '2026-10-31',
  through: '2026-10-31',
  firstDate: '2025-01-01',
  lastCoveredDay: '2026-11-05',
  comparisons: {
    usual: usual === null ? null : {periods: ['2026-08-01', '2026-09-01'], wholePeriod: usual},
    previous: {periods: ['2026-09-01'], wholePeriod: previous},
    lastYear: null,
  },
  total: {spending: '2040.00', usual, previous: '2000.00', lastYear: null},
  categories: [],
  unspentCategories: [],
});
const row = {
  spending: '140.00',
  usual: '100.00',
  previous: '1000.00',
  lastYear: null,
  isNew: false,
};

test('a change is measured against the usual period and the row’s own usual, whatever it is compared with', () => {
  // €10 is the limit at €2,000 a month; an unusual previous month of €200,000 would make it €1,000.
  const spending = spendingOf('2000.00', '200000.00');
  expect(rowChange(row, spending, 'previous')).toEqual({cents: -86_000, isNew: false});
  expect(rowChange({...row, previous: '121.00'}, spending, 'previous')).toBeNull();
  expect(rowChange({...row, previous: '120.00'}, spending, 'previous')).toEqual({
    cents: 2_000,
    isNew: false,
  });
  expect(totalChange(spending, 'previous')).toBe(4_000);
});

test('without a usual yet, the total is compared and a row says nothing but that it is new', () => {
  const spending = spendingOf(null, '2000.00');
  const first = {...row, usual: null};
  expect(totalChange(spending, 'previous')).toBe(4_000);
  expect(rowChange({...first, previous: '80.00'}, spending, 'previous')).toBeNull();
  expect(rowChange({...first, isNew: true}, spending, 'usual')).toEqual({
    cents: 14_000,
    isNew: true,
  });
});

test('nothing is new in the period the data starts in, nor where the owner’s comparison leaves a row out', () => {
  const isNew = {...row, usual: null, isNew: true};
  const alone = spendingOf(null, '0.00');
  const started = {
    ...alone,
    firstDate: '2026-10-04',
    comparisons: {...alone.comparisons, previous: null},
  };
  expect(rowChange(isNew, started, 'usual')).toBeNull();
  // Earlier months the data covers, without a transaction in them: the one before, or older ones.
  const covered = spendingOf('0.00', '0.00').comparisons;
  for (const comparisons of [
    {...covered, usual: null},
    {...covered, previous: null},
  ])
    expect(
      rowChange({...isNew, usual: comparisons.usual && '0.00'}, {...started, comparisons}, 'usual'),
    ).toEqual({cents: 14_000, isNew: true});
  expect(rowChange(isNew, spendingOf('2000.00', '2000.00'), 'usual')).toBeNull();
});

test('the biggest change counts every row, and there is none without a comparison', () => {
  const rows = [
    {label: 'Example Shop', change: {cents: 2_000, isNew: false}},
    {label: 'Example Market', change: {cents: -5_000, isNew: false}},
  ];
  expect(biggestChange(rows, spendingOf('2000.00', '2000.00'), 'usual')).toEqual({
    label: 'Example Market',
    cents: -5_000,
  });
  expect(biggestChange(rows, spendingOf(null, '2000.00'), 'usual')).toBeNull();
});
