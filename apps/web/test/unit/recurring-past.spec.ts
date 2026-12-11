// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';

import {pastSeries} from '../../src/features/banking/utils/recurring-month';

const one = (name: string, lastDate: string, extra: Partial<RecurringSeries> = {}) =>
  ({name, lastDate, status: 'ENDED', hidden: false, ...extra}) as RecurringSeries;

const lists = (expenses: RecurringSeries[], income: RecurringSeries[]) =>
  ({expenses: {series: expenses}, income: {series: income}}) as RecurringSeriesLists;

test('ended and hidden series list the most recently paid first, bills and income together', () => {
  const {ended, hidden} = pastSeries(
    lists(
      [
        one('Example Old Gym', '2025-02-01'),
        one('Example Magazine', '2026-09-14'),
        one('Example Active Plan', '2026-12-01', {status: 'ACTIVE'}),
        one('Example Hidden Bill', '2026-01-05', {hidden: true}),
      ],
      [
        one('Example Old Employer', '2026-03-25'),
        one('Example Hidden Transfer', '2026-11-30', {hidden: true, status: 'ACTIVE'}),
      ],
    ),
  );
  expect(ended.map(({name}) => name)).toEqual([
    'Example Magazine',
    'Example Old Employer',
    'Example Old Gym',
  ]);
  expect(hidden.map(({name}) => name)).toEqual(['Example Hidden Transfer', 'Example Hidden Bill']);
});
