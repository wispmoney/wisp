import {useMemo} from 'react';

import {accountNames} from '../utils/bank-account-name';
import {useGetAllBankConnections} from './use-get-all-bank-connections';

export function useAccountNames() {
  const {bankConnections} = useGetAllBankConnections();
  return useMemo(
    () => accountNames((bankConnections ?? []).flatMap(({bankAccounts}) => bankAccounts)),
    [bankConnections],
  );
}
