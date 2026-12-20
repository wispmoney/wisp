import {QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import {BankTransaction} from '@wisp/contracts';

import {api} from '@/utils/api';
import {loadedThisPage} from '@/utils/saved-data';

import {type CachedTransactionList, listedPages} from './listed-transactions';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';

const findListedBankTransaction = (queryClient: QueryClient, id: BankTransaction['id']) => {
  const lists = [bankQueryKeys.transactionsRoot, recurringQueryKeys.allPayments()].flatMap(
    (queryKey) => queryClient.getQueriesData<CachedTransactionList>({queryKey}),
  );
  for (const [, list] of lists) {
    for (const page of listedPages(list)) {
      const transaction = page.transactions.find((listed) => listed.id === id);
      if (transaction) return transaction;
    }
  }
  return undefined;
};

export const bankTransactionQueryOptions = (id: BankTransaction['id']) => ({
  queryKey: bankQueryKeys.transaction(id),
  queryFn: () => api.get<BankTransaction>(`/bank-transactions/${id}`),
});

export const useGetBankTransaction = (id: BankTransaction['id'], enabled = true) => {
  const queryClient = useQueryClient();
  const {
    data: transaction,
    isPending,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<BankTransaction>({
    ...bankTransactionQueryOptions(id),
    enabled: enabled && Boolean(id),
    placeholderData: () => findListedBankTransaction(queryClient, id),
    staleTime: (query) => (loadedThisPage(query.state.dataUpdatedAt) ? 30_000 : 0),
    retry: false,
  });

  return {transaction, isPending, isFetching, isError, error, refetch};
};
