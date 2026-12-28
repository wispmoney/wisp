import {useQuery} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionRecurring} from '@wisp/contracts';

import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';

export function useGetBankTransactionRecurring(
  {id, recurring}: Pick<BankTransaction, 'id' | 'recurring'>,
  asOf: string,
  {enabled = true} = {},
) {
  return useQuery({
    queryKey: [...recurringQueryKeys.root, 'transaction', id, asOf, recurring],
    queryFn: () =>
      api.get<BankTransactionRecurring | null>(
        `/bank-transactions/${id}/recurring?${new URLSearchParams({asOf})}`,
      ),
    placeholderData: (last, query) => (last && query?.queryKey.includes(id) ? last : undefined),
    refetchOnReconnect: 'always',
    retry: false,
    enabled,
  });
}
