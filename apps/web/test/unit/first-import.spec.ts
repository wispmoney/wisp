import {describe, expect, it} from 'vitest';

import {isSortingDone, sortedWords, togetherOf} from '@/features/home/utils/first-import';

const summary = (id: string, rowsAdded: number, dateFrom: string | null, dateTo = dateFrom) => ({
  id,
  rowsAdded,
  dateFrom,
  dateTo,
});

describe('togetherOf', () => {
  it('adds up the imports of the first visit over all their days, without other imports', () => {
    const imports = [
      summary('later', 5, '2026-04-02', '2026-05-01'),
      summary('first', 3, '2026-02-10', '2026-04-20'),
      summary('nothing-new', 0, '2026-01-01'),
      summary('elsewhere', 9, '2025-01-01'),
    ];
    expect(togetherOf(imports, ['first', 'later', 'nothing-new'])).toEqual({
      ids: ['later', 'first'],
      rowsAdded: 8,
      dateFrom: '2026-02-10',
      dateTo: '2026-05-01',
    });
  });
});

describe('isSortingDone', () => {
  const done = {categorizing: 0, waiting: 0};
  it('is done with sorting on and no row being sorted or waiting', () => {
    expect(isSortingDone(true, done)).toBe(true);
  });
  it.each([
    ['sorting off', false, done],
    ['an account not read yet', undefined, done],
    ['counts not read yet', true, undefined],
    ['a row being sorted', true, {...done, categorizing: 1}],
    ['a row waiting', true, {...done, waiting: 1}],
  ])('is not done with %s', (_, isOn, counts) => {
    expect(isSortingDone(isOn, counts)).toBe(false);
  });
});

describe('sortedWords', () => {
  it.each([
    ['every row', 1214, ', sorted into categories'],
    ['some rows', 1202, ', 1,202 sorted into categories'],
    ['no row', 0, ''],
    ['an unknown number', undefined, ''],
  ])('for %s', (_, sorted, words) => {
    expect(sortedWords(1214, sorted)).toBe(words);
  });
});
