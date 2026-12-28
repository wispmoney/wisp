import type {BankConnection, BankSyncStatus} from '@wisp/contracts';

import {listed} from '@/utils/listed';

import {
  isConnectedBank,
  isFileConnection,
  isReauthorizationRequired,
  isSyncBroken,
} from './bank-sync-status';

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

export const failedFirstFetch = (connection: BankConnection) =>
  !isFileConnection(connection) &&
  connection.lastSyncedAt === null &&
  (connection.syncStatus === 'FAILED' || connection.syncStatus === 'EXPIRED');

export const awaitsTransactions = (connections: readonly BankConnection[] | undefined) =>
  connections !== undefined &&
  (connections.some(isOnFirstFetch) || !connections.some(failedFirstFetch));

export const hasNoData = (connections: readonly BankConnection[]) =>
  withData(connections.filter(isConnectedBank)).length === 0;

export function withData(connections: readonly BankConnection[]) {
  return connections.filter(
    (connection) => !isFileConnection(connection) || connection.bankAccounts.length > 0,
  );
}

export const bankNamesOf = (connections: readonly BankConnection[]) => [
  ...new Set(connections.map(({aspspName}) => aspspName.trim())),
];

export const firstFetchFailure = (connections: readonly BankConnection[]) =>
  `Couldn't get transactions from ${listed(bankNamesOf(connections))}`;

export function firstFetchAdvice(connections: readonly BankConnection[], place: string) {
  const ended = bankNamesOf(connections.filter(isReauthorizationRequired));
  const retried = bankNamesOf(connections.filter((one) => !isReauthorizationRequired(one)));
  if (ended.length === 0) return undefined;
  if (retried.length === 0)
    return `Access expired. Reconnect the ${ended.length > 1 ? 'banks' : 'bank'} ${place}.`;
  return `Reconnect ${listed(ended)} ${place}. Wisp tries ${listed(retried)} again on its own.`;
}

export const hasReceivedNothing = (connections: readonly BankConnection[]) =>
  connections.every((connection) =>
    isFileConnection(connection)
      ? connection.bankAccounts.length === 0
      : connection.lastSyncedAt === null,
  );
