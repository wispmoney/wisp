export const recurringQueryKeys = {
  root: ['recurring-series'] as const,
  lists: (asOf: string) => [...recurringQueryKeys.root, 'lists', asOf] as const,
  changes: (month: string, asOf: string) =>
    [...recurringQueryKeys.root, 'changes', month, asOf] as const,
  /** Pages of a series' payments; kept apart from transaction lists, whose caches hold one page. */
  allPayments: () => [...recurringQueryKeys.root, 'payments'] as const,
  payments: (seriesKey: string) => [...recurringQueryKeys.allPayments(), seriesKey] as const,
};
