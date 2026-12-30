import {expect, test} from 'vitest';

import {
  countWords,
  countsIn,
  hasNothingNew,
  totalIn,
} from '../../src/features/file-import/utils/preview-counts';

const counts = (rowsAdded = 0, rowsAlreadyPresent = 0, rowsDoubtful = 0, rowsNotInBank = 0) => ({
  rowsAdded,
  rowsAlreadyPresent,
  rowsDoubtful,
  rowsNotInBank,
});

test('counts of zero are left out, and one count alone is the number of transactions', () => {
  expect(countsIn(counts(28, 63, 0, 2))).toEqual([
    {label: 'New', count: 28},
    {label: 'Already in Wisp', count: 63},
    {label: 'Not sent by your bank', count: 2},
  ]);
  expect(countWords(counts(28, 63, 5))).toBe(
    '28 new · 63 already in Wisp · 5\u00a0possible duplicates',
  );
  expect(countWords(counts(1, 0, 1))).toBe('1 new · 1\u00a0possible duplicate');
  expect(countWords(counts(1))).toBe('1\u00a0transaction');
  expect(totalIn(counts(28, 63, 5, 2))).toBe(98);
});

test('nothing is new only when every row is in Wisp already', () => {
  expect(hasNothingNew(counts(0, 63))).toBe(true);
  for (const mixed of [counts(1, 63), counts(0, 63, 1), counts(0, 63, 0, 1)])
    expect(hasNothingNew(mixed)).toBe(false);
});
