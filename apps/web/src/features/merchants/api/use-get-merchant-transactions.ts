import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';

export const useGetMerchantTransactions = (id: string) =>
  useTransactionPages(
    merchantQueryKeys.transactions(id),
    {'filter[merchantGroup]': id},
    {pageSize: 10},
  );
