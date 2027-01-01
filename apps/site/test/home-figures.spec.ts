import {expect, test} from '@playwright/test';

import {homeFigures} from '../src/home-figures';

const sum = (amounts: number[]) => amounts.reduce((total, one) => total + one, 0);
const everyDayOf = (year: number) =>
  Array.from({length: 365}, (_, day) =>
    new Date(Date.UTC(year, 0, 1 + day)).toISOString().slice(0, 10),
  );

test('the figures of one day are those of the example account', () => {
  const {newest, sorting, bills, billsTotal, groceries, year, line} = homeFigures('2026-06-18');
  expect(newest).toEqual([
    {name: 'Little Owl Coffee', category: 'EATING_OUT', date: '2026-06-18', cents: 8_40},
    {name: 'Corner Greens', category: 'GROCERIES', date: '2026-06-18', cents: 13_65},
    {name: 'City Transit', category: 'TRANSPORTATION', date: '2026-06-17', cents: 3_15},
  ]);
  expect(sorting).toEqual({
    name: 'QR Payment 8841',
    date: '2026-06-15',
    cents: 12_50,
    account: 'Everyday',
    uncategorized: {before: 45_40, after: 32_90},
    chosen: {category: 'EATING_OUT', before: 278_65, after: 291_15},
  });
  expect({bills, billsTotal}).toEqual({
    bills: [
      {name: 'Clean Rivers Fund', category: 'GIFTS_AND_DONATIONS', due: '2026-06-24', cents: 10_00},
      {
        name: 'Brightline Internet',
        category: 'HOUSING_AND_UTILITIES',
        due: '2026-07-03',
        cents: 39_50,
      },
      {name: 'Tempo Gym', category: 'HEALTH', due: '2026-07-08', cents: 24_99},
    ],
    billsTotal: 74_49,
  });
  expect(groceries).toEqual({month: '2026-05', cents: 503_53});
  expect({from: year.from, to: year.to, total: year.total, parts: year.parts}).toEqual({
    from: '2025-06',
    to: '2026-05',
    total: 30_326_23,
    parts: [
      {category: 'HOUSING_AND_UTILITIES', cents: 15_359_20},
      {category: 'GROCERIES', cents: 5_326_15},
      {category: 'EATING_OUT', cents: 2_910_21},
      {category: null, cents: 6_730_67},
    ],
  });
  expect(line).toEqual({
    name: 'Greenfield Energy',
    category: 'HOUSING_AND_UTILITIES',
    date: '2026-06-12',
    cents: 78_40,
  });
});

test('on every day of a year there is enough to show, and every total is the sum of its parts', ({}, {
  project,
}) => {
  test.skip(project.name !== 'closed', 'the figures are the same in every build');
  for (const today of everyDayOf(2027)) {
    const {newest, sorting, bills, billsTotal, groceries, year} = homeFigures(today);
    expect(newest, today).toHaveLength(3);
    expect(sorting.uncategorized.before - sorting.cents, today).toBe(sorting.uncategorized.after);
    expect(sorting.chosen.before + sorting.cents, today).toBe(sorting.chosen.after);
    expect(sorting.uncategorized.after, today).toBeGreaterThanOrEqual(0);
    expect(bills, today).toHaveLength(3);
    expect(
      bills.map(({due}) => due > today),
      today,
    ).toEqual([true, true, true]);
    expect(sum(bills.map(({cents}) => cents)), today).toBe(billsTotal);
    expect(groceries.cents, today).toBeGreaterThan(0);
    expect(year.months, today).toHaveLength(12);
    for (const {total, parts} of year.months) {
      expect(sum(parts), today).toBe(total);
      expect(Math.min(...parts), today).toBeGreaterThanOrEqual(0);
    }
    expect(sum(year.months.map(({total}) => total)), today).toBe(year.total);
    expect(sum(year.parts.map(({cents}) => cents)), today).toBe(year.total);
  }
});
