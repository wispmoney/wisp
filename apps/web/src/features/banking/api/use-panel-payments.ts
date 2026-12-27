import type {InfiniteData, UseInfiniteQueryResult} from '@tanstack/react-query';
import type {BankTransactionsResponse} from '@wisp/contracts';

import {useHeldFailure} from '@/hooks/use-held-failure';

import {useListedTransactions} from './use-listed-transactions';

export const FIRST_PANEL_ROWS = 10;

export function usePanelPayments(
  query: UseInfiniteQueryResult<InfiniteData<BankTransactionsResponse>>,
  listedFirst?: number,
) {
  return {...useListedTransactions(query, listedFirst), query, failure: useHeldFailure(query)};
}

export type PanelPaymentsRead = ReturnType<typeof usePanelPayments>;
