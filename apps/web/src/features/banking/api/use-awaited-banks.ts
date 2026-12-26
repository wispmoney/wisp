import {useQuery} from '@tanstack/react-query';
import {type DataCoverage, type ReportScope, UNKNOWN_BANK} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {awaitedBanks} from '../utils/awaited-banks';
import type {MonthItem} from '../utils/recurring-month';
import {dataCoverageQueryOptions} from './data-coverage';
import {useAccountNames} from './use-account-names';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

const NO_ACCOUNTS: DataCoverage['accounts'] = [];

export function useAwaitedBanks({
  today,
  coverage,
  scope,
}: {
  today: string;
  coverage: DataCoverage | undefined;
  scope: ReportScope | undefined;
}) {
  const names = useAccountNames();
  const {data: connections} = useQuery({...bankConnectionsQueryOptions, refetchOnMount: false});
  const banks = useMemo(
    () =>
      new Map(
        (connections ?? [])
          .flatMap(({bankAccounts}) => bankAccounts)
          .map(({id, bankName}) => [id, bankName?.trim()]),
      ),
    [connections],
  );
  const covered = coverage?.accounts ?? NO_ACCOUNTS;
  return useCallback(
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
}

export function useIsAwaitedLoading(today: string) {
  const {isLoading: isCoverageLoading} = useQuery(dataCoverageQueryOptions(today));
  const {isLoading: areNamesLoading} = useQuery({
    ...bankConnectionsQueryOptions,
    refetchOnMount: false,
  });
  return isCoverageLoading || areNamesLoading;
}
