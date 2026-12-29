import type {DataCoverage} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {listedDays} from '@/features/transactions/utils/listed-days';

const range = (from: string, to: string) => ({from, to});
const COVERAGE: Pick<DataCoverage, 'from' | 'accounts'> = {
  from: '2026-11-29',
  accounts: [
    {
      bankAccountId: 'bank',
      source: 'sync',
      coveredThrough: '2026-12-10',
      ranges: [range('2026-11-29', '2026-12-10')],
    },
    {
      bankAccountId: 'card',
      source: 'sync',
      coveredThrough: '2026-12-20',
      ranges: [range('2026-12-12', '2026-12-20')],
    },
    {bankAccountId: 'new', source: 'sync', coveredThrough: null, ranges: []},
  ],
};
const REPORT = {firstDate: '2026-02-05', lastCoveredDay: '2026-12-10', spending: null};
const BOTH = ['bank', 'card'];

const daysOf = (
  dates: {from: string; to: string},
  accounts: string[] = BOTH,
  report: Partial<{firstDate: string; lastCoveredDay: string; spending: string | null}> = {},
) => listedDays(dates, accounts, COVERAGE, {...REPORT, ...report});

describe('days without data in the listed accounts', () => {
  test('come after the data only once every listed account has ended', () => {
    expect(daysOf(range('2026-12-12', '2026-12-14')).isKnown).toBe(true);
    expect(daysOf(range('2026-12-11', '2026-12-31')).isKnown).toBe(true);
    expect(daysOf(range('2026-12-21', '2026-12-27'))).toMatchObject({
      isKnown: false,
      lastCoveredDay: '2026-12-20',
    });
    expect(daysOf(range('2026-12-12', '2026-12-14'), ['bank'])).toMatchObject({
      isKnown: false,
      lastCoveredDay: '2026-12-10',
    });
  });

  test('are missing when no listed account covers any of them', () => {
    expect(daysOf(range('2026-08-01', '2026-08-31')).isKnown).toBe(false);
    expect(daysOf(range('2026-08-01', '2026-08-31'), BOTH, {spending: '0.00'}).isKnown).toBe(true);
    expect(daysOf(range('2026-12-11', '2026-12-11')).isKnown).toBe(false);
  });

  test('stay open where the known days say nothing about them', () => {
    const late = {...COVERAGE, from: '2026-12-15'};
    const days = listedDays(range('2026-12-11', '2026-12-13'), BOTH, late, REPORT);
    expect(days.isKnown).toBe(true);
    expect(daysOf(range('2026-12-21', '2026-12-27'), [...BOTH, 'new']).isKnown).toBe(true);
    expect(daysOf(range('2026-12-21', '2026-12-27'), [...BOTH, 'hidden']).isKnown).toBe(true);
  });

  test('without a first day may be covered before the days the answer reaches', () => {
    expect(daysOf(range('', '2026-01-31')).isKnown).toBe(true);
    expect(daysOf(range('', '2026-11-20'), BOTH, {firstDate: '2026-12-18'}).isKnown).toBe(true);
  });

  test('are known where one listed account covers them, also before the first transaction', () => {
    const first = {firstDate: '2026-12-18'};
    expect(daysOf(range('', '2026-12-15'), BOTH, first).isKnown).toBe(true);
    expect(daysOf(range('2026-12-05', '2026-12-15'), BOTH, first).isKnown).toBe(true);
  });

  test('in a gap before the first transaction don’t count as before the data', () => {
    const days = daysOf(range('2026-12-11', '2026-12-11'), BOTH, {firstDate: '2026-12-18'});
    expect(days).toEqual({firstDate: '2026-11-29', lastCoveredDay: '2026-12-20', isKnown: false});
  });

  test('before the data name the first covered day, not the first transaction', () => {
    const days = daysOf(range('2026-12-01', '2026-12-05'), ['card'], {
      firstDate: '2026-12-18',
      lastCoveredDay: '2026-12-20',
    });
    expect(days).toMatchObject({firstDate: '2026-12-12', isKnown: false});
  });
});
