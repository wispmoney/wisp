import {useQuery} from '@tanstack/react-query';
import {
  type BankAccount,
  type BankConnection,
  type BankImportSummary,
  realAccountNames,
} from '@wisp/contracts';
import {useMemo} from 'react';

import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {accountNames} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {withoutAccountNumbers} from '@/utils/account-numbers';
import {areAmountsHidden} from '@/utils/hidden-amounts';

export type KnownAccount = {
  name: string;
  synced: boolean;
  account: BankAccount;
  connection: Pick<BankConnection, 'aspspName' | 'aspspCountry'>;
};

export function knownAccounts(connections: BankConnection[] | undefined, areHidden: boolean) {
  const names = accountNames(
    realAccountNames((connections ?? []).flatMap(({bankAccounts}) => bankAccounts)),
    areHidden,
  );
  const accounts = new Map<string, KnownAccount>();
  for (const connection of connections ?? []) {
    for (const account of connection.bankAccounts)
      accounts.set(account.id, {
        name: names.get(account.id)!,
        synced: !isFileConnection(connection),
        account,
        connection,
      });
  }
  return accounts;
}

export function useKnownAccounts() {
  const {data: connections, isFetching} = useQuery(bankConnectionsQueryOptions);
  const areHidden = areAmountsHidden();
  const known = useMemo(() => knownAccounts(connections, areHidden), [connections, areHidden]);
  return {known, isFetching};
}

export function importAccountName(
  account: Pick<BankImportSummary['accounts'][number], 'id' | 'name' | 'currency'>,
  known: Map<string, KnownAccount>,
) {
  return (
    known.get(account.id)?.name ??
    withoutAccountNumbers(account.name ?? `${account.currency} account`)
  );
}
