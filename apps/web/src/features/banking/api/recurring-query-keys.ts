export const recurringQueryKeys = {
  root: ['recurring-series'] as const,
  lists: (asOf: string) => [...recurringQueryKeys.root, 'lists', asOf] as const,
  monthChanges: (asOf: string, month: string) =>
    [...recurringQueryKeys.root, 'month-changes', asOf, month] as const,
  allPayments: () => [...recurringQueryKeys.root, 'payments'] as const,
  payments: (seriesKey: string) => [...recurringQueryKeys.allPayments(), seriesKey] as const,
};
