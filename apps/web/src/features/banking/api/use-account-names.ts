import {useQuery} from '@tanstack/react-query';
import type {BankAccount} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {accountName, accountNames} from '../utils/bank-account-name';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

export function useAccountNames() {
  const {data: bankConnections} = useQuery({
    ...bankConnectionsQueryOptions,
    refetchOnMount: false,
  });
  return useMemo(
    () => accountNames((bankConnections ?? []).flatMap(({bankAccounts}) => bankAccounts)),
    [bankConnections],
  );
}

export function useAccountName() {
  const names = useAccountNames();
  return useCallback(
    (account: Pick<BankAccount, 'id'> & Parameters<typeof accountName>[0]) =>
      names.get(account.id) ?? accountName(account),
    [names],
  );
}
