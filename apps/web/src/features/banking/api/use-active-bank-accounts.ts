import type {BankTransaction} from '@wisp/contracts';
import {useMemo} from 'react';

import {transactionAccountName} from '../utils/bank-account-name';
import {useAccountNames} from './use-account-names';
import {useHeldBankConnections} from './use-held-bank-connections';

export type ActiveBankAccount = {
  id: string;
  name: string;
  bankName: string | null;
  currency: string;
};

type NamedByAccount = Pick<BankTransaction, 'bankAccountId'> &
  Parameters<typeof transactionAccountName>[0];

export const useActiveBankAccounts = () => {
  const {bankConnections, failure, isPending} = useHeldBankConnections();

  const names = useAccountNames();
  const accounts = useMemo<ActiveBankAccount[]>(
    () =>
      (bankConnections ?? [])
        .flatMap(({bankAccounts}) => bankAccounts)
        .filter(({isActive}) => isActive)
        .map(({id, bankName, currency}) => ({id, name: names.get(id)!, bankName, currency})),
    [bankConnections, names],
  );

  const accountNameOf = (transaction: NamedByAccount) =>
    names.get(transaction.bankAccountId) ?? transactionAccountName(transaction);
  const rowAccount = (transaction: NamedByAccount) =>
    accounts.length < 2 ? null : accountNameOf(transaction);

  const showsAccountFilter = isPending || failure !== undefined || accounts.length > 1;

  return {
    accounts,
    accountNameOf,
    rowAccount,
    showsAccountFilter,
    isPending,
    failure,
  };
};
