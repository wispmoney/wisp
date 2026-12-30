import {expect, test} from 'vitest';

import {countLabel} from '@/utils/count-label';
import {momentLabel} from '@/utils/day-labels';

test('a count keeps its word and a moment its time on one line', () => {
  expect(countLabel(75, 'day')).toBe('75\u00a0days');
  expect(momentLabel(new Date(2020, 11, 31, 1, 12).getTime())).toBe('31\u00a0Dec,\u00a001:12');
});
