import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';

export const useCategoryTransactions = (filters: BankTransactionFilterParams) => {
  const params = new URLSearchParams();
  appendBankTransactionFilterParams(params, filters);
  return useTransactionPages(dashboardQueryKeys.categoryTransactions(filters), params, {
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
  });
};
