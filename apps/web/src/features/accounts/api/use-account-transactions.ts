import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';

export const RECENT_TRANSACTIONS = 5;

export const accountTransactionsKey = (accountId: string) => [
  ...dashboardQueryKeys.root,
  'account-transactions',
  accountId,
];

export function useAccountTransactions(accountId: string) {
  return useTransactionPages(
    accountTransactionsKey(accountId),
    {'filter[bankAccountIds][]': accountId},
    {pageSize: RECENT_TRANSACTIONS},
  );
}
