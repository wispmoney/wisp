import {useMemo, useState} from 'react';

import {accountBankName} from '@/features/accounts/utils/account-labels';
import {savedDataStatus} from '@/utils/query-status';

import {bankAccountLabelKey, findAmbiguousBankAccountKeys} from '../utils/bank-account-label';
import {accountName} from '../utils/bank-account-name';
import {resolveBankAccountLabel} from '../utils/formatters';
import {useGetAllBankConnections} from './use-get-all-bank-connections';

export type ActiveBankAccount = {
  id: string;
  label: string;
  name: string;
  bankName: string;
  currency: string;
};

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

  const accountsById = useMemo(
    () =>
      new Map(
        bankConnections?.flatMap((connection) =>
          connection.bankAccounts.map((account) => [
            account.id,
            {
              id: account.id,
              label: resolveBankAccountLabel(account),
              name: accountName(account),
              bankName: accountBankName(account),
              currency: account.currency,
              isActive: account.isActive,
            },
          ]),
        ),
      ),
    [bankConnections],
  );
  const accounts = useMemo<ActiveBankAccount[]>(
    () =>
      [...accountsById.values()]
        .filter((account) => account.isActive)
        .map(({id, label, name, bankName, currency}) => ({id, label, name, bankName, currency})),
    [accountsById],
  );
  const ambiguousKeys = useMemo(() => findAmbiguousBankAccountKeys(accounts), [accounts]);
  const activeKeys = useMemo(() => new Set(accounts.map(bankAccountLabelKey)), [accounts]);

  const needsAccountName = (accountId: string) => {
    const account = accountsById.get(accountId);
    if (!account) return false;
    const key = bankAccountLabelKey(account);
    return account.isActive ? ambiguousKeys.has(key) : activeKeys.has(key);
  };

  const showsAccountFilter = isPending || isError || accounts.length > 1;

  return {
    accounts,
    needsAccountName,
    showsAccountFilter,
    isPending,
    isError,
    error,
    refetch: query.refetch,
  };
};
