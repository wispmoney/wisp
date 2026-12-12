import {type FetchQueryOptions, type QueryKey, useQueryClient} from '@tanstack/react-query';

import type {InsightsSearch} from '../types/insights-search';
import type {SpendingPeriod} from '../utils/spending-period';
import {merchantSpendingQuery} from './use-merchant-spending';
import {oneOffPurchasesQuery} from './use-one-off-purchases';
import {periodSpendingQuery} from './use-period-spending';
import {recurringChangesQuery} from './use-recurring-changes';
import {tagSpendingQuery} from './use-tag-spending';

/** Starts reading what the owner is about to open, so it is often there by the click and nothing has to load in between. */
export function usePrefetchSpending(today: string) {
  const queryClient = useQueryClient();
  const readAhead = <Data, Key extends QueryKey>(
    query: FetchQueryOptions<Data, Error, Data, Key>,
  ) => {
    // What was opened before shows at once and refreshes itself.
    if (queryClient.getQueryState(query.queryKey)?.data === undefined)
      void queryClient.prefetchQuery({...query, meta: {background: true}});
  };
  const grouping = ({interval, start}: SpendingPeriod, by: InsightsSearch['by']) => {
    if (by === 'merchant') readAhead(merchantSpendingQuery(interval, start, today));
    if (by === 'tag') readAhead(tagSpendingQuery(interval, start, today));
  };
  const period = (next: SpendingPeriod, by: InsightsSearch['by']) => {
    const {interval, start, at} = next;
    readAhead(periodSpendingQuery(interval, start, today));
    readAhead(oneOffPurchasesQuery(interval, start, today));
    if (interval === 'month') readAhead(recurringChangesQuery(at, today));
    grouping(next, by);
  };
  return {grouping, period};
}
