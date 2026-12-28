import {useQuery} from '@tanstack/react-query';
import {useLocation} from '@tanstack/react-router';
import type {BankTransactionReviewCounts} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {api} from '@/utils/api';

import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

const AWAY_REFRESH_INTERVAL_MS = 5 * 60_000;

const isReviewPage = (pathname: string) =>
  pathname === '/' ||
  ['/trends', '/transactions'].some((page) => pathname === page || pathname.startsWith(`${page}/`));

export const useGetBankTransactionReviewCounts = () => {
  const onReviewPage = useLocation({select: (location) => isReviewPage(location.pathname)});
  const {
    data,
    isPlaceholderData,
    isPending,
    isError,
    error,
    failureCount,
    fetchStatus,
    refetch,
  } = useQuery<BankTransactionReviewCounts>({
    queryKey: dashboardQueryKeys.reviewCounts,
    queryFn: () => api.get<BankTransactionReviewCounts>('/bank-transactions/review-counts'),
    refetchInterval: onReviewPage ? HOME_REFRESH_INTERVAL_MS : AWAY_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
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

export const useHasMissingBaseAmounts = () =>
  (useGetBankTransactionReviewCounts().reviewCounts?.missingBaseAmount ?? 0) > 0;
