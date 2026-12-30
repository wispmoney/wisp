import type {BankAccount, BankConnection, DataCoverage} from '@wisp/contracts';
import {differenceInCalendarDays, format, isSameYear, parseISO} from 'date-fns';

import {countLabel} from '@/utils/count-label';
import {dotted} from '@/utils/dotted';
import {type Knowledge, knowledgeOf} from '@/utils/knowledge';

import {
  getAutomaticSyncProblem,
  isConnectedBank,
  isConsentEndingSoon,
  isFileConnection,
  isReauthorizationRequired,
  isSyncBroken,
  isSyncInProgress,
} from './bank-sync-status';
import {failedFirstFetch} from './first-fetch';

const MINUTE = 60_000;
const STALE_FILE_DAYS = 35;

export type AccountFreshness = {
  tone: 'ok' | 'warning' | 'expired' | 'quiet';
  label: string;
  short?: string;
  detail?: string;
  action: 'import' | 'reconnect' | null;
  soon?: true;
};

export type ProblemWords = Pick<AccountFreshness, 'tone' | 'label' | 'detail'>;
export type ConnectionProblem = AccountFreshness & {
  inList: Pick<ProblemWords, 'label' | 'detail'>;
};

const KEEPS_TRYING = 'Wisp keeps trying';

export const restsOnCoverage = (connection: BankConnection, bankSync: boolean) =>
  isFileConnection(connection) || !bankSync;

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
}): AccountFreshness | null {
  if (isFileConnection(connection)) {
    const imported = importedFreshness(coveredThrough, now);
    return besideSync ? {...imported, tone: 'quiet', action: null} : imported;
  }
  if (!bankSync) {
    if (coveredThrough === undefined) return null;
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
  if (isSyncBroken(connection, now))
    return {tone: 'quiet', label: `No updates since ${shortDate(synced, now)}`, action: null};
  return {tone: 'ok', label: `Synced ${timeAgo(now - Date.parse(synced))}`, action: null};
}

export type UrgentTone = 'attention' | 'negative';

export const strongestTone = (tones: (UrgentTone | undefined)[]): UrgentTone =>
  tones.includes('negative') ? 'negative' : 'attention';

export function banksInNeed(connections: BankConnection[], now: number, bankSync: boolean) {
  const problems = connections.flatMap(
    (connection) => connectionProblem(connection, now, bankSync) ?? [],
  );
  return {
    count: problems.length,
    tone: strongestTone(problems.map(({tone}) => (tone === 'expired' ? 'negative' : 'attention'))),
  };
}

export function connectionProblem(
  connection: BankConnection,
  now: number,
  bankSync: boolean,
): ConnectionProblem | null {
  if (isFileConnection(connection) || !bankSync) return null;
  if (!isConnectedBank(connection))
    return {
      tone: 'warning',
      label: 'Not connected',
      detail: "the connection wasn't finished",
      action: 'reconnect',
      inList: {label: 'Connection not finished'},
    };
  const lastSuccess = connection.lastSuccessfulSyncAt;
  const problem = getAutomaticSyncProblem(connection);
  if (problem && isReauthorizationRequired(connection))
    return {
      tone: 'expired',
      label: problem,
      detail: lastSuccess
        ? `no updates since ${shortDate(lastSuccess, now)}`
        : 'syncing has stopped',
      action: 'reconnect',
      inList: {label: problem},
    };
  if (isConsentEndingSoon(connection) && connection.consentValidUntil) {
    const label = `Access ends ${daysUntil(connection.consentValidUntil, now)}`;
    return {
      tone: 'warning',
      label,
      detail: 'reconnect to keep syncing',
      action: 'reconnect',
      soon: true,
      inList: {label},
    };
  }
  if (problem)
    return {
      tone: 'warning',
      label: problem,
      detail: dotted([
        lastSuccess && `no updates since ${shortDate(lastSuccess, now)}`,
        'Wisp tries again on its own',
      ]),
      action: null,
      inList: {label: problem, detail: KEEPS_TRYING},
    };
  return null;
}

export function problemInList(
  connection: BankConnection,
  now: number,
  bankSync: boolean,
): (ProblemWords & Pick<AccountFreshness, 'action'>) | null {
  const problem = connectionProblem(connection, now, bankSync);
  if (problem) return {tone: problem.tone, action: problem.action, ...problem.inList};
  if (bankSync && failedFirstFetch(connection))
    return {tone: 'warning', label: "Couldn't sync", detail: KEEPS_TRYING, action: null};
  return null;
}

export const URGENT_LOOK: Record<UrgentTone, string> = {
  attention: 'text-attention',
  negative: 'text-negative',
};

export const PROBLEM_LOOK: Partial<Record<AccountFreshness['tone'], string>> = {
  warning: URGENT_LOOK.attention,
  expired: URGENT_LOOK.negative,
};

function importedFreshness(
  coveredThrough: string | null | undefined,
  now: number,
): AccountFreshness {
  if (coveredThrough === undefined) return {tone: 'quiet', label: 'Imported', action: null};
  if (coveredThrough === null) return {tone: 'quiet', label: 'Imported', action: 'import'};
  const day = shortDate(coveredThrough, now);
  const words = {label: dotted(['Imported', `up to ${day}`]), short: `Up to ${day}`};
  const age = differenceInCalendarDays(now, parseISO(coveredThrough));
  if (age > STALE_FILE_DAYS) return {tone: 'warning', ...words, action: 'import'};
  return {tone: 'ok', ...words, action: null};
}

function timeAgo(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

export function daysUntil(value: string, now: number) {
  const days = differenceInCalendarDays(new Date(value), now);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${countLabel(days, 'day')}`;
}

export function shortDate(value: string, now: number | Date = Date.now()) {
  const date = value.length === 10 ? parseISO(value) : new Date(value);
  return format(date, isSameYear(date, now) ? 'd\u00a0MMM' : 'd\u00a0MMM\u00a0yyyy');
}

export type AccountCoverage = {coveredThrough: string | null | undefined; knowledge: Knowledge};

export function accountCoverage(
  read: Omit<Parameters<typeof knowledgeOf>[0], 'data'> & {data: DataCoverage | undefined},
  {id, isHidden}: Pick<BankAccount, 'id' | 'isHidden'>,
): AccountCoverage {
  const covered = read.data?.accounts.find(({bankAccountId}) => bankAccountId === id);
  const isLeftOut = isHidden && read.data !== undefined;
  return {
    coveredThrough: covered?.coveredThrough,
    knowledge: isLeftOut ? 'unknown' : knowledgeOf(read, {isOlder: !covered}),
  };
}
