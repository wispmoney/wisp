import type {BankConnection, DataCoverage} from '@wisp/contracts';
import {differenceInCalendarDays, format, isSameYear, parseISO} from 'date-fns';

import {
  getAutomaticSyncProblemForConnection,
  isConnectedBank,
  isConsentEndingSoon,
  isFileConnection,
  isReauthorizationRequired,
  isSyncInProgress,
} from '@/features/banking/utils/bank-sync-status';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const STALE_FILE_DAYS = 35;

export type AccountFreshness = {
  tone: 'ok' | 'warning' | 'quiet';
  label: string;
  detail?: string;
  action: 'import' | 'reconnect' | null;
  soon?: true;
};

export function accountFreshness({
  connection,
  coveredThrough,
  now,
  bankSync,
  besideSync = false,
}: {
  connection: BankConnection;
  coveredThrough?: string | null;
  now: number;
  bankSync: boolean;
  besideSync?: boolean;
}): AccountFreshness {
  if (isFileConnection(connection)) {
    const imported = importedFreshness(coveredThrough, now);
    return besideSync ? {tone: 'quiet', label: imported.label, action: null} : imported;
  }
  if (!bankSync) {
    const through = coveredThrough ?? connection.lastSuccessfulSyncAt;
    return {
      tone: 'quiet',
      label: through ? `Up to ${shortDate(through, now)}` : 'No transactions yet',
      action: null,
    };
  }
  const problem = connectionProblem(connection, now, bankSync);
  if (problem) return problem;
  const synced = connection.lastSuccessfulSyncAt;
  if (!synced)
    return {
      tone: 'quiet',
      label: isSyncInProgress(connection) ? 'Syncing…' : 'Not synced yet',
      action: null,
    };
  const ago = now - Date.parse(synced);
  return {tone: ago > DAY ? 'warning' : 'ok', label: `Synced ${timeAgo(ago)}`, action: null};
}

export function attentionCount(connections: BankConnection[], now: number, bankSync: boolean) {
  return connections.filter((connection) => connectionProblem(connection, now, bankSync)).length;
}

export function connectionProblem(
  connection: BankConnection,
  now: number,
  bankSync: boolean,
): AccountFreshness | null {
  if (isFileConnection(connection) || !bankSync) return null;
  if (!isConnectedBank(connection))
    return {
      tone: 'warning',
      label: 'Not connected',
      detail: 'the bank did not finish authorizing',
      action: 'reconnect',
    };
  const lastSuccess = connection.lastSuccessfulSyncAt;
  if (isReauthorizationRequired(connection))
    return {
      tone: 'warning',
      label: 'Access expired',
      detail: lastSuccess
        ? `no updates since ${shortDate(lastSuccess, now)}`
        : 'automatic sync has stopped',
      action: 'reconnect',
    };
  if (isConsentEndingSoon(connection) && connection.consentValidUntil)
    return {
      tone: 'warning',
      label: `Access ends ${daysUntil(connection.consentValidUntil, now)}`,
      detail: 'reconnect to keep syncing',
      action: 'reconnect',
      soon: true,
    };
  const sync = getAutomaticSyncProblemForConnection(connection);
  if (sync)
    return {
      tone: 'warning',
      label: sync.title.replace('Automatic sync needs attention', 'Sync failed'),
      detail: [
        lastSuccess && `no updates since ${shortDate(lastSuccess, now)}`,
        'retries on its own',
      ]
        .filter(Boolean)
        .join(' · '),
      action: null,
    };
  return null;
}

function importedFreshness(
  coveredThrough: string | null | undefined,
  now: number,
): AccountFreshness {
  if (coveredThrough === undefined) return {tone: 'quiet', label: 'Imported', action: null};
  if (coveredThrough === null) return {tone: 'quiet', label: 'Imported', action: 'import'};
  const label = `Imported · up to ${shortDate(coveredThrough, now)}`;
  const age = differenceInCalendarDays(now, parseISO(coveredThrough));
  if (age > STALE_FILE_DAYS)
    return {tone: 'warning', label, detail: `${age} days ago`, action: 'import'};
  return {tone: 'ok', label, action: null};
}

function timeAgo(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export function daysUntil(value: string, now: number) {
  const days = differenceInCalendarDays(new Date(value), now);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

export function shortDate(value: string, now: number | Date = Date.now()) {
  const date = value.length === 10 ? parseISO(value) : new Date(value);
  return format(date, isSameYear(date, now) ? 'd MMM' : 'd MMM yyyy');
}

export function coveredThroughOf(coverage: DataCoverage | undefined, accountId: string) {
  if (!coverage) return undefined;
  return (
    coverage.accounts.find(({bankAccountId}) => bankAccountId === accountId)?.coveredThrough ?? null
  );
}
