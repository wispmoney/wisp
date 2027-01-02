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
      coveredFrom: '2026-11-01',
      coveredThrough: '2026-12-10',
      ranges: [range('2026-11-29', '2026-12-10')],
      balance: null,
    },
    {
      bankAccountId: 'card',
      source: 'sync',
      coveredFrom: '2026-12-12',
      coveredThrough: '2026-12-20',
      ranges: [range('2026-12-12', '2026-12-20')],
      balance: null,
    },
    {
      bankAccountId: 'new',
      source: 'sync',
      coveredFrom: null,
      coveredThrough: null,
      ranges: [],
      balance: null,
    },
  ],
};
const REPORT = {lastCoveredDay: '2026-12-10', spending: null};
const BOTH = ['bank', 'card'];

const daysOf = (
  dates: {from: string; to: string},
  accounts: string[] = BOTH,
  report: Partial<{lastCoveredDay: string; spending: string | null}> = {},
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

  test('before the first covered day come before the data, with or without a first day chosen', () => {
    const early = {firstDate: '2026-11-01', isKnown: false};
    expect(daysOf(range('2026-10-01', '2026-10-05'))).toMatchObject(early);
    expect(daysOf(range('', '2026-10-05'))).toMatchObject(early);
    expect(daysOf(range('2026-12-01', '2026-12-05'), ['card'])).toMatchObject({
      firstDate: '2026-12-12',
      isKnown: false,
    });
  });

  test('are missing when no listed account covers any of them', () => {
    const gapped = {
      from: '2026-11-29',
      accounts: COVERAGE.accounts.map((account) => ({...account, coveredFrom: '2026-02-05'})),
    };
    const august = range('2026-08-01', '2026-08-31');
    expect(listedDays(august, BOTH, gapped, REPORT).isKnown).toBe(false);
    expect(listedDays(august, BOTH, gapped, {...REPORT, spending: '0.00'}).isKnown).toBe(true);
    expect(listedDays(august, BOTH, gapped, undefined).isKnown).toBe(true);
    expect(daysOf(range('2026-12-11', '2026-12-11'))).toEqual({
      firstDate: '2026-11-01',
      lastCoveredDay: '2026-12-20',
      isKnown: false,
    });
  });

  test('stay open where the known days say nothing about them', () => {
    const late = {...COVERAGE, from: '2026-12-15'};
    const days = listedDays(range('2026-12-11', '2026-12-13'), BOTH, late, REPORT);
    expect(days.isKnown).toBe(true);
    expect(daysOf(range('2026-12-21', '2026-12-27'), [...BOTH, 'new']).isKnown).toBe(true);
    expect(daysOf(range('2026-12-21', '2026-12-27'), [...BOTH, 'hidden']).isKnown).toBe(true);
  });

  test('are known where one listed account covers any of them', () => {
    expect(daysOf(range('', '2026-11-01')).isKnown).toBe(true);
    expect(daysOf(range('', '2026-12-15')).isKnown).toBe(true);
    expect(daysOf(range('2026-10-01', '2026-11-05')).isKnown).toBe(true);
    expect(daysOf(range('2026-12-05', '2026-12-15')).isKnown).toBe(true);
  });
});
