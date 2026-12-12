import type {BankTransactionFilterParams} from '../types/bank-transaction';

export const dashboardQueryKeys = {
  root: ['bank-dashboard'] as const,
  cashFlow: (interval: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'cash-flow', interval, from, to, asOf] as const,
  balanceTrend: (interval: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'balance-trend', interval, from, to, asOf] as const,
  breakdown: (interval: string, by: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'breakdown', interval, by, from, to, asOf] as const,
  /** Spending and income over a few days, where cash flow's periods are too coarse. */
  totals: (from: string, to: string) => ['bank-dashboard', 'totals', from, to] as const,
  /** Spending and income of every row the Transactions page's filters match; under this root so bank-derived invalidation refreshes it. */
  listTotals: (filters: BankTransactionFilterParams) =>
    ['bank-dashboard', 'list-totals', filters] as const,
  dayTotals: (filters: BankTransactionFilterParams, span: {from: string; to: string} | null) =>
    ['bank-dashboard', 'day-totals', filters, span] as const,
  summary: (month: string, asOf: string) => ['bank-dashboard', 'summary', month, asOf] as const,
  periodSpending: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'period-spending', interval, period, asOf] as const,
  oneOffPurchases: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'one-off-purchases', interval, period, asOf] as const,
  reviewCounts: ['bank-dashboard', 'review-counts'] as const,
  spendingPace: (asOf: string) => ['bank-dashboard', 'spending-pace', asOf] as const,
  standsOutRoot: ['bank-dashboard', 'stands-out'] as const,
  standsOut: (asOf: string) => ['bank-dashboard', 'stands-out', asOf] as const,
  /** Which of the last 30 days each account's data covers; imports and syncs move it, so it lives here too. */
  coverage: (asOf: string) => ['bank-dashboard', 'coverage', asOf] as const,
  recentTransactions: ['bank-dashboard', 'recent-transactions'] as const,
  /** Pages of a month's transactions; kept apart from the Transactions page's lists. */
  monthTransactions: (from: string, to: string) =>
    ['bank-dashboard', 'month-transactions', from, to] as const,
  categoryTransactions: (filters: BankTransactionFilterParams) =>
    ['bank-dashboard', 'category-transactions', filters] as const,
  /** Each tag's spending in a period; tag changes refresh it too. */
  tagSpending: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'tag-spending', interval, period, asOf] as const,
};
