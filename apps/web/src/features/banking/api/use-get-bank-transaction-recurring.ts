import {useQuery} from '@tanstack/react-query';
import type {BankTransactionRecurring} from '@wisp/contracts';

import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';

export function useGetBankTransactionRecurring(id: string, asOf: string) {
  return useQuery({
    queryKey: [...recurringQueryKeys.root, 'transaction', id, asOf],
    queryFn: () =>
      api.get<BankTransactionRecurring | null>(
        `/bank-transactions/${id}/recurring?${new URLSearchParams({asOf})}`,
      ),
    refetchOnReconnect: 'always',
    retry: false,
  });
}
