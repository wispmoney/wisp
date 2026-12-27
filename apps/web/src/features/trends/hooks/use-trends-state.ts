import type {BankConnection} from '@wisp/contracts';

import {useStartData} from '@/features/add-data/use-start-data';
import {awaitingFirstFetch, isOnFirstFetch} from '@/features/banking/utils/first-fetch';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useIsOnline} from '@/hooks/use-connection';
import {useLocalDate} from '@/hooks/use-local-date';

import {useHistoryMonths} from '../api/use-history-months';

export type TrendsState =
  | {is: 'empty'}
  | {is: 'asking'}
  | {is: 'recalculating'; currency: string | null}
  | {is: 'fetching'; connections: BankConnection[]};

export function useTrendsState(): TrendsState | undefined {
  const {data: settings} = useReportingCurrency();
  const {isEmpty, connections} = useStartData();
  const {history, isError} = useHistoryMonths(useLocalDate());
  const isOnline = useIsOnline();
  if (isEmpty) return {is: 'empty'};
  if (settings?.setupRequired && settings.currency === null) return {is: 'asking'};
  if (!isOnline) return undefined;
  if (settings?.recalculating) return {is: 'recalculating', currency: settings.currency};
  const hasTransactions = isError || (history ? history.months.length > 0 : undefined);
  const fetching = connections?.filter(isOnFirstFetch) ?? [];
  return awaitingFirstFetch(fetching, hasTransactions)
    ? {is: 'fetching', connections: fetching}
    : undefined;
}
