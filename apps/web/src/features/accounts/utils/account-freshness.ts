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
/** An imported account whose last covered day is further back than this is due for a newer statement file. */
export const STALE_FILE_DAYS = 35;

export type AccountFreshness = {
  tone: 'ok' | 'warning' | 'quiet';
  label: string;
  detail?: string;
  action: 'import' | 'reconnect' | null;
  /** Still working, with time to act, as opposed to already stopped. */
  soon?: true;
};

/**
 * The freshness of one account of `connection`. An imported account runs up to its own last covered day (Data
 * coverage), `coveredThrough`: undefined while that is not known, null when nothing covers the account yet. A synced
 * account runs up to its connection's last successful sync.
 */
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
  /** Without bank sync, a bank account keeps only how far its data runs. */
  bankSync: boolean;
  /**
   * The imported account sits under a bank that also syncs. Such an account is often an old or closed one, or one about
   * to be joined, so its age is no reason to ask for a newer file.
   */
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

/** The number of banks whose sync needs the owner: what the Accounts header counts. */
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

/** "today", "tomorrow" or "in 3 days". */
export function daysUntil(value: string, now: number) {
  const days = Math.ceil((Date.parse(value) - now) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** "30 Nov", with the year when it is another than `now`'s. A plain date reads as that local day. */
export function shortDate(value: string, now: number | Date = Date.now()) {
  const date = value.length === 10 ? parseISO(value) : new Date(value);
  return format(date, isSameYear(date, now) ? 'd MMM' : 'd MMM yyyy');
}

/** The account's last covered day for `accountFreshness`: undefined while coverage loads, null when none is covered. */
export function coveredThroughOf(coverage: DataCoverage | undefined, accountId: string) {
  if (!coverage) return undefined;
  return (
    coverage.accounts.find(({bankAccountId}) => bankAccountId === accountId)?.coveredThrough ?? null
  );
}
