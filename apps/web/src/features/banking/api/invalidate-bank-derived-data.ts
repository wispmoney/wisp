import type {QueryClient} from '@tanstack/react-query';

import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

export function invalidateBankDerivedData(
  queryClient: QueryClient,
  {
    exceptTransactionId,
    throwOnError = false,
  }: {exceptTransactionId?: string; throwOnError?: boolean} = {},
) {
  const options = {throwOnError};
  return Promise.all([
    queryClient.invalidateQueries({queryKey: dashboardQueryKeys.root}, options),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot}, options),
    queryClient.invalidateQueries(
      {
        queryKey: bankQueryKeys.transactionRoot,
        predicate: ({queryKey}) => queryKey[1] !== exceptTransactionId,
      },
      options,
    ),
    queryClient.invalidateQueries({queryKey: recurringQueryKeys.root}, options),
    queryClient.invalidateQueries({queryKey: merchantQueryKeys.root}, options),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.reportingCurrency}, options),
  ]);
}
