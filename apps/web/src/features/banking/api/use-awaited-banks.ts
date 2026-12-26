import {useQuery} from '@tanstack/react-query';
import {type DataCoverage, type ReportScope, UNKNOWN_BANK} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {awaitableBanks, awaitedBanks} from '../utils/awaited-banks';
import type {MonthItem} from '../utils/recurring-month';
import {useAccountNames} from './use-account-names';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

const NO_ACCOUNTS: DataCoverage['accounts'] = [];

function useBankOf() {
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
  return useCallback(
    (id: string) => {
      const bank = banks.get(id);
      return bank && bank !== UNKNOWN_BANK ? bank : names.get(id);
    },
    [banks, names],
  );
}

export function useAwaitedBanks({
  today,
  coverage,
  scope,
}: {
  today: string;
  coverage: DataCoverage | undefined;
  scope: ReportScope | undefined;
}) {
  const bankOf = useBankOf();
  const covered = coverage?.accounts ?? NO_ACCOUNTS;
  return useCallback(
    (item: MonthItem) =>
      awaitedBanks(item, {
        today,
        covered,
        heldBackBy: scope?.heldBackBy ?? [],
        bankOf,
      }),
    [today, covered, scope, bankOf],
  );
}

export function useAwaitableBanks(scope: ReportScope | undefined) {
  const bankOf = useBankOf();
  const {isPending} = useQuery({...bankConnectionsQueryOptions, refetchOnMount: false});
  return useCallback(
    ({series}: Pick<MonthItem, 'series'>) =>
      isPending ? undefined : awaitableBanks(series, scope?.heldBackBy ?? [], bankOf),
    [scope, bankOf, isPending],
  );
}
