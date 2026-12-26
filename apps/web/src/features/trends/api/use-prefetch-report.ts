import {type FetchQueryOptions, type QueryKey, useQueryClient} from '@tanstack/react-query';

import type {ReportChoice} from '@/features/banking/api/report-scope';
import {spendingQueryOptions} from '@/features/banking/api/use-spending-reading';

import type {TrendsSearch} from '../types/trends-search';
import {
  categoriesQuery,
  merchantsQuery,
  oneOffsQuery,
  recurringChangesQuery,
  tagsQuery,
} from './report-reads';

export function usePrefetchReport(today: string) {
  const queryClient = useQueryClient();
  const readAhead = <Data, Key extends QueryKey>(
    query: FetchQueryOptions<Data, Error, Data, Key>,
  ) => {
    if (queryClient.getQueryState(query.queryKey)?.data === undefined)
      void queryClient.prefetchQuery({...query, meta: {background: true}});
  };
  const grouping = (choice: ReportChoice, by: TrendsSearch['by']) => {
    if (by === 'merchant') readAhead(merchantsQuery(today, choice));
    if (by === 'tag') readAhead(tagsQuery(today, choice));
  };
  const report = (choice: ReportChoice, by: TrendsSearch['by']) => {
    readAhead(spendingQueryOptions(today, choice));
    if (choice.accounts) readAhead(spendingQueryOptions(today, {...choice, accounts: undefined}));
    readAhead(categoriesQuery(today, choice));
    readAhead(oneOffsQuery(today, choice));
    if (choice.period?.interval === 'month') readAhead(recurringChangesQuery(today, choice));
    grouping(choice, by);
  };
  return {grouping, report};
}
