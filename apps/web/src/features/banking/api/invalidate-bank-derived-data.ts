import type {QueryClient} from '@tanstack/react-query';

import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

export function invalidateBankDerivedData(
  queryClient: QueryClient,
  {exceptTransactionId}: {exceptTransactionId?: string} = {},
) {
  return Promise.all([
    queryClient.invalidateQueries({queryKey: dashboardQueryKeys.root}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot}),
    queryClient.invalidateQueries({
      queryKey: bankQueryKeys.transactionRoot,
      predicate: ({queryKey}) => queryKey[1] !== exceptTransactionId,
    }),
    queryClient.invalidateQueries({queryKey: recurringQueryKeys.root}),
    queryClient.invalidateQueries({queryKey: merchantQueryKeys.root}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.reportingCurrency}),
  ]);
}
