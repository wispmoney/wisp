import {type QueryClient, queryOptions, useQuery} from '@tanstack/react-query';
import type {BankAccount, BankConnection} from '@wisp/contracts';

import {isSyncInProgress} from '@/features/banking/utils/bank-sync-status';
import {api} from '@/utils/api';
import {loadedThisPage} from '@/utils/saved-data';

import {invalidateBankDerivedData} from './invalidate-bank-derived-data';
import {bankQueryKeys} from './query-keys';

const AUTOMATIC_SYNC_POLL_INTERVAL_MS = 5_000;

export function hasSyncAdvanced(
  previous: BankConnection[] | undefined,
  connections: BankConnection[] | undefined,
) {
  return !!connections?.some((connection) => {
    const before = previous?.find(({id}) => id === connection.id);
    if (!before) return false;
    return (
      (isSyncInProgress(before) && before.syncStatus !== connection.syncStatus) ||
      (connection.lastSyncedAt !== null &&
        (before.lastSyncedAt === null ||
          Date.parse(connection.lastSyncedAt) > Date.parse(before.lastSyncedAt)))
    );
  });
}

function onThisClock(account: BankAccount): BankAccount {
  const {joinUndo} = account;
  if (joinUndo?.undoableForMs === undefined) return account;
  const {undoableForMs, ...undo} = joinUndo;
  const undoableUntil = new Date(Date.now() + undoableForMs).toISOString();
  return {...account, joinUndo: {...undo, undoableUntil}};
}

export async function readBankConnections() {
  const connections = await api.get<BankConnection[]>('/bank-connections');
  return connections.map((connection) => ({
    ...connection,
    bankAccounts: connection.bankAccounts.map(onThisClock),
  }));
}

export const bankConnectionsQueryOptions = queryOptions({
  queryKey: bankQueryKeys.connections,
  queryFn: async ({client}) => {
    const connections = await readBankConnections();
    const previous = client.getQueryData<BankConnection[]>(bankQueryKeys.connections);
    if (hasSyncAdvanced(previous, connections)) await invalidateBankDerivedData(client);
    return connections;
  },
  retry: false,
});

function updateStoredAccounts(client: QueryClient, update: (account: BankAccount) => BankAccount) {
  client.setQueryData(
    bankConnectionsQueryOptions.queryKey,
    (connections) =>
      connections?.map((connection) => ({
        ...connection,
        bankAccounts: connection.bankAccounts.map(update),
      })),
    {updatedAt: client.getQueryState(bankConnectionsQueryOptions.queryKey)?.dataUpdatedAt},
  );
}

export function storeBankAccount(client: QueryClient, answer: BankAccount) {
  const account = onThisClock(answer);
  updateStoredAccounts(client, (existing) => (existing.id === account.id ? account : existing));
}

export const dropJoinUndo = (client: QueryClient, undoId: string) =>
  updateStoredAccounts(client, (account) =>
    account.joinUndo?.undoId === undoId ? {...account, joinUndo: null} : account,
  );

export const useGetAllBankConnections = ({
  isIncomplete,
}: {
  isIncomplete?: (connections: BankConnection[], isLoadedThisPage: boolean) => boolean;
} = {}) => {
  const {
    data: bankConnections,
    isPlaceholderData,
    isPending,
    isError,
    error,
    dataUpdatedAt,
    fetchStatus,
    refetch,
  } = useQuery({
    ...bankConnectionsQueryOptions,
    refetchInterval: ({state: {data, dataUpdatedAt}}) =>
      data &&
      (isIncomplete?.(data, loadedThisPage(dataUpdatedAt)) ||
        data.some(
          (connection) =>
            isSyncInProgress(connection) ||
            (connection.syncStatus === 'RATE_LIMITED' && connection.lastSyncedAt === null),
        ))
        ? AUTOMATIC_SYNC_POLL_INTERVAL_MS
        : false,
  });

  return {
    bankConnections,
    isLoadedThisPage: loadedThisPage(dataUpdatedAt),
    isPlaceholderData,
    isPending,
    isError,
    error,
    fetchStatus,
    refetch,
  };
};
