import type {BankConnection, BankSyncStatus} from '@wisp/contracts';

import {isConnectedBank, isFileConnection, isSyncBroken} from './bank-sync-status';

const FETCHING: readonly BankSyncStatus[] = ['IDLE', 'QUEUED', 'RUNNING', 'RATE_LIMITED'];

export function isOnFirstFetch(connection: BankConnection) {
  return (
    !isFileConnection(connection) &&
    connection.lastSyncedAt === null &&
    FETCHING.includes(connection.syncStatus)
  );
}

export const isArriving = (connection: BankConnection) =>
  isOnFirstFetch(connection) && !isSyncBroken(connection);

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
  withData(connections.filter(isConnectedBank)).length === 0;

export function withData(connections: readonly BankConnection[]) {
  return connections.filter(
    (connection) => !isFileConnection(connection) || connection.bankAccounts.length > 0,
  );
}
