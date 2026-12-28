import {useQuery} from '@tanstack/react-query';
import type {BankAccount} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {areAmountsHidden} from '@/utils/hidden-amounts';

import {accountName, accountNames, realAccountNames} from '../utils/bank-account-name';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

export function useAccountNames() {
  const {data: bankConnections} = useQuery({
    ...bankConnectionsQueryOptions,
    refetchOnMount: false,
  });
  const areHidden = areAmountsHidden();
  const names = useMemo(
    () => realAccountNames((bankConnections ?? []).flatMap(({bankAccounts}) => bankAccounts)),
    [bankConnections],
  );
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
