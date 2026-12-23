import type {BankAccount} from '@wisp/contracts';
import {useCallback, useMemo} from 'react';

import {accountName, accountNames} from '../utils/bank-account-name';
import {useGetAllBankConnections} from './use-get-all-bank-connections';

export function useAccountNames() {
  const {bankConnections} = useGetAllBankConnections();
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
