import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';

import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

export const useGetMonthTransactions = (from: string, to: string) =>
  useTransactionPages(
    dashboardQueryKeys.monthTransactions(from, to),
    {'filter[date][from]': from, 'filter[date][to]': to},
    // Fresh like the rest of Home while the month stays open, so late categorization and logos show up.
    {refetchInterval: HOME_REFRESH_INTERVAL_MS, staleTime: HOME_REFRESH_INTERVAL_MS},
  );
