import {queryOptions, useQuery, useQueryClient} from '@tanstack/react-query';
import type {ReportingCurrency} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {api} from '@/utils/api';
import {NetworkError} from '@/utils/request-errors';

const MONEY_QUERY_ROOTS = [
  dashboardQueryKeys.root,
  bankQueryKeys.transactionsRoot,
  bankQueryKeys.transactionRoot,
  recurringQueryKeys.root,
  merchantQueryKeys.root,
  bankQueryKeys.connections,
  bankQueryKeys.categorizeRoot,
];

const RECALCULATING_POLL_INTERVAL_MS = 3_000;

export const reportingCurrencyQueryKey = bankQueryKeys.reportingCurrency;

export const reportingCurrencyQueryOptions = queryOptions({
  queryKey: reportingCurrencyQueryKey,
  queryFn: () => api.get<ReportingCurrency>('/reporting-currency'),
});

// apps/web/docs/frontend-conventions.md, "Query caches": a changed reporting currency drops every cached money figure.
export function resetMoneyFigures(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all(MONEY_QUERY_ROOTS.map((queryKey) => queryClient.resetQueries({queryKey})));
}

type CurrencyRead = Pick<
  ReturnType<typeof useReportingCurrency>,
  'isPending' | 'isFetched' | 'failureCount' | 'failureReason' | 'fetchStatus'
>;

const isSettled = ({isPending, isFetched, fetchStatus}: CurrencyRead) =>
  !isPending || isFetched || fetchStatus === 'paused';

export const reportingCurrencyKnown = (read: CurrencyRead) =>
  isSettled(read) || (read.failureCount > 0 && !(read.failureReason instanceof NetworkError));

export function useCurrencyAnswer() {
  const query = useReportingCurrency();
  const [wasKnown, setWasKnown] = useState(false);
  const isCurrencyKnown = wasKnown || reportingCurrencyKnown(query) || query.failureCount > 0;
  if (isCurrencyKnown && !wasKnown) setWasKnown(true);
  return {settings: query.data, isCurrencyKnown};
}

export function moneyFiguresReady(query: ReturnType<typeof useReportingCurrency>) {
  const {data} = query;
  return (
    reportingCurrencyKnown(query) &&
    !data?.recalculating &&
    !(data?.setupRequired && data.currency === null)
  );
}

type QueryClient = ReturnType<typeof useQueryClient>;
type Seen = Pick<ReportingCurrency, 'currency' | 'recalculating'>;

const lastSeen = new WeakMap<QueryClient, Seen>();

export function noteReportingCurrency(queryClient: QueryClient, settings: Seen) {
  const before = lastSeen.get(queryClient);
  lastSeen.set(queryClient, {currency: settings.currency, recalculating: settings.recalculating});
  return (
    before !== undefined &&
    (before.currency !== settings.currency || (before.recalculating && !settings.recalculating))
  );
}

export function useReportingCurrency() {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...reportingCurrencyQueryOptions,
    refetchInterval: ({state}) =>
      state.data?.recalculating ? RECALCULATING_POLL_INTERVAL_MS : false,
  });
  const currency = query.data?.currency;
  const recalculating = query.data?.recalculating;
  useEffect(() => {
    if (currency === undefined || recalculating === undefined) return;
    if (noteReportingCurrency(queryClient, {currency, recalculating}))
      void resetMoneyFigures(queryClient);
  }, [queryClient, currency, recalculating]);
  return query;
}

export const asksForCurrency = ({
  setupRequired,
  currency,
  currencyUnavailable,
}: ReportingCurrency) => setupRequired && (currency === null || currencyUnavailable);

export function useKnownCurrency() {
  const settings = useReportingCurrency();
  return isSettled(settings) ? settings.data : 'loading';
}

function figuresCurrencyAccepted(
  settings: ReportingCurrency | undefined,
  currency: string | null | undefined,
) {
  return !settings || (!settings.recalculating && currency === settings.currency);
}

export function useFiguresCurrencyAccepted() {
  const {data: settings} = useQuery({...reportingCurrencyQueryOptions, enabled: false});
  return (currency: string | null | undefined) => figuresCurrencyAccepted(settings, currency);
}

export function useSettledCurrencyAccepted() {
  const query = useQuery({...reportingCurrencyQueryOptions, enabled: false});
  const known = reportingCurrencyKnown(query);
  return (currency: string | null | undefined) =>
    known && figuresCurrencyAccepted(query.data, currency);
}

function responseCurrencies(data: unknown, depth = 0): Array<string | null> {
  if (depth > 2 || typeof data !== 'object' || data === null) return [];
  if (Array.isArray(data)) return data.flatMap((item) => responseCurrencies(item, depth + 1));
  const record = data as Record<string, unknown>;
  if ('baseCurrency' in record) return [record.baseCurrency as string | null];
  return Object.values(record).flatMap((value) => responseCurrencies(value, depth + 1));
}

// apps/web/docs/frontend-conventions.md, "Query caches": a money response naming another currency reads the settings
// again.
export function useWatchTotalsCurrency() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const cache = queryClient.getQueryCache();
    let landedDuringRead = false;
    const moneyAccepted = (settings: ReportingCurrency) =>
      cache
        .findAll()
        .filter(({queryKey: [key]}) => MONEY_QUERY_ROOTS.some((root) => root[0] === key))
        .every((query) =>
          responseCurrencies(query.state.data).every((currency) =>
            figuresCurrencyAccepted(settings, currency),
          ),
        );
    return cache.subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      const [key] = event.query.queryKey as readonly unknown[];
      const settings = queryClient.getQueryState<ReportingCurrency>(reportingCurrencyQueryKey);
      if (key === reportingCurrencyQueryKey[0]) {
        if (!landedDuringRead || !settings?.data) return;
        landedDuringRead = false;
        if (!moneyAccepted(settings.data))
          void queryClient.invalidateQueries({queryKey: reportingCurrencyQueryKey});
        return;
      }
      if (!MONEY_QUERY_ROOTS.some((root) => root[0] === key)) return;
      const currencies = responseCurrencies(event.query.state.data);
      if (currencies.length === 0 || !settings) return;
      if (settings.fetchStatus !== 'idle') {
        landedDuringRead = true;
        return;
      }
      const {data: cached} = settings;
      if (!cached) return;
      if (currencies.every((currency) => figuresCurrencyAccepted(cached, currency))) return;
      void queryClient.invalidateQueries({queryKey: reportingCurrencyQueryKey});
    });
  }, [queryClient]);
}
