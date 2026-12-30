import {type UseQueryResult, useQuery} from '@tanstack/react-query';
import {type DataCoverage, type ReportScope, UNKNOWN_BANK} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {awaitedBanks} from '../utils/awaited-banks';
import type {MonthItem} from '../utils/recurring-month';
import {useAccountNames} from './use-account-names';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

const NO_ACCOUNTS: DataCoverage['accounts'] = [];

export function useAwaitedBanks({
  today,
  coverage,
  scope,
}: {
  today: string;
  coverage: Pick<UseQueryResult<DataCoverage>, 'data' | 'isLoading' | 'isFetched' | 'isFetching'>;
  scope: ReportScope | undefined;
}) {
  const names = useAccountNames();
  const connections = useQuery({...bankConnectionsQueryOptions, refetchOnMount: false});
  const banks = useMemo(
    () =>
      new Map(
        (connections.data ?? [])
          .flatMap(({bankAccounts}) => bankAccounts)
          .map(({id, bankName}) => [id, bankName?.trim()]),
      ),
    [connections.data],
  );
  const covered = coverage.data?.accounts ?? NO_ACCOUNTS;
  const of = useCallback(
    (item: MonthItem) =>
      awaitedBanks(item, {
        today,
        covered,
        heldBackBy: scope?.heldBackBy ?? [],
        bankOf: (id) => {
          const bank = banks.get(id);
          return bank && bank !== UNKNOWN_BANK ? bank : names.get(id);
        },
      }),
    [today, covered, scope, banks, names],
  );
  const isLoading = [coverage, connections].some((read) => read.isLoading && !read.isFetched);
  const isReading = coverage.isFetching || connections.isFetching;
  return useMemo(() => ({of, isLoading, isReading}), [of, isLoading, isReading]);
}
