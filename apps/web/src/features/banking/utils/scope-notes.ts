import {
  type DataCoverage,
  type DataCoverageAccount,
  MAX_DAYS_BEHIND,
  type ReportScope,
} from '@wisp/contracts';

import {datedRangeLabel, dayLabel, daysAfter, rangeLabel} from '@/utils/day-labels';

export type ScopeNotes = {
  chosen: string[] | undefined;
  through: string | null;
  behind: string[];
  others: string[];
  outOfDate: ReportScope['outOfDate'];
};

const idsOf = (accounts: readonly {bankAccountId: string}[]) =>
  accounts.map(({bankAccountId}) => bankAccountId);

export function canLeaveOut({behind, others, outOfDate}: ScopeNotes) {
  const old = idsOf(outOfDate);
  return behind.length > 0 && others.some((id) => !old.includes(id));
}

export type NotedAccount = ReportScope['outOfDate'][number];
type MissingData = 'behind' | 'out-of-date' | 'no-data' | 'mixed';
export type MissingDataLine = {kind: MissingData; accounts: NotedAccount[]; behind: string[]};
export type NoteLine = {kind: 'chosen'; accounts: string[]} | MissingDataLine;

const MOST_LINES = 2;
const MOST_NAMED = 2;

export function noteLines(notes: ScopeNotes): NoteLine[] {
  const {chosen, through, outOfDate} = notes;
  const behind = canLeaveOut(notes) ? notes.behind : [];
  const line = (kind: MissingData, accounts: NotedAccount[], left: string[] = []) =>
    accounts.length > 0 ? [{kind, accounts, behind: left}] : [];
  const isEmpty = ({coveredThrough}: NotedAccount) => coveredThrough === null;
  const late = line(
    'behind',
    behind.map((bankAccountId) => ({bankAccountId, coveredThrough: through})),
    behind,
  );
  const old = line(
    'out-of-date',
    outOfDate.filter((account) => !isEmpty(account)),
  );
  const empty = line('no-data', outOfDate.filter(isEmpty));
  const joined = (lines: MissingDataLine[]) =>
    lines.length > 1
      ? line(
          'mixed',
          lines.flatMap(({accounts}) => accounts),
          lines.flatMap(({behind}) => behind),
        )
      : lines;
  const all = [...late, ...old, ...empty];
  const room = chosen ? MOST_LINES - 1 : MOST_LINES;
  const missing = () => {
    if (all.length <= room) return all;
    return room > 1 ? [...late, ...joined([...old, ...empty])] : joined(all);
  };
  return [...(chosen ? [{kind: 'chosen', accounts: chosen} as const] : []), ...missing()];
}

export function shownNotes(
  {bankAccountIds, heldBackBy, outOfDate, through}: ReportScope,
  lastCoveredDay: string | null,
  chosen: string[] | undefined,
): ScopeNotes {
  const isRead = !chosen || bankAccountIds.every((id) => chosen.includes(id));
  const behind = isRead ? idsOf(heldBackBy) : [];
  return {
    chosen,
    through: through ?? lastCoveredDay,
    behind,
    others: bankAccountIds.filter((id) => !behind.includes(id)),
    outOfDate: outOfDate.filter(({bankAccountId}) => !chosen || chosen.includes(bankAccountId)),
  };
}

function notesOf(
  covered: readonly DataCoverageAccount[],
  chosen: string[] | undefined,
  today: string,
  countedTo: string,
): ScopeNotes {
  const oldest = daysAfter(today, -MAX_DAYS_BEHIND);
  const counted = covered.filter(({bankAccountId}) => !chosen || chosen.includes(bankAccountId));
  const isCurrent = ({coveredThrough}: DataCoverageAccount) =>
    coveredThrough !== null && coveredThrough >= oldest;
  const current = counted.filter(isCurrent);
  const through = current.map(({coveredThrough}) => coveredThrough!).sort()[0] ?? null;
  const isBehind = ({coveredThrough}: DataCoverageAccount) =>
    coveredThrough === through && through !== null && through < countedTo;
  const behind = idsOf(current.filter(isBehind));
  return {
    chosen,
    through,
    behind,
    others: idsOf(counted).filter((id) => !behind.includes(id)),
    outOfDate: counted.filter((account) => !isCurrent(account)),
  };
}

export function reachableNotes(
  covered: readonly DataCoverageAccount[],
  chosen: string[] | undefined,
  today: string,
  periodEnd = today,
) {
  const countedTo = periodEnd < today ? periodEnd : today;
  const reachable: ScopeNotes[] = [];
  const follow = (from: string[] | undefined) => {
    const notes = notesOf(covered, from, today, countedTo);
    reachable.push(notes);
    if (canLeaveOut(notes)) follow(notes.others);
  };
  follow(undefined);
  if (chosen) follow(chosen);
  return reachable;
}

export const startedInWindow = ({from, accounts}: DataCoverage): ReportScope['newAccounts'] =>
  accounts.flatMap(({bankAccountId, ranges}) =>
    ranges.length > 0 && ranges[0].from > from
      ? [{bankAccountId, coveredFrom: ranges[0].from}]
      : [],
  );

