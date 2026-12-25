import {queryOptions} from '@tanstack/react-query';
import type {BankTransaction, BankTransactionsResponse} from '@wisp/contracts';

import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {api} from '@/utils/api';

const PAGE_SIZE = 100;
const PAGES_AT_ONCE = 4;
const READS = 3;

async function readOnce(filters: BankTransactionFilterParams, signal: AbortSignal) {
  const page = (index: number) => {
    const params = appendBankTransactionFilterParams(new URLSearchParams(), filters);
    params.set('pagination[pageIndex]', String(index));
    params.set('pagination[pageSize]', String(PAGE_SIZE));
    return api.get<BankTransactionsResponse>(`/bank-transactions?${params}`, {signal});
  };
  const first = await page(0);
  const pages = [first];
  const last = Math.ceil(first.total / PAGE_SIZE);
  let next = 1;
  const readOn = async () => {
    while (next < last) {
      const index = next++;
      pages[index] = await page(index);
    }
  };
  await Promise.all(Array.from({length: PAGES_AT_ONCE}, readOn));
  const rows = new Map<string, BankTransaction>();
  for (const {transactions} of pages) for (const row of transactions) rows.set(row.id, row);
  return {
    rows: [...rows.values()],
    isWhole: rows.size === first.total && pages.every(({total}) => total === first.total),
  };
}

async function readEvery(filters: BankTransactionFilterParams, signal: AbortSignal) {
  for (let read = 1; ; read++) {
    const {rows, isWhole} = await readOnce(filters, signal);
    if (isWhole || read === READS) return rows;
  }
}

export type CategorizeList = 'uncategorized' | 'waiting';

const ofVisit = (visit: string, ...read: string[]) =>
  [...bankQueryKeys.categorizeRoot, visit, ...read] as const;

export const transactionsToCategorize = (
  visit: string,
  list: CategorizeList,
  read: 'first' | 'last',
) =>
  queryOptions({
    queryKey: ofVisit(visit, list, read),
    queryFn: ({signal}) => readEvery({[list]: true}, signal),
    staleTime: Infinity,
    gcTime: 0,
  });

export const merchantTransactions = (visit: string, merchantGroup: string) =>
  queryOptions({
    queryKey: ofVisit(visit, 'merchant', merchantGroup),
    queryFn: ({signal}) => readEvery({merchantGroup}, signal),
    staleTime: Infinity,
    gcTime: 0,
  });
