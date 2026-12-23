import type {BankTransaction} from '@wisp/contracts';
import {useMemo, useState} from 'react';

import {savedDataStatus} from '@/utils/query-status';

import {transactionAccountName} from '../utils/bank-account-name';
import {useAccountNames} from './use-account-names';
import {useGetAllBankConnections} from './use-get-all-bank-connections';

export type ActiveBankAccount = {
  id: string;
  name: string;
  bankName: string | null;
  currency: string;
};

type NamedByAccount = Pick<BankTransaction, 'bankAccountId'> &
  Parameters<typeof transactionAccountName>[0];

export const useActiveBankAccounts = () => {
  const {bankConnections, ...query} = useGetAllBankConnections();
  const status = savedDataStatus({...query, data: bankConnections});
  // TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
  const [held, setHeld] = useState<{error: Error | null} | null>(null);
  const error = query.error ?? held?.error ?? null;
  if (bankConnections && held) setHeld(null);
  if (!bankConnections && status.isError && held?.error !== error) setHeld({error});
  const isError = status.isError || (!bankConnections && held !== null);
  const isPending = status.isPending && !isError;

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

  const showsAccountFilter = isPending || isError || accounts.length > 1;

  return {
    accounts,
    accountNameOf,
    rowAccount,
    showsAccountFilter,
    isPending,
    isError,
    error,
    refetch: query.refetch,
  };
};
