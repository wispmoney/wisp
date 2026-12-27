import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  type UseQueryResult,
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type BalanceTrendInterval,
  type BankTransactionCategoryFilterValue,
  type CashFlowInterval,
  type DateRange,
  MERCHANT_RANKING_MAX_LIMIT,
  type MerchantGroupsQuery,
  type ScopedBankBalanceTrend,
  type ScopedBankTransactionBreakdown,
  type ScopedBankTransactionSummary,
  type ScopedMerchantGroupsResponse,
  type ScopedMerchantRanking,
  type ScopedPeriodSpending,
  type ScopedTagSpending,
} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {FRESHNESS} from '@/features/banking/api/refresh-interval';
import {type ReportChoice, readScoped, scopedPath} from '@/features/banking/api/report-scope';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {api} from '@/utils/api';

import type {CategoryPeriod} from '../utils/category-periods';
import {knownBalances} from '../utils/known-balances';
import {useFiguresAccepted} from './use-figures-accepted';

export const categoriesQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.scopedPeriodSpending(asOf, choice),
    queryFn: ({client}) =>
      readScoped<ScopedPeriodSpending>(client, '/bank-transactions/period-spending', asOf, choice),
    ...FRESHNESS,
  });

export const merchantsQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: merchantQueryKeys.ranking(asOf, choice),
    queryFn: ({client}) =>
      readScoped<ScopedMerchantRanking>(client, '/merchants/ranking', asOf, choice, {
        limit: String(MERCHANT_RANKING_MAX_LIMIT),
      }),
    ...FRESHNESS,
  });

export const tagsQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.tagSpending(asOf, choice),
    queryFn: ({client}) => readScoped<ScopedTagSpending>(client, '/tags/spending', asOf, choice),
    ...FRESHNESS,
  });

const balanceQuery = (asOf: string, choice: ReportChoice, interval: BalanceTrendInterval) =>
  queryOptions({
    queryKey: dashboardQueryKeys.scopedBalanceTrend(interval, asOf, choice),
    queryFn: ({client}) =>
      readScoped<ScopedBankBalanceTrend>(client, '/bank-transactions/balance-trend', asOf, choice, {
        interval,
      }),
    ...FRESHNESS,
  });

export const summaryQuery = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.scopedSummary(asOf, choice),
    queryFn: ({client}) =>
      readScoped<ScopedBankTransactionSummary>(client, '/bank-transactions/summary', asOf, choice),
    ...FRESHNESS,
  });

const sourcesQuery = (asOf: string, choice: ReportChoice, interval: CashFlowInterval) =>
  queryOptions({
    queryKey: dashboardQueryKeys.scopedSources(interval, asOf, choice),
    queryFn: ({client}) =>
      readScoped<ScopedBankTransactionBreakdown>(
        client,
        '/bank-transactions/breakdown',
        asOf,
        choice,
        {interval, by: 'source'},
      ),
    ...FRESHNESS,
  });

function useAcceptedAnswer<
  Answer extends {baseCurrency: string | null},
  Query extends Pick<UseQueryResult<Answer>, 'data'>,
>(query: Query & {data: Answer | undefined}, hasData: (answer: Answer) => boolean) {
  const accepted = useFiguresAccepted();
  const {data} = query;
  const isAccepted = data && accepted({hasData: hasData(data), currency: data.baseCurrency});
  return {read: query, data: isAccepted ? data : undefined};
}

export const useCategories = (asOf: string, choice: ReportChoice) =>
  useAcceptedAnswer(useQuery(categoriesQuery(asOf, choice)), ({firstDate}) => firstDate !== null);

export const useMerchants = (asOf: string, choice: ReportChoice, enabled: boolean) =>
  useAcceptedAnswer(
    useQuery({...merchantsQuery(asOf, choice), enabled}),
    ({merchants}) => merchants.length > 0,
  );

export const useTagTotals = (asOf: string, choice: ReportChoice, enabled: boolean) =>
  useAcceptedAnswer(useQuery({...tagsQuery(asOf, choice), enabled}), ({tags}) => tags.length > 0);

export const useBalance = (asOf: string, choice: ReportChoice, interval: BalanceTrendInterval) =>
  useAcceptedAnswer(
    useQuery({...balanceQuery(asOf, choice, interval), select: knownBalances}),
    ({days}) => days.length > 0,
  );

const categoryHistoryQuery = (
  asOf: string,
  accounts: string[] | undefined,
  period: CategoryPeriod,
) => {
  const {start, end} = period;
  const choice: ReportChoice = {accounts, period: period.opened?.query};
  const range = {from: start, to: end < asOf ? end : asOf};
  return queryOptions({
    queryKey: dashboardQueryKeys.categoryHistory(asOf, choice, range),
    queryFn: ({client}) =>
      readScoped<ScopedBankTransactionBreakdown>(
        client,
        '/bank-transactions/breakdown',
        asOf,
        choice,
        {interval: 'month', by: 'category', ...(!choice.period && range)},
      ),
    ...FRESHNESS,
  });
};

