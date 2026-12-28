import type {BankTransaction} from '@wisp/contracts';
import {useMemo} from 'react';

import {useKnownSize} from '@/hooks/use-known-size';

import {transactionAccountName} from '../utils/bank-account-name';
import {useAccountNames, useRealAccountNames} from './use-account-names';
import {useHeldBankConnections} from './use-held-bank-connections';

export type ActiveBankAccount = {
  id: string;
  name: string;
  realName: string;
  bankName: string | null;
  currency: string;
};

type NamedByAccount = Pick<BankTransaction, 'bankAccountId'> &
  Parameters<typeof transactionAccountName>[0];

const countAccounts = (rows: NamedByAccount[]) =>
  new Set(rows.map(({bankAccountId}) => bankAccountId)).size;

export const useActiveBankAccounts = () => {
  const {bankConnections, failure, isPending} = useHeldBankConnections();

  const names = useAccountNames();
  const realNames = useRealAccountNames();
  const accounts = useMemo<ActiveBankAccount[]>(
    () =>
      (bankConnections ?? [])
        .flatMap(({bankAccounts}) => bankAccounts)
        .filter(({isActive}) => isActive)
        .map(({id, bankName, currency}) => ({
          id,
          name: names.get(id)!,
          realName: realNames.get(id)!,
          bankName,
          currency,
        })),
    [bankConnections, names, realNames],
  );

  const accountNameOf = (transaction: NamedByAccount) =>
    names.get(transaction.bankAccountId) ?? transactionAccountName(transaction);
  const count = useKnownSize('active-accounts', bankConnections && accounts.length);
  const isCountLost = failure !== undefined && count === undefined;
  const countWith = (rows: NamedByAccount[]) =>
    bankConnections ? accounts.length : Math.max(count ?? 0, countAccounts(rows));
  const areAccountsNamed = (rows: NamedByAccount[]) => countWith(rows) > 1 || isCountLost;
  const rowAccount = (transaction: NamedByAccount, rows: NamedByAccount[] = []) =>
    areAccountsNamed(rows) ? accountNameOf(transaction) : null;
  const awaitsAccounts = (rows: NamedByAccount[]) =>
    isPending && count === undefined && countWith(rows) < 2;

  const showsAccounts = areAccountsNamed([]) || awaitsAccounts([]);
  const showsAccountFilter = isPending || failure !== undefined || accounts.length > 1;

  return {
    accounts,
    accountNameOf,
    rowAccount,
    awaitsAccounts,
    showsAccounts,
    showsAccountFilter,
    isPending,
    failure,
  };
};
