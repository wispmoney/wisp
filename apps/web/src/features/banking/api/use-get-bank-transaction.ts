import {QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import {BankTransaction} from '@wisp/contracts';

import {api} from '@/utils/api';
import {loadedThisPage} from '@/utils/saved-data';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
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
    isPlaceholderData,
    isPending,
    isFetching,
    fetchStatus,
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

  return {
    transaction,
    isPlaceholderData,
    isPending,
    isFetching,
    fetchStatus,
    isError,
    error,
    refetch,
  };
};

export const useReadStoredTransaction = () => {
  const queryClient = useQueryClient();
  return async (id: BankTransaction['id']) => {
    const read = {...bankTransactionQueryOptions(id), staleTime: 0, retry: false} as const;
    try {
      const stored = await queryClient.fetchQuery({...read, networkMode: 'always'});
      void invalidateBankDerivedData(queryClient, {exceptTransactionId: id});
      return stored;
    } catch {
      void queryClient.invalidateQueries({queryKey: read.queryKey});
      return null;
    }
  };
};
