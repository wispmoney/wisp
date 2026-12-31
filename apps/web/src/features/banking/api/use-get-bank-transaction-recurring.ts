import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionRecurring} from '@wisp/contracts';

import {api} from '@/utils/api';

import {recurringQueryKeys} from './recurring-query-keys';

type Transaction = Pick<BankTransaction, 'id' | 'recurring'>;

const recurringQueryOptions = ({id, recurring}: Transaction, asOf: string) =>
  queryOptions({
    queryKey: [...recurringQueryKeys.root, 'transaction', id, asOf, recurring],
    queryFn: () =>
      api.get<BankTransactionRecurring | null>(
        `/bank-transactions/${id}/recurring?${new URLSearchParams({asOf})}`,
      ),
    placeholderData: (last, query) => (last && query?.queryKey.includes(id) ? last : undefined),
    refetchOnReconnect: 'always',
    retry: false,
  });

export const useGetBankTransactionRecurring = (
  transaction: Transaction,
  asOf: string,
  {enabled = true} = {},
) => useQuery({...recurringQueryOptions(transaction, asOf), enabled});
