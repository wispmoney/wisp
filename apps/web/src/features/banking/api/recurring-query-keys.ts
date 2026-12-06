export const recurringQueryKeys = {
  root: ['recurring-series'] as const,
  lists: (asOf: string) => [...recurringQueryKeys.root, 'lists', asOf] as const,
  summary: (asOf: string) => [...recurringQueryKeys.root, 'summary', asOf] as const,
  /** Pages of a series' payments; kept apart from transaction lists, whose caches hold one page. */
  allPayments: () => [...recurringQueryKeys.root, 'payments'] as const,
  payments: (seriesKey: string) => [...recurringQueryKeys.allPayments(), seriesKey] as const,
};
