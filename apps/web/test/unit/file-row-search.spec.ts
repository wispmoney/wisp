import {describe, expect, test} from 'vitest';

import {rowSearch, searchableRows} from '../../src/features/file-import/utils/file-row-search';

const ROWS = [
  {date: '2025-12-26', name: 'Example Shop', amount: '-1234.50', account: 0},
  {date: '2026-12-26', name: 'Example Cafe 24', amount: '12.5', account: 1},
  {date: '2026-02-01', name: 'Sample 12.50 menu', amount: '-8.00', account: 0},
  {date: null, name: 'Undated 26 Dec fee', amount: '-26.00', account: 0},
];

const found = (search: string, accounts = ['Everyday', 'Holiday savings']) => {
  const matches = rowSearch(search);
  return searchableRows(ROWS, accounts).flatMap((row, index) =>
    matches(row) ? [ROWS[index].name] : [],
  );
};

describe('searching the rows of a file', () => {
  test.each([
    ['CAFE', ['Example Cafe 24']],
    ['26 Dec', ['Example Shop', 'Example Cafe 24', 'Undated 26 Dec fee']],
    ['26 december 2025', ['Example Shop']],
    ['6 Dec', ['Undated 26 Dec fee']],
    ['1 Feb', ['Sample 12.50 menu']],
    ['26-12-2025', ['Example Shop']],
    ['26/12/2025', ['Example Shop']],
    ['2025-12-26', ['Example Shop']],
    ['12.50', ['Example Cafe 24', 'Sample 12.50 menu']],
    ['12,50', ['Example Cafe 24']],
    ['1.234,50', ['Example Shop']],
    ['1,234.5', ['Example Shop']],
    ["EUR-1'234.50", ['Example Shop']],
    ['1234', []],
    ['8.000', []],
    ['-8', ['Sample 12.50 menu']],
    ['€26', ['Undated 26 Dec fee']],
    ['31-02-2026', []],
    ['holiday', ['Example Cafe 24']],
    ['nothing like it', []],
  ])('finds by name, day, amount and account: %s', (search, names) => {
    expect(found(search)).toEqual(names);
  });

  test('leaves out the account when there is only one', () => {
    expect(found('everyday', ['Everyday'])).toEqual([]);
  });
});
