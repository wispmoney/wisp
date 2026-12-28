export type BankSyncRun = {
  id: string;
  status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED';
  startedAt: string;
  finishedAt: string | null;
  requestedFrom: string | null;
  requestedTo: string | null;
  accountsFetched: number;
  balancesFetched: number;
  transactionsFetched: number;
  transactionsAdded: number;
  rateLimitSource: 'enable-banking' | null;
  retryAfterSeconds: number | null;
};
