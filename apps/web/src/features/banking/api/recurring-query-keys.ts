export const recurringQueryKeys = {
  root: ['recurring-series'] as const,
  lists: (asOf: string) => [...recurringQueryKeys.root, 'lists', asOf] as const,
  listsAndExpected: (asOf: string, from: string, to: string) =>
    [...recurringQueryKeys.root, 'lists-and-expected', asOf, from, to] as const,
  changes: (month: string, asOf: string) =>
    [...recurringQueryKeys.root, 'changes', month, asOf] as const,
  allPayments: () => [...recurringQueryKeys.root, 'payments'] as const,
  payments: (seriesKey: string) => [...recurringQueryKeys.allPayments(), seriesKey] as const,
};
