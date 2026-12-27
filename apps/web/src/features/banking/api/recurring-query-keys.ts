import type {RecurringExpectedQuery} from '@wisp/contracts';

import {choiceKey} from './aggregate-query-keys';
import type {ReportChoice} from './report-scope';

export const recurringQueryKeys = {
  root: ['recurring-series'] as const,
  lists: (asOf: string) => [...recurringQueryKeys.root, 'lists', asOf] as const,
  expected: (query: RecurringExpectedQuery | null, listsReadAt: number) =>
    [...recurringQueryKeys.root, 'expected', query, listsReadAt] as const,
  changes: (asOf: string, choice: ReportChoice) =>
    [...recurringQueryKeys.root, 'changes', ...choiceKey(asOf, choice)] as const,
  monthChanges: (asOf: string, month: string) =>
    [...recurringQueryKeys.root, 'month-changes', asOf, month] as const,
  allPayments: () => [...recurringQueryKeys.root, 'payments'] as const,
  payments: (seriesKey: string) => [...recurringQueryKeys.allPayments(), seriesKey] as const,
};
