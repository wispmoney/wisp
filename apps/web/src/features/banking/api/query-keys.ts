import type {
  BankTransactionFilterParams,
  BankTransactionSortParams,
} from '../types/bank-transaction';

export const bankQueryKeys = {
  connections: ['bank-connections'] as const,
  closedTasks: ['closed-tasks'] as const,
  supportedBanks: ['supported-banks'] as const,
  bankLogo: (metadataUrl: string | undefined) => ['bank-logo', metadataUrl] as const,
  bankLogoRoot: ['bank-logo'] as const,
  connectedBankLogos: ['connected-bank-logos'] as const,
  transaction: (id: string) => ['bank-transaction', id] as const,
  transactionRoot: ['bank-transaction'] as const,
  decidedRows: (importId: string) => ['bank-transaction', 'decided-rows', importId] as const,
  transactions: (filters: BankTransactionFilterParams, sort: BankTransactionSortParams) =>
    ['bank-transactions', 'ledger', filters, sort] as const,
  importedTransactions: (importId: string, search: string) =>
    ['bank-transactions', 'import', importId, search] as const,
  quickSearch: (search: string) => ['bank-transactions', 'quick-search', search] as const,
  transactionsRoot: ['bank-transactions'] as const,
  bulkCategoryPreview: ['bulk-category-preview'] as const,
  categorizeRoot: ['categorize'] as const,
  imports: ['bank-imports', 'list'] as const,
  joinCandidates: ['bank-account-join-candidates'] as const,
  reportingCurrency: ['reporting-currency'] as const,
};