export const useCategoryHistory = (
  asOf: string,
  accounts: string[] | undefined,
  period: CategoryPeriod,
) =>
  useAcceptedAnswer(useQuery(categoryHistoryQuery(asOf, accounts, period)), ({periods}) =>
    periods.some(({total}) => total !== null),
  );

export const TOP_MERCHANTS = 6;

export type CategoryMerchantsRead = {
  period: string;
  asOf: string;
  accounts: string[] | undefined;
  category: BankTransactionCategoryFilterValue;
  range: DateRange | undefined;
};

const readCategoryMerchants = (
  {limit, offset = 0}: {limit: number; offset?: number},
  {asOf, accounts, category, range}: Omit<CategoryMerchantsRead, 'period'>,
) =>
  api.get<ScopedMerchantGroupsResponse>(
    scopedPath('/merchants', asOf, {accounts, period: undefined}, {
      ...range,
      category,
      limit: String(limit),
      offset: String(offset),
    } satisfies Record<keyof Pick<MerchantGroupsQuery, 'category' | 'limit' | 'offset'>, string>),
  );

const readBefore = <Data>(client: QueryClient, inPeriod: QueryKey) =>
  client
    .getQueriesData<Data>({queryKey: inPeriod})
    .map(([, data]) => data)
    .filter((data) => data !== undefined)
    .pop();

const categoryMerchantsQuery = (
  client: QueryClient,
  {period, asOf, accounts, category, range}: CategoryMerchantsRead,
) =>
  queryOptions({
    queryKey: merchantQueryKeys.inCategory(range, 'top', period, category, asOf, accounts),
    queryFn: () => readCategoryMerchants({limit: TOP_MERCHANTS}, {asOf, accounts, category, range}),
    enabled: range !== undefined,
    initialData: () =>
      range &&
      readBefore<ScopedMerchantGroupsResponse>(
        client,
        merchantQueryKeys.inPeriod('top', period, category, asOf, accounts),
      ),
    initialDataUpdatedAt: 0,
    ...FRESHNESS,
  });

export const useCategoryMerchants = (read: CategoryMerchantsRead) =>
  useAcceptedAnswer(
    useQuery(categoryMerchantsQuery(useQueryClient(), read)),
    ({merchants}) => merchants.length > 0,
  );

const allCategoryMerchantsQuery = (
  client: QueryClient,
  {period, asOf, accounts, category, range}: CategoryMerchantsRead,
) =>
  infiniteQueryOptions({
    queryKey: merchantQueryKeys.inCategory(range, 'all', period, category, asOf, accounts),
    queryFn: ({pageParam}) =>
      readCategoryMerchants(
        {limit: ROWS_AT_ONCE, offset: pageParam},
        {asOf, accounts, category, range},
      ),
    initialPageParam: 0,
    getNextPageParam: ({totalWithSpending}, pages) => {
      const next = pages.length * ROWS_AT_ONCE;
      return next < totalWithSpending ? next : undefined;
    },
    initialData: () =>
      range &&
      readBefore<InfiniteData<ScopedMerchantGroupsResponse, number>>(
        client,
        merchantQueryKeys.inPeriod('all', period, category, asOf, accounts),
      ),
    initialDataUpdatedAt: 0,
    select: ({pages}) => ({
      baseCurrency: pages[0].baseCurrency,
      merchants: [
        ...new Map(pages.flatMap(({merchants}) => merchants).map((one) => [one.id, one])).values(),
      ],
    }),
    ...FRESHNESS,
  });

export const useAllCategoryMerchants = (read: CategoryMerchantsRead, enabled: boolean) =>
  useAcceptedAnswer(
    useInfiniteQuery({...allCategoryMerchantsQuery(useQueryClient(), read), enabled}),
    ({merchants}) => merchants.length > 0,
  );

export const useSources = (asOf: string, choice: ReportChoice, interval: CashFlowInterval) =>
  useAcceptedAnswer(useQuery(sourcesQuery(asOf, choice, interval)), ({periods}) =>
    periods.some(({total}) => total !== null),
  );

export const useBalanceOn = (asOf: string, {accounts}: ReportChoice, day: string | undefined) =>
  useAcceptedAnswer(
    useQuery({
      ...balanceQuery(
        asOf,
        {accounts, period: {interval: 'custom', period: day ?? asOf, to: day ?? asOf}},
        'day',
      ),
      select: knownBalances,
      enabled: day !== undefined,
    }),
    () => true,
  );
