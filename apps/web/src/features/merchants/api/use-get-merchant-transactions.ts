import {PANEL_PAGE_SIZE, useTransactionPages} from '@/features/banking/api/use-transaction-pages';

import {merchantQueryKeys} from './merchant-query-keys';

export const useGetMerchantTransactions = (id: string) =>
  useTransactionPages(
    merchantQueryKeys.transactions(id),
    {'filter[merchantGroup]': id},
    {pageSize: PANEL_PAGE_SIZE},
  );
