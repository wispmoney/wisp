import {expect, test} from 'vitest';

import {noMatchesTitle} from '@/utils/no-matches-title';

test('a search without matches names what was searched, where, and the words typed', () => {
  expect(noMatchesTitle({query: 'zzz'})).toBe('No matches for "zzz"');
  expect(noMatchesTitle({query: 'zzz', what: 'time zone'})).toBe('No time zone called "zzz"');
  expect(noMatchesTitle({query: 'zzz', what: 'bank', place: ' in France'})).toBe(
    'No bank called "zzz" in France',
  );
  expect(noMatchesTitle({what: 'transactions'})).toBe('No transactions match these filters');
});
