import type {ScopedSpendingPace} from '@wisp/contracts';

import {reportScope} from './report-scope.data';

const cumulative = (day: number) => `${day}.00`;
const usualDay = (day: number) => ({day, average: cumulative(day), low: null, high: null});

export const april = (through: number): ScopedSpendingPace => {
  const days = Array.from({length: 30}, (_, index) => index + 1);
  return {
    baseCurrency: 'EUR',
    month: '2026-04',
    interval: 'month',
    start: '2026-04-01',
    end: '2026-04-30',
    daysInMonth: 30,
    lastCoveredDay: `2026-04-${through}`,
    daily: days
      .slice(0, through)
      .map((day) => ({day, spending: '1.00', cumulative: cumulative(day)})),
    uncovered: [],
    spending: cumulative(through),
    income: '0.00',
    excluded: {missingBaseAmount: 0},
    firstDate: '2026-01-01',
    categories: [],
    incomeDays: [],
    usual: {
      months: ['2026-02', '2026-03'],
      periods: ['2026-02-01', '2026-03-01'],
      daily: days.map(usualDay),
      byLastCoveredDay: cumulative(through),
      month: '45.00',
    },
    comparisons: {
      previous: {
        start: '2026-03-01',
        end: '2026-03-31',
        daily: days.map((day) => ({day, cumulative: cumulative(day)})),
        byThrough: cumulative(through),
        total: '130.00',
      },
      lastYear: null,
    },
    scope: reportScope('2026-04-01', `2026-04-${through}`),
  };
};
