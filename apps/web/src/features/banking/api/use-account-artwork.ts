import {useQuery} from '@tanstack/react-query';

import type {BankArtwork} from '../components/bank-logo';
import {useBankArtwork} from './use-bank-artwork';
import {bankConnectionsQueryOptions} from './use-get-all-bank-connections';

export type AccountArtworkLookup = (bankAccountId: string) => BankArtwork | undefined;

export function useAccountArtwork(bankAccountIds: readonly string[]): AccountArtworkLookup {
  const {data: connections = []} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const shown = new Map(
    connections.flatMap((connection) =>
      connection.bankAccounts
        .filter(({id}) => bankAccountIds.includes(id))
        .map(({id, bankName}) => [id, {bankName, connection}] as const),
    ),
  );
  const artwork = useBankArtwork([...shown.values()].map(({bankName}) => bankName));
  return (id) => {
    const account = shown.get(id);
    return account && artwork(account.bankName, account.connection);
  };
}