type Names = (id: string) => string;

export const missingDaysNote = (
  {bankAccountId, from, to}: ReportScope['missingDays'][number],
  names: Names,
  today?: string,
) =>
  `${names(bankAccountId)} has no data for ${today ? datedRangeLabel(from, to, today) : rangeLabel(from, to)}`;

export const missingDaysNotes = (missingDays: ReportScope['missingDays'], names: Names) =>
  missingDays.map((run) => missingDaysNote(run, names)).join('. ');

export const missingDayNote = (
  missingDays: ReportScope['missingDays'],
  names: Names,
  day: string,
) => {
  const accounts = new Set(missingDays.map(({bankAccountId}) => bankAccountId));
  return accounts.size > 1
    ? `${accounts.size} accounts have no data for ${rangeLabel(day, day)}`
    : missingDaysNotes(missingDays, names);
};

type NewAccount = ReportScope['newAccounts'][number];

const firstDayOf = ({coveredFrom}: NewAccount, today?: string) =>
  today ? datedRangeLabel(coveredFrom, coveredFrom, today) : dayLabel(coveredFrom);

export const newAccountsWords = (accounts: NewAccount[], names: Names, today?: string) =>
  accounts.length === 1
    ? `${names(accounts[0].bankAccountId)} counts from ${firstDayOf(accounts[0], today)}`
    : `${accounts.length} accounts count from a later date`;

export const listedNewAccounts = (
  accounts: NewAccount[],
  names: Names,
  today?: string,
): ListedAccount[] =>
  accounts.map((account) => ({
    id: account.bankAccountId,
    name: names(account.bankAccountId),
    detail: `Counts from ${firstDayOf(account, today)}`,
  }));

export function joinedAccounts({bankAccountIds, newAccounts, outOfDate}: ReportScope) {
  const starts = newAccounts.map(({coveredFrom}) => coveredFrom).sort();
  const empty = outOfDate.filter(({coveredThrough}) => coveredThrough === null);
  const isEveryStartNew = newAccounts.length + empty.length === bankAccountIds.length;
  const dataStart = isEveryStartNew ? starts[0] : '';
  return newAccounts.filter(({coveredFrom}) => coveredFrom > dataStart);
}

export type ListedAccount = {id: string; name: string; detail?: string};

const lastDayOf = ({coveredThrough}: NotedAccount, today: string) =>
  coveredThrough && datedRangeLabel(coveredThrough, coveredThrough, today);

export function missingDataWords(
  {kind, accounts, behind}: MissingDataLine,
  names: Names,
  today: string,
) {
  const isOne = accounts.length === 1;
  const lastDay = lastDayOf(accounts[0], today);
  const missing = {
    behind: `no data after ${lastDay ?? 'this month started'}`,
    'out-of-date': isOne ? `no data after ${lastDay}` : 'no recent data',
    'no-data': 'no data yet',
    mixed: 'no recent data',
  }[kind];
  const isAnyEmpty = accounts.some(({coveredThrough}) => coveredThrough === null);
  const effect = isAnyEmpty ? '' : `${isOne ? 'Its' : 'Their'} transactions still count.`;
  const leaveOut = () => {
    if (behind.length > 1 && behind.length === accounts.length) return 'Leave them out';
    return behind.length > MOST_NAMED
      ? `Leave out ${behind.length} of them`
      : `Leave out ${behind.map(names).join(' and ')}`;
  };
  return {
    title: isOne
      ? `${names(accounts[0].bankAccountId)} has ${missing}`
      : `${accounts.length} accounts have ${missing}`,
    leaveOut: behind.length > 0 ? leaveOut() : undefined,
    effect: behind.length > 0 ? undefined : effect,
  };
}

export const listedAccounts = (
  {kind, accounts, behind}: MissingDataLine,
  names: Names,
  today: string,
): ListedAccount[] =>
  accounts.map((account) => {
    const lastDay = lastDayOf(account, today);
    const isOneOfThem = behind.length < accounts.length && behind.includes(account.bankAccountId);
    const last = [
      lastDay ? `No data after ${lastDay}` : 'No data yet',
      isOneOfThem && 'can be left out',
    ]
      .filter(Boolean)
      .join(', ');
    return {
      id: account.bankAccountId,
      name: names(account.bankAccountId),
      detail: kind === 'no-data' ? undefined : last,
    };
  });

export function heldBackNote(
  notes: ScopeNotes,
  names: Names,
  today: string,
  {isOfOneAccount = false}: {isOfOneAccount?: boolean} = {},
) {
  if (isOfOneAccount ? notes.behind.length === 0 : !canLeaveOut(notes)) return undefined;
  const accounts = notes.behind.map((bankAccountId) => ({
    bankAccountId,
    coveredThrough: notes.through,
  }));
  return missingDataWords({kind: 'behind', accounts, behind: []}, names, today).title;
}
