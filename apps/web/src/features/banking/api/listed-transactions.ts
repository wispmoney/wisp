import type {InfiniteData, QueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_UNCATEGORIZED,
  type BankTransaction,
  type BankTransactionsResponse,
} from '@wisp/contracts';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {isUncategorized} from '../utils/formatters';
import {bankQueryKeys} from './query-keys';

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
              total: Math.max(0, page.total - 1),
            },
      ),
    );
  }
}

export function matchesBankTransactionFilters(
  transaction: BankTransaction,
  filters: BankTransactionFilterParams | undefined,
) {
  if (filters?.uncategorized && !isUncategorized(transaction)) return false;
  const categories = filters?.categories;
  if (
    categories &&
    categories.length > 0 &&
    !categories.some((category) => {
      if (category === BANK_TRANSACTION_UNCATEGORIZED) {
        return transaction.category === null;
      }
      return transaction.category === category;
    })
  ) {
    return false;
  }

  const categorySources = filters?.categorySources;
  return (
    !categorySources ||
    categorySources.length === 0 ||
    categorySources.includes(transaction.categorySource as (typeof categorySources)[number])
  );
}
