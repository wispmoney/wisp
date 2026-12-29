import {hashKey, keepPreviousData, queryOptions, useQuery} from '@tanstack/react-query';
import type {BankTransactionDayTotals, BankTransactionTotals} from '@wisp/contracts';
import {useMemo} from 'react';

import {api} from '@/utils/api';

import {
  BANK_TRANSACTION_FILTER_KEYS,
  type BankTransactionFilterParams,
  type BankTransactionSearchParams,
  DEFAULT_BANK_TRANSACTION_SORT,
} from '../types/bank-transaction';
import {countActiveFilters} from '../utils/drill-filters';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {appendBankTransactionFilterParams} from './bank-transaction-filter-params';
import {bankQueryKeys} from './query-keys';
import {useTransactionPages} from './use-transaction-pages';

const LEDGER_PAGE_SIZE = 50;

export const listTotalsQueryOptions = (filters: BankTransactionFilterParams) =>
  queryOptions({
    queryKey: dashboardQueryKeys.listTotals(filters),
    queryFn: () =>
      api.get<BankTransactionTotals>(
        `/bank-transactions/totals?${appendBankTransactionFilterParams(new URLSearchParams(), filters)}`,
      ),
  });

type Span = {from: string; to: string};

const dayTotalsQueryOptions = (filters: BankTransactionFilterParams, span: Span | null) =>
  queryOptions({
    queryKey: dashboardQueryKeys.dayTotals(filters, span),
    queryFn: () =>
      api.get<BankTransactionDayTotals>(
        `/bank-transactions/day-totals?${appendBankTransactionFilterParams(new URLSearchParams(), {
          ...filters,
          date: span!,
        })}`,
      ),
  });

export function useBankTransactionLedger(searchParams: BankTransactionSearchParams) {
  // TanStack Query: compares query keys by value.
  const filters = Object.fromEntries(
    BANK_TRANSACTION_FILTER_KEYS.map((key) => [key, searchParams[key]]),
  ) as BankTransactionFilterParams;
  const sort = searchParams.sort ?? DEFAULT_BANK_TRANSACTION_SORT;
  const isFiltered = countActiveFilters(filters) > 0 || Boolean(filters.search?.trim());
  const listParams = appendBankTransactionFilterParams(new URLSearchParams(), filters);
  listParams.set('sort[by]', sort.by);
  listParams.set('sort[order]', sort.order);

  const pages = useTransactionPages(bankQueryKeys.transactions(filters, sort), listParams, {
    pageSize: LEDGER_PAGE_SIZE,
    keepPrevious: true,
  });

  const totals = useQuery({...listTotalsQueryOptions(filters), placeholderData: keepPreviousData});

  const transactions = useMemo(
    () => pages.data?.pages.flatMap((page) => page.transactions) ?? [],
    [pages.data],
  );

  const dates = transactions.flatMap(({date}) => (date ? [date] : [])).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const span = sort.by === 'date' && from && to ? {from, to} : null;
  const dayTotals = useQuery({
    ...dayTotalsQueryOptions(filters, span),
    placeholderData: (previous, previousQuery) =>
      pages.isPlaceholderData ||
      (previousQuery && hashKey([previousQuery.queryKey[2]]) === hashKey([filters]))
        ? previous
        : undefined,
    enabled: span !== null && !pages.isPlaceholderData,
  });
  const days = useMemo(
    () =>
      dayTotals.data && dayTotals.data.baseCurrency
        ? new Map(
            dayTotals.data.days.map((day) => [
              day.date,
              {...day, currency: dayTotals.data.baseCurrency!},
            ]),
          )
        : undefined,
    [dayTotals.data],
  );

  return {
    pages,
    transactions,
    total: pages.data?.pages[0]?.total ?? 0,
    totals: totals.data,
    totalsPlaceholder: totals.isPlaceholderData || totals.isPending,
    totalsRead: totals,
    dayTotals: days,
    isFiltered,
    filters,
    sort,
  };
}
