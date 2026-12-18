import {useQuery} from '@tanstack/react-query';
import {useLocation} from '@tanstack/react-router';
import type {BankTransactionReviewCounts} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {api} from '@/utils/api';

const AWAY_REFRESH_INTERVAL_MS = 5 * 60_000;

const isReviewPage = (pathname: string) =>
  pathname === '/' ||
  ['/insights', '/transactions'].some(
    (page) => pathname === page || pathname.startsWith(`${page}/`),
  );

export const useGetBankTransactionReviewCounts = () => {
  const onReviewPage = useLocation({select: (location) => isReviewPage(location.pathname)});
  const {data, isPending, isError, error, refetch} = useQuery<BankTransactionReviewCounts>({
    queryKey: dashboardQueryKeys.reviewCounts,
    queryFn: () => api.get<BankTransactionReviewCounts>('/bank-transactions/review-counts'),
    refetchInterval: onReviewPage ? HOME_REFRESH_INTERVAL_MS : AWAY_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });

  return {reviewCounts: data, isPending, isError, error, refetch};
};

export const useHasMissingBaseAmounts = () =>
  (useGetBankTransactionReviewCounts().reviewCounts?.missingBaseAmount ?? 0) > 0;
