import {expect, test} from 'vitest';

import {momentLabel} from '@/utils/day-labels';

test('a moment keeps its day, month and time on one line', () => {
  expect(momentLabel(new Date(2020, 11, 31, 1, 12).getTime())).toBe('31\u00a0Dec,\u00a001:12');
});
