import {type BankConnection, type BankSyncStatus, holdsBankData} from '@wisp/contracts';

import {listed} from '@/utils/listed';

import {isFileConnection, isReauthorizationRequired, isSyncBroken} from './bank-sync-status';

const FETCHING: readonly BankSyncStatus[] = ['IDLE', 'QUEUED', 'RUNNING', 'RATE_LIMITED'];

export function isOnFirstFetch(connection: BankConnection) {
  return (
    !isFileConnection(connection) &&
    connection.lastSyncedAt === null &&
    FETCHING.includes(connection.syncStatus)
  );
}

export const isArriving = (connection: BankConnection, now: number) =>
  isOnFirstFetch(connection) && !isSyncBroken(connection, now);

export const failedFirstFetch = (connection: BankConnection) =>
  !isFileConnection(connection) &&
  connection.lastSyncedAt === null &&
  (connection.syncStatus === 'FAILED' || connection.syncStatus === 'EXPIRED');

export const hasAnswered = (connection: BankConnection) =>
  isFileConnection(connection) || connection.lastSyncedAt !== null;

export type Arrival = 'awaited' | 'none';

export function hasOnlyHiddenAccounts(connections: readonly BankConnection[]) {
  const accounts = connections.flatMap(({bankAccounts}) => bankAccounts);
  return (
    accounts.length > 0 &&
    accounts.every(({isHidden}) => isHidden) &&
    !connections.some(isOnFirstFetch)
  );
}

export function arrivalOf(connections: readonly BankConnection[] | undefined): Arrival {
  if (!connections) return 'none';
  const isAwaited = connections.some(isOnFirstFetch) || !connections.some(failedFirstFetch);
  return isAwaited ? 'awaited' : 'none';
}

export const hasNoData = (connections: readonly BankConnection[]) =>
  !connections.some(holdsBankData);

export const bankNamesOf = (connections: readonly BankConnection[]) => [
  ...new Set(connections.map(({aspspName}) => aspspName.trim())),
];

export const firstFetchFailure = (connections: readonly BankConnection[]) =>
  `Couldn't get transactions from ${listed(bankNamesOf(connections))}`;

export function firstFetchAdvice(connections: readonly BankConnection[], now: number) {
  const hasEnded = (connection: BankConnection) => isReauthorizationRequired(connection, now);
  const ended = bankNamesOf(connections.filter(hasEnded));
  const retried = bankNamesOf(connections.filter((one) => !hasEnded(one)));
  if (ended.length === 0) return undefined;
  if (retried.length === 0)
    return `Access has ended. Reconnect the ${ended.length > 1 ? 'banks' : 'bank'} in Accounts.`;
  return `Reconnect ${listed(ended)} in Accounts. Wisp tries ${listed(retried)} again on its own.`;
}

export const hasReceivedNothing = (connections: readonly BankConnection[]) =>
  connections.every((connection) =>
    isFileConnection(connection)
      ? connection.bankAccounts.length === 0
      : connection.lastSyncedAt === null,
  );
