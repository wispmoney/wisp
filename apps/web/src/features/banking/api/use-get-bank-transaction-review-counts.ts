import {queryOptions, useQuery} from '@tanstack/react-query';
import {useLocation} from '@tanstack/react-router';
import type {BankTransactionReviewCounts} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {api} from '@/utils/api';

import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

const AWAY_REFRESH_INTERVAL_MS = 5 * 60_000;

const reviewCountsQueryOptions = queryOptions({
  queryKey: dashboardQueryKeys.reviewCounts,
  queryFn: () => api.get<BankTransactionReviewCounts>('/bank-transactions/review-counts'),
  staleTime: HOME_REFRESH_INTERVAL_MS,
  refetchOnReconnect: 'always',
});

const isReviewPage = (pathname: string) =>
  pathname === '/' ||
  ['/trends', '/transactions'].some((page) => pathname === page || pathname.startsWith(`${page}/`));

export const useGetBankTransactionReviewCounts = () => {
  const onReviewPage = useLocation({select: (location) => isReviewPage(location.pathname)});
  const {data, isPlaceholderData, isPending, isError, error, failureCount, fetchStatus, refetch} =
    useQuery({
      ...reviewCountsQueryOptions,
      refetchInterval: onReviewPage ? HOME_REFRESH_INTERVAL_MS : AWAY_REFRESH_INTERVAL_MS,
    });

  return {
    reviewCounts: data,
    isPlaceholderData,
    isPending,
    isError,
    error,
    failureCount,
    fetchStatus,
    refetch,
  };
};
