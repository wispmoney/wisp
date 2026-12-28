import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';

export const RECENT_TRANSACTIONS = 5;

export function useAccountTransactions(accountId: string) {
  return useTransactionPages(
    [...dashboardQueryKeys.root, 'account-transactions', accountId],
    {'filter[bankAccountIds][]': accountId},
    {pageSize: RECENT_TRANSACTIONS},
  );
}
