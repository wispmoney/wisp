import type {BankConnection, BankSyncStatus} from '@wisp/contracts';

import {isFileConnection} from '@/features/banking/utils/bank-sync-status';

const FETCHING: readonly BankSyncStatus[] = ['IDLE', 'QUEUED', 'RUNNING', 'RATE_LIMITED'];

export function isOnFirstFetch(connection: BankConnection) {
  return (
    !isFileConnection(connection) &&
    connection.lastSyncedAt === null &&
    FETCHING.includes(connection.syncStatus)
  );
}

export function onFirstFetch(connections: readonly BankConnection[]) {
  return connections.some(isOnFirstFetch);
}

/** `hasTransactions` is undefined while that is not known, and Home waits until it is. */
export function awaitingFirstFetch(
  connections: readonly BankConnection[],
  hasTransactions: boolean | undefined,
) {
  return hasTransactions !== true && onFirstFetch(connections);
}

export function withData(connections: readonly BankConnection[]) {
  return connections.filter(
    (connection) => !isFileConnection(connection) || connection.bankAccounts.length > 0,
  );
}
