import type {ScopedBankTransactionBreakdown} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {incomeSources} from '../../src/features/trends/utils/income-sources';
import {reportScope} from '../data/report-scope.data';

const breakdown = (
  ...periods: {total: string | null; parts: [name: string, amount: string][]}[]
): ScopedBankTransactionBreakdown => ({
  baseCurrency: 'EUR',
  interval: 'year',
  by: 'source',
  scope: reportScope('2025-11-01', '2026-02-28'),
  periods: periods.map(({total, parts}, index) => ({
    start: `${2025 + index}-01-01`,
    end: `${2025 + index}-12-31`,
    complete: true,
    total,
    excluded: {missingBaseAmount: 0},
    parts: parts.map(([key, amount]) => ({key, label: key, amount, count: 1})),
  })),
});

const amounts = (answer: ScopedBankTransactionBreakdown) =>
  incomeSources(answer)?.map(({source, cents}) => [source.key, cents]);

test('a source paying in both years of a range is one source, and the largest comes first', () => {
  expect(
    amounts(
      breakdown(
        {
          total: '900',
          parts: [
            ['Example Employer', '700'],
            ['Example Interest', '200'],
          ],
        },
        {
          total: '650',
          parts: [
            ['Example Client', '750'],
            ['Example Interest', '-100'],
          ],
        },
      ),
    ),
  ).toEqual([
    ['Example Client', 75_000],
    ['Example Employer', 70_000],
    ['Example Interest', 10_000],
  ]);
});

test('sources are unknown only when no part of the range is known', () => {
  expect(amounts(breakdown({total: null, parts: []}))).toBeUndefined();
  expect(amounts(breakdown({total: null, parts: []}, {total: '0', parts: []}))).toEqual([]);
});
