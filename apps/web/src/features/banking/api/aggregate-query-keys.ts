import type {BankTransactionFilterParams} from '../types/bank-transaction';
import type {ReportChoice} from './report-scope';

export const choiceKey = (asOf: string, {accounts, period}: ReportChoice) =>
  [asOf, accounts ?? null, period ?? null] as const;

export const dashboardQueryKeys = {
  root: ['bank-dashboard'] as const,
  cashFlow: (interval: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'cash-flow', interval, from, to, asOf] as const,
  balanceTrend: (
    interval: string,
    from: string,
    to: string,
    asOf: string,
    onlyAccount?: string,
    accounts?: string[],
  ) =>
    ['bank-dashboard', 'balance-trend', interval, from, to, asOf, onlyAccount, accounts] as const,
  scopedBalanceTrend: (interval: string, asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'scoped-balance-trend', interval, ...choiceKey(asOf, choice)] as const,
  scopedSources: (interval: string, asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'scoped-sources', interval, ...choiceKey(asOf, choice)] as const,
  scopedCategories: (asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'scoped-categories', ...choiceKey(asOf, choice)] as const,
  categoryHistory: (asOf: string, choice: ReportChoice, range: {from: string; to: string}) =>
    ['bank-dashboard', 'category-history', ...choiceKey(asOf, choice), range] as const,
  scopedSummary: (asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'scoped-summary', ...choiceKey(asOf, choice)] as const,
  breakdown: (interval: string, by: string, from: string, to: string, asOf: string) =>
    ['bank-dashboard', 'breakdown', interval, by, from, to, asOf] as const,
  listTotals: (filters: BankTransactionFilterParams) =>
    ['bank-dashboard', 'list-totals', filters] as const,
  dayTotals: (filters: BankTransactionFilterParams, span: {from: string; to: string} | null) =>
    ['bank-dashboard', 'day-totals', filters, span] as const,
  periodSpending: (interval: string, period: string, asOf: string) =>
    ['bank-dashboard', 'period-spending', interval, period, asOf] as const,
  scopedPeriodSpending: (asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'scoped-period-spending', ...choiceKey(asOf, choice)] as const,
  sortedRows: (importId: string) => ['bank-dashboard', 'sorted-rows', importId] as const,
  reviewCounts: ['bank-dashboard', 'review-counts'] as const,
  spendingPaceRoot: ['bank-dashboard', 'spending-pace'] as const,
  spendingPace: (asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'spending-pace', ...choiceKey(asOf, choice)] as const,
  standsOutRoot: ['bank-dashboard', 'stands-out'] as const,
  standsOut: (asOf: string) => ['bank-dashboard', 'stands-out', asOf] as const,
  coverageRoot: ['bank-dashboard', 'coverage'] as const,
  coverage: (asOf: string) => ['bank-dashboard', 'coverage', asOf] as const,
  recentTransactions: ['bank-dashboard', 'recent-transactions'] as const,
  categoryTransactionsRoot: ['bank-dashboard', 'category-transactions'] as const,
  categoryTransactionsIn: (period: string) =>
    [...dashboardQueryKeys.categoryTransactionsRoot, period] as const,
  categoryTransactions: (period: string, filters: BankTransactionFilterParams) =>
    [...dashboardQueryKeys.categoryTransactionsIn(period), filters] as const,
  uncountedIn: (period: string) => ['bank-dashboard', 'uncounted-in-category', period] as const,
  uncountedInCategory: (period: string, filters: BankTransactionFilterParams) =>
    [...dashboardQueryKeys.uncountedIn(period), filters] as const,
  tagSpending: (asOf: string, choice: ReportChoice) =>
    ['bank-dashboard', 'tag-spending', ...choiceKey(asOf, choice)] as const,
};
