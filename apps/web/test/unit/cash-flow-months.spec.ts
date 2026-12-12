// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {PeriodSpending} from '@wisp/contracts';

import {
  cashFlowHistory,
  comparedLeftOver,
} from '../../src/features/insights/utils/cash-flow-months';

test('a compared period older than the cash flow history gives no comparison', () => {
  const month = (start: string, income: string) => ({
    start,
    end: `${start.slice(0, 8)}31`,
    income,
    spending: '0.00',
    net: income,
    complete: true,
    covered: 'whole' as const,
  });
  const history = cashFlowHistory(
    [month('2007-01-01', '100.00'), month('2007-03-01', '300.00')],
    '2026-11-05',
  );
  const compared = (previous: string) =>
    comparedLeftOver(
      history,
      {
        interval: 'month',
        comparisons: {
          usual: null,
          previous: {periods: [previous], wholePeriod: '0.00'},
          lastYear: null,
        },
      } as PeriodSpending,
      'previous',
    );
  expect(compared('2007-01-01')).toBe(10_000);
  expect(compared('2006-12-01')).toBeNull();
});
