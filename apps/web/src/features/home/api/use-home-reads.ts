import {queryOptions, useQuery, useQueryClient} from '@tanstack/react-query';
import type {ScopedStandsOut} from '@wisp/contracts';
import {useMemo} from 'react';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import {FRESHNESS, HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {type ReportChoice, readScoped} from '@/features/banking/api/report-scope';
import {spendingQueryOptions} from '@/features/banking/api/use-spending-reading';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import type {DayRange} from '@/features/banking/utils/report-period';

const WHOLE_MONTH: ReportChoice = {accounts: undefined, period: undefined};

const standsOutQueryOptions = (asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.standsOut(asOf),
    queryFn: ({client}) =>
      readScoped<ScopedStandsOut>(client, '/bank-transactions/stands-out', asOf, WHOLE_MONTH),
  });

export function useStandsOut(asOf: string, {enabled}: {enabled: boolean}) {
  return useQuery({...standsOutQueryOptions(asOf), enabled, ...FRESHNESS});
}

export const useEndedMonth = (today: string, choice: ReportChoice, {enabled}: {enabled: boolean}) =>
  useQuery({...spendingQueryOptions(today, choice), enabled, refetchInterval: false});

const LATEST_TRANSACTIONS = 20;

type LatestChoice = {days: DayRange; accounts: string[] | undefined};

export function useLatestTransactions({days, accounts}: Partial<LatestChoice> = {}) {
  const query = useTransactionPages(
    [
      ...dashboardQueryKeys.recentTransactions,
      days?.from ?? null,
      days?.to ?? null,
      accounts ?? null,
    ],
    appendBankTransactionFilterParams(new URLSearchParams(), {
      date: days,
      bankAccountIds: accounts,
    }),
    {
      pageSize: LATEST_TRANSACTIONS,
      refetchInterval: HOME_REFRESH_INTERVAL_MS,
      staleTime: HOME_REFRESH_INTERVAL_MS,
    },
  );
  const page = query.data?.pages[0];
  const to = days?.to;
  return {
    data: page,
    answer: useMemo(() => page && {...page, to}, [page, to]),
    isPlaceholderData: query.isPlaceholderData,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    fetchStatus: query.fetchStatus,
    refetch: query.refetch,
  };
}

export function usePrefetchSpending(today: string) {
  const queryClient = useQueryClient();
  return (choice: ReportChoice) => {
    const readAhead = (accounts: string[] | undefined) => {
      const options = spendingQueryOptions(today, {accounts, period: choice.period});
      if (queryClient.getQueryState(options.queryKey)?.data === undefined)
        void queryClient.prefetchQuery({...options, meta: {background: true}});
    };
    readAhead(choice.accounts);
    if (choice.accounts) readAhead(undefined);
  };
}
