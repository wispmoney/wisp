import type {InfiniteData, QueryClient} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {bankQueryKeys} from './query-keys';

/**
 * A cached transaction list: every page "Load more" fetched so far, or one page in caches saved for offline use
 * before the list loaded more in place.
 */
export type CachedTransactionList =
  BankTransactionsResponse | InfiniteData<BankTransactionsResponse>;

export const listedPages = (
  list: CachedTransactionList | undefined,
): BankTransactionsResponse[] => {
  if (!list) return [];
  if ('pages' in list) return list.pages;
  return [list];
};

const mapListedPages = (
  list: CachedTransactionList,
  update: (page: BankTransactionsResponse) => BankTransactionsResponse,
): CachedTransactionList =>
  'pages' in list ? {...list, pages: list.pages.map(update)} : update(list);

/**
 * Puts `updated` in place of its row in every cached list that shows it. A list whose filters `keep` rejects
 * drops the row and counts one fewer instead.
 */
export function replaceListedTransaction(
  queryClient: QueryClient,
  updated: BankTransaction,
  keep: (filters: BankTransactionFilterParams | undefined) => boolean = () => true,
) {
  const isListed = (page: BankTransactionsResponse) =>
    page.transactions.some(({id}) => id === updated.id);
  for (const [queryKey, current] of queryClient.getQueriesData<CachedTransactionList>({
    queryKey: bankQueryKeys.transactionsRoot,
  })) {
    if (!current || !listedPages(current).some(isListed)) continue;

    const stays = keep(queryKey[2] as BankTransactionFilterParams | undefined);
    queryClient.setQueryData<CachedTransactionList>(
      queryKey,
      mapListedPages(current, (page) =>
        stays
          ? {
              ...page,
              transactions: page.transactions.map((transaction) =>
                transaction.id === updated.id ? updated : transaction,
              ),
            }
          : {
              ...page,
              transactions: page.transactions.filter(({id}) => id !== updated.id),
              // Every page carries the list's total.
              total: Math.max(0, page.total - 1),
            },
      ),
    );
  }
}
