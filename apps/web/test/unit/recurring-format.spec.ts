import {expect, test} from '@playwright/test';

import {chartMonth} from '../../src/features/banking/utils/recurring-format';

test('a payment on a monthly due day sits in the month of the due day nearest to it', () => {
  expect(chartMonth('2026-05-14', {anchorDay: 15})).toBe('2026-05');
  expect(chartMonth('2026-02-02', {anchorDay: 31}), 'paid late, due 31 January').toBe('2026-01');
  expect(chartMonth('2026-02-27', {anchorDay: 1}), 'paid early, due 1 March').toBe('2026-03');
  expect(
    chartMonth('2026-03-02', {anchorDay: 31}),
    'made 2 March, nearer 28 February than 31 March',
  ).toBe('2026-02');
});

test('a payment without a monthly due day sits in the month it was made', () => {
  expect(chartMonth('2026-02-27', {anchorDay: null})).toBe('2026-02');
});
