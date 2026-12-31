import {useQuery} from '@tanstack/react-query';
import {type BankAccount, realAccountNames} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {areAmountsHidden} from '@/utils/hidden-amounts';

import {accountName, accountNames} from '../utils/bank-account-name';
import type {ListNames} from '../utils/scope-notes';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

export function useRealAccountNames() {
  const {data: bankConnections} = useQuery({
    ...bankConnectionsQueryOptions,
    refetchOnMount: false,
  });
  return useMemo(
    () => realAccountNames((bankConnections ?? []).flatMap(({bankAccounts}) => bankAccounts)),
    [bankConnections],
  );
}

export function useAccountNames() {
  const names = useRealAccountNames();
  const areHidden = areAmountsHidden();
  return useMemo(() => accountNames(names, areHidden), [names, areHidden]);
}

export function useAccountName() {
  const names = useAccountNames();
  return useCallback(
    (account: Pick<BankAccount, 'id'> & Parameters<typeof accountName>[0]) =>
      names.get(account.id) ?? accountName(account),
    [names],
  );
}

export function useListNames(known: (id: string) => string): ListNames {
  const {data, fetchStatus} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const areHidden = areAmountsHidden();
  const names = useMemo(() => {
    const accounts = (data ?? []).flatMap(({bankAccounts}) => bankAccounts);
    return accountNames(realAccountNames(accounts), areHidden);
  }, [data, areHidden]);
  return (id) => names.get(id) ?? (fetchStatus === 'fetching' ? undefined : known(id));
}
