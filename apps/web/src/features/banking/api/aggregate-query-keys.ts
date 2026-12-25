import type {BankTransactionFilterParams} from '../types/bank-transaction';

export const dashboardQueryKeys = {
  root: ['bank-dashboard'] as const,
  cashFlow: (interval: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'cash-flow', interval, from, to, asOf] as const,
  balanceTrend: (interval: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'balance-trend', interval, from, to, asOf] as const,
  breakdown: (interval: string, by: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'breakdown', interval, by, from, to, asOf] as const,
  listTotals: (filters: BankTransactionFilterParams) =>
    ['bank-dashboard', 'list-totals', filters] as const,
  dayTotals: (filters: BankTransactionFilterParams, span: {from: string; to: string} | null) =>
    ['bank-dashboard', 'day-totals', filters, span] as const,
  periodSpending: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'period-spending', interval, period, asOf] as const,
  oneOffPurchases: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'one-off-purchases', interval, period, asOf] as const,
  reviewCounts: ['bank-dashboard', 'review-counts'] as const,
  homeSpendingRoot: ['bank-dashboard', 'home-spending'] as const,
  homeSpending: (asOf: string, accounts: string[] | null, period: string | null) =>
    ['bank-dashboard', 'home-spending', asOf, accounts, period] as const,
  standsOutRoot: ['bank-dashboard', 'stands-out'] as const,
  standsOut: (asOf: string) => ['bank-dashboard', 'stands-out', asOf] as const,
  coverageRoot: ['bank-dashboard', 'coverage'] as const,
  coverage: (asOf: string) => ['bank-dashboard', 'coverage', asOf] as const,
  recentTransactions: ['bank-dashboard', 'recent-transactions'] as const,
  categoryTransactions: (filters: BankTransactionFilterParams) =>
    ['bank-dashboard', 'category-transactions', filters] as const,
  tagSpending: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'tag-spending', interval, period, asOf] as const,
};
