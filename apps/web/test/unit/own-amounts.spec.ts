import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {withOwnAmounts} from '../../src/features/upcoming/utils/own-amounts';

const paidIn = (series: Partial<RecurringSeries>, dates: string[]) => {
  const lists = {
    expenses: {
      series: [
        {
          currency: 'EUR',
          typicalAmount: '50.00',
          recentPayments: [],
          thisMonth: {paid: dates.map((date) => ({date, amount: null})), due: []},
          nextMonth: null,
          dueAfterNextMonth: [],
          ...series,
        },
      ],
    },
    income: {series: []},
  } as unknown as RecurringSeriesLists;
  return withOwnAmounts(lists).expenses.series[0].thisMonth!.paid.map(({amount}) => amount);
};

test('each payment has its own amount, also two on one day, and one without a known amount has none', () => {
  const recentPayments = [
    {date: '2026-11-02', amount: '30.00'},
    {date: '2026-11-02', amount: '45.00'},
  ];
  expect(paidIn({recentPayments}, ['2026-11-02', '2026-11-02'])).toEqual(['30.00', '45.00']);
  expect(paidIn({recentPayments}, ['2026-11-02', '2026-11-04'])).toEqual(['30.00', null]);
  expect(paidIn({}, ['2026-11-02'])).toEqual([null]);
});
