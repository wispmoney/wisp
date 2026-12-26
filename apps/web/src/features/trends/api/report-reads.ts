import {type UseQueryResult, queryOptions, useQuery} from '@tanstack/react-query';
import {
  MERCHANT_RANKING_MAX_LIMIT,
  type RecurringChanges,
  type ScopedMerchantRanking,
  type ScopedOneOffPurchases,
  type ScopedPeriodSpending,
  type ScopedTagSpending,
} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {FRESHNESS} from '@/features/banking/api/refresh-interval';
import {type ReportChoice, scopedRead} from '@/features/banking/api/report-scope';
import {api} from '@/utils/api';

import {useFiguresAccepted} from './use-figures-accepted';

export const categoriesQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.scopedPeriodSpending(asOf, choice),
    queryFn: () =>
      api.get<ScopedPeriodSpending>(scopedRead('/bank-transactions/period-spending', asOf, choice)),
    ...FRESHNESS,
  });

export const merchantsQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: merchantQueryKeys.ranking(asOf, choice),
    queryFn: () =>
      api.get<ScopedMerchantRanking>(
        scopedRead('/merchants/ranking', asOf, choice, {limit: String(MERCHANT_RANKING_MAX_LIMIT)}),
      ),
    ...FRESHNESS,
  });

export const tagsQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.tagSpending(asOf, choice),
    queryFn: () => api.get<ScopedTagSpending>(scopedRead('/tags/spending', asOf, choice)),
    ...FRESHNESS,
  });

export const oneOffsQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.oneOffPurchases(asOf, choice),
    queryFn: () =>
      api.get<ScopedOneOffPurchases>(
        scopedRead('/bank-transactions/one-off-purchases', asOf, choice),
      ),
    ...FRESHNESS,
  });

export const recurringChangesQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: recurringQueryKeys.changes(asOf, choice),
    queryFn: () => api.get<RecurringChanges>(scopedRead('/recurring-series/changes', asOf, choice)),
    ...FRESHNESS,
  });

function useAcceptedAnswer<Answer extends {baseCurrency: string | null}>(
  query: UseQueryResult<Answer>,
  hasData: (answer: Answer) => boolean,
) {
  const accepted = useFiguresAccepted();
  const {data} = query;
  const isAccepted = data && accepted({hasData: hasData(data), currency: data.baseCurrency});
  return {read: query, data: isAccepted ? data : undefined};
}

export const useCategories = (asOf: string, choice: ReportChoice, enabled: boolean) =>
  useAcceptedAnswer(
    useQuery({...categoriesQuery(asOf, choice), enabled}),
    ({firstDate}) => firstDate !== null,
  );

export const useMerchants = (asOf: string, choice: ReportChoice, enabled: boolean) =>
  useAcceptedAnswer(
    useQuery({...merchantsQuery(asOf, choice), enabled}),
    ({merchants}) => merchants.length > 0,
  );

export const useTagTotals = (asOf: string, choice: ReportChoice, enabled: boolean) =>
  useAcceptedAnswer(useQuery({...tagsQuery(asOf, choice), enabled}), ({tags}) => tags.length > 0);

export const useOneOffs = (asOf: string, choice: ReportChoice) =>
  useAcceptedAnswer(useQuery(oneOffsQuery(asOf, choice)), ({purchases}) => purchases.length > 0);

export function useRecurringChanges(asOf: string, choice: ReportChoice) {
  const read = useQuery({
    ...recurringChangesQuery(asOf, choice),
    enabled: choice.period?.interval === 'month',
  });
  return {read, data: read.data};
}
