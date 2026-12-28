import {type BankConnection, type BankSyncStatus, holdsBankData} from '@wisp/contracts';

import {isFileConnection} from './bank-sync-status';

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

export function awaitingFirstFetch(
  connections: readonly BankConnection[],
  hasTransactions: boolean | undefined,
) {
  return hasTransactions !== true && onFirstFetch(connections);
}

export const hasNoData = (connections: readonly BankConnection[]) =>
  !connections.some(holdsBankData);
