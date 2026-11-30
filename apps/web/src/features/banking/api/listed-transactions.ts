import type {InfiniteData} from '@tanstack/react-query';
import type {BankTransactionsResponse} from '@wisp/contracts';

/**
 * A cached transaction list: every page "Load more" fetched so far, or one page in caches saved for offline use
 * before the list loaded more in place.
 */
export type CachedTransactionList =
  BankTransactionsResponse | InfiniteData<BankTransactionsResponse>;

export const listedPages = (list: CachedTransactionList | undefined): BankTransactionsResponse[] =>
  !list ? [] : 'pages' in list ? list.pages : [list];

export const mapListedPages = (
  list: CachedTransactionList,
  update: (page: BankTransactionsResponse) => BankTransactionsResponse,
): CachedTransactionList =>
  'pages' in list ? {...list, pages: list.pages.map(update)} : update(list);
