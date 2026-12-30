import {expect, test} from 'vitest';

import {awaitedBanks, noDataYet} from '@/features/banking/utils/awaited-banks';

const TODAY = '2026-11-05';
const BANKS: Record<string, string> = {
  a: 'Bank A',
  b: 'Bank B',
  b2: 'Bank B',
  c: 'Bank C',
  d: 'Bank D',
};
const covered = (days: Record<string, string | null>) =>
  Object.entries(days).map(([bankAccountId, coveredThrough]) => ({bankAccountId, coveredThrough}));
const waitsFor = (
  days: Record<string, string | null>,
  heldBackBy: string[] = [],
  bill: {date?: string; kind?: 'late' | 'coming' | 'paid'} = {},
) =>
  awaitedBanks(
    {kind: 'coming', date: '2026-11-02', series: {bankAccountId: 'a'}, ...bill},
    {
      today: TODAY,
      covered: covered(days),
      heldBackBy: heldBackBy.map((bankAccountId) => ({
        bankAccountId,
        coveredThrough: '2026-11-01',
      })),
      bankOf: (id) => BANKS[id],
    },
  );

test('a bill whose own account ends before its day waits for that bank', () => {
  expect(waitsFor({a: '2026-11-01', b: '2026-11-01'}, ['a', 'b'])).toEqual(['Bank A']);
  expect(waitsFor({a: null})).toEqual(['Bank A']);
});

test('a bill whose own account covers its day waits for the banks that hold the count back, each once', () => {
  const behind = {a: '2026-11-02', b: '2026-11-01', b2: '2026-11-01', c: '2026-11-01'};
  expect(waitsFor(behind, ['b', 'b2'])).toEqual(['Bank B']);
  expect(waitsFor(behind, ['b', 'b2', 'c'])).toEqual(['Bank B', 'Bank C']);
});

test('a bill due today or later, a late one and one whose account is not known yet wait for no bank', () => {
  const behind = {a: '2026-11-01'};
  expect(waitsFor(behind, ['a'], {date: TODAY})).toEqual([]);
  expect(waitsFor(behind, ['a'], {date: '2026-11-06'})).toEqual([]);
  expect(waitsFor(behind, ['a'], {kind: 'late'})).toEqual([]);
  expect(waitsFor({}, ['b'])).toEqual([]);
  expect(waitsFor({a: TODAY}, ['b', 'added since'])).toEqual([]);
});

test('names one or two banks and counts three or more', () => {
  expect(noDataYet(['Bank'])).toEqual([{text: 'No data yet from Bank'}, {text: 'No data yet'}]);
  expect(noDataYet(['Sample Bank'])).toEqual([
    {text: 'No data yet from Sample Bank', cutAt: 'No data yet from Samp…'},
    {text: 'No data yet'},
  ]);
  expect(noDataYet(['Bank B', 'Bank C'])).toEqual([
    {text: 'No data yet from Bank B and Bank C'},
    {text: 'No data yet from 2\u00a0banks'},
    {text: 'No data yet'},
  ]);
  expect(noDataYet(['Bank B', 'Bank C', 'Bank D'])).toEqual([
    {text: 'No data yet from 3\u00a0banks'},
    {text: 'No data yet'},
  ]);
});
