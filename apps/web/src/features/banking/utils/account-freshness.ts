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
import {failedFirstFetch, isOnFirstFetch} from './first-fetch';

const MINUTE = 60_000;
const STALE_FILE_DAYS = 35;

export type AccountFreshness = {
  tone: 'ok' | 'warning' | 'expired' | 'quiet';
  label: string;
  short?: string;
  detail?: string;
  action: 'import' | 'reconnect' | null;
};

export type ProblemWords = Pick<AccountFreshness, 'tone' | 'label' | 'detail'>;
export type ConnectionProblem = AccountFreshness & {
  inList: Pick<ProblemWords, 'label' | 'detail'>;
  isFirstData?: true;
};

const KEEPS_TRYING = 'Wisp keeps trying';
const TRIES_AGAIN = 'Wisp tries again on its own';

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
  const [problem] = connectionProblems(connection, now, bankSync).slice(-1);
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

export function needsAttention(...asked: Parameters<typeof connectionProblems>) {
  const [problem] = connectionProblems(...asked)
    .filter(({isFirstData}) => !isFirstData)
    .slice(-1);
  return problem;
}

export function banksInNeed(connections: BankConnection[], now: number, bankSync: boolean) {
  const problems = connections.flatMap(
    (connection) => needsAttention(connection, now, bankSync) ?? [],
  );
  return {
    count: problems.length,
    tone: strongestTone(problems.map(({tone}) => (tone === 'expired' ? 'negative' : 'attention'))),
  };
}

export function connectionProblems(
  connection: BankConnection,
  now: number,
  bankSync: boolean,
): ConnectionProblem[] {
  if (isFileConnection(connection) || !bankSync) return [];
  if (!isConnectedBank(connection))
    return [
      {
        tone: 'warning',
        label: 'Not connected',
        detail: "the connection wasn't finished",
        action: 'reconnect',
        inList: {label: 'Connection not finished'},
      },
    ];
  const lastSuccess = connection.lastSuccessfulSyncAt;
  const problem = getAutomaticSyncProblem(connection, now);
  if (problem && isReauthorizationRequired(connection, now))
    return [
      {
        tone: 'expired',
        label: problem,
        detail: lastSuccess
          ? `no updates since ${shortDate(lastSuccess, now)}`
          : 'syncing has stopped',
        action: 'reconnect',
        inList: {label: problem},
      },
    ];
  const problems: ConnectionProblem[] = [];
  if (problem)
    problems.push({
      tone: 'warning',
      label: problem,
      detail: dotted([
        lastSuccess && `no updates since ${shortDate(lastSuccess, now)}`,
        TRIES_AGAIN,
      ]),
      action: null,
      inList: {label: problem, detail: KEEPS_TRYING},
    });
  const firstData = !problem && withoutFirstData(connection, now);
  if (firstData)
    problems.push({
      tone: 'warning',
      label: firstData,
      detail: TRIES_AGAIN,
      action: null,
      isFirstData: true,
      inList: {label: firstData, detail: KEEPS_TRYING},
    });
  if (isConsentEndingSoon(connection, now) && connection.consentValidUntil) {
    const label = `Access ends ${daysUntil(connection.consentValidUntil, now)}`;
    problems.push({
      tone: 'warning',
      label,
      detail: 'reconnect to keep syncing',
      action: 'reconnect',
      inList: {label},
    });
  }
  return problems;
}

function withoutFirstData(connection: BankConnection, now: number) {
  if (failedFirstFetch(connection)) return "Couldn't sync";
  return isOnFirstFetch(connection) && isSyncBroken(connection, now) ? 'No transactions yet' : null;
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

export type AccountCoverage = {
  coveredFrom: string | null | undefined;
  coveredThrough: string | null | undefined;
  knowledge: Knowledge;
};

export function accountCoverage(
  read: Omit<Parameters<typeof knowledgeOf>[0], 'data'> & {data: DataCoverage | undefined},
  {id, isHidden}: Pick<BankAccount, 'id' | 'isHidden'>,
): AccountCoverage {
  const covered = read.data?.accounts.find(({bankAccountId}) => bankAccountId === id);
  const isLeftOut = isHidden && read.data !== undefined;
  return {
    coveredFrom: covered?.coveredFrom,
    coveredThrough: covered?.coveredThrough,
    knowledge: isLeftOut ? 'unknown' : knowledgeOf(read, {isOlder: !covered}),
  };
}
