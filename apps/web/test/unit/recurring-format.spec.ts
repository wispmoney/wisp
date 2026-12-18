// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {chartMonth} from '../../src/features/banking/utils/recurring-format';

test('a payment on a monthly due day sits in the month of the due day nearest to it', () => {
  expect(chartMonth('2026-05-14', {anchorDay: 15})).toBe('2026-05');
  // Paid late: due 31 January, made 2 February.
  expect(chartMonth('2026-02-02', {anchorDay: 31})).toBe('2026-01');
  // Paid early: due 1 March, made 27 February.
  expect(chartMonth('2026-02-27', {anchorDay: 1})).toBe('2026-03');
  // February has no 31st, so its due day is the 28th: made 2 March, nearer that than 31 March.
  expect(chartMonth('2026-03-02', {anchorDay: 31})).toBe('2026-02');
});

test('a payment without a monthly due day sits in the month it was made', () => {
  expect(chartMonth('2026-02-27', {anchorDay: null})).toBe('2026-02');
});
